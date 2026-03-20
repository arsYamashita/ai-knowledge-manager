#!/usr/bin/env python3
"""
AI Knowledge Pipeline - NotebookLM アップローダー

Google Drive上の収集済みMarkdownファイルを
NotebookLMの各ジャンル別ノートブックにアップロードする。

使い方:
  # 初回セットアップ
  pip install notebooklm-py google-api-python-client google-auth-oauthlib --break-system-packages
  playwright install chromium
  notebooklm login

  # Google Drive APIの認証
  python notebooklm_uploader.py --setup-drive

  # アップロード実行
  python notebooklm_uploader.py

  # 特定日のみ
  python notebooklm_uploader.py --date 2026-03-16

  # ドライラン（何がアップロードされるか確認）
  python notebooklm_uploader.py --dry-run
"""

import argparse
import json
import os
import sys
from datetime import datetime, timedelta
from pathlib import Path

# ===== 設定 =====

# Google Drive上のルートフォルダ名
DRIVE_FOLDER_NAME = "AI-Knowledge-Pipeline"

# NotebookLM ノートブック名のマッピング
NOTEBOOK_NAMES = {
    "AI-Tools-General": "AI Knowledge: ツール全般",
    "AI-x-AppDev": "AI Knowledge: アプリ開発",
    "AI-x-Marketing": "AI Knowledge: マーケティング",
    "AI-x-Creative": "AI Knowledge: クリエイティブ",
}

# アップロード済みファイルの記録
UPLOAD_LOG_FILE = Path.home() / ".ai-knowledge-pipeline" / "uploaded.json"


def load_upload_log():
    """アップロード済みファイルのログを読み込み"""
    if UPLOAD_LOG_FILE.exists():
        return json.loads(UPLOAD_LOG_FILE.read_text())
    return {"uploaded_files": []}


def save_upload_log(log):
    """アップロード済みファイルのログを保存"""
    UPLOAD_LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
    UPLOAD_LOG_FILE.write_text(json.dumps(log, indent=2, ensure_ascii=False))


def get_drive_service():
    """Google Drive API サービスを取得"""
    from google.oauth2.credentials import Credentials
    from google_auth_oauthlib.flow import InstalledAppFlow
    from google.auth.transport.requests import Request
    from googleapiclient.discovery import build

    SCOPES = ["https://www.googleapis.com/auth/drive.readonly"]
    creds_dir = Path.home() / ".ai-knowledge-pipeline"
    token_path = creds_dir / "drive_token.json"
    creds_path = creds_dir / "credentials.json"

    creds = None
    if token_path.exists():
        creds = Credentials.from_authorized_user_file(str(token_path), SCOPES)

    if not creds or not creds.valid:
        if creds and creds.expired and creds.refresh_token:
            creds.refresh(Request())
        else:
            if not creds_path.exists():
                print(f"❌ {creds_path} が見つかりません。")
                print("   GCPコンソールで OAuth クライアントIDを作成し、")
                print(f"   JSONファイルを {creds_path} に保存してください。")
                print("   https://console.cloud.google.com/apis/credentials")
                sys.exit(1)

            flow = InstalledAppFlow.from_client_secrets_file(str(creds_path), SCOPES)
            creds = flow.run_local_server(port=0)

        token_path.parent.mkdir(parents=True, exist_ok=True)
        token_path.write_text(creds.to_json())

    return build("drive", "v3", credentials=creds)


def find_pipeline_folder(service):
    """Google Drive上のパイプラインフォルダを検索"""
    results = (
        service.files()
        .list(
            q=f"name='{DRIVE_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false",
            spaces="drive",
            fields="files(id, name)",
        )
        .execute()
    )
    files = results.get("files", [])
    if not files:
        print(f"❌ Drive上に '{DRIVE_FOLDER_NAME}' フォルダが見つかりません。")
        print("   GASパイプラインを先に1回実行してください。")
        sys.exit(1)
    return files[0]["id"]


def list_genre_folders(service, parent_id):
    """ジャンル別サブフォルダを一覧"""
    results = (
        service.files()
        .list(
            q=f"'{parent_id}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false",
            spaces="drive",
            fields="files(id, name)",
        )
        .execute()
    )
    return {f["name"]: f["id"] for f in results.get("files", [])}


def list_markdown_files(service, folder_id, date_filter=None):
    """フォルダ内のMarkdownファイルを一覧"""
    q = f"'{folder_id}' in parents and trashed=false and mimeType='text/plain'"
    if date_filter:
        q += f" and name contains '{date_filter}'"

    results = (
        service.files()
        .list(q=q, spaces="drive", fields="files(id, name, modifiedTime)")
        .execute()
    )
    return results.get("files", [])


def download_file_content(service, file_id):
    """ファイルの内容をダウンロード"""
    content = service.files().get_media(fileId=file_id).execute()
    if isinstance(content, bytes):
        return content.decode("utf-8")
    return content


def get_or_create_notebook(client, genre_name):
    """NotebookLMのノートブックを取得or作成"""
    notebook_title = NOTEBOOK_NAMES.get(genre_name, f"AI Knowledge: {genre_name}")

    notebooks = client.get_notebooks()
    for nb in notebooks:
        if nb.title == notebook_title:
            return nb

    # 新規作成
    nb = client.create_notebook(title=notebook_title)
    print(f"  📓 Created notebook: {notebook_title}")
    return nb


