import json
import unittest
from unittest.mock import Mock

from courses import listing
from fulfillment import MARKETPLACE, dispatch, receipt_digest

SESSION = "cs_test_GoLingoExample"
TOKEN = "a" * 43
COURSE_ID = "japanese-1"
COURSE_NAME = "Japanese café phrases"
CONTENT = {
    "courseName": "English -> Japanese",
    "contents": [
        {"mContent": "コーヒーをください。", "mTranslatedContent": "Coffee, please.", "mVideoUrl": "https://example.com/paid.mp4"},
        {"mContent": "ありがとうございます。"}
    ],
}
COURSE = {
    "course_id": COURSE_ID, "course_name": COURSE_NAME,
    "price": "2.99", "content": json.dumps(CONTENT, ensure_ascii=False)
}


class FulfillmentTests(unittest.TestCase):
    def setUp(self):
        self.table = Mock()
        self.table.get_item.return_value = {"Item": COURSE}
        self.stripe = Mock()
        self.stripe.live = False
        self.stripe.retrieve.return_value = {
            "id": SESSION, "livemode": False, "mode": "payment", "status": "complete",
            "payment_status": "paid", "currency": "usd", "amount_subtotal": 299, "amount_total": 299,
            "metadata": {
                "marketplace": MARKETPLACE,
                "receipt_sha256": receipt_digest(TOKEN),
                "course_count": "1",
                "course_0": json.dumps([COURSE_ID, COURSE_NAME, 299], ensure_ascii=False)
            }
        }
        self.event = {"session_id": SESSION, "receipt": TOKEN}

    def request(self, action, **values):
        result = dispatch(dict(self.event, action=action, **values), self.table, self.stripe)
        return result["statusCode"], json.loads(result["body"])

    def test_catalog_only_returns_explicit_public_fields(self):
        public = listing(COURSE)
        self.assertEqual(public["lesson_count"], 2)
        self.assertEqual(public["preview_text"], "コーヒーをください。")
        self.assertEqual(public["price_cents"], 299)
        self.assertNotIn("content", public)
        self.assertNotIn("contents", public)
        self.assertNotIn("paid.mp4", json.dumps(public))
        self.assertNotIn("ありがとうございます。", json.dumps(public, ensure_ascii=False))

    def test_checkout_uses_database_price_and_binds_items_and_receipt(self):
        self.stripe.create.return_value = {"url": "https://checkout.stripe.com/example"}
        result = dispatch({
            "action": "checkout", "price": 0.01, "return_url_base": "https://example.com",
            "items": [{"id": COURSE_ID, "title": COURSE_NAME}]
        }, self.table, self.stripe)
        self.assertEqual(result["statusCode"], 200)
        form = self.stripe.create.call_args.args[0]
        self.assertEqual(form["line_items[0][price_data][unit_amount]"], "299")
        self.assertEqual(json.loads(form["metadata[course_0]"]), [COURSE_ID, COURSE_NAME, 299])
        self.assertIn("content-market.golingoapp.com/success/", form["success_url"])
        self.assertEqual(receipt_digest(form["success_url"].split("#receipt=")[1]), form["metadata[receipt_sha256]"])
        self.table.get_item.assert_called_once_with(
            Key={"course_id": COURSE_ID, "course_name": COURSE_NAME}, ConsistentRead=True
        )

    def test_legacy_frontend_cannot_open_unbound_checkout(self):
        response = dispatch({"items": [], "price": 1.99}, self.table, self.stripe)
        self.assertEqual(response["statusCode"], 409)
        self.stripe.create.assert_not_called()

    def test_paid_receipt_lists_only_purchased_items_and_omits_file(self):
        status, order = self.request("order")
        self.assertEqual(status, 200)
        self.assertEqual(order["items"], [{"course_id": COURSE_ID, "course_name": COURSE_NAME, "price_cents": 299}])
        self.table.get_item.assert_not_called()

    def test_paid_download_uses_the_server_order_for_the_requested_index(self):
        status, result = self.request("download", item_index=0, course_id="unrelated")
        self.assertEqual(status, 200)
        self.assertEqual(result, {"filename": "japanese-1.golingocontent", "content": CONTENT})
        self.table.get_item.assert_called_once_with(
            Key={"course_id": COURSE_ID, "course_name": COURSE_NAME}, ConsistentRead=True
        )

    def test_no_download_for_an_item_outside_the_paid_order(self):
        status, result = self.request("download", item_index=1)
        self.assertEqual((status, result), (404, {"code": "file_unavailable"}))
        self.table.get_item.assert_not_called()

    def test_unconfirmed_payment_never_reads_or_releases_the_file(self):
        for state in ("unpaid", "no_payment_required"):
            with self.subTest(state=state):
                self.stripe.retrieve.return_value["payment_status"] = state
                self.assertEqual(self.request("download", item_index=0), (409, {"code": "payment_pending"}))
        self.table.get_item.assert_not_called()

    def test_paid_session_with_incorrect_amount_or_currency_is_denied(self):
        session = self.stripe.retrieve.return_value
        for field, incorrect in (("amount_total", 1), ("currency", "eur"), ("livemode", True)):
            with self.subTest(field=field):
                original = session[field]
                session[field] = incorrect
                self.assertEqual(self.request("download", item_index=0), (404, {"code": "order_unavailable"}))
                session[field] = original
        self.table.get_item.assert_not_called()

    def test_unbound_purchase_link_does_not_release_a_file(self):
        self.event["receipt"] = "b" * 43
        self.assertEqual(self.request("download", item_index=0), (404, {"code": "order_unavailable"}))
        self.table.get_item.assert_not_called()


if __name__ == "__main__":
    unittest.main()
