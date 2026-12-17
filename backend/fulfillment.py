"""Create Stripe Checkout sessions and release only the files in a verified order."""

import hashlib
import hmac
import json
import logging
import re
import secrets
from decimal import Decimal
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

from courses import MAX_PRICE_CENTS, TABLE_NAME, course_contents, price_cents

STOREFRONT = "https://content-market.golingoapp.com"
STRIPE_KEY_PARAMETER = "/golingo/content-market/stripe-key"
MARKETPLACE = "golingo-courses-v1"
MAX_CART_SIZE = 40
SESSION_ID = re.compile(r"cs_(?:live|test)_[A-Za-z0-9]{1,240}")
RECEIPT_TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")
LOG = logging.getLogger(__name__)


class OrderError(Exception):
    def __init__(self, status, code):
        super().__init__(code)
        self.status = status
        self.code = code


def receipt_digest(token):
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def json_value(value):
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    raise TypeError(f"Unsupported JSON type: {type(value).__name__}")


def valid_course_key(course_id, name):
    return (
        isinstance(course_id, str) and 0 < len(course_id) <= 500 and bool(course_id.strip())
        and isinstance(name, str) and 0 < len(name) <= 500 and bool(name.strip())
    )


def order_line(course_id, name, cents):
    return {"course_id": course_id, "course_name": name, "price_cents": cents}


def filename(course_id):
    clean_id = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", course_id)[:120].strip(". ")
    return (clean_id or "course") + ".golingocontent"


class StripeCheckout:
    def __init__(self, key):
        if not re.fullmatch(r"(?:sk|rk)_(?:test|live)_[A-Za-z0-9]+", key):
            raise ValueError("Invalid Stripe configuration")
        self.live = "_live_" in key
        self.key = key

    def request(self, suffix="", form=None):
        request = Request(
            "https://api.stripe.com/v1/checkout/sessions" + suffix,
            data=urlencode(form).encode("ascii") if form is not None else None,
            headers={
                "Authorization": "Bearer " + self.key,
                "Content-Type": "application/x-www-form-urlencoded",
                "Accept": "application/json",
            },
        )
        try:
            with urlopen(request, timeout=8) as response:
                return json.load(response)
        except HTTPError as error:
            if suffix and error.code == 404:
                raise OrderError(404, "order_unavailable") from None
            LOG.warning("Stripe Checkout request returned HTTP %d", error.code)
        except (URLError, TimeoutError, ValueError):
            LOG.warning("Stripe Checkout request could not be completed")
        raise OrderError(503, "payments_unavailable")

    def create(self, form):
        return self.request(form=form)

    def retrieve(self, session_id):
        return self.request("/" + session_id)


def create_checkout(event, table, stripe):
    items = event.get("items")
    if not isinstance(items, list) or not 1 <= len(items) <= MAX_CART_SIZE:
        raise OrderError(400, "invalid_cart")

    token = secrets.token_urlsafe(32)
    form = {
        "mode": "payment",
        "adaptive_pricing[enabled]": "false",
        "allow_promotion_codes": "false",
        "success_url": STOREFRONT + "/success/?session_id={CHECKOUT_SESSION_ID}#receipt=" + token,
        "cancel_url": STOREFRONT + "/cancel/",
        "metadata[marketplace]": MARKETPLACE,
        "metadata[receipt_sha256]": receipt_digest(token),
        "metadata[course_count]": str(len(items)),
    }
    seen = set()
    for index, item in enumerate(items):
        if not isinstance(item, dict) or not valid_course_key(item.get("id"), item.get("title")):
            raise OrderError(400, "invalid_cart")
        course_id, name = item["id"], item["title"]
        if (course_id, name) in seen:
            raise OrderError(400, "invalid_cart")
        seen.add((course_id, name))

        course = table.get_item(
            Key={"course_id": course_id, "course_name": name}, ConsistentRead=True
        ).get("Item")
        contents = course_contents(course) if course else None
        if not contents or not contents["contents"]:
            raise OrderError(409, "course_unavailable")

        cents = price_cents(course)
        record = json.dumps([course_id, name, cents], separators=(",", ":"), ensure_ascii=False)
        if len(record) > 500:
            raise OrderError(409, "course_unavailable")
        form[f"metadata[course_{index}]"] = record

        line = f"line_items[{index}]"
        form.update({
            f"{line}[quantity]": "1",
            f"{line}[price_data][currency]": "usd",
            f"{line}[price_data][unit_amount]": str(cents),
            f"{line}[price_data][product_data][name]": name[:220],
        })

    session = stripe.create(form)
    url = session.get("url")
    parsed = urlsplit(url) if isinstance(url, str) else None
    if not parsed or parsed.scheme != "https" or parsed.netloc != "checkout.stripe.com":
        raise OrderError(503, "payments_unavailable")
    return {"url": url}


