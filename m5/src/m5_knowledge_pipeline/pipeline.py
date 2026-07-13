"""Pipeline orchestration: collect -> dedup -> summarize -> write report.

Design constraints (see README.md for full rationale):
  * No Anthropic API key anywhere by default.
  * --use-claude-cli is an explicit, off-by-default escape hatch that
    strips ANTHROPIC_API_KEY from its own subprocess before running
    `claude -p`, so it can never silently bill the API key.
  * Zero collected items (or all sources failing) is a hard failure:
    exit non-zero + logged reason, never a silent empty success.
"""

from __future__ import annotations

import argparse
import sys

from . import config, dedup, report
from .collectors.rss import collect_rss
from .collectors.youtube import collect_youtube
from .logging_utils import log
from .summarizer import summarize_item


def run(use_claude_cli: bool = False) -> int:
    log("=" * 60)
    log("  M5 AI Knowledge Pipeline (差分移植: YouTube RSS + The Batch / Simon Willison)")
    log(f"  Summarization engine: {'claude-cli (opt-in)' if use_claude_cli else 'ollama:' + config.OLLAMA_MODEL}")
    log("=" * 60)

    all_items: list[dict] = []

    log("[Phase 1] YouTube channels (public RSS feed, no API key)...")
    try:
        yt_items = collect_youtube()
        all_items.extend(yt_items)
        log(f"  -> {len(yt_items)} items")
    except Exception as e:  # noqa: BLE001
        log(f"  ERROR: YouTube phase failed entirely: {e}")

    log("[Phase 2] RSS (The Batch, Simon Willison)...")
    try:
        rss_items = collect_rss()
        all_items.extend(rss_items)
        log(f"  -> {len(rss_items)} items")
    except Exception as e:  # noqa: BLE001
        log(f"  ERROR: RSS phase failed entirely: {e}")

    log(f"[Collect] Total collected (pre-dedup): {len(all_items)}")

    if not all_items:
        log("FATAL: 0 items collected across all sources. Treating as pipeline failure.")
        return 1

    # ---- Dedup: local state + own past outputs + M2's today output ----
    seen = dedup.load_seen_urls()
    seen |= dedup.scan_existing_outputs()
    seen |= dedup.scan_m2_daily_urls()

    unique_items, seen_after_batch_dedup = dedup.dedupe_items(all_items, seen)
    log(f"[Dedup] {len(all_items)} -> {len(unique_items)} unique (new) items")

    if not unique_items:
        log("No new (non-duplicate) items today. Writing empty-delta note and exiting successfully.")
        report.write_report(summarized=[], fallbacks=[], skipped_count=0, engine="none")
        dedup.save_seen_urls(seen_after_batch_dedup)
        return 0

    summarized: list[dict] = []
    fallbacks: list[dict] = []
    skipped_count = 0
    newly_seen = set(seen)

    for item in unique_items:
        result = summarize_item(item, use_claude_cli=use_claude_cli)
        key = dedup.normalize_url(item.get("url", ""))
        if result.status == "summarized":
            summarized.append({"item": item, "result": result})
            newly_seen.add(key)
        elif result.status == "skip":
            skipped_count += 1
            newly_seen.add(key)
        else:  # fallback -- do NOT mark as seen, allow retry next run
            fallbacks.append({"item": item, "reason": result.fallback_reason or "unknown"})
            log(f"  FALLBACK LOGGED: {item.get('title', '')[:60]} ({result.fallback_reason})")

    log(
        f"[Summarize] {len(summarized)} summarized, {skipped_count} skipped, "
        f"{len(fallbacks)} fallback (raw-saved, not marked seen)"
    )

    engine = "claude-cli" if use_claude_cli else f"ollama:{config.OLLAMA_MODEL}"
    path = report.write_report(
        summarized=summarized,
        fallbacks=fallbacks,
        skipped_count=skipped_count,
        engine=engine,
    )
    log(f"[Report] Written: {path}")

    dedup.save_seen_urls(newly_seen)

    if fallbacks:
        log(f"  NOTE: {len(fallbacks)} item(s) degraded to raw-save fallback -- see report for detail.")

    log("=" * 60)
    log(f"  Done. {len(summarized)} summarized / {skipped_count} skipped / {len(fallbacks)} fallback")
    log("=" * 60)
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="M5 AI Knowledge Pipeline (GAS -> local migration, no API keys)")
    parser.add_argument(
        "--use-claude-cli",
        action="store_true",
        default=False,
        help=(
            "Use `claude -p` instead of local Ollama gemma for summarization. "
            "OFF by default. When set, ANTHROPIC_API_KEY is explicitly stripped "
            "from the subprocess environment before invoking the CLI."
        ),
    )
    args = parser.parse_args(argv)
    return run(use_claude_cli=args.use_claude_cli)


if __name__ == "__main__":
    sys.exit(main())
