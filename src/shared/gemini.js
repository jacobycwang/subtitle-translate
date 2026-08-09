(function initGemini(globalScope) {
  "use strict";

  const MODEL_NAMES = Object.freeze(["gemini-3.6-flash", "gemini-3.1-pro-preview"]);
  const MAX_BATCH_CUES = 64;

  function buildEpisodePrompt({ cues, targetCues = cues, metadata = {}, sourceLanguage = "ja", targetLanguage = "zh-TW" }) {
    const transcript = cues.map(({ id, start, end, text }) => ({ id, start, end, text }));
    const targetIds = targetCues.map(({ id }) => String(id));
    return [
      "Read the COMPLETE episode subtitle transcript as one coherent work, then translate only the target cues listed below.",
      `Source language: ${sourceLanguage}. Target language: ${targetLanguage} (Traditional Chinese as used in Taiwan).`,
      "Preserve each target cue id exactly. Return one translation for every target cue in the same order.",
      "Use the full episode to keep names, pronouns, terminology, jokes, honorific intent, and running references consistent.",
      "Prefer natural, concise spoken zh-TW that fits subtitle timing. Do not add explanations, censor language, or merge cue ids.",
      "Show metadata (possibly incomplete):",
      JSON.stringify(metadata),
      "Complete timed transcript:",
      JSON.stringify(transcript),
      "Target cue ids to translate in this batch:",
      JSON.stringify(targetIds),
    ].join("\n");
  }

  function buildRequest(input, targetCues = input.cues) {
    return {
      systemInstruction: {
        parts: [{ text: "You are a professional Japanese-to-Traditional-Chinese audiovisual translator and continuity editor." }],
      },
      contents: [{ role: "user", parts: [{ text: buildEpisodePrompt({ ...input, targetCues }) }] }],
      generationConfig: {
        temperature: 0.25,
        maxOutputTokens: 32768,
        responseMimeType: "application/json",
        responseSchema: {
          type: "ARRAY",
          minItems: targetCues.length,
          maxItems: targetCues.length,
          items: {
            type: "OBJECT",
            properties: {
              id: { type: "STRING" },
              translation: { type: "STRING" },
            },
            required: ["id", "translation"],
          },
        },
      },
    };
  }

  function extractResponse(payload) {
    const text = payload?.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("");
    if (!text) {
      const reason = payload?.promptFeedback?.blockReason || payload?.error?.message || "Gemini returned no translation";
      throw new Error(reason);
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = JSON.parse(text.replace(/^```(?:json)?\s*/u, "").replace(/\s*```$/u, ""));
    }
    if (!Array.isArray(parsed)) throw new Error("Gemini response was not a subtitle array");
    return parsed.map((item) => ({ id: String(item.id), translation: String(item.translation || "").trim() }));
  }

  function validateTranslations(translations, cues) {
    const expectedIds = cues.map(({ id }) => String(id));
    const returnedIds = translations.map(({ id }) => id);
    const exactMatch = expectedIds.length === returnedIds.length && expectedIds.every((id, index) => id === returnedIds[index]);
    if (!exactMatch || translations.some(({ translation }) => !translation)) {
      throw new Error("Gemini returned incomplete, duplicate, reordered, or unexpected cue ids");
    }
    return translations;
  }

  async function translateEpisode({ apiKey, model, ...input }, request = fetch) {
    if (!apiKey) throw new Error("Missing Gemini API key. Open extension settings to add one.");
    if (!MODEL_NAMES.includes(model)) throw new Error(`Unsupported Gemini model: ${model}`);
    const translations = [];
    for (let index = 0; index < input.cues.length; index += MAX_BATCH_CUES) {
      const targetCues = input.cues.slice(index, index + MAX_BATCH_CUES);
      const response = await request(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify(buildRequest(input, targetCues)),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message || `Gemini request failed (${response.status})`);
      translations.push(...validateTranslations(extractResponse(payload), targetCues));
    }
    return translations;
  }

  const api = { MODEL_NAMES, MAX_BATCH_CUES, buildEpisodePrompt, buildRequest, extractResponse, validateTranslations, translateEpisode };
  globalScope.GeminiTranslation = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof globalThis === "undefined" ? self : globalThis);
