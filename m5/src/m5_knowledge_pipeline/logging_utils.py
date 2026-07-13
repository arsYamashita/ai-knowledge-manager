"""Simple file+stdout logger for the pipeline.

Deliberately not using the stdlib `logging` module's handler config so the
log format stays trivially greppable in ~/Library/Logs.
"""

from __future__ import annotations

from datetime import datetime

from . import config


def log(msg: str) -> None:
    ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    line = f"[{ts}] {msg}"
    print(line)
    try:
        config.LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
        with open(config.LOG_FILE, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except OSError:
        # Logging must never crash the pipeline.
        pass
