"""YouTube channel collection via the public per-channel Atom RSS feed.

No YouTube Data API key is used. This is the differential value-add vs
M2's collect_ai_news.py, whose YouTube path is gated behind
YOUTUBE_API_KEY (unset in production => silently skipped).
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import feedparser

from .. import config
from ..http_client import fetch, polite_sleep
from ..logging_utils import log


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


def parse_channel_feed(xml_text: str, channel_name: str) -> list[dict]:
    """Parse a YouTube channel Atom feed into normalized items."""
    parsed = feedparser.parse(xml_text)
    items: list[dict] = []
    for entry in parsed.entries:
        title = entry.get("title", "").strip()
        link = entry.get("link", "").strip()
        video_id = entry.get("yt_videoid", "") or ""
        description = ""
        media_group = entry.get("media_group") or entry.get("media_content")
        if "media_description" in entry:
            description = entry.get("media_description", "")
        elif isinstance(media_group, dict):
            description = media_group.get("media_description", "")
        if not description:
            description = entry.get("summary", "")

        if not title or not link:
            continue

        published = _parse_published(entry)

        items.append(
            {
                "title": title,
                "url": link,
                "source": f"YouTube - {channel_name}",
                "genre": config.classify_genre(f"{title} {description}"),
                "date": published.isoformat() if published else "",
                "content": description[:5000],
                "video_id": video_id,
                "_published_dt": published,
            }
        )
    return items[: config.MAX_ITEMS_PER_SOURCE]


def collect_youtube() -> list[dict]:
    """Fetch latest videos for all configured channels, filtered by lookback."""
    cutoff = _cutoff_date()
    all_items: list[dict] = []

    for channel in config.YOUTUBE_CHANNELS:
        url = config.YOUTUBE_FEED_URL_TEMPLATE.format(channel_id=channel["channel_id"])
        log(f"  YouTube: {channel['name']} ({channel['channel_id']})...")
        xml_text = fetch(url)
        if not xml_text:
            log(f"    WARN: no response for {channel['name']}")
            polite_sleep(0.5)
            continue

        items = parse_channel_feed(xml_text, channel["name"])
        fresh = [i for i in items if i["_published_dt"] is None or i["_published_dt"] >= cutoff]
        for i in fresh:
            i.pop("_published_dt", None)
        all_items.extend(fresh)
        log(f"    -> {len(fresh)} videos within lookback window")
        polite_sleep(0.5)

    return all_items
