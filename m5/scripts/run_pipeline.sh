#!/bin/bash
# launchd entrypoint for the M5 AI Knowledge Pipeline (differential migration
# from arsYamashita/ai-knowledge-manager's GAS pipeline).
#
# No ANTHROPIC_API_KEY is read, set, or forwarded here. Summarization uses
# local Ollama (gemma) by default; `claude -p` is opt-in only via
# --use-claude-cli, which itself strips ANTHROPIC_API_KEY from the child
# process (see summarizer.py).
set -euo pipefail

PROJECT_DIR="$HOME/Projects/ai-knowledge-manager/m5"
export VAULT_PATH="${VAULT_PATH:-$HOME/Documents/my-vault}"
export PIPELINE_LOG_FILE="${PIPELINE_LOG_FILE:-$HOME/Library/Logs/ai-knowledge-pipeline.log}"

cd "$PROJECT_DIR"

# uv must be on PATH for launchd's minimal environment.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

exec uv run python -m m5_knowledge_pipeline.pipeline
