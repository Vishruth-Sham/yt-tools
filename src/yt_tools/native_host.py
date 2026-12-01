"""Chrome native messaging host: lets the extension ask a local AI CLI (Claude Code, Codex,
Gemini) for a summary and topic cards. Chrome starts this process once per message.

Protocol: 4-byte little-endian length + UTF-8 JSON, one request and one response.
  {"type": "providers"}                       -> {"ok": true, "providers": {"claude": true, ...}}
  {"type": "generate", "provider": "claude",
   "title": str, "duration": int, "transcript": "[0:00] ...\\n[0:30] ..."}
                                              -> {"ok": true, "summary": "* ...", "cards": [...]}
"""
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile

NAME = "com.ytools.host"
TIMEOUT = 300


def _gemini_bin():
    """Gemini CLI, or Google Antigravity's CLI (agy) when that's what is installed."""
    return "gemini" if shutil.which("gemini") else "agy" if shutil.which("agy") else None


def _cmd(provider: str, out_file: str, prompt: str):
    """argv for each CLI, with tools and project context off. Returns (argv, stdin)."""
    if provider == "claude":
        return ["claude", "-p", "--output-format", "text", "--tools", "", "--strict-mcp-config",
                "--disable-slash-commands", "--no-session-persistence", "--setting-sources", "user"], prompt
    if provider == "codex":
        return ["codex", "exec", "--skip-git-repo-check", "--ephemeral", "-s", "read-only",
                "--color", "never", "-o", out_file, "-"], prompt
    if provider == "gemini":
        if _gemini_bin() == "agy":  # agy takes the prompt only as an argument
            return ["agy", "--mode", "plan", "--disable-slash-commands", f"-p={prompt}"], None
        return ["gemini", "-p", "Follow the instructions above."], prompt
    raise ValueError(f"unknown provider: {provider}")


def providers() -> dict:
    return {"claude": bool(shutil.which("claude")), "codex": bool(shutil.which("codex")), "gemini": bool(_gemini_bin())}


def build_prompt(title: str, duration: int, transcript: str) -> str:
    n = max(3, round(duration / 240)) if duration else 6
    return (
        f'Below is the timestamped transcript of a YouTube video titled "{title}".\n\n'
        "Return ONLY a JSON object, with no prose and no code fences, in this shape:\n"
        '{"summary": ["..."], "cards": [{"start": 0, "title": "...", "points": ["..."]}]}\n\n'
        "- summary: 3-5 bullet sentences covering the main ideas, in order.\n"
        f"- cards: split the whole video into about {n} topic sections, in order. The first starts at 0. "
        "start is the section's start time in seconds, taken from the transcript's [M:SS] timestamps. "
        "title is a specific 3-7 word heading. points are 2-4 plain sentences, each under 20 words.\n"
        "- Attribute opinions to the speaker. Don't invent anything that isn't in the transcript.\n\n"
        f"Transcript:\n{transcript}\n"
    )


def _seconds(v) -> int:
    if isinstance(v, (int, float)):
        return int(v)
    parts = [int(x) for x in re.findall(r"\d+", str(v))]
    total = 0
    for p in parts:
        total = total * 60 + p
    return total


def parse_reply(text: str) -> dict:
    """Pull the JSON object out of a model reply and normalize it."""
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("the model didn't return JSON")
    data = json.loads(text[start : end + 1])
    summary = [str(s).strip() for s in data.get("summary", []) if str(s).strip()]
    cards = []
    for c in data.get("cards", []):
        title = str(c.get("title", "")).strip()
        if not title:
            continue
        points = [str(p).strip() for p in c.get("points", []) if str(p).strip()]
        cards.append({"start": _seconds(c.get("start", 0)), "title": title, "points": points})
    cards.sort(key=lambda c: c["start"])
    if not summary and not cards:
        raise ValueError("the model returned an empty result")
    return {"summary": "\n".join(f"* {s}" for s in summary), "cards": cards}


