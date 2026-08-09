const test = require("node:test");
const assert = require("node:assert/strict");
const { findCue, japaneseScore, parseJson, parseTime, parseTtml, parseVtt } = require("../src/shared/subtitles.js");

test("parseTime supports clock, seconds, and milliseconds", () => {
  assert.equal(parseTime("01:23:45.678"), 5025.678);
  assert.equal(parseTime("83:45,250"), 5025.25);
  assert.equal(parseTime("72.5s"), 72.5);
  assert.equal(parseTime("875ms"), 0.875);
});

test("parseVtt preserves multiline cues and non-identity timing", () => {
  const cues = parseVtt("WEBVTT\n\n17\n00:00:12.340 --> 00:00:15.670 align:center\nもう帰るの？\n忘れ物は？\n\n00:00:21.100 --> 00:00:23.950\n待ってください");
  assert.deepEqual(cues, [
    { id: "0", start: 12.34, end: 15.67, text: "もう帰るの？\n忘れ物は？" },
    { id: "1", start: 21.1, end: 23.95, text: "待ってください" },
  ]);
});

test("parseTtml supports duration and decodes nested markup", () => {
  const xml = '<tt><body><div><p begin="00:00:09.500" dur="2.25s"><span>彼は</span><br/>来ない</p><p begin="13.2s" end="16.8s">本当？</p></div></body></tt>';
  assert.deepEqual(parseTtml(xml), [
    { id: "0", start: 9.5, end: 11.75, text: "彼は\n来ない" },
    { id: "1", start: 13.2, end: 16.8, text: "本当？" },
  ]);
});

test("parseTtml converts Netflix-style tick timing using ttp:tickRate", () => {
  const xml = '<tt ttp:tickRate="10000000"><body><p begin="93750000t" end="121250000t">気をつけて</p></body></tt>';
  assert.deepEqual(parseTtml(xml), [{ id: "0", start: 9.375, end: 12.125, text: "気をつけて" }]);
});

test("parseJson accepts segmented timed text and findCue uses boundaries", () => {
  const cues = parseJson({ events: [{ tStartMs: 4310, dDurationMs: 2870, segs: [{ utf8: "大丈夫" }, { utf8: "ですか？" }] }] });
  assert.equal(cues[0].text, "大丈夫ですか？");
  assert.equal(findCue(cues, 5.2)?.id, "0");
  assert.equal(findCue(cues, 8.1), null);
  assert.ok(japaneseScore("明日の朝、駅で会いましょう") > japaneseScore("Meet me tomorrow morning"));
});

