"""Shared pricing and public listing fields for the GoLingo marketplace."""

import json
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

TABLE_NAME = "golingo-content-market"
DEFAULT_PRICE_CENTS = 99
MAX_PRICE_CENTS = 99_999_999
MAX_SAMPLE_LENGTH = 250


def price_cents(course):
    for field in ("price_usd", "price", "course_price_usd", "course_price"):
        try:
            amount = Decimal(str(course.get(field)))
            if amount.is_finite() and Decimal("0.005") <= amount <= Decimal("999999.99"):
                return int((amount * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))
        except InvalidOperation:
            pass
    return DEFAULT_PRICE_CENTS


def course_contents(course):
    value = course.get("content")
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            return None
    if not isinstance(value, dict) or not isinstance(value.get("contents"), list):
        return None
    return value


def short_text(value, limit=MAX_SAMPLE_LENGTH):
    if not isinstance(value, str):
        return ""
    text = value.strip()
    return text if len(text) <= limit else text[:limit - 1] + "…"


def listing(course):
    content = course_contents(course) or {}
    lessons = content.get("contents", [])
    sample = lessons[0] if lessons and isinstance(lessons[0], dict) else {}
    language_pair = course.get("language_pair") or content.get("courseName") or content.get("coureName")
    return {
        "course_id": course["course_id"],
        "course_name": course["course_name"],
        "price_cents": price_cents(course),
        "language_pair": short_text(language_pair, 110),
        "lesson_count": len(lessons),
        "preview_text": short_text(sample.get("mContent")),
        "preview_translation": short_text(sample.get("mTranslatedContent")),
    }
