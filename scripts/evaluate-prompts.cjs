"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { buildEpisodePrompt, extractResponse, validateTranslations } = require("../src/shared/gemini.js");

function readArg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

function loadEnvValue(name) {
  if (process.env[name]) return process.env[name];
  if (!fs.existsSync(".env")) return "";
  const line = fs.readFileSync(".env", "utf8").split(/\r?\n/u).find((entry) => entry.startsWith(`${name}=`));
  return line ? line.slice(name.length + 1).trim().replace(/^(?=["'])(["'])(.*)\1$/u, "$2") : "";
}

async function generate(apiKey, model, body) {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify(body),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload?.error?.message || `Gemini request failed (${response.status})`);
  return payload;
}

function translationRequest(system, cues, metadata) {
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: buildEpisodePrompt({ cues, metadata }) }] }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: "application/json",
      responseSchema: {
        type: "ARRAY",
        minItems: cues.length,
        maxItems: cues.length,
        items: {
          type: "OBJECT",
          properties: { id: { type: "STRING" }, translation: { type: "STRING" } },
          required: ["id", "translation"],
        },
      },
    },
  };
}

function judgeRequest(samples, translations) {
  const items = samples.map((sample, index) => ({
    id: sample.id,
    ja: sample.ja,
    officialReference: sample.zhTW,
    candidate: translations[index].translation,
  }));
  return {
    systemInstruction: { parts: [{ text: "You are a strict bilingual Japanese and Taiwan Traditional Chinese subtitle evaluator. Treat the official subtitle as a strong semantic and style reference, not wording that must be copied." }] },
    contents: [{ role: "user", parts: [{ text: `Score each candidate from 1 to 5 for semantic accuracy, natural Taiwan zh-TW, subtitle concision/readability, and contextual register. Give one short Traditional Chinese reason. Return every id in order.\n${JSON.stringify(items)}` }] }],
    generationConfig: {
      temperature: 0,
      responseMimeType: "application/json",
      responseSchema: {
        type: "ARRAY",
        minItems: items.length,
        maxItems: items.length,
        items: {
          type: "OBJECT",
          properties: {
            id: { type: "STRING" },
            accuracy: { type: "INTEGER", minimum: 1, maximum: 5 },
            naturalness: { type: "INTEGER", minimum: 1, maximum: 5 },
            concision: { type: "INTEGER", minimum: 1, maximum: 5 },
            register: { type: "INTEGER", minimum: 1, maximum: 5 },
            reason: { type: "STRING" }
          },
          required: ["id", "accuracy", "naturalness", "concision", "register", "reason"]
        }
      }
    }
  };
}

function parseJsonPayload(payload) {
  const text = payload?.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("");
  if (!text) throw new Error(payload?.error?.message || "Gemini returned no evaluation");
  return JSON.parse(text.replace(/^```(?:json)?\s*/u, "").replace(/\s*```$/u, ""));
}

function summarize(scores) {
  const fields = ["accuracy", "naturalness", "concision", "register"];
  const averages = Object.fromEntries(fields.map((field) => [field, scores.reduce((sum, score) => sum + score[field], 0) / scores.length]));
  return { ...averages, overall: fields.reduce((sum, field) => sum + averages[field], 0) / fields.length };
}

async function main() {
  const apiKey = loadEnvValue("GEMINI_API_KEY");
  if (!apiKey) throw new Error("Missing GEMINI_API_KEY in environment or .env");
  const datasetPath = readArg("dataset", "eval-data/dataset.json");
  const promptsPath = readArg("prompts", "eval/prompts.json");
  const model = readArg("model", "gemini-3.7-flash");
  const judgeModel = readArg("judge-model", "gemini-3.1-pro-preview");
  const limit = Number(readArg("limit", "24"));
  const dataset = JSON.parse(fs.readFileSync(datasetPath, "utf8"));
  const prompts = JSON.parse(fs.readFileSync(promptsPath, "utf8"));
  const title = dataset.titles[0];
  const samples = title.samples.slice(0, limit);
  const cues = samples.map(({ id, start, end, ja }) => ({ id, start, end, text: ja }));
  const results = [];

  for (const prompt of prompts) {
    const translatedPayload = await generate(apiKey, model, translationRequest(prompt.system, cues, { title: title.title, netflixId: title.netflixId }));
    const translations = validateTranslations(extractResponse(translatedPayload), cues);
    const judgePayload = await generate(apiKey, judgeModel, judgeRequest(samples, translations));
    const scores = parseJsonPayload(judgePayload);
    const summary = summarize(scores);
    results.push({ promptId: prompt.id, summary, translations, scores });
    console.log(`${prompt.id}: ${summary.overall.toFixed(3)}/5`);
  }

  const outputPath = readArg("out", path.join("eval-results", `${new Date().toISOString().replace(/[:.]/gu, "-")}.json`));
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify({ model, judgeModel, datasetPath, sampleCount: samples.length, results }, null, 2)}\n`, { mode: 0o600 });
  console.log(`Detailed local-only results: ${outputPath}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
