import { buildMarkdown, chunks, fmtTime, plainText, summaryPoints, videoUrl } from "./format.js";
import { flash, summaryKey, videoKey } from "./actions.js";
import { summarize, summarizerAvailability } from "./summarize.js";
import { cardsAvailability, makeCards } from "./cards.js";

const $ = (id) => document.getElementById(id);
const id = new URLSearchParams(location.search).get("id");

let video = null;
let summary = "";
let cards = [];
const cardsKey = (id) => `cards:${id}`;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const tsLink = (start) =>
  el("a", { className: "ts", href: videoUrl(id, start), target: "_blank", rel: "noopener", textContent: fmtTime(start) });

function renderSummary() {
  $("summary").replaceChildren(...summaryPoints(summary).map((p) => el("li", { textContent: p })));
  $("summary-section").hidden = !summary && $("summary-status").hidden;
}

function renderTranscript() {
  const box = $("transcript");
  const blocks = chunks(video.segments, 30);
  if ($("timestamps").checked) {
    box.className = "";
    box.replaceChildren(...blocks.map((c) => el("div", { className: "line" }, tsLink(c.start), el("p", { textContent: c.text }))));
  } else {
    // Without timestamps, group ~2 minutes of speech into a paragraph.
    const paras = [];
    for (let i = 0; i < blocks.length; i += 4) paras.push(blocks.slice(i, i + 4).map((c) => c.text).join(" "));
    box.className = "plain";
    box.replaceChildren(...paras.map((t) => el("p", { textContent: t })));
  }
}

const markdown = () => buildMarkdown(video, { timestamps: $("timestamps").checked, summary, cards });

function cardNode(c) {
  return el(
    "article",
    { className: "card" },
    el("a", { className: "card-time", href: videoUrl(id, c.start), target: "_blank", rel: "noopener", textContent: `${fmtTime(c.start)} – ${fmtTime(c.end)}` }),
    el("h3", { textContent: c.title }),
    c.points.length ? el("ul", {}, ...c.points.map((p) => el("li", { textContent: p }))) : "",
    el("details", {}, el("summary", { textContent: "Transcript" }), el("p", { textContent: c.text })),
  );
}

function renderCards() {
  $("cards").replaceChildren(...cards.map(cardNode));
  $("cards-empty").hidden = cards.length > 0 || !$("cards-status").hidden;
}

function showView(view) {
  for (const b of $("views").querySelectorAll("button")) b.classList.toggle("on", b.dataset.view === view);
  $("transcript").hidden = view !== "transcript";
  $("cards-view").hidden = view !== "cards";
  $("timestamps").parentElement.hidden = view !== "transcript";
  chrome.storage.local.set({ view });
}

async function load() {
  const stored = id && (await chrome.storage.session.get([videoKey(id), summaryKey(id)]));
  video = stored && stored[videoKey(id)];
  if (!video) {
    $("status").textContent = "This transcript has expired. Open the video and click yt-tools again.";
    return;
  }
  summary = stored[summaryKey(id)] || "";
  cards = (await chrome.storage.session.get(cardsKey(id)))[cardsKey(id)] || [];

  document.title = `${video.title || id} · Transcript`;
  $("title").textContent = video.title || id;
  $("title").href = videoUrl(id);
  $("meta").textContent = [
    video.channel,
    video.duration && fmtTime(video.duration),
    `${video.language} ${video.generated ? "auto-generated" : ""} captions`.replace("  ", " "),
  ]
    .filter(Boolean)
    .join(" · ");

  if (video.chapters.length) {
    $("chapters").replaceChildren(...video.chapters.map((c) => el("li", {}, tsLink(c.start), el("span", { textContent: c.title }))));
    $("chapters-section").hidden = false;
  }

  const prefs = await chrome.storage.local.get(["timestamps", "view"]);
  if (prefs.timestamps === false) $("timestamps").checked = false;

  renderSummary();
  renderTranscript();
  renderCards();
  const canMakeCards = (await cardsAvailability()) !== "unavailable";
  $("cards-tab").hidden = !canMakeCards && !cards.length;
  $("views").hidden = $("cards-tab").hidden;
  $("transcript-heading").hidden = !$("cards-tab").hidden;
  showView(prefs.view === "cards" && !$("cards-tab").hidden ? "cards" : "transcript");
  $("status").hidden = true;
  $("doc").hidden = false;
  $("actions").hidden = false;

  // A first-time model download needs a click, so only then show the buttons.
  const needsClick = (a) => a === "downloadable" || a === "downloading";
  if (!summary && needsClick(await summarizerAvailability(video.language))) $("summarize").hidden = false;
  autoGenerate();
}

let busy = false;

async function runSummary() {
  const status = $("summary-status");
  $("summarize").hidden = true;
  status.hidden = false;
  status.textContent = "Summarizing…";
  renderSummary();
  try {
    summary = await summarize(plainText(video.segments), video.language, (t) => (status.textContent = t));
    await chrome.storage.session.set({ [summaryKey(id)]: summary });
    status.hidden = true;
  } catch (e) {
    status.textContent = `Couldn't summarize: ${e.message || e}`;
    $("summarize").hidden = false;
  }
  renderSummary();
}

async function runCards() {
  const status = $("cards-status");
  const tab = $("cards-tab");
  status.hidden = false;
  status.textContent = "Making cards…";
  cards = [];
  renderCards();
  try {
    cards = await makeCards(
      video,
      (card, i, total) => {
        $("cards").append(cardNode(card));
        tab.textContent = `Cards · ${i + 1}/${total}`;
      },
      (t) => (status.textContent = t),
    );
    await chrome.storage.session.set({ [cardsKey(id)]: cards });
    status.hidden = true;
  } catch (e) {
    status.textContent = `Couldn't make cards: ${e.message || e}`;
    cards = [];
    $("cards").replaceChildren();
    $("cards-empty").hidden = false;
  }
  tab.textContent = "Cards";
}

/** Generate whatever is missing, summary first, as soon as the model is ready on this device. */
async function autoGenerate() {
  if (busy) return;
  busy = true;
  try {
    const [sumState, cardState] = await Promise.all([summarizerAvailability(video.language), cardsAvailability()]);
    const doSummary = !summary && sumState === "available";
    const doCards = !cards.length && cardState === "available";
    if (doCards && doSummary) {
      $("cards-status").hidden = false;
      $("cards-status").textContent = "Cards start right after the summary…";
      renderCards();
    }
    if (doSummary) await runSummary();
    if (doCards) await runCards();
  } finally {
    busy = false;
  }
}

async function runManually(task) {
  if (busy) return;
  busy = true;
  try {
    await task();
  } finally {
    busy = false;
  }
  autoGenerate(); // the model is downloaded now, so do the rest
}

$("timestamps").addEventListener("change", (e) => {
  chrome.storage.local.set({ timestamps: e.target.checked });
  renderTranscript();
});

$("copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText(markdown());
  flash($("copy"), "Copied");
});

$("summarize").addEventListener("click", () => runManually(runSummary));
$("make-cards").addEventListener("click", () => runManually(runCards));

$("views").addEventListener("click", (e) => {
  const view = e.target.dataset && e.target.dataset.view;
  if (view) showView(view);
});

load();
