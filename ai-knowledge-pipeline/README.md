# AI Knowledge Pipeline

AIツールの実践的な活用情報を自動収集し、NotebookLMに蓄積するパイプラインです。

## アーキテクチャ

```
収集ソース（YouTube / RSS / Reddit / HN）
    ↓ GAS（Google Apps Script）毎朝7時自動実行
字幕取得 + 記事本文取得
    ↓
Claude API で要約・フィルタ（「今すぐ使える実践情報」のみ抽出）
    ↓
ジャンル別に Google Drive へ Markdown 保存
├── AI-Tools-General/     （AIツール全般のハウツー）
├── AI-x-AppDev/          （AI×アプリ開発: Flutter, Swift等）
├── AI-x-Marketing/       （AI×マーケティング・自動化: Aria, LINE関連）
└── AI-x-Creative/        （AI×クリエイティブ: Suno, 動画生成等）
    ↓ Python スクリプト（手動 or cron）
NotebookLM のジャンル別ノートブックへ投入
```

## セットアップ手順

### Step 1: APIキー準備

以下のAPIキーを取得してください:

1. **Claude API キー**: [Anthropic Console](https://console.anthropic.com/) から取得
2. **YouTube Data API v3 キー**: Google Cloud Console から取得（Step 3参照）

### Step 2: Google Apps Script プロジェクト作成

1. [Google Apps Script](https://script.google.com/) を開く
2. 「新しいプロジェクト」を作成
3. `gas/` ディレクトリ内のファイルを順番にスクリプトエディタに追加:
   - `01_config.gs` → `02_main.gs` → ... → `07_storage_utils.gs`
4. プロジェクト名を「AI-Knowledge-Pipeline」に変更

### Step 3: YouTube Data API v3 有効化

1. [Google Cloud Console](https://console.cloud.google.com/) を開く
2. GASプロジェクトに紐づくGCPプロジェクトを選択（または新規作成）
3. 「APIとサービス」→「ライブラリ」→「YouTube Data API v3」を有効化
4. 「認証情報」→「APIキーを作成」
5. 取得したキーを控える

### Step 4: APIキー設定 & 権限承認

1. スクリプトエディタで `setApiKeys()` 関数内に取得したキーを入力
2. `setApiKeys()` を実行（初回は権限承認ダイアログが出ます）
3. **重要**: 実行後、コード上のキー文字列を必ず空に戻す
4. `checkConfig()` を実行して設定を確認

### Step 5: テスト実行

以下の順でテストしてください:

```
1. testYouTubeOnly()  — YouTube収集のテスト
2. testRSSOnly()      — RSS収集のテスト
3. testSummarizeOne() — Claude要約のテスト
4. runDailyCollection() — 全体フローのテスト（初回は数分かかります）
```

### Step 6: 自動トリガー設定

`setupDailyTrigger()` を実行すると、毎朝7時(JST)に自動収集が開始されます。

### Step 7: NotebookLM アップローダー設定（オプション）

```bash
# 依存パッケージインストール
pip install notebooklm-py google-api-python-client google-auth-oauthlib

# Google Drive API認証（初回のみ）
# 事前に ~/.ai-knowledge-pipeline/credentials.json にOAuthクレデンシャルを配置
python python/notebooklm_uploader.py --setup-drive

# ドライラン（実際にはアップロードしない）
python python/notebooklm_uploader.py --dry-run

# 全件アップロード
python python/notebooklm_uploader.py

# 特定日のみ
python python/notebooklm_uploader.py --date 2026-03-16
```

## カスタマイズ

### YouTubeチャンネル追加

`01_config.gs` の `YOUTUBE_CHANNELS` に追加:

```javascript
{ name: 'チャンネル名', id: 'チャンネルID' }
```

チャンネルIDは YouTube のチャンネルページURLから取得できます。

### 検索キーワード追加

`01_config.gs` の `YOUTUBE_SEARCH_QUERIES` に文字列を追加。

### RSSフィード追加

`01_config.gs` の `RSS_FEEDS` に追加:

```javascript
{ name: 'フィード名', url: 'https://example.com/feed.xml', genre: 'tools' }
```

genre は `tools`, `dev`, `marketing`, `creative` のいずれか。

### Redditサブレディット追加

`01_config.gs` の `REDDIT_SUBREDDITS` に追加:

```javascript
{ name: 'SubredditName', genre: 'tools', sort: 'hot' }
```

sort は `hot`, `new`, `top` のいずれか。

## コスト見積もり

| サービス | 月間コスト |
|---------|-----------|
| Claude API (claude-sonnet-4-20250514) | $5〜15（収集量による） |
| YouTube Data API v3 | 無料（日次10,000クォータ内） |
| Google Apps Script | 無料 |
| Google Drive | 無料（15GB内） |
| Reddit JSON API | 無料 |
| Hacker News Algolia API | 無料 |

## トラブルシューティング

### GAS実行時間制限（6分）

Google Apps Scriptには6分の実行時間制限があります。対策:
- `MAX_ITEMS_PER_SOURCE` を減らす（デフォルト: 10）
- YouTube検索キーワードを減らす
- `DAYS_LOOKBACK` を1に保つ

### 字幕取得失敗

YouTube字幕取得は動画によって失敗することがあります:
- 字幕が無効化されている動画
- 年齢制限付き動画
- 非公開/限定公開動画

→ 失敗時は自動的にdescriptionにフォールバックします。

### NotebookLMソース上限（50件）

各ノートブックのソース上限は50件です。対策:
- ジャンル別に4つのノートブックに分割済み
- アップローダーが上限接近時に自動アーカイブ（`ARCHIVE_THRESHOLD: 45`）

### Claude APIレート制限

429エラー発生時:
- 自動で30秒待機してリトライ（1回）
- 各要約間に1秒のインターバルあり
- 収集量が多すぎる場合は `MAX_ITEMS_PER_SOURCE` を減らす

### Google Drive権限エラー

GAS初回実行時に権限承認が必要です:
1. 「このアプリは確認されていません」→「詳細」→「(プロジェクト名)に移動」
2. 必要な権限を承認

## ディレクトリ構成

```
ai-knowledge-pipeline/
├── README.md
├── gas/
│   ├── 01_config.gs          — 設定ファイル
│   ├── 02_main.gs            — メインオーケストレーター
│   ├── 03_youtube.gs         — YouTube収集
│   ├── 04_rss.gs             — RSSフィード収集
│   ├── 05_reddit_hn.gs       — Reddit + HN収集
│   ├── 06_summarizer.gs      — Claude API要約
│   └── 07_storage_utils.gs   — Drive保存 + ユーティリティ
└── python/
    └── notebooklm_uploader.py — NotebookLMアップローダー
```
