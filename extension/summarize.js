// On-device summary with Chrome's built-in Summarizer API (Gemini Nano).

const OUTPUT_LANGS = ["en", "es", "ja"];

function options(lang, length) {
  const l = OUTPUT_LANGS.includes(lang) ? lang : "en";
  return {
    type: "key-points",
    format: "markdown",
    length,
    expectedInputLanguages: [l],
    outputLanguage: l,
    sharedContext: "A transcript of a YouTube video.",
  };
}

/** "unavailable" | "downloadable" | "downloading" | "available" */
export async function summarizerAvailability(lang) {
  if (!("Summarizer" in self)) return "unavailable";
  try {
    return await Summarizer.availability(options(lang, "medium"));
  } catch {
    return "unavailable";
  }
}

/** Split text into pieces that fit the model's input quota (sentence-ish boundaries). */
async function split(summarizer, text) {
  const quota = summarizer.inputQuota || 4000;
  let size = Math.max(1000, Math.floor(quota * 2.5)); // rough chars per token, verified below
  for (;;) {
    const pieces = [];
    for (let i = 0; i < text.length; ) {
      let end = Math.min(text.length, i + size);
      if (end < text.length) {
        const dot = text.lastIndexOf(". ", end);
        if (dot > i + size / 2) end = dot + 1;
      }
      pieces.push(text.slice(i, end).trim());
      i = end;
    }
    const usage = await summarizer.measureInputUsage(pieces[0]);
    if (usage <= quota * 0.9 || size <= 1000) return pieces;
    size = Math.floor(size * 0.6);
  }
}

/**
 * Summarize a transcript. Long transcripts are summarized in sections, then the
 * section summaries are summarized again. onProgress(text) reports status.
 */
export async function summarize(text, lang, onProgress) {
  const create = (length) =>
    Summarizer.create({
      ...options(lang, length),
      monitor(m) {
        m.addEventListener("downloadprogress", (e) =>
          onProgress(`Downloading Chrome's model… ${Math.round(e.loaded * 100)}%`),
        );
      },
    });

  const final = await create("medium");
  try {
    if ((await final.measureInputUsage(text)) <= final.inputQuota) {
      onProgress("Summarizing…");
      return await final.summarize(text);
    }
    const partial = await create("short");
    try {
      let pieces = await split(partial, text);
      while (pieces.length > 1) {
        const notes = [];
        for (const [i, piece] of pieces.entries()) {
          onProgress(`Summarizing part ${i + 1} of ${pieces.length}…`);
          notes.push(await partial.summarize(piece));
        }
        const joined = notes.join("\n");
        if ((await final.measureInputUsage(joined)) <= final.inputQuota) {
          onProgress("Combining…");
          return await final.summarize(joined, {
            context: "These are notes on consecutive sections of one video, in order.",
          });
        }
        pieces = await split(partial, joined);
      }
      return await final.summarize(pieces[0]);
    } finally {
      partial.destroy();
    }
  } finally {
    final.destroy();
  }
}
