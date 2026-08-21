const test = require("node:test");
const assert = require("node:assert/strict");
const { batchCues, buildUrl, extractResponse, translateEpisode } = require("../src/shared/google-translate.js");

const cues = [
  { id: "7", start: 12.4, end: 14.9, text: "先生はまだ来ていない。" },
  { id: "19", start: 48.2, end: 51.6, text: "じゃあ、先に始めよう。" },
  { id: "42", start: 173.7, end: 176.1, text: "あの約束、覚えてる？" },
];

test("url carries one q per cue with the configured language pair", () => {
  const url = new URL(buildUrl(cues, "ja", "zh-TW"));
  assert.equal(url.searchParams.get("sl"), "ja");
  assert.equal(url.searchParams.get("tl"), "zh-TW");
  assert.deepEqual(url.searchParams.getAll("q"), cues.map((cue) => cue.text));
});

test("batches split on cue count and total characters", () => {
  const many = Array.from({ length: 97 }, (_, index) => ({ id: String(index), text: "台詞" }));
  assert.deepEqual(batchCues(many).map((batch) => batch.length), [40, 40, 17]);

  const long = Array.from({ length: 6 }, (_, index) => ({ id: String(index), text: "あ".repeat(700) }));
  assert.deepEqual(batchCues(long).map((batch) => batch.length), [2, 2, 2]);
});

test("responses map back onto cue ids and keep the original line when missing", () => {
  assert.deepEqual(extractResponse(["老師還沒來。", "那就先開始吧。"], cues), [
    { id: "7", translation: "老師還沒來。" },
    { id: "19", translation: "那就先開始吧。" },
    { id: "42", translation: "あの約束、覚えてる？" },
  ]);
});

test("translateEpisode requests every batch and concatenates translations", async () => {
  const requested = [];
  const stub = async (url) => {
    requested.push(url);
    const asked = new URL(url).searchParams.getAll("q");
    return { ok: true, json: async () => asked.map((text) => `zh:${text}`) };
  };
  const many = Array.from({ length: 43 }, (_, index) => ({ id: String(index), text: `台詞${index}` }));
  const translations = await translateEpisode({ cues: many, sourceLanguage: "ja", targetLanguage: "zh-TW" }, stub);

  assert.equal(requested.length, 2);
  assert.equal(translations.length, 43);
  assert.deepEqual(translations.at(-1), { id: "42", translation: "zh:台詞42" });
});

test("translateEpisode surfaces transport failures", async () => {
  const stub = async () => ({ ok: false, status: 429, json: async () => [] });
  await assert.rejects(() => translateEpisode({ cues }, stub), /429/u);
});