def parse_order(metadata):
    try:
        count = int(metadata["course_count"])
        if not 1 <= count <= MAX_CART_SIZE:
            raise ValueError
        lines = []
        for index in range(count):
            course_id, name, cents = json.loads(metadata[f"course_{index}"])
            if not valid_course_key(course_id, name) or type(cents) is not int or not 0 < cents <= MAX_PRICE_CENTS:
                raise ValueError
            lines.append(order_line(course_id, name, cents))
        return lines
    except (ValueError, TypeError, KeyError):
        raise OrderError(404, "order_unavailable") from None


def verified_order(event, stripe):
    session_id, token = event.get("session_id"), event.get("receipt")
    if (
        not isinstance(session_id, str) or not SESSION_ID.fullmatch(session_id)
        or not isinstance(token, str) or not RECEIPT_TOKEN.fullmatch(token)
        or session_id.startswith("cs_live_") != stripe.live
    ):
        raise OrderError(404, "order_unavailable")

    session = stripe.retrieve(session_id)
    metadata = session.get("metadata") or {}
    recorded_token = metadata.get("receipt_sha256")
    if (
        session.get("id") != session_id
        or session.get("livemode") is not stripe.live
        or session.get("mode") != "payment"
        or metadata.get("marketplace") != MARKETPLACE
        or not isinstance(recorded_token, str) or not re.fullmatch("[0-9a-f]{64}", recorded_token)
        or not hmac.compare_digest(recorded_token, receipt_digest(token))
    ):
        raise OrderError(404, "order_unavailable")

    if session.get("status") == "expired":
        raise OrderError(410, "order_expired")
    if session.get("payment_status") != "paid" or session.get("status") != "complete":
        raise OrderError(409, "payment_pending")

    lines = parse_order(metadata)
    total = sum(line["price_cents"] for line in lines)
    if session.get("currency") != "usd" or session.get("amount_subtotal") != total or session.get("amount_total") != total:
        raise OrderError(404, "order_unavailable")
    return lines


def fetch_file(event, table, stripe):
    lines = verified_order(event, stripe)
    index = event.get("item_index")
    if type(index) is not int or not 0 <= index < len(lines):
        raise OrderError(404, "file_unavailable")

    order_item = lines[index]
    course_id, name = order_item["course_id"], order_item["course_name"]
    course = table.get_item(Key={"course_id": course_id, "course_name": name}, ConsistentRead=True).get("Item")
    content = course_contents(course) if course else None
    if content is None:
        raise OrderError(404, "file_unavailable")
    return {"filename": filename(course_id), "content": content}


def response(status, data):
    return {"statusCode": status, "body": json.dumps(data, default=json_value, ensure_ascii=False)}


def dispatch(event, table, stripe):
    action = event.get("action")
    try:
        if action == "checkout":
            return response(200, create_checkout(event, table, stripe))
        if action == "order":
            return response(200, {"items": verified_order(event, stripe)})
        if action == "download":
            return response(200, fetch_file(event, table, stripe))
        return response(409, {"code": "refresh_storefront"})
    except OrderError as error:
        return response(error.status, {"code": error.code})


def lambda_handler(event, context):
    if not isinstance(event, dict):
        return response(400, {"code": "invalid_request"})
    if event.get("action") not in ("checkout", "order", "download"):
        return response(409, {"code": "refresh_storefront"})
    try:
        import boto3
        key = boto3.client("ssm").get_parameter(Name=STRIPE_KEY_PARAMETER, WithDecryption=True)["Parameter"]["Value"]
        return dispatch(event, boto3.resource("dynamodb").Table(TABLE_NAME), StripeCheckout(key))
    except Exception as error:
        LOG.error("Marketplace fulfillment failed (%s)", type(error).__name__)
        return response(503, {"code": "payments_unavailable"})
