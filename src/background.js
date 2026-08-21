importScripts("config.js", "shared/settings.js", "shared/gemini.js", "shared/google-translate.js");

const CACHE_INDEX_KEY = "translationCacheIndex";
const CACHE_PREFIX = "translationCache:";
const MAX_CACHE_ENTRIES = 8;

async function getSettings() {
  const stored = await chrome.storage.local.get("settings");
  return SubtitleSettings.mergeSettings(stored.settings);
}

async function digest(value) {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function getCached(cacheKey) {
  const key = `${CACHE_PREFIX}${cacheKey}`;
  const stored = await chrome.storage.local.get(key);
  return stored[key] || null;
}

async function removeCached(cacheKey) {
  const stored = await chrome.storage.local.get(CACHE_INDEX_KEY);
  const previous = Array.isArray(stored[CACHE_INDEX_KEY]) ? stored[CACHE_INDEX_KEY] : [];
  await chrome.storage.local.remove(`${CACHE_PREFIX}${cacheKey}`);
  await chrome.storage.local.set({ [CACHE_INDEX_KEY]: previous.filter((item) => item !== cacheKey) });
}

async function setCached(cacheKey, translations) {
  const key = `${CACHE_PREFIX}${cacheKey}`;
  const stored = await chrome.storage.local.get(CACHE_INDEX_KEY);
  const previous = Array.isArray(stored[CACHE_INDEX_KEY]) ? stored[CACHE_INDEX_KEY] : [];
  const nextIndex = [cacheKey, ...previous.filter((item) => item !== cacheKey)].slice(0, MAX_CACHE_ENTRIES);
  const expired = previous.filter((item) => !nextIndex.includes(item));
  await chrome.storage.local.set({ [key]: translations, [CACHE_INDEX_KEY]: nextIndex });
  if (expired.length) await chrome.storage.local.remove(expired.map((item) => `${CACHE_PREFIX}${item}`));
}

async function checkCache(message) {
  const settings = await getSettings();
  const model = message.model || settings.model;
  const watchId = message.watchId || "";
  const fingerprint = JSON.stringify({
    watchId,
    cues: message.cues.map(({ id, start, end, text }) => ({ id, start, end, text })),
    sourceLanguage: settings.sourceLanguage,
    targetLanguage: settings.targetLanguage,
    engine: settings.engine,
    model,
  });
  const cacheKey = await digest(fingerprint);
  const cached = await getCached(cacheKey);
  if (cached) {
    try {
      const translations = GeminiTranslation.validateTranslations(cached, message.cues);
      return { cached: true, translations, cacheKey };
    } catch {
      await removeCached(cacheKey);
    }
  }
  return { cached: false };
}

async function runTranslation(settings, model, message) {
  const input = {
    cues: message.cues,
    metadata: message.metadata,
    sourceLanguage: settings.sourceLanguage,
    targetLanguage: settings.targetLanguage,
  };
  if (settings.engine === "google") return GoogleTranslation.translateEpisode(input);
  return GeminiTranslation.translateEpisode({ ...input, apiKey: settings.apiKey || globalThis.BUILD_CONFIG?.geminiApiKey, model });
}

async function translate(message) {
  const settings = await getSettings();
  const model = message.model || settings.model;
  const watchId = message.watchId || "";
  const fingerprint = JSON.stringify({
    watchId,
    cues: message.cues.map(({ id, start, end, text }) => ({ id, start, end, text })),
    sourceLanguage: settings.sourceLanguage,
    targetLanguage: settings.targetLanguage,
    engine: settings.engine,
    model,
  });
  if (message.live) return { translations: await runTranslation(settings, model, message), cached: false };

  const cacheKey = await digest(fingerprint);
  if (!message.force) {
    const cached = await getCached(cacheKey);
    if (cached) {
      try {
        return { translations: GeminiTranslation.validateTranslations(cached, message.cues), cached: true, cacheKey };
      } catch {
        await removeCached(cacheKey);
      }
    }
  }

  const translations = await runTranslation(settings, model, message);
  await setCached(cacheKey, translations);
  return { translations, cached: false, cacheKey };
}

async function handleMessage(message) {
  if (message?.type === "GET_SETTINGS") return { settings: await getSettings() };
  if (message?.type === "CHECK_CACHE") return checkCache(message);
  if (message?.type === "TRANSLATE_EPISODE") return translate(message);
  if (message?.type === "HAS_BUILD_API_KEY") return { hasKey: Boolean(globalThis.BUILD_CONFIG?.geminiApiKey) };
  throw new Error(`Unknown extension message: ${message?.type || "empty"}`);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!new Set(["GET_SETTINGS", "CHECK_CACHE", "TRANSLATE_EPISODE", "HAS_BUILD_API_KEY"]).has(message?.type)) return false;
  handleMessage(message)
    .then((result) => sendResponse({ ok: true, ...result }))
    .catch((error) => sendResponse({ ok: false, error: error.message }));
  return true;
});
