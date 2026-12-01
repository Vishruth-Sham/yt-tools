import { buildMarkdown, chunks, fmtTime, plainText, summaryPoints, videoUrl } from "./format.js";
import { flash, summaryKey, videoKey } from "./actions.js";
import { summarize, summarizerAvailability } from "./summarize.js";
import { cardsAvailability, makeCards } from "./cards.js";
import { MODELS, generateWithCli, installedClis, modelLabel } from "./ai.js";

const $ = (id) => document.getElementById(id);
const id = new URLSearchParams(location.search).get("id");

let video = null;
let summary = "";
let cards = [];
const cardsKey = (id) => `cards:${id}`;
const madeByKey = (id) => `madeby:${id}`; // which model made the cached summary and cards

let model = "chrome";
let clis = null; // {claude, codex, gemini} when the native helper is installed
let nano = { summary: "unavailable", cards: "unavailable" };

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
}

const usable = (m) => (m === "chrome" ? nano.summary !== "unavailable" || nano.cards !== "unavailable" : !!(clis && clis[m]));

function renderModelPicker() {
  const select = $("model");
  select.replaceChildren(
    ...MODELS.map((m) => {
      let label = m.label;
      if (m.id !== "chrome" && !usable(m.id)) label += clis ? " (not installed)" : " (run yt-tools install-host)";
      if (m.id === "chrome" && !usable(m.id)) label += " (not supported here)";
      return el("option", { value: m.id, textContent: label, disabled: !usable(m.id), selected: m.id === model });
    }),
  );
  select.parentElement.hidden = !MODELS.some((m) => usable(m.id));
}

function renderAiChrome() {
  $("cards-tab").hidden = !usable(model) && !cards.length;
  $("views").hidden = $("cards-tab").hidden;
  $("transcript-heading").hidden = !$("cards-tab").hidden;
  $("cards-empty-hint").textContent =
    model === "chrome"
      ? "Each card covers a few minutes with a heading and key points. Runs on your device with Chrome's built-in model."
      : `Each card covers a topic with a heading and key points, written by ${modelLabel(model)} through its CLI. The transcript is sent to ${modelLabel(model)}.`;
  // On-device: a first-time model download needs a click, so only then show the button.
  const needsClick = (a) => a === "downloadable" || a === "downloading";
  $("summarize").hidden = !(model === "chrome" && !summary && needsClick(nano.summary));
}

async function load() {
  const stored = id && (await chrome.storage.session.get([videoKey(id), summaryKey(id), cardsKey(id), madeByKey(id)]));
  video = stored && stored[videoKey(id)];
  if (!video) {
    $("status").textContent = "This transcript has expired. Open the video and click yt-tools again.";
    return;
  }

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

  const prefs = await chrome.storage.local.get(["timestamps", "model"]);
  if (prefs.timestamps === false) $("timestamps").checked = false;

  let sumState, cardState;
  [clis, sumState, cardState] = await Promise.all([installedClis(), summarizerAvailability(video.language), cardsAvailability()]);
  nano = { summary: sumState, cards: cardState };
  // Chrome on-device unless the user picked something else (in settings or here).
  model = prefs.model && usable(prefs.model) ? prefs.model : "chrome";

  // Only reuse a cached summary and cards if the chosen model made them.
  if ((stored[madeByKey(id)] || "chrome") === model) {
    summary = stored[summaryKey(id)] || "";
    cards = stored[cardsKey(id)] || [];
  }

  renderSummary();
  renderTranscript();
  renderCards();
  renderModelPicker();
  renderAiChrome();
  showView("transcript");
  $("status").hidden = true;
  $("doc").hidden = false;
  $("actions").hidden = false;
  autoGenerate();
}

let busy = false;

function setBusy(value) {
  busy = value;
  $("model").disabled = value;
}

async function saveResults() {
  await chrome.storage.session.set({ [summaryKey(id)]: summary, [cardsKey(id)]: cards, [madeByKey(id)]: model });
}

async function runSummary() {
  const status = $("summary-status");
  $("summarize").hidden = true;
  status.hidden = false;
  status.textContent = "Summarizing…";
  renderSummary();
  try {
    summary = await summarize(plainText(video.segments), video.language, (t) => (status.textContent = t));
    await saveResults();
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
    await saveResults();
    status.hidden = true;
  } catch (e) {
    status.textContent = `Couldn't make cards: ${e.message || e}`;
    cards = [];
    $("cards").replaceChildren();
    $("cards-empty").hidden = false;
  }
  tab.textContent = "Cards";
}

/** A local CLI writes the summary and the cards in one call. */
async function runCli() {
  const name = modelLabel(model);
  const statuses = [$("summary-status"), $("cards-status")];
  for (const s of statuses) {
    s.hidden = false;
    s.textContent = `${name} is reading the transcript…`;
  }
  summary = "";
  cards = [];
  renderSummary();
  renderCards();
  $("cards-tab").textContent = "Cards · …";
  try {
    ({ summary, cards } = await generateWithCli(model, video));
    await saveResults();
    for (const s of statuses) s.hidden = true;
  } catch (e) {
    for (const s of statuses) s.textContent = `${name} couldn't do it: ${e.message || e}`;
  }
  $("cards-tab").textContent = "Cards";
  renderSummary();
  renderCards();
  if (!cards.length) $("cards-empty").hidden = false; // offers "Make cards" to try again
}

/** Generate whatever is missing as soon as the chosen model is ready. */
async function autoGenerate() {
  if (busy) return;
  setBusy(true);
  try {
    if (model !== "chrome") {
      if ((!summary || !cards.length) && usable(model)) await runCli();
      return;
    }
    const doSummary = !summary && nano.summary === "available";
    const doCards = !cards.length && nano.cards === "available";
    if (doCards && doSummary) {
      $("cards-status").hidden = false;
      $("cards-status").textContent = "Cards start right after the summary…";
      renderCards();
    }
    if (doSummary) await runSummary();
    if (doCards) await runCards();
  } finally {
    setBusy(false);
  }
}

async function runManually(task) {
  if (busy) return;
  setBusy(true);
  try {
    await task();
  } finally {
    setBusy(false);
  }
  if (model === "chrome") {
    // The on-device model is downloaded now, so do the rest.
    [nano.summary, nano.cards] = await Promise.all([summarizerAvailability(video.language), cardsAvailability()]);
    autoGenerate();
  }
}

$("timestamps").addEventListener("change", (e) => {
  chrome.storage.local.set({ timestamps: e.target.checked });
  renderTranscript();
});

$("copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText(markdown());
  flash($("copy"), "Copied");
});

$("summarize").addEventListener("click", () => runManually(model === "chrome" ? runSummary : runCli));
$("make-cards").addEventListener("click", () => runManually(model === "chrome" ? runCards : runCli));

$("model").addEventListener("change", async (e) => {
  model = e.target.value;
  chrome.storage.local.set({ model });
  summary = "";
  cards = [];
  for (const s of [$("summary-status"), $("cards-status")]) s.hidden = true;
  await chrome.storage.session.remove([summaryKey(id), cardsKey(id), madeByKey(id)]);
  renderSummary();
  renderCards();
  renderAiChrome();
  autoGenerate();
});

$("views").addEventListener("click", (e) => {
  const view = e.target.dataset && e.target.dataset.view;
  if (view) showView(view);
});

load();
