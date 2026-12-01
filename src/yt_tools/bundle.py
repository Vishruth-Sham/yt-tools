"""Combine metadata + transcript into a single blob an agent can ingest."""
from .describe import generate_description
from .metadata import fetch_metadata
from .transcript import fmt_time, fetch_transcript


def build_markdown(
    video: str,
    languages=("en",),
    chunk_seconds: int = 30,
    with_metadata: bool = True,
    describe: bool = False,
) -> str:
    """The YouTube-provided description (usually promo links) is never included.
    With describe=True (opt-in), a description is generated from the transcript
    (needs ANTHROPIC_API_KEY; silently omitted otherwise)."""
    t = fetch_transcript(video, languages)
    parts = []
    if with_metadata:
        m = fetch_metadata(video)
        parts.append(f"# {m.title or m.video_id}")
        parts.append(f"- URL: {m.url}")
        if m.channel:
            parts.append(f"- Channel: {m.channel}")
        if m.duration_seconds:
            parts.append(f"- Duration: {fmt_time(m.duration_seconds)}")
        parts.append(f"- Transcript: {t.language} ({'auto-generated' if t.generated else 'manual'})")
        if m.chapters:
            parts.append("\n## Chapters")
            parts += [f"- [{fmt_time(c['start'])}] {c['title']}" for c in m.chapters]
        if describe:
            desc = generate_description(m.title, t.text())
            if desc:
                parts.append("\n## Description\n" + desc)
    parts.append("\n## Transcript\n" + t.timestamped(chunk_seconds))
    return "\n".join(parts) + "\n"
