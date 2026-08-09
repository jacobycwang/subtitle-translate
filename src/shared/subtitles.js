(function initSubtitles(globalScope) {
  "use strict";

  function decodeEntities(value) {
    const entities = { amp: "&", apos: "'", gt: ">", lt: "<", nbsp: " ", quot: '"' };
    return value.replace(/&(#x[\da-f]+|#\d+|\w+);/giu, (_, entity) => {
      if (entity.startsWith("#x")) return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
      if (entity.startsWith("#")) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
      return entities[entity] ?? _;
    });
  }

  function cleanText(value) {
    return decodeEntities(
      String(value || "")
        .replace(/<br\s*\/?>/giu, "\n")
        .replace(/<[^>]+>/gu, "")
        .replace(/[\t ]+/gu, " ")
        .replace(/ *\n */gu, "\n")
        .trim(),
    );
  }

  function parseTime(value, rates = {}) {
    const input = String(value || "").trim();
    if (/^\d+(?:\.\d+)?t$/u.test(input) && Number(rates.tickRate) > 0) return Number.parseFloat(input) / Number(rates.tickRate);
    if (/^\d+(?:\.\d+)?f$/u.test(input) && Number(rates.frameRate) > 0) return Number.parseFloat(input) / Number(rates.frameRate);
    if (/^\d+(?:\.\d+)?ms$/u.test(input)) return Number.parseFloat(input) / 1000;
    if (/^\d+(?:\.\d+)?s$/u.test(input)) return Number.parseFloat(input);
    const parts = input.replace(",", ".").split(":").map(Number);
    if (parts.some(Number.isNaN)) return Number.NaN;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return parts.length === 1 ? parts[0] : Number.NaN;
  }

  function finalizeCues(cues) {
    return cues
      .filter((cue) => Number.isFinite(cue.start) && Number.isFinite(cue.end) && cue.end > cue.start && cue.text)
      .sort((a, b) => a.start - b.start)
      .map((cue, index) => ({ id: String(index), ...cue }));
  }

  function parseVtt(source) {
    const blocks = String(source || "").replace(/^\uFEFF/u, "").split(/\r?\n\r?\n/u);
    const cues = [];
    for (const block of blocks) {
      const lines = block.split(/\r?\n/u);
      const timingIndex = lines.findIndex((line) => line.includes("-->"));
      if (timingIndex < 0) continue;
      const [startValue, endPart] = lines[timingIndex].split("-->").map((value) => value.trim());
      const endValue = endPart.split(/\s+/u)[0];
      cues.push({ start: parseTime(startValue), end: parseTime(endValue), text: cleanText(lines.slice(timingIndex + 1).join("\n")) });
    }
    return finalizeCues(cues);
  }

  function parseTtml(source) {
    const cues = [];
    const documentSource = String(source || "");
    const rates = {
      tickRate: /\b(?:ttp:)?tickRate=["']([^"']+)["']/iu.exec(documentSource)?.[1],
      frameRate: /\b(?:ttp:)?frameRate=["']([^"']+)["']/iu.exec(documentSource)?.[1],
    };
    const paragraphPattern = /<p\b([^>]*)>([\s\S]*?)<\/p>/giu;
    for (const match of documentSource.matchAll(paragraphPattern)) {
      const attributes = match[1];
      const begin = /\bbegin=["']([^"']+)["']/iu.exec(attributes)?.[1];
      const end = /\bend=["']([^"']+)["']/iu.exec(attributes)?.[1];
      const duration = /\bdur=["']([^"']+)["']/iu.exec(attributes)?.[1];
      const startSeconds = parseTime(begin, rates);
      const endSeconds = end ? parseTime(end, rates) : startSeconds + parseTime(duration, rates);
      cues.push({ start: startSeconds, end: endSeconds, text: cleanText(match[2]) });
    }
    return finalizeCues(cues);
  }

  function parseJson(source) {
    let payload;
    try {
      payload = typeof source === "string" ? JSON.parse(source) : source;
    } catch {
      return [];
    }
    const events = payload?.events || payload?.cues || payload?.subtitles || [];
    const cues = events.map((event) => {
      const start = Number(event.tStartMs ?? event.startMs ?? event.start ?? 0) / (event.tStartMs != null || event.startMs != null ? 1000 : 1);
      const duration = Number(event.dDurationMs ?? event.durationMs ?? event.duration ?? 0) / (event.dDurationMs != null || event.durationMs != null ? 1000 : 1);
      const explicitEnd = event.endMs != null ? Number(event.endMs) / 1000 : Number(event.end);
      const segments = event.segs || event.segments || [];
      const text = event.text ?? segments.map((segment) => segment.utf8 ?? segment.text ?? "").join("");
      return { start, end: Number.isFinite(explicitEnd) ? explicitEnd : start + duration, text: cleanText(text) };
    });
    return finalizeCues(cues);
  }

  function parseSubtitlePayload(source, contentType = "") {
    const input = String(source || "").trim();
    if (!input) return [];
    if (/json/iu.test(contentType) || /^[\[{]/u.test(input)) {
      const jsonCues = parseJson(input);
      if (jsonCues.length) return jsonCues;
    }
    if (/WEBVTT/iu.test(input) || /vtt/iu.test(contentType)) return parseVtt(input);
    if (/<(?:tt|p)\b/iu.test(input) || /xml|ttml|dfxp/iu.test(contentType)) return parseTtml(input);
    return [];
  }

  function japaneseScore(text) {
    const input = String(text || "");
    if (!input) return 0;
    const japanese = (input.match(/[\u3040-\u30ff\u3400-\u9fff]/gu) || []).length;
    const kana = (input.match(/[\u3040-\u30ff]/gu) || []).length;
    return (japanese + kana * 2) / input.length;
  }

  function findCue(cues, time) {
    let low = 0;
    let high = cues.length - 1;
    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      const cue = cues[middle];
      if (time < cue.start) high = middle - 1;
      else if (time > cue.end) low = middle + 1;
      else return cue;
    }
    return null;
  }

  const api = { cleanText, findCue, japaneseScore, parseJson, parseSubtitlePayload, parseTime, parseTtml, parseVtt };
  globalScope.SubtitleParser = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof globalThis === "undefined" ? self : globalThis);
