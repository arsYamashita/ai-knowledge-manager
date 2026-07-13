"""Build and (idempotently) write the daily vault report.

Output path: 60_AI_News/knowledge_pipeline/YYYY-MM-DD.md

Re-runs on the same day append only genuinely new items (dedup happens
upstream) and merge frontmatter counters, rather than clobbering the file.
"""

from __future__ import annotations

import re
from datetime import date
from pathlib import Path

import yaml

from . import config

_FRONTMATTER_RE = re.compile(r"^---\n(.*?)\n---\n(.*)$", re.DOTALL)

# Defensive check: this pipeline must never emit anything that looks like a
# live secret. This is a guard, not a substitute for not having secrets.
_SECRET_LIKE_RE = re.compile(r"sk-ant-[A-Za-z0-9\-_]{10,}|ANTHROPIC_API_KEY\s*=\s*\S+", re.IGNORECASE)


def assert_no_secrets(text: str) -> None:
    m = _SECRET_LIKE_RE.search(text)
    if m:
        raise ValueError(f"Refusing to write report: secret-like content detected: {m.group()[:20]}...")


def _report_path(day: date | None = None) -> Path:
    day = day or date.today()
    return config.OUTPUT_DIR / f"{day.isoformat()}.md"


def _render_item_block(item: dict, summary_markdown: str) -> str:
    return summary_markdown.strip() + "\n"


def _render_fallback_block(item: dict, reason: str) -> str:
    lines = [
        f"## [フォールバック] {item.get('title', 'Untitled')[:100]}",
        f"- 日付: {item.get('date', 'unknown')}",
        f"- ソース: {item.get('source', 'unknown')}",
        f"- URL: {item.get('url', '')}",
        f"- ジャンル: {config.GENRES.get(item.get('genre', 'tools'), item.get('genre', 'tools'))}",
        f"- 注記: 要約エンジン不応答のため生アイテムを保存 ({reason})",
        "",
        (item.get("content") or "")[:1000],
    ]
    return "\n".join(lines) + "\n"


def build_report_body(summarized: list[dict], fallbacks: list[dict]) -> str:
    """summarized: [{item, result}], fallbacks: [{item, reason}]"""
    parts: list[str] = []
    for entry in summarized:
        parts.append(_render_item_block(entry["item"], entry["result"].markdown))
    for entry in fallbacks:
        parts.append(_render_fallback_block(entry["item"], entry["reason"]))
    return "\n---\n\n".join(parts)


def _parse_existing(path: Path) -> tuple[dict, str] | None:
    if not path.exists():
        return None
    text = path.read_text(encoding="utf-8")
    m = _FRONTMATTER_RE.match(text)
    if not m:
        return None
    try:
        fm = yaml.safe_load(m.group(1)) or {}
    except yaml.YAMLError:
        fm = {}
    body = m.group(2)
    return fm, body


def write_report(
    *,
    summarized: list[dict],
    fallbacks: list[dict],
    skipped_count: int,
    engine: str,
    day: date | None = None,
) -> Path:
    path = _report_path(day)
    day = day or date.today()

    new_body = build_report_body(summarized, fallbacks)

    existing = _parse_existing(path)
    if existing:
        prev_fm, prev_body = existing
        merged_body = prev_body.rstrip() + "\n\n---\n\n" + new_body if new_body.strip() else prev_body
        fm = {
            "type": "ai_knowledge_pipeline_m5",
            "date": day.isoformat(),
            "auto_generated": True,
            "source": "m5-migration",
            "engine": engine,
            "summarized_count": int(prev_fm.get("summarized_count", 0)) + len(summarized),
            "fallback_count": int(prev_fm.get("fallback_count", 0)) + len(fallbacks),
            "skipped_count": int(prev_fm.get("skipped_count", 0)) + skipped_count,
            "tags": ["ai-knowledge-pipeline", "m5", "practical"],
        }
        body = merged_body
    else:
        fm = {
            "type": "ai_knowledge_pipeline_m5",
            "date": day.isoformat(),
            "auto_generated": True,
            "source": "m5-migration",
            "engine": engine,
            "summarized_count": len(summarized),
            "fallback_count": len(fallbacks),
            "skipped_count": skipped_count,
            "tags": ["ai-knowledge-pipeline", "m5", "practical"],
        }
        header = (
            f"# AI Knowledge Pipeline (M5) — {day.isoformat()}\n\n"
            "> GAS版からの差分移植（YouTube RSS + The Batch / Simon Willison）。詳細は README.md 参照。\n\n"
        )
        body = header + (new_body if new_body.strip() else "_本日は該当アイテムなし。_\n")

    frontmatter_yaml = yaml.safe_dump(fm, allow_unicode=True, sort_keys=False).strip()
    full_text = f"---\n{frontmatter_yaml}\n---\n{body}"

    assert_no_secrets(full_text)

    config.OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    path.write_text(full_text, encoding="utf-8")
    return path
