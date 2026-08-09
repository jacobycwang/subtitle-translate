const test = require("node:test");
const assert = require("node:assert/strict");

const { alignSubtitleCues, sampleAlignedCues } = require("../eval/alignment.js");

test("aligns translated cues by meaningful time overlap", () => {
  const japanese = [
    { id: "ja-7", start: 3.2, end: 5.8, text: "お待たせしました" },
    { id: "ja-9", start: 8.4, end: 11.6, text: "明日の夜に会おう" },
    { id: "ja-12", start: 14.1, end: 16.3, text: "気をつけて帰ってね" },
  ];
  const traditionalChinese = [
    { id: "zh-4", start: 3.1, end: 5.9, text: "讓你久等了" },
    { id: "zh-8", start: 8.2, end: 10.1, text: "明晚" },
    { id: "zh-9", start: 10.1, end: 11.8, text: "見面吧" },
    { id: "zh-15", start: 14.0, end: 16.5, text: "回家小心" },
  ];

  assert.deepEqual(alignSubtitleCues(japanese, traditionalChinese), [
    { id: "ja-7", start: 3.2, end: 5.8, ja: "お待たせしました", zhTW: "讓你久等了" },
    { id: "ja-9", start: 8.4, end: 11.6, ja: "明日の夜に会おう", zhTW: "明晚\n見面吧" },
    { id: "ja-12", start: 14.1, end: 16.3, ja: "気をつけて帰ってね", zhTW: "回家小心" },
  ]);
});

test("drops incidental overlaps and samples across the whole runtime", () => {
  const aligned = [
    { id: "a", start: 6.4, end: 8.2, ja: "朝だ", zhTW: "早上了" },
    { id: "b", start: 42.8, end: 45.7, ja: "昼ご飯", zhTW: "午餐" },
    { id: "c", start: 92.5, end: 95.4, ja: "夕焼け", zhTW: "晚霞" },
    { id: "d", start: 138.1, end: 141.3, ja: "おやすみ", zhTW: "晚安" },
  ];

  assert.deepEqual(sampleAlignedCues(aligned, 3).map(({ id }) => id), ["a", "c", "d"]);
  assert.deepEqual(
    alignSubtitleCues(
      [{ id: "ja-x", start: 20.0, end: 24.0, text: "本題" }],
      [{ id: "zh-x", start: 23.95, end: 26.0, text: "雜訊" }],
    ),
    [],
  );
});
