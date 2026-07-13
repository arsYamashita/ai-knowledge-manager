"""URL-based idempotency / dedup.

Three layers, matching the task requirement ("既存全出力+M2側当日分と突合"):

1. `load_seen_urls()` — a local persisted state file of every URL this
   pipeline has ever summarized (so re-running the same day, or after a
   crash, never double-summarizes an item).
2. `scan_existing_outputs()` — a fallback/verification layer that
   re-derives (1) from this pipeline's own past markdown outputs, in case
   the state file was lost.
3. `scan_m2_daily_urls()` — URLs already surfaced today by M2's
   collect_ai_news.py output (10_Intelligence/daily/YYYY-MM-DD.md), so
   that even if a differential source coincidentally overlaps with an M2
   source on a given day, we don't duplicate the work.
"""

from __future__ import annotations

import json
import re
from datetime import date
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from . import config

_URL_RE = re.compile(r"\((https?://[^\s)]+)\)")
_URL_LINE_RE = re.compile(r"^-\s*URL:\s*(https?://\S+)", re.MULTILINE)

# NOTE: the original GAS normalizeUrl() blindly stripped the entire query
# string ("トラッキングパラメータを除去"). That's wrong for URLs where the
# query string *is* the identifier -- e.g. YouTube's
# https://www.youtube.com/watch?v=XXXX -- blind stripping collapses every
# distinct video into the same key ("https://www.youtube.com/watch") and
# silently drops all but the first one from every future run. So here we
# only strip known tracking parameters and keep everything else.
_TRACKING_PARAM_PREFIXES = ("utm_",)
_TRACKING_PARAM_NAMES = {"fbclid", "gclid", "mc_cid", "mc_eid", "ref", "ref_src", "igshid"}


def _is_tracking_param(key: str) -> bool:
    key = key.lower()
    return key in _TRACKING_PARAM_NAMES or key.startswith(_TRACKING_PARAM_PREFIXES)


def normalize_url(url: str) -> str:
    """Normalize a URL for dedup purposes.

    - lowercases scheme + host (hostnames are case-insensitive)
    - drops the fragment
    - drops only known *tracking* query params (utm_*, fbclid, ...) --
      identifying params like YouTube's `v=` are preserved
    - drops a trailing slash on the path
    """
    if not url:
        return ""
    parts = urlsplit(url.strip())
    scheme = parts.scheme.lower()
    netloc = parts.netloc.lower()
    path = parts.path.rstrip("/")
    kept_query = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if not _is_tracking_param(k)]
    kept_query.sort()
    query = urlencode(kept_query)
    return urlunsplit((scheme, netloc, path, query, ""))


def load_seen_urls() -> set[str]:
    if not config.SEEN_URLS_FILE.exists():
        return set()
    try:
        data = json.loads(config.SEEN_URLS_FILE.read_text(encoding="utf-8"))
        return set(data.get("seen_urls", []))
    except (json.JSONDecodeError, OSError):
        return set()


def save_seen_urls(urls: set[str]) -> None:
    config.STATE_DIR.mkdir(parents=True, exist_ok=True)
    config.SEEN_URLS_FILE.write_text(
        json.dumps({"seen_urls": sorted(urls)}, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )


def scan_existing_outputs(output_dir: Path | None = None) -> set[str]:
    """Recover seen URLs from this pipeline's own past markdown files."""
    output_dir = output_dir or config.OUTPUT_DIR
    seen: set[str] = set()
    if not output_dir.exists():
        return seen
    for md_file in output_dir.glob("*.md"):
        try:
            text = md_file.read_text(encoding="utf-8")
        except OSError:
            continue
        for m in _URL_LINE_RE.finditer(text):
            seen.add(normalize_url(m.group(1)))
        for m in _URL_RE.finditer(text):
            seen.add(normalize_url(m.group(1)))
    return seen


def scan_m2_daily_urls(day: date | None = None) -> set[str]:
    """Recover URLs M2's collect_ai_news.py already surfaced today."""
    day = day or date.today()
    path = config.M2_DAILY_DIR / f"{day.isoformat()}.md"
    seen: set[str] = set()
    if not path.exists():
        return seen
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return seen
    for m in _URL_RE.finditer(text):
        seen.add(normalize_url(m.group(1)))
    return seen


def dedupe_items(items: list[dict], already_seen: set[str]) -> tuple[list[dict], set[str]]:
    """Filter items whose normalized URL is already in `already_seen`.

    Returns (unique_items, updated_seen_set). Also drops in-batch dupes.
    """
    result = []
    seen = set(already_seen)
    for item in items:
        key = normalize_url(item.get("url", ""))
        if not key or key in seen:
            continue
        seen.add(key)
        result.append(item)
    return result, seen
