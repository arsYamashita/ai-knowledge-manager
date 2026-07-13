import responses
from freezegun import freeze_time

from m5_knowledge_pipeline import config
from m5_knowledge_pipeline.collectors import rss
from tests.conftest import read_fixture


def test_parse_feed_rss2_strips_html_and_extracts_fields():
    xml = read_fixture("rss_the_batch.xml")
    items = rss.parse_feed(xml, "The Batch (Andrew Ng)", "tools")

    assert len(items) == 2
    first = items[0]
    assert first["title"] == "How to fine-tune small models for agent workflows"
    assert first["url"] == "https://www.deeplearning.ai/the-batch/fine-tune-small-models/"
    assert first["source"] == "RSS - The Batch (Andrew Ng)"
    assert "<p>" not in first["content"]
    assert "LoRA" in first["content"]


def test_parse_feed_atom_extracts_fields():
    xml = read_fixture("rss_simon_willison.xml")
    items = rss.parse_feed(xml, "Simon Willison", "tools")

    assert len(items) == 1
    assert items[0]["title"] == "Setting up a local Ollama + gemma summarization pipeline"
    assert items[0]["url"] == "https://simonwillison.net/2026/Jul/12/ollama-gemma-pipeline/"
    assert "Ollama" in items[0]["content"]


@freeze_time("2026-07-12 23:00:00")
def test_collect_rss_filters_by_lookback_and_covers_both_feeds(monkeypatch):
    monkeypatch.setattr(
        config,
        "RSS_FEEDS",
        [
            {"name": "The Batch (Andrew Ng)", "url": "https://example.test/the-batch.xml", "genre": "tools"},
            {"name": "Simon Willison", "url": "https://example.test/simon.xml", "genre": "tools"},
        ],
    )
    with responses.RequestsMock() as rsps:
        rsps.add(responses.GET, "https://example.test/the-batch.xml", body=read_fixture("rss_the_batch.xml"), status=200)
        rsps.add(responses.GET, "https://example.test/simon.xml", body=read_fixture("rss_simon_willison.xml"), status=200)
        items = rss.collect_rss()

    sources = {i["source"] for i in items}
    assert "RSS - The Batch (Andrew Ng)" in sources
    assert "RSS - Simon Willison" in sources
    assert len(items) == 3  # 2 from the batch + 1 from simon willison, all within 1-day window


def test_collect_rss_survives_a_dead_feed(monkeypatch):
    monkeypatch.setattr(
        config,
        "RSS_FEEDS",
        [
            {"name": "Dead Feed", "url": "https://example.test/dead.xml", "genre": "tools"},
            {"name": "Simon Willison", "url": "https://example.test/simon.xml", "genre": "tools"},
        ],
    )
    with responses.RequestsMock() as rsps:
        rsps.add(responses.GET, "https://example.test/dead.xml", status=500)
        rsps.add(responses.GET, "https://example.test/dead.xml", status=500)
        rsps.add(responses.GET, "https://example.test/dead.xml", status=500)
        rsps.add(responses.GET, "https://example.test/simon.xml", body=read_fixture("rss_simon_willison.xml"), status=200)
        items = rss.collect_rss()

    assert any(i["source"] == "RSS - Simon Willison" for i in items)
