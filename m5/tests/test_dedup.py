from m5_knowledge_pipeline import dedup


def test_normalize_url_strips_tracking_params_fragment_and_trailing_slash():
    assert dedup.normalize_url("https://example.com/post/?utm_source=x#frag") == "https://example.com/post"
    assert dedup.normalize_url("https://example.com/post/") == "https://example.com/post"
    assert dedup.normalize_url("") == ""


def test_normalize_url_lowercases_scheme_and_host_but_not_path():
    # Hostnames are case-insensitive; paths are not (server-dependent), so
    # only scheme+host get lowercased.
    assert dedup.normalize_url("HTTPS://Example.COM/Post") == "https://example.com/Post"


def test_normalize_url_preserves_identifying_query_params():
    """YouTube's ?v=ID is not a tracking param -- distinct videos must stay distinct."""
    a = dedup.normalize_url("https://www.youtube.com/watch?v=aaaaaaaaaaa")
    b = dedup.normalize_url("https://www.youtube.com/watch?v=bbbbbbbbbbb")
    assert a != b
    assert "v=aaaaaaaaaaa" in a
    assert "v=bbbbbbbbbbb" in b


def test_normalize_url_strips_tracking_but_keeps_real_params_together():
    url = "https://example.com/post?id=42&utm_campaign=spring&utm_source=newsletter"
    assert dedup.normalize_url(url) == "https://example.com/post?id=42"


def test_dedupe_items_drops_urls_already_seen():
    items = [
        {"url": "https://example.com/a", "title": "A"},
        {"url": "https://example.com/b", "title": "B"},
    ]
    unique, seen_after = dedup.dedupe_items(items, already_seen={"https://example.com/a"})

    assert [i["title"] for i in unique] == ["B"]
    assert "https://example.com/b" in seen_after


def test_dedupe_items_drops_in_batch_duplicates():
    items = [
        {"url": "https://example.com/a?utm_source=rss", "title": "A1"},
        {"url": "https://example.com/a?utm_source=email", "title": "A2 (dup of A1 after tracking-param strip)"},
    ]
    unique, _ = dedup.dedupe_items(items, already_seen=set())
    assert len(unique) == 1
    assert unique[0]["title"] == "A1"


def test_seen_urls_roundtrip(isolated_env):
    dedup.save_seen_urls({"https://example.com/a", "https://example.com/b"})
    loaded = dedup.load_seen_urls()
    assert loaded == {"https://example.com/a", "https://example.com/b"}


def test_load_seen_urls_missing_file_returns_empty_set(isolated_env):
    assert dedup.load_seen_urls() == set()


def test_scan_existing_outputs_recovers_urls_from_past_reports(isolated_env):
    out_dir = isolated_env["output_dir"]
    (out_dir / "2026-07-10.md").write_text(
        "---\ntype: x\n---\n\n## Some Tool\n- URL: https://example.com/already-covered\n\ncontent\n",
        encoding="utf-8",
    )
    seen = dedup.scan_existing_outputs()
    assert "https://example.com/already-covered" in seen


def test_scan_m2_daily_urls_recovers_urls_from_todays_m2_output(isolated_env):
    m2_dir = isolated_env["m2_daily_dir"]
    from datetime import date

    today_path = m2_dir / f"{date.today().isoformat()}.md"
    today_path.write_text(
        "# AI Knowledge Pipeline\n\n### 1. [Some article](https://example.com/m2-covered-this)\n",
        encoding="utf-8",
    )
    seen = dedup.scan_m2_daily_urls()
    assert "https://example.com/m2-covered-this" in seen


def test_scan_m2_daily_urls_missing_file_returns_empty_set(isolated_env):
    assert dedup.scan_m2_daily_urls() == set()