def generate(provider: str, title: str, duration: int, transcript: str) -> dict:
    if not providers().get(provider):
        raise RuntimeError(f"{provider} isn't installed or isn't on your PATH")
    prompt = build_prompt(title, duration, transcript)
    # Run in an empty folder so no project files or instructions get picked up.
    with tempfile.TemporaryDirectory(prefix="yt-tools-") as tmp:
        out_file = os.path.join(tmp, "reply.txt")
        argv, stdin = _cmd(provider, out_file, prompt)
        r = subprocess.run(argv, input=stdin, stdin=None if stdin is not None else subprocess.DEVNULL,
                           capture_output=True, text=True, cwd=tmp, timeout=TIMEOUT)
        reply = r.stdout
        if provider == "codex" and os.path.exists(out_file):
            with open(out_file, encoding="utf-8") as f:
                reply = f.read()
    if r.returncode != 0 and "{" not in reply:
        detail = (r.stderr or r.stdout).strip().splitlines()[-1:] or ["no output"]
        raise RuntimeError(f"{provider} exited with code {r.returncode}: {detail[0][:200]}")
    return parse_reply(reply)


def handle(msg: dict) -> dict:
    try:
        if msg.get("type") == "providers":
            return {"ok": True, "providers": providers()}
        if msg.get("type") == "generate":
            result = generate(msg["provider"], msg.get("title", ""), int(msg.get("duration") or 0), msg["transcript"])
            return {"ok": True, **result}
        return {"ok": False, "error": f"unknown request: {msg.get('type')}"}
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": f"timed out after {TIMEOUT}s"}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def _read():
    raw = sys.stdin.buffer.read(4)
    if len(raw) < 4:
        return None
    (n,) = struct.unpack("<I", raw)
    return json.loads(sys.stdin.buffer.read(n).decode("utf-8"))


def _write(obj):
    data = json.dumps(obj).encode("utf-8")
    sys.stdout.buffer.write(struct.pack("<I", len(data)) + data)
    sys.stdout.buffer.flush()


def main():
    msg = _read()
    if msg is not None:
        _write(handle(msg))


# ---- install -------------------------------------------------------------------------------

EXTENSION_ID = "bfopdnoplphdcojlaehjjcloljgafmbf"  # pinned by the "key" in extension/manifest.json


def _chrome_dirs():
    home = os.path.expanduser("~")
    if sys.platform == "darwin":
        base = os.path.join(home, "Library", "Application Support")
        return [os.path.join(base, d, "NativeMessagingHosts") for d in
                ("Google/Chrome", "Google/Chrome Beta", "Google/Chrome Canary", "Chromium", "BraveSoftware/Brave-Browser")]
    base = os.path.join(home, ".config")
    return [os.path.join(base, d, "NativeMessagingHosts") for d in ("google-chrome", "chromium", "BraveSoftware/Brave-Browser")]


def install() -> list:
    """Write a launcher (with today's PATH, so Chrome can find the CLIs) and register it with Chrome."""
    app_dir = os.path.expanduser("~/Library/Application Support/yt-tools" if sys.platform == "darwin" else "~/.local/share/yt-tools")
    os.makedirs(app_dir, exist_ok=True)
    launcher = os.path.join(app_dir, "yt-tools-host")
    with open(launcher, "w") as f:
        f.write("#!/bin/sh\n")
        f.write(f"export PATH={json.dumps(os.environ.get('PATH', ''))}\n")
        f.write(f"exec {json.dumps(sys.executable)} -m yt_tools.native_host\n")
    os.chmod(launcher, 0o755)
    manifest = {
        "name": NAME,
        "description": "yt-tools: summaries and cards from local AI CLIs",
        "path": launcher,
        "type": "stdio",
        "allowed_origins": [f"chrome-extension://{EXTENSION_ID}/"],
    }
    written = []
    for d in _chrome_dirs():
        if os.path.isdir(os.path.dirname(d)):
            os.makedirs(d, exist_ok=True)
            path = os.path.join(d, f"{NAME}.json")
            with open(path, "w") as f:
                json.dump(manifest, f, indent=2)
            written.append(path)
    return written


if __name__ == "__main__":
    main()
