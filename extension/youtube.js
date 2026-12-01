// Runs inside the YouTube tab (via chrome.scripting.executeScript), so requests come from
// youtube.com on the user's own connection. Must be self-contained: no imports or outer variables.
// Mirrors youtube-transcript-api: ask the innertube player endpoint as the ANDROID client, whose
// caption URLs work without the proof-of-origin token the web client now needs.
export async function fetchVideoInPage(videoId, preferredLangs) {
  const cfg = (k) => (window.ytcfg && window.ytcfg.get && window.ytcfg.get(k)) || null;
  const apiKey = cfg("INNERTUBE_API_KEY");
  let player = null;
  let error = null;

  if (apiKey) {
    try {
      const r = await fetch(`/youtubei/v1/player?key=${apiKey}&prettyPrint=false`, {
        method: "POST",
        credentials: "omit",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          context: { client: { clientName: "ANDROID", clientVersion: "20.10.38" } },
          videoId,
        }),
      });
      if (r.ok) player = await r.json();
      else error = `YouTube returned ${r.status}`;
    } catch (e) {
      error = String(e);
    }
  }
  // Fallback: the web player data already on the page (only valid if it is for this video).
  const pagePlayer = window.ytInitialPlayerResponse;
  const pageMatches = pagePlayer && pagePlayer.videoDetails && pagePlayer.videoDetails.videoId === videoId;
  if (!player && pageMatches) player = pagePlayer;
  if (!player) return { error: error || "Couldn't read this video from YouTube." };

  const details = player.videoDetails || (pageMatches ? pagePlayer.videoDetails : {}) || {};
  const tracks =
    (player.captions && player.captions.playerCaptionsTracklistRenderer &&
      player.captions.playerCaptionsTracklistRenderer.captionTracks) || [];
  const status = player.playabilityStatus && player.playabilityStatus.status;
  if (!tracks.length) {
    return {
      noCaptions: status === "OK" || !status,
      error: status && status !== "OK" ? player.playabilityStatus.reason || status : null,
      details,
    };
  }

  // Preferred language: manual before auto-generated; otherwise any track, manual first.
  const isGen = (t) => t.kind === "asr";
  let track = null;
  for (const lang of preferredLangs) {
    track =
      tracks.find((t) => t.languageCode === lang && !isGen(t)) ||
      tracks.find((t) => t.languageCode === lang);
    if (track) break;
  }
  if (!track) track = [...tracks].sort((a, b) => isGen(a) - isGen(b))[0];

  const r = await fetch(track.baseUrl.replace("&fmt=srv3", ""), { credentials: "omit" });
  const xml = r.ok ? await r.text() : "";
  return {
    details: {
      title: details.title || "",
      channel: details.author || "",
      description: details.shortDescription || "",
      duration: Number(details.lengthSeconds || 0),
    },
    language: track.languageCode,
    generated: isGen(track),
    xml,
  };
}
