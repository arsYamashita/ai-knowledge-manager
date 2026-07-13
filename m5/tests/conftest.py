from pathlib import Path

import pytest

from m5_knowledge_pipeline import config, http_client

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture(autouse=True)
def no_real_sleep(monkeypatch):
    """Never actually sleep in tests (collectors call polite_sleep between sources)."""
    monkeypatch.setattr(http_client.time, "sleep", lambda *_a, **_kw: None)


@pytest.fixture
def isolated_env(tmp_path, monkeypatch):
    """Redirect all config paths into a throwaway tmp_path tree."""
    vault = tmp_path / "vault"
    vault.mkdir()
    (vault / "60_AI_News" / "knowledge_pipeline").mkdir(parents=True)
    (vault / "10_Intelligence" / "daily").mkdir(parents=True)

    monkeypatch.setattr(config, "VAULT_PATH", vault)
    monkeypatch.setattr(config, "OUTPUT_DIR", vault / "60_AI_News" / "knowledge_pipeline")
    monkeypatch.setattr(config, "M2_DAILY_DIR", vault / "10_Intelligence" / "daily")
    monkeypatch.setattr(config, "STATE_DIR", tmp_path / "state")
    monkeypatch.setattr(config, "SEEN_URLS_FILE", tmp_path / "state" / "seen_urls.json")
    monkeypatch.setattr(config, "LOG_FILE", tmp_path / "logs" / "pipeline.log")

    return {
        "vault": vault,
        "output_dir": config.OUTPUT_DIR,
        "m2_daily_dir": config.M2_DAILY_DIR,
    }


def read_fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")
