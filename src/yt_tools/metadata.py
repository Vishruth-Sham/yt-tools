import json
import re
import urllib.request
from dataclasses import dataclass, field
from urllib.parse import quote

from .ids import parse_video_id

_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124 Safari/537.36"


@dataclass
class Metadata:
    video_id: str
    title: str = ""
    channel: str = ""
    description: str = ""
    duration_seconds: int = 0
    views: int = 0
    chapters: list = field(default_factory=list)  # [{"start": int, "title": str}]

    @property
    def url(self) -> str:
        return f"https://www.youtube.com/watch?v={self.video_id}"


def _get(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": _UA, "Accept-Language": "en"})
    with urllib.request.urlopen(req, timeout=15) as r:
        return r.read().decode("utf-8", "replace")


def _oembed(video_id: str) -> dict:
    watch = quote(f"https://www.youtube.com/watch?v={video_id}", safe="")
    return json.loads(_get(f"https://www.youtube.com/oembed?url={watch}&format=json"))


def _player_response(html: str):
    m = re.search(r"ytInitialPlayerResponse\s*=\s*(\{.+?\});(?:var|</script>)", html, re.S)
    return json.loads(m.group(1)) if m else None


def _chapters_from_description(desc: str) -> list:
    out = []
    for line in desc.splitlines():
        m = re.match(r"^\s*(?:(\d+):)?(\d{1,2}):(\d{2})\s+[-–—]?\s*(.+)$", line)
        if m:
            h, mi, s, title = m.groups()
            out.append({"start": int(h or 0) * 3600 + int(mi) * 60 + int(s), "title": title.strip()})
    # YouTube only treats a list as chapters if it starts at 0:00
    return out if out and out[0]["start"] == 0 else []


def fetch_metadata(video: str) -> Metadata:
    """Best-effort metadata. Uses the watch page; falls back to oEmbed (title/channel only)."""
    video_id = parse_video_id(video)
    meta = Metadata(video_id=video_id)
    try:
        pr = _player_response(_get(f"https://www.youtube.com/watch?v={video_id}"))
        if pr:
            d = pr.get("videoDetails", {})
            meta.title = d.get("title", "")
            meta.channel = d.get("author", "")
            meta.description = d.get("shortDescription", "")
            meta.duration_seconds = int(d.get("lengthSeconds") or 0)
            meta.views = int(d.get("viewCount") or 0)
    except Exception:
        pass
    if not meta.title:
        try:
            o = _oembed(video_id)
            meta.title, meta.channel = o.get("title", ""), o.get("author_name", "")
        except Exception:
            pass
    meta.chapters = _chapters_from_description(meta.description)
    return meta
