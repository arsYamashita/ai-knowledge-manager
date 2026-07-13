import pytest
import yaml

from m5_knowledge_pipeline import report
from m5_knowledge_pipeline.summarizer import SummaryResult


def _summarized_entry(title="Tool X", url="https://example.com/x"):
    md = f"## {title} × 開発 - タイトル\n- URL: {url}\n\n### 何ができるか\n何かができる。\n"
    return {"item": {"title": title, "url": url}, "result": SummaryResult(status="summarized", markdown=md)}


def test_write_report_creates_file_with_frontmatter(isolated_env):
    path = report.write_report(summarized=[_summarized_entry()], fallbacks=[], skipped_count=1, engine="ollama:gemma4:e4b")

    assert path.exists()
    text = path.read_text(encoding="utf-8")
    assert text.startswith("---\n")
    fm_text = text.split("---\n")[1]
    fm = yaml.safe_load(fm_text)
    assert fm["type"] == "ai_knowledge_pipeline_m5"
    assert fm["summarized_count"] == 1
    assert fm["skipped_count"] == 1
    assert fm["auto_generated"] is True
    assert "Tool X" in text


def test_write_report_renders_fallback_block_with_reason(isolated_env):
    fb = {
        "item": {
            "title": "Broken Item",
            "url": "https://example.com/broken",
            "source": "test",
            "date": "2026-07-13",
            "genre": "tools",
            "content": "raw content",
        },
        "reason": "gemma unavailable/errored: timeout",
    }
    path = report.write_report(summarized=[], fallbacks=[fb], skipped_count=0, engine="ollama:gemma4:e4b")

    text = path.read_text(encoding="utf-8")
    assert "フォールバック" in text
    assert "gemma unavailable" in text
    assert "https://example.com/broken" in text


def test_write_report_appends_and_merges_counts_on_rerun_same_day(isolated_env):
    report.write_report(
        summarized=[_summarized_entry(url="https://example.com/first")],
        fallbacks=[],
        skipped_count=0,
        engine="ollama:gemma4:e4b",
    )
    path = report.write_report(
        summarized=[_summarized_entry(title="Tool Y", url="https://example.com/second")],
        fallbacks=[],
        skipped_count=2,
        engine="ollama:gemma4:e4b",
    )

    text = path.read_text(encoding="utf-8")
    fm = yaml.safe_load(text.split("---\n")[1])
    assert fm["summarized_count"] == 2
    assert fm["skipped_count"] == 2
    assert "Tool X" in text
    assert "Tool Y" in text


def test_assert_no_secrets_rejects_api_key_like_content():
    with pytest.raises(ValueError):
        report.assert_no_secrets("some text sk-ant-abcdefghijklmnop leaked here")


def test_assert_no_secrets_allows_clean_content():
    report.assert_no_secrets("normal markdown content with a URL https://example.com")


def test_write_report_never_contains_secret_even_if_item_content_had_one(isolated_env):
    entry = _summarized_entry()
    entry["result"].markdown += "\nANTHROPIC_API_KEY=sk-ant-leakedvalue1234567890"
    with pytest.raises(ValueError):
        report.write_report(summarized=[entry], fallbacks=[], skipped_count=0, engine="ollama:gemma4:e4b")
