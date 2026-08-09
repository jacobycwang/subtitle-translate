"use strict";

function overlapSeconds(left, right) {
  return Math.max(0, Math.min(left.end, right.end) - Math.max(left.start, right.start));
}

function alignSubtitleCues(japaneseCues, traditionalChineseCues) {
  return japaneseCues.flatMap((sourceCue) => {
    const matches = traditionalChineseCues.filter((targetCue) => {
      const overlap = overlapSeconds(sourceCue, targetCue);
      const shorterDuration = Math.min(sourceCue.end - sourceCue.start, targetCue.end - targetCue.start);
      return overlap >= 0.15 && overlap / shorterDuration >= 0.2;
    });
    if (!matches.length) return [];
    const translations = [...new Set(matches.map(({ text }) => text.trim()).filter(Boolean))];
    if (!translations.length) return [];
    return [{
      id: String(sourceCue.id),
      start: sourceCue.start,
      end: sourceCue.end,
      ja: sourceCue.text,
      zhTW: translations.join("\n"),
    }];
  });
}

function sampleAlignedCues(cues, limit) {
  const count = Math.max(0, Math.min(cues.length, Number(limit) || 0));
  if (!count) return [];
  if (count === 1) return [cues[0]];
  return Array.from({ length: count }, (_, index) => cues[Math.round(index * (cues.length - 1) / (count - 1))]);
}

module.exports = { alignSubtitleCues, overlapSeconds, sampleAlignedCues };
