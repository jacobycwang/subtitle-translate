(function initGoogleTranslate(globalScope) {
  "use strict";

  const ENDPOINT = "https://translate.googleapis.com/translate_a/t";
  const MAX_BATCH_CUES = 40;
  const MAX_BATCH_CHARS = 1600;

  function batchCues(cues) {
    const batches = [];
    let current = [];
    let currentChars = 0;
    for (const cue of cues) {
      const length = String(cue.text || "").length;
      if (current.length && (current.length >= MAX_BATCH_CUES || currentChars + length > MAX_BATCH_CHARS)) {
        batches.push(current);
        current = [];
        currentChars = 0;
      }
      current.push(cue);
      currentChars += length;
    }
    if (current.length) batches.push(current);
    return batches;
  }

  function buildUrl(cues, sourceLanguage, targetLanguage) {
    const params = new URLSearchParams({ client: "gtx", sl: sourceLanguage || "ja", tl: targetLanguage || "zh-TW" });
    for (const cue of cues) params.append("q", cue.text);
    return `${ENDPOINT}?${params}`;
  }

  function extractResponse(payload, cues) {
    const values = Array.isArray(payload) ? payload.flat(Number.POSITIVE_INFINITY).filter((item) => typeof item === "string") : [];
    return cues.map((cue, index) => ({ id: String(cue.id), translation: values[index] || cue.text }));
  }

  async function translateEpisode({ cues = [], sourceLanguage, targetLanguage }, request = fetch) {
    const translations = [];
    for (const batch of batchCues(cues)) {
      const response = await request(buildUrl(batch, sourceLanguage, targetLanguage));
      if (!response.ok) throw new Error(`Google 翻譯請求失敗（${response.status}）`);
      translations.push(...extractResponse(await response.json(), batch));
    }
    return translations;
  }

  const api = { ENDPOINT, MAX_BATCH_CUES, MAX_BATCH_CHARS, batchCues, buildUrl, extractResponse, translateEpisode };
  globalScope.GoogleTranslation = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof globalThis === "undefined" ? self : globalThis);
