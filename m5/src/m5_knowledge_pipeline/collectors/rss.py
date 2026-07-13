"""RSS/Atom collection for the two feeds NOT already covered by M2's
collect_ai_news.py: "The Batch" (Andrew Ng) and Simon Willison.

Ported from 04_rss.gs (fetchRSSFeed / parseRSSEntry), using feedparser
instead of GAS's XmlService.
"""

from __future__ import annotations

import re
from datetime import UTC, datetime, timedelta

import feedparser

from .. import config
from ..http_client import fetch, polite_sleep
from ..logging_utils import log

_TAG_RE = re.compile(r"<[^>]*>")


def _cutoff_date() -> datetime:
    return datetime.now(UTC) - timedelta(days=config.DAYS_LOOKBACK)


def _parse_published(entry) -> datetime | None:
    struct = entry.get("published_parsed") or entry.get("updated_parsed")
    if not struct:
        return None
    try:
        return datetime(*struct[:6], tzinfo=UTC)
    except (TypeError, ValueError):
        return None


def _clean_html(text: str) -> str:
    return _TAG_RE.sub("", text or "").strip()


def parse_feed(xml_text: str, feed_name: str, genre: str) -> list[dict]:
    """Parse an RSS 2.0 or Atom feed into normalized items."""
    parsed = feedparser.parse(xml_text)
    items: list[dict] = []
    for entry in parsed.entries:
        title = entry.get("title", "").strip() or "Untitled"
        link = entry.get("link", "").strip()
        if not link:
            continue

        description = entry.get("summary", "") or entry.get("description", "")
        content_list = entry.get("content")
        if content_list:
            description = content_list[0].get("value", description)

        published = _parse_published(entry)

        items.append(
            {
                "title": title,
                "url": link,
                "source": f"RSS - {feed_name}",
                "genre": genre,
                "date": published.isoformat() if published else "",
                "content": _clean_html(description)[:5000],
                "_published_dt": published,
            }
        )
    return items[: config.MAX_ITEMS_PER_SOURCE]


def collect_rss() -> list[dict]:
    """Fetch all differential RSS feeds, filtered by lookback window."""
    cutoff = _cutoff_date()
    all_items: list[dict] = []

    for feed in config.RSS_FEEDS:
        log(f"  RSS: {feed['name']}...")
        xml_text = fetch(feed["url"], timeout=20)
        if not xml_text:
            log(f"    WARN: no response for {feed['name']}")
            polite_sleep(0.3)
            continue

        items = parse_feed(xml_text, feed["name"], feed["genre"])
        fresh = [i for i in items if i["_published_dt"] is None or i["_published_dt"] >= cutoff]
        for i in fresh:
            i.pop("_published_dt", None)
        all_items.extend(fresh)
        log(f"    -> {len(fresh)} articles within lookback window")
        polite_sleep(0.3)

    return all_items
