from dataclasses import dataclass

from youtube_transcript_api import YouTubeTranscriptApi

from .ids import parse_video_id


@dataclass
class Segment:
    text: str
    start: float
    duration: float


@dataclass
class Transcript:
    video_id: str
    language: str
    generated: bool
    segments: list

    def text(self) -> str:
        return " ".join(s.text.replace("\n", " ").strip() for s in self.segments)

    def timestamped(self, chunk_seconds: int = 30) -> str:
        """One line per ~chunk_seconds, prefixed with [H:MM:SS]."""
        lines, buf, chunk_start = [], [], None
        for s in self.segments:
            if chunk_start is None:
                chunk_start = s.start
            elif s.start - chunk_start >= chunk_seconds:
                lines.append(f"[{fmt_time(chunk_start)}] {' '.join(buf)}")
                buf, chunk_start = [], s.start
            buf.append(s.text.replace("\n", " ").strip())
        if buf:
            lines.append(f"[{fmt_time(chunk_start)}] {' '.join(buf)}")
        return "\n".join(lines)


def fmt_time(seconds: float) -> str:
    s = int(seconds)
    h, rem = divmod(s, 3600)
    m, sec = divmod(rem, 60)
    return f"{h}:{m:02d}:{sec:02d}" if h else f"{m}:{sec:02d}"


def fetch_transcript(video: str, languages=("en",)) -> Transcript:
    """Fetch captions for a video URL or ID. Falls back to any available language."""
    video_id = parse_video_id(video)
    api = YouTubeTranscriptApi()
    try:
        fetched = api.fetch(video_id, languages=list(languages))
    except Exception as first_err:
        # Preferred language missing: take whatever exists (manual before generated).
        try:
            available = list(api.list(video_id))
        except Exception:
            raise first_err
        if not available:
            raise first_err
        available.sort(key=lambda t: t.is_generated)
        fetched = available[0].fetch()
    return Transcript(
        video_id=video_id,
        language=fetched.language_code,
        generated=fetched.is_generated,
        segments=[Segment(s.text, s.start, s.duration) for s in fetched],
    )
