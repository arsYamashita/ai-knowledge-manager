import responses
from freezegun import freeze_time

from m5_knowledge_pipeline import config, pipeline


def test_run_returns_nonzero_when_all_sources_collect_zero_items(isolated_env, monkeypatch):
    monkeypatch.setattr(config, "YOUTUBE_CHANNELS", [{"name": "Dead", "channel_id": "UCdead0000000000000000"}])
    monkeypatch.setattr(config, "RSS_FEEDS", [{"name": "Dead Feed", "url": "https://example.test/dead.xml", "genre": "tools"}])

    with responses.RequestsMock() as rsps:
        rsps.add(responses.GET, "https://www.youtube.com/feeds/videos.xml?channel_id=UCdead0000000000000000", status=404)
        for _ in range(3):
            rsps.add(responses.GET, "https://example.test/dead.xml", status=500)
        exit_code = pipeline.run()

    assert exit_code == 1


def test_main_defaults_use_claude_cli_to_false(monkeypatch):
    captured = {}

    def fake_run(use_claude_cli=False):
        captured["use_claude_cli"] = use_claude_cli
        return 0

    monkeypatch.setattr(pipeline, "run", fake_run)
    exit_code = pipeline.main([])

    assert exit_code == 0
    assert captured["use_claude_cli"] is False


def test_main_use_claude_cli_flag_is_opt_in(monkeypatch):
    captured = {}

    def fake_run(use_claude_cli=False):
        captured["use_claude_cli"] = use_claude_cli
        return 0

    monkeypatch.setattr(pipeline, "run", fake_run)
    pipeline.main(["--use-claude-cli"])

    assert captured["use_claude_cli"] is True


@freeze_time("2026-07-13 12:00:00")
def test_run_writes_empty_note_and_succeeds_when_everything_already_seen(isolated_env, monkeypatch):
    """All collected items are already in the seen-URL state -> 0 new, exit 0 (not a failure)."""
    from m5_knowledge_pipeline import dedup

    xml = (
        "<feed xmlns:yt='http://www.youtube.com/xml/schemas/2015' xmlns='http://www.w3.org/2005/Atom'>"
        "<entry><title>T</title><link href='https://www.youtube.com/watch?v=dup1'/>"
        "<published>2026-07-13T00:00:00Z</published></entry></feed>"
    )
    monkeypatch.setattr(config, "YOUTUBE_CHANNELS", [{"name": "C", "channel_id": "UCxxxx"}])
    monkeypatch.setattr(config, "RSS_FEEDS", [])
    dedup.save_seen_urls({"https://www.youtube.com/watch?v=dup1"})

    with responses.RequestsMock() as rsps:
        rsps.add(responses.GET, "https://www.youtube.com/feeds/videos.xml?channel_id=UCxxxx", body=xml, status=200)
        exit_code = pipeline.run()

    assert exit_code == 0
