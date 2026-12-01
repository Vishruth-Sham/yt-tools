import argparse
import dataclasses
import json
import sys

from .bundle import build_markdown
from .metadata import fetch_metadata
from .transcript import fetch_transcript


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog="yt-tools", description="YouTube transcripts and metadata for agents")
    sub = p.add_subparsers(dest="cmd", required=True)

    def common(sp):
        sp.add_argument("video", help="YouTube URL or 11-char video ID")
        sp.add_argument("-l", "--lang", default="en", help="comma-separated language preference (default: en)")

    t = sub.add_parser("transcript", help="print the transcript")
    common(t)
    t.add_argument("-f", "--format", choices=["text", "timestamped", "json"], default="timestamped")
    t.add_argument("--chunk", type=int, default=30, help="seconds per line in timestamped mode")

    m = sub.add_parser("meta", help="print metadata as JSON")
    common(m)

    b = sub.add_parser("bundle", help="metadata + timestamped transcript as one markdown doc (best for agents)")
    common(b)
    b.add_argument("--chunk", type=int, default=30)
    b.add_argument("--no-meta", action="store_true")
    b.add_argument("--describe", action="store_true", help="add a description generated from the transcript (needs ANTHROPIC_API_KEY)")

    s = sub.add_parser("save", help="write the bundle to transcribed/<date>/<id>.md in this project and print the path")
    common(s)
    s.add_argument("--chunk", type=int, default=30)
    s.add_argument("--describe", action="store_true")

    sub.add_parser("install-host", help="let the Chrome extension use Claude Code, Codex or Gemini CLI")

    a = p.parse_args(argv)
    if a.cmd == "install-host":
        from .native_host import install, providers
        paths = install()
        if not paths:
            print("error: no Chrome or Chromium profile folder found", file=sys.stderr)
            return 1
        for path in paths:
            print(f"registered {path}")
        found = [name for name, ok in providers().items() if ok]
        print(f"CLIs found: {', '.join(found) or 'none'}. Reload the extension in chrome://extensions.")
        return 0
    langs = tuple(x.strip() for x in a.lang.split(",") if x.strip())
    try:
        if a.cmd == "transcript":
            tr = fetch_transcript(a.video, langs)
            if a.format == "text":
                print(tr.text())
            elif a.format == "json":
                print(json.dumps(dataclasses.asdict(tr), indent=2, ensure_ascii=False))
            else:
                print(tr.timestamped(a.chunk))
        elif a.cmd == "meta":
            md = dataclasses.asdict(fetch_metadata(a.video))
            print(json.dumps(md, indent=2, ensure_ascii=False))
        elif a.cmd == "save":
            from .store import save_bundle
            print(save_bundle(a.video, langs, a.chunk, a.describe))
        else:
            print(build_markdown(a.video, langs, a.chunk, not a.no_meta, a.describe), end="")
    except Exception as e:
        print(f"error: {type(e).__name__}: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
