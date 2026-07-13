"""Configuration and source definitions.

Ported from the original GAS pipeline (01_config.gs), scoped to the
sources that M2's collect_ai_news.py (vault: scripts/collect_ai_news.py)
does NOT already cover. See README.md "M2との重複チェック" for the full
duplication table and rationale.

No Anthropic API key is used anywhere in this package. Summarization is
done by a local Ollama model; the `claude -p` fallback path exists but is
opt-in only (--use-claude-cli) and explicitly strips ANTHROPIC_API_KEY
from its own subprocess environment before running.
"""

from __future__ import annotations

import os
from pathlib import Path

# ---------------------------------------------------------------------------
# Environment / paths
# ---------------------------------------------------------------------------

VAULT_PATH = Path(os.environ.get("VAULT_PATH", os.path.expanduser("~/Documents/my-vault")))
OUTPUT_DIR = VAULT_PATH / "60_AI_News" / "knowledge_pipeline"
M2_DAILY_DIR = VAULT_PATH / "10_Intelligence" / "daily"

LOG_FILE = Path(
    os.environ.get(
        "PIPELINE_LOG_FILE",
        os.path.expanduser("~/Library/Logs/ai-knowledge-pipeline.log"),
    )
)

STATE_DIR = Path(os.environ.get("PIPELINE_STATE_DIR", os.path.expanduser("~/.ai-knowledge-pipeline-m5")))
SEEN_URLS_FILE = STATE_DIR / "seen_urls.json"

OLLAMA_HOST = os.environ.get("OLLAMA_HOST", "http://localhost:11434")
OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "gemma4:e4b")

MAX_ITEMS_PER_SOURCE = 10
DAYS_LOOKBACK = 1

# ---------------------------------------------------------------------------
# YouTube channels — collected via the *public* RSS feed
# (https://www.youtube.com/feeds/videos.xml?channel_id=...), no API key.
#
# NOTE: collect_ai_news.py also lists these channels, but its collection
# path requires YOUTUBE_API_KEY, which is unset on M2 today ("YouTube:
# SKIPPED (no YOUTUBE_API_KEY)" in its logs) -- i.e. these channels are
# effectively NOT collected in production right now. That is the gap
# this module closes, with zero API keys.
# ---------------------------------------------------------------------------

YOUTUBE_CHANNELS = [
    {"name": "AI Explained", "channel_id": "UCNJ1Ymd5yFuUPtn21xtRbbw"},
    {"name": "Matt Wolfe", "channel_id": "UCJMQiMZ1VzSd4m0GbIo82Xw"},
    {"name": "All About AI", "channel_id": "UCUyeluBRhGPCW4rPe_UvBZQ"},
    {"name": "David Ondrej", "channel_id": "UCwpEHxPm0pCl2paFkVnACYg"},
    {"name": "マナブ", "channel_id": "UCb9h8EpBlGHv9Z896fu4yeQ"},
]

YOUTUBE_FEED_URL_TEMPLATE = "https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}"

# ---------------------------------------------------------------------------
# RSS feeds NOT already present in collect_ai_news.py's RSS_FEEDS.
#
# collect_ai_news.py already covers: Anthropic Blog (HTML scrape),
# OpenAI Blog, Google AI Blog, Hugging Face Blog, HN (AI Tools 50+).
# It explicitly does NOT cover "The Batch" (comment: "RSS unavailable,
# monitor via HN RSS instead") or Simon Willison (absent entirely).
# ---------------------------------------------------------------------------

RSS_FEEDS = [
    {
        "name": "The Batch (Andrew Ng)",
        "url": "https://raw.githubusercontent.com/Olshansk/rss-feeds/main/feeds/feed_the_batch.xml",
        "genre": "tools",
    },
    {
        "name": "Simon Willison",
        "url": "https://simonwillison.net/atom/everything/",
        "genre": "tools",
    },
]

# ---------------------------------------------------------------------------
# Genre labels (matches GAS GENRES / M2 folder naming convention)
# ---------------------------------------------------------------------------

GENRES = {
    "tools": "AI-Tools-General",
    "dev": "AI-x-AppDev",
    "marketing": "AI-x-Marketing",
    "creative": "AI-x-Creative",
}

# ---------------------------------------------------------------------------
# Summarization prompt — ported from 06_summarizer.gs SUMMARIZE_PROMPT,
# adapted for a local instruction-tuned model (gemma) instead of Claude.
# ---------------------------------------------------------------------------

SUMMARIZE_PROMPT = """あなたはAIツール活用の専門キュレーターです。
以下のコンテンツを分析し、「今すぐ実践で使える情報」だけを抽出してください。

## 判定基準
- 採用: 具体的なツールの使い方、ワークフロー、プロンプト例、設定手順、組み合わせ事例
- 除外: 将来の予測、ニュース速報のみ、抽象的な議論、宣伝・PR記事

## 出力フォーマット（Markdown）
該当する実践情報がある場合のみ出力。なければ "SKIP" とだけ返してください。
前置き・言い訳・謝罪などは一切書かず、下記フォーマットのみを出力してください。

```markdown
## [ツール名] × [用途] - [タイトル]
- 日付: {date}
- ソース: {source}
- URL: {url}
- ジャンル: {genre}

### 何ができるか
（3-5行の実践的サマリ。「〇〇を使って△△ができる」の形式で）

### 具体的な手順・設定
（ステップ、コマンド、プロンプト例など。再現可能な粒度で）

### 組み合わせ可能なツール
（このツール/手法と組み合わせると効果的なもの）
```

## コンテンツ:
{content}
"""

# ---------------------------------------------------------------------------
# Genre auto-classification (ported from classifyGenre in 07_storage_utils.gs)
# ---------------------------------------------------------------------------

import re  # noqa: E402

_DEV_RE = re.compile(
    r"flutter|swift|kotlin|android|ios|react native|mobile app|github copilot|"
    r"cursor|code|coding|programming|api|sdk|developer",
    re.IGNORECASE,
)
_MARKETING_RE = re.compile(
    r"marketing|automation|line|chatbot|crm|email|campaign|funnel|conversion|"
    r"seo|content marketing|affiliate|sales",
    re.IGNORECASE,
)
_CREATIVE_RE = re.compile(
    r"suno|music|audio|video|image|art|design|creative|midjourney|dall-e|"
    r"stable diffusion|comfyui|runway|pika|kling",
    re.IGNORECASE,
)


def classify_genre(text: str) -> str:
    if _DEV_RE.search(text):
        return "dev"
    if _MARKETING_RE.search(text):
        return "marketing"
    if _CREATIVE_RE.search(text):
        return "creative"
    return "tools"
