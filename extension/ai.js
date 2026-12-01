// Which AI writes the summary and cards: Chrome's on-device model, or a local CLI
// (Claude Code, Codex, Gemini) reached through the yt-tools native helper.
import { timestamped } from "./format.js";

const HOST = "com.ytools.host";

export const MODELS = [
  { id: "chrome", label: "Chrome on-device" },
  { id: "claude", label: "Claude" },
  { id: "codex", label: "Codex" },
  { id: "gemini", label: "Gemini" },
];

export const modelLabel = (id) => (MODELS.find((m) => m.id === id) || MODELS[0]).label;

/** {claude: bool, codex: bool, gemini: bool}, or null when the helper isn't installed. */
export async function installedClis() {
  try {
    const r = await chrome.runtime.sendNativeMessage(HOST, { type: "providers" });
    return r && r.ok ? r.providers : null;
  } catch {
    return null;
  }
}

/** Give each card its end time and the transcript text it covers. */
function fillCards(cards, video) {
  const end = video.duration || (video.segments.at(-1)?.start ?? 0) + (video.segments.at(-1)?.duration ?? 0);
  return cards.map((c, i) => {
    const stop = i + 1 < cards.length ? cards[i + 1].start : end;
    const text = video.segments
      .filter((s) => s.start >= c.start && s.start < stop)
      .map((s) => s.text.replace(/\n/g, " ").trim())
      .join(" ");
    return { ...c, end: stop, text };
  });
}

/** One call to the CLI returns both the summary and the cards. */
export async function generateWithCli(provider, video) {
  const r = await chrome.runtime.sendNativeMessage(HOST, {
    type: "generate",
    provider,
    title: video.title,
    duration: video.duration,
    transcript: timestamped(video.segments, 30),
  });
  if (!r || !r.ok) throw new Error((r && r.error) || "the yt-tools helper didn't answer");
  return { summary: r.summary, cards: fillCards(r.cards, video) };
}
