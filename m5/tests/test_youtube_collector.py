import responses
from freezegun import freeze_time

from m5_knowledge_pipeline import config
from m5_knowledge_pipeline.collectors import youtube
from tests.conftest import read_fixture


def test_parse_channel_feed_extracts_title_url_description():
    xml = read_fixture("youtube_channel_feed.xml")
    items = youtube.parse_channel_feed(xml, "AI Explained")

    assert len(items) == 2
    first = items[0]
    assert first["title"] == "How to use Claude Code: full workflow tutorial"
    assert first["url"] == "https://www.youtube.com/watch?v=abc12345678"
    assert first["source"] == "YouTube - AI Explained"
    assert "MCP" in first["content"] or "Cursor" in first["content"]
    assert first["video_id"] == "abc12345678"


def test_parse_channel_feed_classifies_genre_dev_for_coding_content():
    xml = read_fixture("youtube_channel_feed.xml")
    items = youtube.parse_channel_feed(xml, "AI Explained")
    # "Claude Code", "workflow", "coding" -> dev genre via classify_genre
    assert items[0]["genre"] in {"dev", "tools"}


@freeze_time("2026-07-12 23:00:00")
def test_collect_youtube_filters_by_lookback_window(monkeypatch):
    monkeypatch.setattr(config, "YOUTUBE_CHANNELS", [{"name": "AI Explained", "channel_id": "UCNJ1Ymd5yFuUPtn21xtRbbw"}])
    monkeypatch.setattr(config, "DAYS_LOOKBACK", 1)
    xml = read_fixture("youtube_channel_feed.xml")

    with responses.RequestsMock() as rsps:
        rsps.add(
            responses.GET,
            "https://www.youtube.com/feeds/videos.xml?channel_id=UCNJ1Ymd5yFuUPtn21xtRbbw",
            body=xml,
            status=200,
        )
        items = youtube.collect_youtube()

    # Only the 2026-07-12 video is within the 1-day lookback of frozen "now"
    # (2026-07-13); the 2026-05-01 video must be filtered out.
    assert len(items) == 1
    assert items[0]["url"] == "https://www.youtube.com/watch?v=abc12345678"
    assert "_published_dt" not in items[0]


def test_collect_youtube_survives_a_dead_channel(monkeypatch):
    monkeypatch.setattr(
        config,
        "YOUTUBE_CHANNELS",
        [
            {"name": "Dead Channel", "channel_id": "UCdead00000000000000000"},
            {"name": "AI Explained", "channel_id": "UCNJ1Ymd5yFuUPtn21xtRbbw"},
        ],
    )
    xml = read_fixture("youtube_channel_feed.xml")

    with responses.RequestsMock() as rsps:
        rsps.add(
            responses.GET,
            "https://www.youtube.com/feeds/videos.xml?channel_id=UCdead00000000000000000",
            status=404,
        )
        rsps.add(
            responses.GET,
            "https://www.youtube.com/feeds/videos.xml?channel_id=UCNJ1Ymd5yFuUPtn21xtRbbw",
            body=xml,
            status=200,
        )
        items = youtube.collect_youtube()

    # Dead channel fails soft; the healthy channel's items still come through.
    assert any(i["url"] == "https://www.youtube.com/watch?v=abc12345678" for i in items)
