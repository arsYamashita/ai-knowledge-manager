"""Shared HTTP fetch helper: explicit User-Agent, retries, rate-limit courtesy.

All collectors go through unauthenticated public endpoints only (RSS,
Reddit .json, HN Algolia/Firebase, YouTube public feeds). No API keys are
ever read or sent here.
"""

from __future__ import annotations

import time

import requests

from .logging_utils import log

USER_AGENT = "M5-AI-Knowledge-Pipeline/1.0 (+https://github.com/arsYamashita/ai-knowledge-manager)"

DEFAULT_TIMEOUT = 15
MAX_RETRIES = 3
RETRY_BACKOFF_SECONDS = 2


def fetch(url: str, *, timeout: int = DEFAULT_TIMEOUT, retries: int = MAX_RETRIES) -> str | None:
    """GET `url` and return response text, or None on failure.

    Retries with linear backoff on network errors and 5xx/429. Never
    raises -- collectors are expected to keep going even if one source is
    down (fail-soft per source, not fail-hard for the whole run).
    """
    last_error: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            resp = requests.get(
                url,
                timeout=timeout,
                headers={"User-Agent": USER_AGENT},
            )
        except requests.RequestException as e:
            last_error = e
            log(f"  WARN: fetch failed ({attempt}/{retries}) {url}: {e}")
            time.sleep(RETRY_BACKOFF_SECONDS * attempt)
            continue

        if resp.status_code == 200:
            return resp.text
        if resp.status_code == 429:
            log(f"  WARN: rate limited ({attempt}/{retries}) {url}, backing off")
            time.sleep(RETRY_BACKOFF_SECONDS * attempt * 2)
            continue
        if 500 <= resp.status_code < 600:
            log(f"  WARN: server error {resp.status_code} ({attempt}/{retries}) {url}")
            time.sleep(RETRY_BACKOFF_SECONDS * attempt)
            continue

        log(f"  WARN: HTTP {resp.status_code} for {url}, not retrying")
        return None

    log(f"  ERROR: giving up on {url} after {retries} attempts: {last_error}")
    return None


def polite_sleep(seconds: float = 0.5) -> None:
    time.sleep(seconds)
