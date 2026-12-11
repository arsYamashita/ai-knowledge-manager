# AI Knowledge Pipeline

AIツールの実践的な活用情報を自動収集し、NotebookLMに蓄積するパイプライン。

## 2026-07-13: M5ローカル版への移行（GAS版はレガシー）

Claude APIキー課金の恒久ゼロ化のため、本リポジトリの収集・要約ロジックは
**`m5/` に Python で差分移植**されました（社長裁定）。使用方法・設計判断の詳細は
[`m5/README.md`](./m5/README.md) を参照してください。

### なぜ「差分」移植か — M2 との重複チェック

M5 のObsidian vault側で、M2 軍師が `scripts/collect_ai_news.py`
（"AI Knowledge Pipeline v2.0"、`10_Intelligence/daily/YYYY-MM-DD.md` に毎日出力、
Claude/Gemini APIキー不使用）を**既に本番稼働**させていることが判明しました。
GAS版のソースリストとほぼ完全に重複していたため、フル移植ではなく差分だけを
`m5/` に実装しています。

| ソース | GAS版 (01_config.gs) | M2 (collect_ai_news.py) | 判定 |
|---|---|---|---|
| Anthropic Blog | RSS (mirror) | HTMLスクレイプ | 重複 → 除外 |
| OpenAI Blog | RSS | RSS | 重複 → 除外 |
| Google AI Blog | RSS | RSS | 重複 → 除外 |
| Hugging Face Blog | RSS | RSS | 重複 → 除外 |
| The Batch (Andrew Ng) | RSS | 未収録（コメントで"unavailable"と明記） | **差分 → m5/ に移植** |
| Simon Willison | RSS | 未収録 | **差分 → m5/ に移植** |
| Hacker News (AI) | hnrss (Algolia相当) | hnrss（同一URL）+ Firebase Direct | 重複 → 除外 |
| r/ClaudeAI, r/ChatGPT, r/LocalLLaMA, r/StableDiffusion, r/FlutterDev, r/SunoAI | Reddit JSON | 同一6subs（+r/cursor） | 重複 → 除外 |
| YouTube channels (AI Explained等5ch) | Data API v3 | 同一5chリストだが `YOUTUBE_API_KEY` 未設定で **実際はSKIPPED**（無効化状態） | **差分 → m5/ に公開Atom RSSフィードで実収集** |
| YouTube 検索クエリ | Data API v3 | 同上（キー無しでSKIPPED） | 非スコープ（公開の無認証検索APIが存在しないため） |
| Claude要約（SUMMARIZE_PROMPT: 何ができるか/手順/組み合わせ） | Claude API | 正規表現ベースの「実践スコア」のみ、構造化要約なし | **差分 → m5/ でOllama gemmaにより実装（最大の付加価値）** |
| GitHub Trending | — | あり | M2のみ（GAS版に無し、対象外） |
| NotebookLM自動アップロード | notebooklm_uploader.py | — | Phase 2（今回は非スコープ、認証が別問題） |

判断基準: ソースの収集経路が実際に機能している場合は重複除外しM2に一任。
コード上はリストにあってもAPIキー未設定で実際は収集されていない
（YouTube）、またはM2側に存在しない（The Batch, Simon Willison, 要約の質）
場合のみ `m5/` で実装。Reddit/HN/主要RSSブログの再収集はしていない
（同一の外部エンドポイントへの二重アクセス・二重LLM負荷を避けるため）。

### GAS版の停止（社長作業・所要2分）

GAS版は今後レガシーとして読み取り専用に降格します。以下は社長の手動作業です
（M5からは自動実行しません）:

1. https://script.google.com/ で本プロジェクトを開く
2. 左メニュー「トリガー」→ `runDailyCollection` の日次トリガーを削除
3. 「プロジェクトの設定」→ スクリプトプロパティから `CLAUDE_API_KEY` /
   `GEMINI_API_KEY` / `YOUTUBE_API_KEY` を削除し、Anthropic Console /
   Google AI Studio / GCP Console 側でも該当キーを失効（Revoke）させる

## アーキテクチャ

```
YouTube / RSS / Reddit / HN
        ↓ (GAS: 毎朝7時自動実行)
    字幕取得 + 記事本文取得
        ↓
    Claude API で要約・フィルタ
    「今すぐ使える実践情報」のみ抽出
        ↓
    ジャンル別に Google Drive 保存
    ├── AI-Tools-General/
    ├── AI-x-AppDev/
    ├── AI-x-Marketing/
    └── AI-x-Creative/
        ↓ (Python: 手動 or cron)
    NotebookLM に各ノートブックへ投入
```

## セットアップ

### Step 1: API キーの準備

| API | 取得先 | 費用 |
|-----|--------|------|
| Claude API | https://console.anthropic.com/ | 従量課金（要約1件 ≈ $0.005） |
| YouTube Data API v3 | https://console.cloud.google.com/ | 無料枠で十分 |
| Google Drive API | 同上（OAuth2.0クライアントID） | 無料 |

**Reddit / Hacker News は API キー不要です。**

### Step 2: GAS プロジェクトの作成

1. https://script.google.com/ にアクセス
2. 「新しいプロジェクト」を作成
3. プロジェクト名を `AI-Knowledge-Pipeline` に変更
4. `gas/` フォルダ内の各ファイルを、以下の順番でGASにコピー:

| GASファイル名 | 元ファイル | 内容 |
|---------------|-----------|------|
| `01_config.gs` | gas/01_config.gs | 設定・APIキー |
| `02_main.gs` | gas/02_main.gs | メイン実行 |
| `03_youtube.gs` | gas/03_youtube.gs | YouTube収集 |
| `04_rss.gs` | gas/04_rss.gs | RSSフィード収集 |
| `05_reddit_hn.gs` | gas/05_reddit_hn.gs | Reddit + HN収集 |
| `06_summarizer.gs` | gas/06_summarizer.gs | Claude要約 |
| `07_storage_utils.gs` | gas/07_storage_utils.gs | Drive保存 + ユーティリティ |

