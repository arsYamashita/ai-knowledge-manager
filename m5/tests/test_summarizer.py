import os
import subprocess

import requests
import responses

from m5_knowledge_pipeline import config
from m5_knowledge_pipeline.summarizer import build_prompt, summarize_item

SAMPLE_ITEM = {
    "title": "Claude Code tips",
    "url": "https://example.com",
    "source": "test",
    "genre": "tools",
    "date": "2026-07-13",
    "content": "Claude Code lets you run commands directly from the terminal. Combine with Cursor.",
}


def test_build_prompt_fills_placeholders():
    prompt = build_prompt(SAMPLE_ITEM)
    assert "Claude Code tips" in prompt
    assert "https://example.com" in prompt
    assert "AI-Tools-General" in prompt
    assert "{content}" not in prompt
    assert "{url}" not in prompt


def test_summarize_item_success_via_ollama():
    fake_markdown = (
        "## Claude Code × 開発 - タイトル\n- 日付: 2026-07-13\n\n### 何ができるか\nターミナルからコマンドを実行できる。\n"
    )
    with responses.RequestsMock() as rsps:
        rsps.add(
            responses.POST,
            f"{config.OLLAMA_HOST}/api/generate",
            json={"response": fake_markdown},
            status=200,
        )
        result = summarize_item(SAMPLE_ITEM)

    assert result.status == "summarized"
    assert result.engine == "gemma"
    assert "Claude Code" in result.markdown


def test_summarize_item_skip_when_model_returns_skip():
    with responses.RequestsMock() as rsps:
        rsps.add(
            responses.POST,
            f"{config.OLLAMA_HOST}/api/generate",
            json={"response": "SKIP"},
            status=200,
        )
        result = summarize_item(SAMPLE_ITEM)

    assert result.status == "skip"
    assert result.markdown is None


def test_summarize_item_fallback_on_connection_error_is_not_silent():
    with responses.RequestsMock() as rsps:
        rsps.add(
            responses.POST,
            f"{config.OLLAMA_HOST}/api/generate",
            body=requests.exceptions.ConnectionError("ollama not running"),
        )
        result = summarize_item(SAMPLE_ITEM)

    assert result.status == "fallback"
    assert result.fallback_reason is not None
    assert "unavailable" in result.fallback_reason or "error" in result.fallback_reason.lower()


def test_summarize_item_fallback_on_empty_response():
    with responses.RequestsMock() as rsps:
        rsps.add(
            responses.POST,
            f"{config.OLLAMA_HOST}/api/generate",
            json={"response": ""},
            status=200,
        )
        result = summarize_item(SAMPLE_ITEM)

    assert result.status == "fallback"
    assert "empty" in result.fallback_reason.lower()


def test_summarize_item_fallback_on_http_error():
    with responses.RequestsMock() as rsps:
        rsps.add(
            responses.POST,
            f"{config.OLLAMA_HOST}/api/generate",
            status=500,
        )
        result = summarize_item(SAMPLE_ITEM)

    assert result.status == "fallback"


def test_claude_cli_path_strips_anthropic_api_key(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-should-not-be-seen-by-subprocess")
    captured = {}

    def fake_run(cmd, capture_output, text, timeout, env):
        captured["env"] = env
        return subprocess.CompletedProcess(cmd, 0, stdout="## Result\n- 日付: x\n", stderr="")

    monkeypatch.setattr(subprocess, "run", fake_run)

    result = summarize_item(SAMPLE_ITEM, use_claude_cli=True)

    assert result.engine == "claude-cli"
    assert "ANTHROPIC_API_KEY" not in captured["env"]
    # Confirm the *current process* env still has it (we only stripped the child's copy).
    assert os.environ.get("ANTHROPIC_API_KEY") == "sk-ant-should-not-be-seen-by-subprocess"


def test_claude_cli_default_is_off():
    """use_claude_cli defaults to False everywhere main() constructs it."""
    import inspect

    sig = inspect.signature(summarize_item)
    assert sig.parameters["use_claude_cli"].default is False
