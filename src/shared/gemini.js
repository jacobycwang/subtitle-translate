(function initGemini(globalScope) {
  "use strict";

  const MODEL_NAMES = Object.freeze(["gemini-3.7-flash", "gemini-3.1-pro-preview"]);
  const MAX_BATCH_CUES = 64;

  function buildEpisodePrompt({ cues, targetCues = cues, metadata = {}, sourceLanguage = "ja", targetLanguage = "zh-TW" }) {
    const transcript = cues.map(({ id, start, end, text }) => ({ id: String(id), start, end, text }));
    const targetItems = targetCues.map(({ id, start, end, text }) => ({ id: String(id), start, end, text }));
    return [
      "Read the COMPLETE episode subtitle transcript for full continuity and context, then translate each cue in the TARGET CUES list below.",
      `Source language: ${sourceLanguage}. Target language: ${targetLanguage} (Traditional Chinese as used in Taiwan).`,
      "",
      "CRITICAL 1-TO-1 SUBTITLE ALIGNMENT RULES:",
      "1. You MUST translate EVERY SINGLE target cue in the `Target cues to translate in this batch` list. The output array MUST contain exactly one translation object per target cue.",
      "2. Preserve each target cue `id` exactly. Return translations in the exact same order as the target cues list.",
      "3. NEVER combine, merge, or collapse multiple cues into one. If a spoken sentence spans multiple cues, split the Traditional Chinese translation across those cues so each cue matches its timing.",
      "4. NEVER skip or drop any cue. Translate all sound effects, ambient sounds, speaker names, sighs, laughter, and short utterances (e.g. 『（ため息）』 -> 『（嘆氣）』, 『（笑い声）』 -> 『（笑聲）』, 『（足音）』 -> 『（腳步聲）』, 『あっ』 -> 『啊』, 『…』 -> 『…』).",
      "5. Each returned object must have `id` (matching the target cue `id`) and `translation` (the translated text for that specific cue).",
      "6. Use the complete episode transcript for character voices, terminology, jokes, and running narrative context.",
      "7. Prefer natural, concise spoken zh-TW that fits subtitle reading speed.",
      "",
      "Show metadata (possibly incomplete):",
      JSON.stringify(metadata),
      "",
      "Complete timed transcript (for continuity and full-context reference):",
      JSON.stringify(transcript),
      "",
      "Target cues to translate in this batch (translate every cue in this list 1-to-1):",
      JSON.stringify(targetItems),
    ].join("\n");
  }

  function buildRequest(input, targetCues = input.cues) {
    return {
      systemInstruction: {
        parts: [
          {
            text:
              "You are an expert Japanese-to-Taiwan Traditional Chinese (zh-TW) audiovisual translator and subtitle continuity editor. " +
              "Translate dialogue, emotion, and sound cues with concise, natural spoken Taiwan Traditional Chinese while strictly maintaining exact 1-to-1 subtitle cue correspondence without merging, dropping, or shifting any cue.",
          },
        ],
      },
      contents: [{ role: "user", parts: [{ text: buildEpisodePrompt({ ...input, targetCues }) }] }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 32768,
        thinkingConfig: { thinkingLevel: "high" },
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
    return parsed.map((item) => ({ id: String(item?.id ?? ""), translation: String(item?.translation || "").trim() }));
  }

  function validateTranslations(translations, cues) {
    if (!Array.isArray(translations) || !Array.isArray(cues)) {
      throw new Error("Invalid translations or cues");
    }

    const expectedIds = cues.map(({ id }) => String(id));
    const expectedIdSet = new Set(expectedIds);

    // Check if the model returned batch-relative 0-based local indexing (e.g. "0", "1", ... instead of "64", "65", ...)
    const returnedIds = translations.map((item) => String(item?.id ?? ""));
    const isLocalIndexing =
      expectedIds[0] !== "0" &&
      translations.length === cues.length &&
      returnedIds.every((id, idx) => id === String(idx)) &&
      !returnedIds.some((id) => expectedIdSet.has(id));

    const translationMap = new Map();
    translations.forEach((item, index) => {
      const id = isLocalIndexing ? expectedIds[index] : String(item?.id ?? "");
      const text = String(item?.translation || "").trim();
      if (id && text) {
        if (!translationMap.has(id)) {
          translationMap.set(id, text);
        }
      }
    });

    // If no direct ID match but array length matches exactly, fallback to 1-to-1 positional matching
    if (translationMap.size === 0 && translations.length === cues.length) {
      translations.forEach((item, index) => {
        const text = String(item?.translation || "").trim();
        if (text) {
          translationMap.set(expectedIds[index], text);
        }
      });
    }

    // Require at least one valid translation match; otherwise reject invalid payload
    const matchedCount = expectedIds.filter((id) => translationMap.has(id)).length;
    if (cues.length > 0 && matchedCount === 0) {
      throw new Error("Gemini returned incomplete, duplicate, reordered, or unexpected cue ids");
    }

    // Construct aligned 1-to-1 translations preserving exact cue ID and timing order
    return cues.map((cue) => {
      const id = String(cue.id);
      const translation = translationMap.get(id) || cue.text;
      return { id, translation };
    });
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
