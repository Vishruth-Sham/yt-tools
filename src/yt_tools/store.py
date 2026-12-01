"""Save bundles to <project>/transcribed/<YYYY-MM-DD>/<video_id>.md."""
import os
from datetime import date
from pathlib import Path

from .bundle import build_markdown
from .ids import parse_video_id

# src/yt_tools/store.py -> project root (works for the editable install this project uses)
PROJECT_ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = Path(os.environ.get("YT_TOOLS_OUT", PROJECT_ROOT / "transcribed"))


def save_bundle(video: str, languages=("en",), chunk_seconds: int = 30, describe: bool = False) -> Path:
    video_id = parse_video_id(video)
    text = build_markdown(video_id, languages, chunk_seconds, True, describe)
    path = OUT_DIR / date.today().isoformat() / f"{video_id}.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return path