def split_markdown_to_sources(content, filename):
    """
    1つのMarkdownファイルを個別のソースに分割。
    '---' セパレータで区切られた各エントリを独立したソースにする。
    NotebookLMの50ソース上限を考慮し、古いものは統合する。
    """
    sections = content.split("\n---\n")
    sources = []

    for section in sections:
        section = section.strip()
        if not section or section.startswith("# AI Knowledge Digest"):
            continue
        if len(section) < 50:
            continue

        # タイトルを抽出
        title_line = ""
        for line in section.split("\n"):
            if line.startswith("## "):
                title_line = line.replace("## ", "").strip()
                break

        if not title_line:
            title_line = f"{filename} - entry"

        sources.append({"title": title_line[:100], "content": section})

    return sources


def run_upload(date_filter=None, dry_run=False):
    """メインのアップロード処理"""
    print("🚀 AI Knowledge Pipeline → NotebookLM Uploader")
    print()

    # 1. Google Drive接続
    print("📂 Connecting to Google Drive...")
    service = get_drive_service()
    root_id = find_pipeline_folder(service)
    genre_folders = list_genre_folders(service, root_id)
    print(f"   Found {len(genre_folders)} genre folders")

    # 2. NotebookLM接続
    if not dry_run:
        print("📓 Connecting to NotebookLM...")
        from notebooklm import NotebookLM

        client = NotebookLM()
        notebooks = client.get_notebooks()
        print(f"   Found {len(notebooks)} existing notebooks")

    # 3. アップロードログ
    upload_log = load_upload_log()
    uploaded_ids = set(upload_log["uploaded_files"])

    # 4. 各ジャンルフォルダを処理
    total_uploaded = 0

    for genre_name, folder_id in genre_folders.items():
        if genre_name.startswith("_"):
            continue

        print(f"\n{'='*50}")
        print(f"📁 {genre_name}")

        files = list_markdown_files(service, folder_id, date_filter)
        new_files = [f for f in files if f["id"] not in uploaded_ids]

        if not new_files:
            print("   No new files to upload")
            continue

        print(f"   {len(new_files)} new file(s) to process")

        if not dry_run:
            notebook = get_or_create_notebook(client, genre_name)

            # 現在のソース数を確認
            existing_sources = notebook.get_sources()
            source_count = len(existing_sources)
            print(f"   Current sources: {source_count}/50")

        for file_info in new_files:
            print(f"\n   📄 {file_info['name']}")

            content = download_file_content(service, file_info["id"])
            sources = split_markdown_to_sources(content, file_info["name"])
            print(f"      Contains {len(sources)} entries")

            if dry_run:
                for src in sources[:3]:
                    print(f"      - {src['title']}")
                if len(sources) > 3:
                    print(f"      ... and {len(sources) - 3} more")
                continue

            for src in sources:
                if source_count >= 48:
                    # 上限に近い場合、古いソースを統合して削除
                    print("      ⚠️ Approaching source limit, consolidating...")
                    consolidate_old_sources(notebook)
                    source_count = len(notebook.get_sources())

                try:
                    notebook.add_source(content=src["content"], title=src["title"])
                    source_count += 1
                    total_uploaded += 1
                    print(f"      ✅ {src['title']}")
                except Exception as e:
                    print(f"      ❌ Failed: {e}")

            # アップロード済みとして記録
            upload_log["uploaded_files"].append(file_info["id"])
            save_upload_log(upload_log)

    print(f"\n{'='*50}")
    if dry_run:
        print(f"🔍 Dry run complete. Would upload to {len(genre_folders)} notebooks.")
    else:
        print(f"✅ Upload complete. {total_uploaded} sources added.")


def consolidate_old_sources(notebook):
    """
    古いソースを統合してソース数を削減。
    最も古い10件を1つのMarkdownにまとめて差し替える。
    """
    sources = notebook.get_sources()
    if len(sources) < 40:
        return

    # 古い順（先頭が古い想定）から10件を統合
    to_consolidate = sources[:10]
    combined_content = "# Consolidated Knowledge Archive\n\n"

    for src in to_consolidate:
        combined_content += f"---\n\n"
        # ソースの内容は直接取得できないので、タイトルだけ記録
        combined_content += f"## {src.title}\n(Archived)\n\n"

    # 古いソースを削除
    for src in to_consolidate:
        try:
            notebook.delete_source(src.id)
        except Exception:
            pass

    # 統合ソースを追加
    notebook.add_source(
        content=combined_content,
        title=f"Archive - {datetime.now().strftime('%Y-%m-%d')}",
    )


def setup_drive():
    """Google Drive API の初回認証セットアップ"""
    print("🔧 Google Drive API Setup")
    print()
    creds_dir = Path.home() / ".ai-knowledge-pipeline"
    creds_path = creds_dir / "credentials.json"

    if not creds_path.exists():
        print(f"1. GCPコンソールで OAuth 2.0 クライアントIDを作成")
        print(f"   https://console.cloud.google.com/apis/credentials")
        print(f"   - アプリケーションの種類: デスクトップアプリ")
        print(f"   - JSONをダウンロード")
        print(f"")
        print(f"2. ダウンロードしたJSONを以下に配置:")
        print(f"   {creds_path}")
        print(f"")

        creds_dir.mkdir(parents=True, exist_ok=True)
        print(f"   ディレクトリを作成しました: {creds_dir}")
        return

    print("認証フローを開始します...")
    service = get_drive_service()
    about = service.about().get(fields="user").execute()
    print(f"✅ 認証成功: {about['user']['emailAddress']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="AI Knowledge Pipeline → NotebookLM Uploader")
    parser.add_argument("--date", help="特定日のみアップロード (YYYY-MM-DD)")
    parser.add_argument("--dry-run", action="store_true", help="実際にはアップロードしない")
    parser.add_argument("--setup-drive", action="store_true", help="Google Drive API初回セットアップ")

    args = parser.parse_args()

    if args.setup_drive:
        setup_drive()
    else:
        run_upload(date_filter=args.date, dry_run=args.dry_run)
