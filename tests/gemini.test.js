const test = require("node:test");
const assert = require("node:assert/strict");
const { buildEpisodePrompt, buildRequest, extractResponse, translateEpisode } = require("../src/shared/gemini.js");

const episode = {
  cues: [
    { id: "7", start: 12.4, end: 14.9, text: "先生はまだ来ていない。" },
    { id: "19", start: 48.2, end: 51.6, text: "じゃあ、先に始めよう。" },
    { id: "42", start: 173.7, end: 176.1, text: "あの約束、覚えてる？" },
  ],
  metadata: { title: "架空作品", episode: "第八話", description: "昔の約束が再び三人を結ぶ。" },
  sourceLanguage: "ja",
  targetLanguage: "zh-TW",
};

test("prompt injects metadata and the complete timed episode transcript", () => {
  const prompt = buildEpisodePrompt(episode);
  assert.match(prompt, /COMPLETE episode/u);
  assert.match(prompt, /第八話/u);
  assert.match(prompt, /あの約束/u);
  assert.match(prompt, /Target cues to translate in this batch/u);
  assert.ok((prompt.match(/"id":/gu) || []).length >= 3);
});

test("request requires structured one-to-one subtitle output", () => {
  const request = buildRequest(episode);
  assert.equal(request.generationConfig.responseMimeType, "application/json");
  assert.deepEqual(request.generationConfig.responseSchema.items.required, ["id", "translation"]);
  assert.equal(request.generationConfig.responseSchema.minItems, episode.cues.length);
  assert.equal(request.generationConfig.responseSchema.maxItems, episode.cues.length);
  assert.equal(request.generationConfig.maxOutputTokens, 32768);
  assert.equal(request.generationConfig.thinkingConfig.thinkingLevel, "high");
});

test("translateEpisode sends the selected model and parses fenced fallback JSON", async () => {
  let calledUrl;
  const translations = await translateEpisode(
    { apiKey: "test-key", model: "gemini-3.7-flash", ...episode },
    async (url) => {
      calledUrl = url;
      return {
        ok: true,
        json: async () => ({
          candidates: [{
            content: {
              parts: [{ text: '```json\n[{"id":"7","translation":"老師還沒來。"},{"id":"19","translation":"那我們先開始吧。"},{"id":"42","translation":"還記得那個約定嗎？"}]\n```' }],
            },
          }],
        }),
      };
    },
  );
  assert.match(calledUrl, /gemini-3\.7-flash:generateContent$/u);
  assert.equal(translations.length, 3);
  assert.deepEqual(translations[0], { id: "7", translation: "老師還沒來。" });
});

test("validateTranslations aligns cues by id and prevents subtitle time shifts", async () => {
  // Missing cue 42 in response: cues 7 and 19 get translations, cue 42 gets fallback, NO shift occurs
  const partialResponse = [{ id: "7", translation: "老師還沒來。" }, { id: "19", translation: "先開始吧。" }];
  const partialResult = await translateEpisode(
    { apiKey: "test-key", model: "gemini-3.7-flash", ...episode },
    async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(partialResponse) }] } }] }) }),
  );
  assert.equal(partialResult.length, 3);
  assert.deepEqual(partialResult[0], { id: "7", translation: "老師還沒來。" });
  assert.deepEqual(partialResult[1], { id: "19", translation: "先開始吧。" });
  assert.deepEqual(partialResult[2], { id: "42", translation: "あの約束、覚えてる？" }); // fallback prevents shift

  // Reordered cues in response: mapped back to exact cue ID order without shift
  const reorderedResponse = [{ id: "42", translation: "還記得約定嗎？" }, { id: "7", translation: "老師沒來。" }, { id: "19", translation: "開始吧。" }];
  const reorderedResult = await translateEpisode(
    { apiKey: "test-key", model: "gemini-3.7-flash", ...episode },
    async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(reorderedResponse) }] } }] }) }),
  );
  assert.deepEqual(reorderedResult.map(({ id }) => id), ["7", "19", "42"]);
  assert.deepEqual(reorderedResult[0], { id: "7", translation: "老師沒來。" });
  assert.deepEqual(reorderedResult[2], { id: "42", translation: "還記得約定嗎？" });

  // Batch-relative 0-based indexing: mapped to global cue IDs
  const localIndexResponse = [{ id: "0", translation: "老師沒來。" }, { id: "1", translation: "先開始吧。" }, { id: "2", translation: "約定呢？" }];
  const localIndexResult = await translateEpisode(
    { apiKey: "test-key", model: "gemini-3.7-flash", ...episode },
    async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(localIndexResponse) }] } }] }) }),
  );
  assert.deepEqual(localIndexResult.map(({ id }) => id), ["7", "19", "42"]);
  assert.deepEqual(localIndexResult[0], { id: "7", translation: "老師沒來。" });
  assert.deepEqual(localIndexResult[2], { id: "42", translation: "約定呢？" });
});

test("translateEpisode rejects completely invalid or unparseable payloads", async () => {
  const invalidPayloads = [
    [{ id: "999", translation: "無關的句子。" }],
    [],
  ];
  for (const payload of invalidPayloads) {
    await assert.rejects(
      translateEpisode(
        { apiKey: "test-key", model: "gemini-3.7-flash", ...episode },
        async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }) }),
      ),
      /cue ids/u,
    );
  }
});

test("translateEpisode batches large outputs while every request retains complete episode context", async () => {
  const cues = Array.from({ length: 130 }, (_, index) => ({
    id: String(7 + index * 3),
    start: 12.4 + index * 2.75,
    end: 14.2 + index * 2.75,
    text: `台詞-${index + 13}-約束`,
  }));
  const requests = [];
  const translations = await translateEpisode(
    { apiKey: "test-key", model: "gemini-3.7-flash", ...episode, cues },
    async (_url, options) => {
      const body = JSON.parse(options.body);
      const batch = cues.slice(requests.length * 64, (requests.length + 1) * 64);
      requests.push(body);
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: JSON.stringify(batch.map(({ id }, index) => ({ id, translation: `譯文-${index + 17}` }))) }] } }],
        }),
      };
    },
  );
  assert.deepEqual(requests.map((body) => body.generationConfig.responseSchema.maxItems), [64, 64, 2]);
  assert.ok(requests.every((body) => body.contents[0].parts[0].text.includes(cues.at(-1).text)));
  assert.deepEqual(translations.map(({ id }) => id), cues.map(({ id }) => id));
});

test("extractResponse reports Gemini safety or API failures", () => {
  assert.throws(() => extractResponse({ promptFeedback: { blockReason: "SAFETY" } }), /SAFETY/u);
});
