// Turn a transcript into topic cards with Chrome's built-in Prompt API (Gemini Nano, on device).

const LANG_OPTS = {
  expectedInputs: [{ type: "text", languages: ["en"] }],
  expectedOutputs: [{ type: "text", languages: ["en"] }],
};

const SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "3-7 word heading for this part of the video" },
    points: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 4 },
  },
  required: ["title", "points"],
};

const SYSTEM =
  "You turn one section of a YouTube video transcript into a study card. " +
  "Give a short, specific heading (not 'Introduction' unless it really is one) and 2-4 key points. " +
  "Each point is one plain sentence under 20 words, stating what the speaker says or shows. " +
  "Attribute opinions to the speaker. Do not invent anything that isn't in the transcript.";

/** "unavailable" | "downloadable" | "downloading" | "available" */
export async function cardsAvailability() {
  if (!("LanguageModel" in self)) return "unavailable";
  try {
    return await LanguageModel.availability(LANG_OPTS);
  } catch {
    return "unavailable";
  }
}

/**
 * Split the video into sections: chapters when it has them (long chapters are cut
 * into ~5-minute pieces), otherwise ~3-minute windows. Returns [{start, end, text}].
 */
export function sections(video) {
  const segs = video.segments;
  const end = video.duration || (segs.length ? segs[segs.length - 1].start + segs[segs.length - 1].duration : 0);
  let bounds;
  if (video.chapters.length > 1) {
    bounds = [];
    video.chapters.forEach((c, i) => {
      const stop = i + 1 < video.chapters.length ? video.chapters[i + 1].start : end;
      const n = Math.max(1, Math.round((stop - c.start) / 300));
      for (let k = 0; k < n; k++) bounds.push({ start: c.start + ((stop - c.start) * k) / n, chapter: k === 0 ? c.title : "" });
    });
  } else {
    bounds = [];
    for (let t = 0; t < Math.max(end, 1); t += 180) bounds.push({ start: t, chapter: "" });
  }
  const out = bounds.map((b, i) => ({ start: b.start, end: i + 1 < bounds.length ? bounds[i + 1].start : end, chapter: b.chapter, text: [] }));
  let j = 0;
  for (const s of segs) {
    while (j + 1 < out.length && s.start >= out[j + 1].start) j++;
    out[j].text.push(s.text.replace(/\n/g, " ").trim());
  }
  return out
    .map((s) => ({ ...s, text: s.text.join(" ") }))
    .filter((s) => s.text);
}

/**
 * Generate cards one section at a time. onCard(card, index, total) fires as each one
 * is ready so the page can render progressively; onProgress(text) reports status.
 */
export async function makeCards(video, onCard, onProgress) {
  const parts = sections(video);
  const base = await LanguageModel.create({
    ...LANG_OPTS,
    initialPrompts: [{ role: "system", content: SYSTEM }],
    monitor(m) {
      m.addEventListener("downloadprogress", (e) =>
        onProgress(`Downloading Chrome's model… ${Math.round(e.loaded * 100)}%`),
      );
    },
  });
  const cards = [];
  try {
    for (const [i, part] of parts.entries()) {
      onProgress(`Making card ${i + 1} of ${parts.length}…`);
      const session = await base.clone();
      let card;
      try {
        const hint = part.chapter ? `The video's own chapter title here is "${part.chapter}".\n\n` : "";
        const raw = await session.prompt(`${hint}Video: ${video.title}\n\nTranscript section:\n${part.text}`, {
          responseConstraint: SCHEMA,
        });
        const parsed = JSON.parse(raw);
        card = { start: part.start, end: part.end, title: parsed.title, points: parsed.points, text: part.text };
      } catch {
        // Keep the section even if the model fails on it; the raw text is still useful.
        card = { start: part.start, end: part.end, title: part.chapter || "Untitled section", points: [], text: part.text };
      } finally {
        session.destroy();
      }
      cards.push(card);
      onCard(card, i, parts.length);
    }
  } finally {
    base.destroy();
  }
  return cards;
}
