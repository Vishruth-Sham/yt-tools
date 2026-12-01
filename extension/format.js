// Pure helpers ported from src/yt_tools (ids.py, transcript.py, metadata.py, bundle.py).

const ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function parseVideoId(value) {
  value = (value || "").trim();
  if (ID_RE.test(value)) return value;
  let url;
  try {
    url = new URL(value.includes("://") ? value : "https://" + value);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, "").replace(/^m\./, "");
  let candidate = null;
  if (host === "youtu.be") {
    candidate = url.pathname.replace(/^\/+/, "").split("/")[0];
  } else if (["youtube.com", "music.youtube.com", "youtube-nocookie.com"].includes(host)) {
    if (url.pathname === "/watch") {
      candidate = url.searchParams.get("v");
    } else {
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts.length >= 2 && ["embed", "shorts", "live", "v"].includes(parts[0])) candidate = parts[1];
    }
  }
  return candidate && ID_RE.test(candidate) ? candidate : null;
}

export function fmtTime(seconds) {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

const clean = (t) => t.replace(/\n/g, " ").trim();

export function plainText(segments) {
  return segments.map((s) => clean(s.text)).join(" ");
}

/** Group segments into ~chunkSeconds blocks: [{start, text}]. */
export function chunks(segments, chunkSeconds = 30) {
  const out = [];
  let buf = [];
  let chunkStart = null;
  for (const s of segments) {
    if (chunkStart === null) chunkStart = s.start;
    else if (s.start - chunkStart >= chunkSeconds) {
      out.push({ start: chunkStart, text: buf.join(" ") });
      buf = [];
      chunkStart = s.start;
    }
    buf.push(clean(s.text));
  }
  if (buf.length) out.push({ start: chunkStart, text: buf.join(" ") });
  return out;
}

/** One line per ~chunkSeconds, prefixed with [M:SS]. */
export function timestamped(segments, chunkSeconds = 30) {
  return chunks(segments, chunkSeconds)
    .map((c) => `[${fmtTime(c.start)}] ${c.text}`)
    .join("\n");
}

/** Summarizer output ("* point" lines) as plain bullet strings. */
export function summaryPoints(summary) {
  return (summary || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.replace(/^[-*•]\s+/, "").replace(/\*\*(.+?)\*\*/g, "$1"));
}

export function videoUrl(id, seconds) {
  return `https://www.youtube.com/watch?v=${id}` + (seconds ? `&t=${Math.floor(seconds)}s` : "");
}

/** YouTube only treats a timestamp list as chapters if it starts at 0:00. */
export function chaptersFromDescription(desc) {
  const out = [];
  for (const line of (desc || "").split("\n")) {
    const m = line.match(/^\s*(?:(\d+):)?(\d{1,2}):(\d{2})\s+[-–—]?\s*(.+)$/);
    if (m) {
      const [, h, mi, s, title] = m;
      out.push({ start: Number(h || 0) * 3600 + Number(mi) * 60 + Number(s), title: title.trim() });
    }
  }
  return out.length && out[0].start === 0 ? out : [];
}

/** Parse YouTube's timedtext XML (<text start dur>…</text>) into segments. */
export function parseTimedText(xml) {
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  const decoder = document.createElement("textarea");
  return [...doc.getElementsByTagName("text")]
    .map((el) => {
      decoder.innerHTML = el.textContent; // captions are double-escaped (&amp;#39;)
      return {
        text: decoder.value,
        start: parseFloat(el.getAttribute("start") || "0"),
        duration: parseFloat(el.getAttribute("dur") || "0"),
      };
    })
    .filter((s) => s.text.trim());
}

/** Same layout as `yt-tools bundle`, plus an optional summary section. */
export function buildMarkdown(video, { timestamps = true, summary = "", cards = [] } = {}) {
  const parts = [`# ${video.title || video.id}`, `- URL: https://www.youtube.com/watch?v=${video.id}`];
  if (video.channel) parts.push(`- Channel: ${video.channel}`);
  if (video.duration) parts.push(`- Duration: ${fmtTime(video.duration)}`);
  parts.push(`- Transcript: ${video.language} (${video.generated ? "auto-generated" : "manual"})`);
  if (video.chapters.length) {
    parts.push("\n## Chapters");
    for (const c of video.chapters) parts.push(`- [${fmtTime(c.start)}] ${c.title}`);
  }
  if (summary) parts.push("\n## Summary\n" + summary.trim());
  if (cards.length) {
    parts.push("\n## Sections");
    for (const c of cards) {
      parts.push(`\n### [${fmtTime(c.start)}] ${c.title}`);
      for (const p of c.points) parts.push(`- ${p}`);
    }
  }
  const body = timestamps ? timestamped(video.segments) : plainText(video.segments);
  parts.push("\n## Transcript\n" + body);
  return parts.join("\n") + "\n";
}
