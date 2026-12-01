import { buildMarkdown, chaptersFromDescription, fmtTime, parseTimedText, parseVideoId, plainText, summaryPoints } from "./format.js";
import { flash, summaryKey, videoKey } from "./actions.js";
import { fetchVideoInPage } from "./youtube.js";
import { summarize, summarizerAvailability } from "./summarize.js";

const LANGS = ["en"];
const $ = (id) => document.getElementById(id);

let video = null;
let summary = "";

function showStatus(text, warn = false) {
  $("status").textContent = text;
  $("status").className = warn ? "status warn" : "status";
  $("status").hidden = false;
  $("video").hidden = true;
}

function markdown() {
  return buildMarkdown(video, { timestamps: $("timestamps").checked, summary });
}

function renderSummary() {
  const box = $("summary");
  box.replaceChildren();
  if (!summary) {
    box.hidden = true;
    return;
  }
  const list = document.createElement("ul");
  for (const point of summaryPoints(summary)) {
    const li = document.createElement("li");
    li.textContent = point;
    list.append(li);
  }
  box.append(list);
  box.hidden = false;
}

async function load() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const id = tab && tab.url && tab.url.startsWith("https://www.youtube.com/") ? parseVideoId(tab.url) : null;
  if (!id) return showStatus("Open a YouTube video, then click yt-tools again.");

  let result;
  try {
    [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: "MAIN",
      func: fetchVideoInPage,
      args: [id, LANGS],
    });
  } catch {
    return showStatus("Couldn't read this tab. Reload the video and try again.", true);
  }
  if (result.noCaptions) return showStatus("This video has no captions, so there's no transcript to copy.", true);
  if (result.error) return showStatus(`Couldn't get captions: ${result.error}`, true);

  const segments = parseTimedText(result.xml);
  if (!segments.length) return showStatus("YouTube sent back empty captions. Reload the video and try again.", true);

  video = {
    id,
    ...result.details,
    chapters: chaptersFromDescription(result.details.description),
    language: result.language,
    generated: result.generated,
    segments,
  };

  $("title").textContent = video.title || id;
  const meta = [video.channel, video.duration && fmtTime(video.duration), `${video.language}${video.generated ? " auto" : ""} captions`];
  $("meta").textContent = meta.filter(Boolean).join(" · ");
  $("status").hidden = true;
  $("video").hidden = false;

  const stored = await chrome.storage.local.get("timestamps");
  if (stored.timestamps === false) $("timestamps").checked = false;
  const key = summaryKey(id);
  summary = (await chrome.storage.session.get(key))[key] || "";
  renderSummary();

  const availability = await summarizerAvailability(video.language);
  if (availability !== "unavailable" && !summary) {
    $("summarize").hidden = false;
    $("summarize-hint").hidden = false;
  }
}

$("timestamps").addEventListener("change", (e) => chrome.storage.local.set({ timestamps: e.target.checked }));

$("copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText(markdown());
  flash($("copy"), "Copied");
});

$("settings").addEventListener("click", () => chrome.runtime.openOptionsPage());

$("open").addEventListener("click", async () => {
  await chrome.storage.session.set({ [videoKey(video.id)]: video });
  await chrome.tabs.create({ url: chrome.runtime.getURL(`transcript.html?id=${video.id}`) });
  window.close();
});

$("summarize").addEventListener("click", async () => {
  const button = $("summarize");
  const status = $("summary-status");
  button.disabled = true;
  status.hidden = false;
  status.textContent = "Starting…";
  try {
    summary = await summarize(plainText(video.segments), video.language, (t) => (status.textContent = t));
    await chrome.storage.session.set({ [summaryKey(video.id)]: summary });
    renderSummary();
    status.hidden = true;
    button.hidden = true;
    $("summarize-hint").hidden = true;
  } catch (e) {
    status.textContent = `Couldn't summarize: ${e.message || e}`;
    button.disabled = false;
  }
});

load();
