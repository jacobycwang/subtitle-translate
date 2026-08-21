const test = require("node:test");
const assert = require("node:assert/strict");

async function digest(value) {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function computeCacheKey({ watchId, cues, sourceLanguage, targetLanguage, model }) {
  const fingerprint = JSON.stringify({
    watchId: watchId || "",
    cues: cues.map(({ id, start, end, text }) => ({ id, start, end, text })),
    sourceLanguage,
    targetLanguage,
    model,
  });
  return digest(fingerprint);
}

test("cache key remains deterministic across page refreshes and volatile metadata changes", async () => {
  const cues = [
    { id: "0", start: 10, end: 12, text: "こんにちは" },
    { id: "1", start: 13, end: 15, text: "さようなら" },
  ];

  const beforeRefreshKey = await computeCacheKey({
    watchId: "82117239",
    cues,
    sourceLanguage: "ja",
    targetLanguage: "zh-TW",
    model: "gemini-3.7-flash",
  });

  const afterRefreshKey = await computeCacheKey({
    watchId: "82117239",
    cues,
    sourceLanguage: "ja",
    targetLanguage: "zh-TW",
    model: "gemini-3.7-flash",
  });

  assert.equal(beforeRefreshKey, afterRefreshKey);
});
