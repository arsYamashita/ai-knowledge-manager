from m5_knowledge_pipeline.config import classify_genre


def test_classify_genre_dev():
    assert classify_genre("How to use GitHub Copilot with Flutter") == "dev"


def test_classify_genre_marketing():
    assert classify_genre("LINE chatbot marketing automation funnel") == "marketing"


def test_classify_genre_creative():
    assert classify_genre("Suno AI music generation workflow") == "creative"


def test_classify_genre_defaults_to_tools():
    assert classify_genre("A general update about AI models") == "tools"
