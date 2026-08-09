const test = require("node:test");
const assert = require("node:assert/strict");
const { getWatchId, shouldStartPlayback } = require("../src/shared/playback.js");

test("recognizes only Netflix watch routes", () => {
  assert.equal(getWatchId("/watch/82117239"), "82117239");
  assert.equal(getWatchId("/watch/70143836/"), "70143836");
  assert.equal(getWatchId("/browse"), "");
  assert.equal(getWatchId("/title/82117239"), "");
});

test("starts translation only after a watch video is really playing", () => {
  const playing = { pathname: "/watch/82117239", currentTime: 7.35, paused: false, ended: false, readyState: 4 };
  assert.equal(shouldStartPlayback(playing), true);
  assert.equal(shouldStartPlayback({ ...playing, pathname: "/browse" }), false);
  assert.equal(shouldStartPlayback({ ...playing, currentTime: 0 }), false);
  assert.equal(shouldStartPlayback({ ...playing, paused: true }), false);
  assert.equal(shouldStartPlayback({ ...playing, ended: true }), false);
  assert.equal(shouldStartPlayback({ ...playing, readyState: 1 }), false);
});
