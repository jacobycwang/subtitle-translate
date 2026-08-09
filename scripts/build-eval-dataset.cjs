"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { parseSubtitlePayload } = require("../src/shared/subtitles.js");
const { alignSubtitleCues, sampleAlignedCues } = require("../eval/alignment.js");

function readArg(name, fallback = "") {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

function parseTrack(filePath) {
  const contentType = path.extname(filePath).toLowerCase() === ".vtt" ? "text/vtt" : "application/ttml+xml";
  const cues = parseSubtitlePayload(fs.readFileSync(filePath, "utf8"), contentType);
  if (!cues.length) throw new Error(`No subtitle cues parsed from ${filePath}`);
  return cues;
}

const netflixId = readArg("netflix-id");
const japanesePath = readArg("ja");
const traditionalChinesePath = readArg("zh-tw");
const outputPath = readArg("out", "eval-data/dataset.json");
const limit = Number(readArg("limit", "48"));
if (!netflixId || !japanesePath || !traditionalChinesePath) {
  throw new Error("Required: --netflix-id, --ja, and --zh-tw");
}

const aligned = alignSubtitleCues(parseTrack(japanesePath), parseTrack(traditionalChinesePath));
const samples = sampleAlignedCues(aligned, limit);
if (!samples.length) throw new Error("No aligned subtitle samples found");
const dataset = {
  version: 1,
  source: "netflix-official-subtitles",
  createdAt: new Date().toISOString(),
  titles: [{ netflixId, title: readArg("title"), samples }],
};
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(dataset, null, 2)}\n`, { mode: 0o600 });
console.log(`Wrote ${samples.length} of ${aligned.length} aligned samples to ${outputPath}`);
