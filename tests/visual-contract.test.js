const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");

const contentCss = readFileSync(`${__dirname}/../src/content.css`, "utf8");
const popupCss = readFileSync(`${__dirname}/../src/popup.css`, "utf8");
const optionsCss = readFileSync(`${__dirname}/../src/options.css`, "utf8");
const tokensCss = readFileSync(`${__dirname}/../tokens.css`, "utf8");

test("video subtitles stay transparent while preserving edge contrast", () => {
  assert.match(contentCss, /#nats-overlay p\s*\{[^}]*background:\s*transparent;/su);
  assert.match(contentCss, /#nats-overlay p\s*\{[^}]*-webkit-text-stroke:/su);
  assert.match(contentCss, /\.nats-secondary\s*\{[^}]*background:\s*transparent;/su);
});

test("extension surfaces share the cinematic token system", () => {
  assert.match(tokensCss, /--color-canvas:/u);
  assert.match(tokensCss, /--color-subtitle-main:/u);
  assert.match(tokensCss, /--radius-control:/u);
  assert.match(popupCss, /var\(--color-canvas\)/u);
  assert.match(optionsCss, /var\(--color-canvas\)/u);
});

test("redesign keeps motion optional", () => {
  assert.match(contentCss, /prefers-reduced-motion:\s*reduce/u);
  assert.match(popupCss, /prefers-reduced-motion:\s*reduce/u);
  assert.match(optionsCss, /prefers-reduced-motion:\s*reduce/u);
});
