"""Generate a short description of a video from its transcript via the Anthropic Messages API."""
import json
import os
import urllib.request

MODEL = os.environ.get("YT_TOOLS_MODEL", "claude-haiku-4-5-20251001")
_MAX_CHARS = 400_000  # ~100k tokens; longer transcripts are truncated

_PROMPT = (
    "Write a description of this YouTube video for use as context by an AI agent. "
    "One paragraph, 3-6 sentences, neutral tone: what the video covers, its main ideas in order, "
    "and who it is aimed at. Do not copy the channel's promo links. If the speaker makes contested "
    "claims, attribute them to the speaker. Output only the description.\n\n"
    "Title: {title}\n\nTranscript:\n{transcript}"
)


def generate_description(title: str, transcript_text: str) -> str:
    """Returns "" if no ANTHROPIC_API_KEY is set or the call fails."""
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        return ""
    body = {
        "model": MODEL,
        "max_tokens": 500,
        "messages": [{"role": "user", "content": _PROMPT.format(title=title, transcript=transcript_text[:_MAX_CHARS])}],
    }
    req = urllib.request.Request(
        "https://api.anthropic.com/v1/messages",
        data=json.dumps(body).encode(),
        headers={"x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            data = json.load(r)
        return "".join(b.get("text", "") for b in data.get("content", [])).strip()
    except Exception:
        return ""
