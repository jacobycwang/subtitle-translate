const test = require("node:test");
const assert = require("node:assert/strict");
const { getWatchId, shouldStartPlayback } = require("../src/shared/playback.js");

test("recognizes only Netflix watch routes", () => {
  assert.equal(getWatchId("/watch/82117239", "www.netflix.com"), "82117239");
  assert.equal(getWatchId("/watch/70143836/", "www.netflix.com"), "70143836");
  assert.equal(getWatchId("/browse", "www.netflix.com"), "");
  assert.equal(getWatchId("/title/82117239", "www.netflix.com"), "");
});

test("recognizes TBS FREE episode routes", () => {
  assert.equal(getWatchId("/episode/28887_2117703_1000162605", "cu.tbs.co.jp"), "28887_2117703_1000162605");
  assert.equal(getWatchId("/program/28887", "cu.tbs.co.jp"), "");
  assert.equal(getWatchId("/watch/82117239", "cu.tbs.co.jp"), "");
  assert.equal(getWatchId("/episode/28887_2117703_1000162605", "example.com"), "");
});

test("starts translation only after a watch video is really playing", () => {
  const playing = { pathname: "/watch/82117239", hostname: "www.netflix.com", currentTime: 7.35, paused: false, ended: false, readyState: 4 };
  assert.equal(shouldStartPlayback(playing), true);
  assert.equal(shouldStartPlayback({ ...playing, pathname: "/browse" }), false);
  assert.equal(shouldStartPlayback({ ...playing, currentTime: 0 }), false);
  assert.equal(shouldStartPlayback({ ...playing, paused: true }), false);
  assert.equal(shouldStartPlayback({ ...playing, ended: true }), false);
  assert.equal(shouldStartPlayback({ ...playing, readyState: 1 }), false);

  const tbsPlaying = { ...playing, pathname: "/episode/28887_2117703_1000162605", hostname: "cu.tbs.co.jp" };
  assert.equal(shouldStartPlayback(tbsPlaying), true);
  assert.equal(shouldStartPlayback({ ...tbsPlaying, pathname: "/program/28887" }), false);
});
