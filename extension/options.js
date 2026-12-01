import { MODELS, installedClis } from "./ai.js";
import { summarizerAvailability } from "./summarize.js";
import { cardsAvailability } from "./cards.js";

const $ = (id) => document.getElementById(id);

const DESCRIPTIONS = {
  chrome: "Gemini Nano, on your computer. Nothing leaves the browser.",
  claude: "Claude Code CLI. The transcript is sent to Anthropic.",
  codex: "Codex CLI. The transcript is sent to OpenAI.",
  gemini: "Gemini CLI or Antigravity. The transcript is sent to Google.",
};

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

async function load() {
  const [clis, sum, cards, prefs] = await Promise.all([
    installedClis(),
    summarizerAvailability("en"),
    cardsAvailability(),
    chrome.storage.local.get("model"),
  ]);
  const usable = (m) => (m === "chrome" ? sum !== "unavailable" || cards !== "unavailable" : !!(clis && clis[m]));
  const current = prefs.model || "chrome";

  $("models").replaceChildren(
    ...MODELS.map((m) => {
      let desc = DESCRIPTIONS[m.id];
      if (!usable(m.id)) {
        desc = m.id === "chrome" ? "Not supported by this Chrome or computer." : clis ? "Not installed." : "Needs the yt-tools helper.";
      }
      const input = el("input", { type: "radio", name: "model", value: m.id, checked: m.id === current, disabled: !usable(m.id) });
      return el("label", { className: "model" }, input, el("span", {}, el("div", { className: "model-name", textContent: m.label }), el("div", { className: "model-desc", textContent: desc })));
    }),
  );
  $("helper-note").hidden = !!clis;
}

$("models").addEventListener("change", async (e) => {
  await chrome.storage.local.set({ model: e.target.value });
  $("saved").textContent = "Saved";
  setTimeout(() => ($("saved").textContent = ""), 1500);
});

load();
