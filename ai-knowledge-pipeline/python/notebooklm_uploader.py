#!/usr/bin/env python3
"""
NotebookLM Uploader
Google DriveからAI Knowledge PipelineのMarkdownファイルを取得し、
NotebookLMのジャンル別ノートブックにアップロードする。

依存: notebooklm-py, google-api-python-client, google-auth-oauthlib
"""

import argparse
import json
import os
import sys
from datetime import datetime, timedelta
from pathlib import Path

from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import InstalledAppFlow
from google.auth.transport.requests import Request
from googleapiclient.discovery import build

try:
    from notebooklm import NotebookLM
except ImportError:
    print("notebooklm-py がインストールされていません。")
    print("pip install notebooklm-py でインストールしてください。")
    sys.exit(1)

# === 定数 ===
SCOPES = ['https://www.googleapis.com/auth/drive.readonly']
STATE_DIR = Path.home() / '.ai-knowledge-pipeline'
UPLOADED_FILE = STATE_DIR / 'uploaded.json'
CREDENTIALS_FILE = STATE_DIR / 'credentials.json'
TOKEN_FILE = STATE_DIR / 'token.json'

PIPELINE_FOLDER_NAME = 'AI-Knowledge-Pipeline'

# ノートブック名マッピング
NOTEBOOK_MAP = {
    'AI-Tools-General': 'AI Knowledge: ツール全般',
    'AI-x-AppDev': 'AI Knowledge: アプリ開発',
    'AI-x-Marketing': 'AI Knowledge: マーケティング',
    'AI-x-Creative': 'AI Knowledge: クリエイティブ',
}

# NotebookLMの最大ソース数
MAX_SOURCES = 50
ARCHIVE_THRESHOLD = 45  # この数を超えたらアーカイブ


def get_drive_service():
    """Google Drive APIサービスを取得"""
    creds = None

    if TOKEN_FILE.exists():
        creds = Credentials.from_authorized_user_file(str(TOKEN_FILE), SCOPES)

    if not creds or not creds.valid:
        if creds and creds.expired and creds.refresh_token:
            creds.refresh(Request())
        else:
            if not CREDENTIALS_FILE.exists():
                print(f"認証ファイルが見つかりません: {CREDENTIALS_FILE}")
                print("Google Cloud Consoleからクレデンシャルをダウンロードして配置してください。")
                sys.exit(1)
            flow = InstalledAppFlow.from_client_secrets_file(str(CREDENTIALS_FILE), SCOPES)
            creds = flow.run_local_server(port=0)

        TOKEN_FILE.parent.mkdir(parents=True, exist_ok=True)
        TOKEN_FILE.write_text(creds.to_json())

    return build('drive', 'v3', credentials=creds)


def find_pipeline_folder(service):
    """Google Drive上のパイプラインフォルダを検索"""
    results = service.files().list(
        q=f"name='{PIPELINE_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false",
        spaces='drive',
        fields='files(id, name)'
    ).execute()

    folders = results.get('files', [])
    if not folders:
        print(f"フォルダ '{PIPELINE_FOLDER_NAME}' が見つかりません。")
        print("GASパイプラインを先に実行してください。")
        sys.exit(1)

    return folders[0]['id']


def list_genre_folders(service, parent_id):
    """ジャンル別サブフォルダを一覧"""
    results = service.files().list(
        q=f"'{parent_id}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false",
        spaces='drive',
        fields='files(id, name)'
    ).execute()

    return {f['name']: f['id'] for f in results.get('files', []) if not f['name'].startswith('_')}


def list_markdown_files(service, folder_id, target_date=None):
    """フォルダ内のMarkdownファイルを一覧"""
    query = f"'{folder_id}' in parents and trashed=false"
    if target_date:
        query += f" and name='{target_date}.md'"

    results = service.files().list(
        q=query,
        spaces='drive',
        fields='files(id, name, modifiedTime)',
        orderBy='name desc'
    ).execute()

    return results.get('files', [])


def get_file_content(service, file_id):
    """ファイルの内容を取得"""
    content = service.files().get_media(fileId=file_id).execute()
    if isinstance(content, bytes):
        return content.decode('utf-8')
    return content


def load_uploaded_state():
    """アップロード済みファイルIDを読み込み"""
    if UPLOADED_FILE.exists():
        return json.loads(UPLOADED_FILE.read_text())
    return {}


def save_uploaded_state(state):
    """アップロード済みファイルIDを保存"""
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    UPLOADED_FILE.write_text(json.dumps(state, indent=2, ensure_ascii=False))


def split_markdown_sources(content):
    """Markdownを --- で分割し、個別ソースにする"""
    sections = content.split('\n---\n')
    sources = []
    for section in sections:
        section = section.strip()
        if section and len(section) > 50:  # 短すぎるセクションは除外
            sources.append(section)
    return sources