5. `07_storage_utils.gs` の `setApiKeys()` 関数内にAPIキーを記入
6. `setApiKeys()` を実行（1回だけ）
7. **セキュリティのため、関数内のキー文字列を消す**

### Step 3: YouTube Data API の有効化

1. GCPコンソール → APIとサービス → ライブラリ
2. 「YouTube Data API v3」を検索して有効化
3. APIキーを作成（または既存のものを使用）

### Step 4: GAS の権限承認

1. GASエディタで `checkConfig()` を選択して実行
2. 初回はGoogle アカウントの権限承認ダイアログが出る
3. 「詳細」→「(プロジェクト名)に移動」→「許可」

### Step 5: テスト実行

```
GASエディタで以下を順番に実行:

1. checkConfig()          → 設定値の確認
2. testYouTubeOnly()      → YouTube収集のテスト
3. testRSSOnly()          → RSS収集のテスト
4. testSummarizeOne()     → Claude要約のテスト
5. runDailyCollection()   → 全体の手動実行
```

### Step 6: 自動トリガーの設定

GASエディタで `setupDailyTrigger()` を1回実行。
毎朝7時（JST）に自動で `runDailyCollection()` が実行されます。

### Step 7: NotebookLM アップローダー（Python）

```bash
# 依存パッケージ
pip install notebooklm-py google-api-python-client google-auth-oauthlib --break-system-packages
playwright install chromium

# NotebookLM認証（ブラウザが開く）
notebooklm login

# Google Drive API認証（初回）
python python/notebooklm_uploader.py --setup-drive

# ドライラン（確認）
python python/notebooklm_uploader.py --dry-run

# 実行
python python/notebooklm_uploader.py
```

## カスタマイズ

### YouTube チャンネルの追加

`01_config.gs` の `YOUTUBE_CHANNELS` に追加:

```javascript
{ name: 'チャンネル名', channelId: 'UCxxxxxxxx' },
```

**チャンネルIDの調べ方:**
1. チャンネルページを開く
2. URLが `youtube.com/@username` の場合、ページソースで `channelId` を検索
3. または https://commentpicker.com/youtube-channel-id.php を使用

### 検索キーワードの追加

`YOUTUBE_SEARCH_QUERIES` に追加:

```javascript
'新しいキーワード 2026',
```

### RSSフィードの追加

`RSS_FEEDS` に追加:

```javascript
{ name: 'フィード名', url: 'https://example.com/rss', genre: 'tools' },
```

genre は `tools`, `dev`, `marketing`, `creative` のいずれか。

### Reddit サブレディットの追加

`REDDIT_SUBREDDITS` に追加:

```javascript
{ name: 'r/SubName', sub: 'SubName', genre: 'tools', sort: 'hot' },
```

## コスト見積もり

| 項目 | 月間コスト |
|------|-----------|
| Claude API（要約） | 約 $5-15（1日20-50件要約） |
| YouTube Data API | 無料（1日10,000クォータ以内） |
| Reddit / HN API | 無料 |
| Google Drive | 無料 |
| NotebookLM | 無料 |
| **合計** | **約 $5-15/月** |

## トラブルシューティング

### GAS の実行時間制限

GASは1回の実行が最大6分。収集量が多い場合:
- `MAX_ITEMS_PER_SOURCE` を減らす
- YouTube検索キーワードを減らす
- 収集とClaude要約を別トリガーに分割

### YouTube 字幕が取得できない

一部の動画は字幕が無効化されています。
その場合は `description`（概要欄）だけで要約されます。
Gemini API を追加すれば音声からの文字起こしも可能（将来拡張）。

### NotebookLM のソース上限

1ノートブック50ソースが上限。アップローダーが自動で:
- 48件に達したら古いソースを統合アーカイブ
- ジャンル別にノートブックを分割

### Claude API のレート制限

429エラーが出た場合、自動で30秒待ってリトライします。
頻発する場合は `Utilities.sleep()` の待ち時間を増やしてください。

## ファイル構成

```
ai-knowledge-pipeline/
├── README.md                          # このファイル
├── gas/                               # Google Apps Script
│   ├── 01_config.gs                   # 設定・APIキー・ソース定義
│   ├── 02_main.gs                     # メインオーケストレーター
│   ├── 03_youtube.gs                  # YouTube収集 + 字幕取得
│   ├── 04_rss.gs                      # RSS/Atomフィード収集
│   ├── 05_reddit_hn.gs               # Reddit + HN収集
│   ├── 06_summarizer.gs              # Claude API要約
│   └── 07_storage_utils.gs           # Drive保存 + ユーティリティ
└── python/
    └── notebooklm_uploader.py        # NotebookLMアップローダー
```

## GAS版のモデル ID と試験

GAS版の2つのプロジェクト（リポジトリ直下と `ai-knowledge-pipeline/gas/`）は、
要約に使うモデル ID をそれぞれの `01_config.gs` の `CONFIG` にだけ書きます。
2026-12-11 に、提供が終わった Sonnet 4 から Sonnet 4.6 へ替えました。

GAS には試験の枠組みがないため、Node の vm で `01_config.gs` と `06_summarizer.gs` を
読み込み、`UrlFetchApp` を差し替えて API に送るモデル ID を確かめます。
本物の API は呼びません。

```bash
node --test tests/
```

`06_summarizer.gs` などにモデル ID を直書きすると、この試験が失敗します。
本番の GAS への反映（clasp push や手でのコピー）は、この試験とは別に行ってください。
