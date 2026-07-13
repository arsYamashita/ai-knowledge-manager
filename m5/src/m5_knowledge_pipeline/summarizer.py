"""Local-LLM (Ollama gemma) summarization, ported from 06_summarizer.gs.

No Anthropic API key is used by default. `--use-claude-cli` exists as an
explicit opt-in escape hatch (per instruction), and when used it strips
ANTHROPIC_API_KEY from the subprocess environment so that `claude -p`
cannot silently fall back to metered API billing -- it will use the CLI's
own (subscription) auth or fail visibly.

Silent degradation is not allowed: if the local model is unreachable or
returns nothing usable, callers get an explicit "fallback" status and the
caller is responsible for logging + saving the raw item.
"""

from __future__ import annotations

import os
import subprocess
from dataclasses import dataclass

import requests

from . import config
from .logging_utils import log

OLLAMA_TIMEOUT_SECONDS = 90
CLAUDE_CLI_TIMEOUT_SECONDS = 120


@dataclass
class SummaryResult:
    status: str  # "summarized" | "skip" | "fallback"
    markdown: str | None = None
    fallback_reason: str | None = None
    engine: str = "gemma"


def build_prompt(item: dict) -> str:
    content_block = (
        f"タイトル: {item.get('title', '')}\n"
        f"URL: {item.get('url', '')}\n"
        f"ソース: {item.get('source', '')}\n"
        f"日付: {item.get('date', '')}\n\n"
        f"--- コンテンツ ---\n"
        f"{item.get('content') or item.get('title', '')}"
    )
    genre_label = config.GENRES.get(item.get("genre", "tools"), item.get("genre", "tools"))
    return (
        config.SUMMARIZE_PROMPT.replace("{date}", item.get("date", "unknown") or "unknown")
        .replace("{source}", item.get("source", "unknown"))
        .replace("{url}", item.get("url", ""))
        .replace("{genre}", genre_label)
        .replace("{content}", content_block)
    )


def _call_ollama(prompt: str) -> str:
    """Call the local Ollama /api/generate endpoint. Raises on failure."""
    resp = requests.post(
        f"{config.OLLAMA_HOST}/api/generate",
        json={
            "model": config.OLLAMA_MODEL,
            "prompt": prompt,
            "stream": False,
            "options": {"temperature": 0.3},
        },
        timeout=OLLAMA_TIMEOUT_SECONDS,
    )
    resp.raise_for_status()
    data = resp.json()
    text = data.get("response", "")
    if not isinstance(text, str):
        raise ValueError("Ollama response missing 'response' text field")
    return text.strip()


def _call_claude_cli(prompt: str) -> str:
    """Call `claude -p <prompt>` with ANTHROPIC_API_KEY explicitly removed.

    This is only reachable when the caller passes use_claude_cli=True,
    which itself defaults to False everywhere in this package. Removing
    the API key here is a deliberate belt-and-suspenders guard against the
    "silent switch to metered billing" failure mode.
    """
    env = os.environ.copy()
    env.pop("ANTHROPIC_API_KEY", None)
    result = subprocess.run(
        ["claude", "-p", prompt],
        capture_output=True,
        text=True,
        timeout=CLAUDE_CLI_TIMEOUT_SECONDS,
        env=env,
    )
    if result.returncode != 0:
        raise RuntimeError(f"claude -p exited {result.returncode}: {result.stderr[:300]}")
    return result.stdout.strip()


def _is_skip(text: str) -> bool:
    stripped = text.strip()
    return stripped == "SKIP" or stripped.startswith("SKIP")


def summarize_item(item: dict, use_claude_cli: bool = False) -> SummaryResult:
    """Summarize one collected item, with mandatory non-silent fallback."""
    prompt = build_prompt(item)
    engine = "claude-cli" if use_claude_cli else "gemma"

    try:
        text = _call_claude_cli(prompt) if use_claude_cli else _call_ollama(prompt)
    except Exception as e:  # noqa: BLE001 - any failure -> explicit fallback, never silent
        reason = f"{engine} unavailable/errored: {e}"
        log(f"  WARN: summarization fallback for '{item.get('title', '')[:60]}': {reason}")
        return SummaryResult(status="fallback", fallback_reason=reason, engine=engine)

    if not text:
        reason = f"{engine} returned empty response"
        log(f"  WARN: summarization fallback for '{item.get('title', '')[:60]}': {reason}")
        return SummaryResult(status="fallback", fallback_reason=reason, engine=engine)

    if _is_skip(text):
        return SummaryResult(status="skip", engine=engine)

    return SummaryResult(status="summarized", markdown=text, engine=engine)