def archive_old_sources(notebook, notebook_name):
    """古いソースを統合アーカイブ"""
    sources = notebook.get_sources()
    if len(sources) <= ARCHIVE_THRESHOLD:
        return

    print(f"  {notebook_name}: ソース数 {len(sources)} > {ARCHIVE_THRESHOLD}、アーカイブ実行")

    # 古いソースを日付順にソート
    sorted_sources = sorted(sources, key=lambda s: s.get('create_time', ''))

    # 古い半分をアーカイブ
    to_archive = sorted_sources[:len(sorted_sources) // 2]
    archive_content = f"# アーカイブ ({datetime.now().strftime('%Y-%m-%d')})\n\n"

    for source in to_archive:
        archive_content += f"## {source.get('title', 'Untitled')}\n\n"
        archive_content += source.get('content', '') + "\n\n---\n\n"

    # アーカイブソースを追加
    notebook.add_source(
        title=f"Archive_{datetime.now().strftime('%Y%m%d')}",
        content=archive_content
    )

    # 古いソースを削除
    for source in to_archive:
        try:
            notebook.delete_source(source['id'])
        except Exception as e:
            print(f"  ソース削除エラー: {e}")

    print(f"  {len(to_archive)}件をアーカイブ")


def upload_to_notebooklm(genre_name, sources, dry_run=False):
    """NotebookLMにソースをアップロード"""
    notebook_name = NOTEBOOK_MAP.get(genre_name)
    if not notebook_name:
        print(f"  未知のジャンル: {genre_name}、スキップ")
        return 0

    if dry_run:
        print(f"  [DRY RUN] {notebook_name} に {len(sources)} 件アップロード予定")
        return len(sources)

    try:
        nlm = NotebookLM()

        # ジャンル別ノートブックを取得or作成
        notebooks = nlm.list_notebooks()
        notebook = None
        for nb in notebooks:
            if nb.get('title') == notebook_name:
                notebook = nlm.get_notebook(nb['id'])
                break

        if not notebook:
            notebook = nlm.create_notebook(title=notebook_name)
            print(f"  ノートブック作成: {notebook_name}")

        # 上限チェック
        archive_old_sources(notebook, notebook_name)

        # ソースをアップロード
        uploaded = 0
        for source in sources:
            title_line = source.split('\n')[0].replace('#', '').strip()
            if not title_line:
                title_line = f"Source_{datetime.now().strftime('%Y%m%d_%H%M%S')}"

            try:
                notebook.add_source(title=title_line[:100], content=source)
                uploaded += 1
            except Exception as e:
                print(f"  アップロードエラー: {e}")

        print(f"  {notebook_name}: {uploaded}/{len(sources)} 件アップロード完了")
        return uploaded

    except Exception as e:
        print(f"  NotebookLMエラー ({notebook_name}): {e}")
        return 0


def main():
    parser = argparse.ArgumentParser(description='AI Knowledge Pipeline → NotebookLM アップローダー')
    parser.add_argument('--date', type=str, help='特定日のみアップロード (YYYY-MM-DD)')
    parser.add_argument('--dry-run', action='store_true', help='実際にはアップロードしない')
    parser.add_argument('--setup-drive', action='store_true', help='Google Drive API初回認証')
    args = parser.parse_args()

    # 初回認証
    if args.setup_drive:
        print("Google Drive API 認証を開始します...")
        STATE_DIR.mkdir(parents=True, exist_ok=True)
        service = get_drive_service()
        print("認証成功！")
        return

    print("=== NotebookLM Uploader ===")
    if args.dry_run:
        print("[DRY RUN モード]")

    # Step 1: Google Drive API接続
    print("Google Drive に接続中...")
    service = get_drive_service()

    # Step 2: パイプラインフォルダを検索
    root_id = find_pipeline_folder(service)
    print(f"パイプラインフォルダ: {root_id}")

    # Step 3: ジャンル別サブフォルダを巡回
    genre_folders = list_genre_folders(service, root_id)
    print(f"ジャンルフォルダ: {list(genre_folders.keys())}")

    # アップロード済み状態を読み込み
    uploaded_state = load_uploaded_state()
    total_uploaded = 0

    for genre_name, folder_id in genre_folders.items():
        print(f"\n--- {genre_name} ---")

        # Markdownファイルを一覧
        files = list_markdown_files(service, folder_id, args.date)

        for file_info in files:
            file_id = file_info['id']
            file_name = file_info['name']

            # 重複チェック
            if file_id in uploaded_state:
                print(f"  {file_name}: アップロード済み、スキップ")
                continue

            print(f"  {file_name}: 処理中...")

            # ファイル内容を取得
            content = get_file_content(service, file_id)

            # --- で分割して個別ソースに
            sources = split_markdown_sources(content)
            print(f"  {len(sources)} 件のソースを検出")

            # NotebookLMにアップロード
            count = upload_to_notebooklm(genre_name, sources, args.dry_run)
            total_uploaded += count

            # アップロード済みとして記録
            if not args.dry_run and count > 0:
                uploaded_state[file_id] = {
                    'file_name': file_name,
                    'genre': genre_name,
                    'uploaded_at': datetime.now().isoformat(),
                    'source_count': count
                }

    # 状態を保存
    if not args.dry_run:
        save_uploaded_state(uploaded_state)

    print(f"\n=== 完了: {total_uploaded} 件アップロード ===")


if __name__ == '__main__':
    main()
