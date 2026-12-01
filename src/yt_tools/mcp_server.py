"""MCP server (stdio) exposing yt-tools to agents like Claude Code and Codex."""
import dataclasses

from mcp.server.mcpserver import MCPServer

from .bundle import build_markdown
from .metadata import fetch_metadata
from .transcript import fetch_transcript

mcp = MCPServer("yt-tools")


@mcp.tool()
def get_youtube_bundle(video: str, languages: str = "en", chunk_seconds: int = 30, describe: bool = False) -> str:
    """Get a YouTube video as markdown: title, channel, duration, chapters and a timestamped transcript.
    This is the best default tool for ingesting a video.

    Args:
        video: YouTube URL or 11-character video ID.
        languages: Comma-separated language preference, e.g. "en,es".
        chunk_seconds: Seconds of speech per timestamped line.
        describe: Also generate a short description (needs ANTHROPIC_API_KEY on the server).
    """
    langs = tuple(x.strip() for x in languages.split(",") if x.strip())
    return build_markdown(video, langs, chunk_seconds, True, describe)


@mcp.tool()
def get_youtube_transcript(video: str, languages: str = "en", timestamps: bool = False) -> str:
    """Get only the transcript text of a YouTube video (plain text, or timestamped lines).

    Args:
        video: YouTube URL or 11-character video ID.
        languages: Comma-separated language preference, e.g. "en,es".
        timestamps: If true, return [M:SS]-prefixed lines instead of one block of text.
    """
    langs = tuple(x.strip() for x in languages.split(",") if x.strip())
    t = fetch_transcript(video, langs)
    return t.timestamped() if timestamps else t.text()


@mcp.tool()
def save_youtube_transcript(video: str, languages: str = "en", describe: bool = False) -> str:
    """Fetch a YouTube video's bundle (metadata + timestamped transcript) and save it as a markdown file in the
    yt-tools project at transcribed/<YYYY-MM-DD>/<video_id>.md. Returns the file path; read that file for the content.

    Args:
        video: YouTube URL or 11-character video ID.
        languages: Comma-separated language preference, e.g. "en,es".
        describe: Also generate a short description (needs ANTHROPIC_API_KEY on the server).
    """
    from .store import save_bundle
    langs = tuple(x.strip() for x in languages.split(",") if x.strip())
    return str(save_bundle(video, langs, 30, describe))


@mcp.tool()
def get_youtube_metadata(video: str) -> dict:
    """Get a YouTube video's title, channel, duration, view count and chapters (no transcript).

    Args:
        video: YouTube URL or 11-character video ID.
    """
    m = dataclasses.asdict(fetch_metadata(video))
    m.pop("description", None)  # usually promo links
    return m


def main() -> None:
    mcp.run()  # stdio


if __name__ == "__main__":
    main()
