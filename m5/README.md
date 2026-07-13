# m5-knowledge-pipeline

M5 ローカル版 AI Knowledge Pipeline。**Anthropic API キーは一切使用しません。**
GAS 版 (`../01_config.gs` 〜 `../07_storage_utils.gs`) からの**差分移植**です — フル移植ではありません。

## なぜ差分移植なのか

M2 軍師が vault の `scripts/collect_ai_news.py`（"AI Knowledge Pipeline v2.0"、
出力先 `10_Intelligence/daily/YYYY-MM-DD.md`）を既に毎日自動実行しており、
GAS 版のソースリスト（Anthropic/OpenAI/Google/HuggingFace RSS, HN, Reddit 6-7 subs,
YouTube channels+queries）とほぼ完全に重複していました。詳細なソース単位の突合表は
リポジトリルートの `README.md`「M2 との重複チェック」セクション参照。

このパッケージは重複を避け、M2 が**カバーしていない**部分だけを実装しています:

1. **YouTube チャンネル収集**（公開 Atom RSS フィード、APIキー不要）
   collect_ai_news.py にも同じチャンネルリストはありますが、`YOUTUBE_API_KEY` が
   本番未設定のため実際には `SKIPPED` になっています。ここでは
   `https://www.youtube.com/feeds/videos.xml?channel_id=...` を使い、キー無しで実際に収集します。
2. **RSS 2 本の穴埋め**: The Batch (Andrew Ng), Simon Willison
   （collect_ai_news.py のコメントで "unavailable" / 未収録と明記されているソース）
3. **Claude 相当の実践キュレーション要約**（ローカル Ollama gemma使用）
   collect_ai_news.py は正規表現ベースの「実践スコア」だけで、GAS版の
   `SUMMARIZE_PROMPT`（「何ができるか / 具体的な手順 / 組み合わせ可能なツール」の
   構造化 Markdown）に相当する要約は生成していません。ここが最大の付加価値です。

Reddit / HN / 既存 RSS ブログ / GitHub Trending の**再収集はしません**
（M2 側と二重に外部エンドポイントを叩く・二重にLLM要約するのを避けるため）。

## 使い方

```bash
cd m5
uv sync

# 通常実行（Ollama gemma で要約、APIキー不要）
uv run python -m m5_knowledge_pipeline.pipeline

# 環境変数
VAULT_PATH=~/Documents/my-vault \
OLLAMA_HOST=http://localhost:11434 \
OLLAMA_MODEL=gemma4:e4b \
uv run python -m m5_knowledge_pipeline.pipeline

# claude -p フォールバック（既定OFF、明示オプトインのみ）
# 有効時、ANTHROPIC_API_KEY はサブプロセス環境から明示的に除去されます。
uv run python -m m5_knowledge_pipeline.pipeline --use-claude-cli
```

## テスト

```bash
uv run pytest -q
uv run ruff check .
```

## 出力

`~/Documents/my-vault/60_AI_News/knowledge_pipeline/YYYY-MM-DD.md`

同日の再実行は既存ファイルに追記（新規アイテムのみ、frontmatter のカウンタはマージ）。
URL 正規化ベースの冪等性を持ち、以下すべてと突合してから要約する:

1. このパイプライン自身の状態ファイル (`~/.ai-knowledge-pipeline-m5/seen_urls.json`)
2. このパイプライン自身の過去の出力 (`60_AI_News/knowledge_pipeline/*.md`)
3. M2 側の当日出力 (`10_Intelligence/daily/YYYY-MM-DD.md`)

## フォールバック（silent degradation 禁止）

Ollama gemma が無応答・タイムアウト・空応答の場合、**要約をスキップして黙って捨てることはしません**。
生アイテム（タイトル・URL・ソース・本文冒頭）をそのまま `[フォールバック]` セクションとして
出力に保存し、ログ (`~/Library/Logs/ai-knowledge-pipeline.log`) にも記録します。
フォールバックしたアイテムの URL は「見た」扱いにせず、次回実行時に再度要約を試みます。

## 冪等性 / ゼロ件時の失敗

収集アイテムが全ソースで 0 件だった場合、パイプラインは非ゼロで終了しログに理由を残します
（偽の「成功」を防ぐため）。デデュープの結果 0 件になった（＝新規アイテムなし）場合は
正常系として exit 0 です。

## launchd

`com.m5-knowledge-pipeline.plist`（`~/Library/LaunchAgents/`）が毎朝 07:00 に
`scripts/run_pipeline.sh` を実行します。

## Phase 2（未実装・意図的にスコープ外）

- NotebookLM 自動アップロード: 認証まわりが別問題のため今回は対象外。
  必要になれば元リポジトリの `notebooklm_uploader.py` を参照して Phase 2 として着手する。
