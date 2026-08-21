(function exposePlayback(root) {
  "use strict";

  const sites = root.SubtitleSites || (typeof require !== "undefined" ? require("./sites.js") : null);

  function siteForHost(hostname) {
    return sites.SITES.find((candidate) => candidate.hostPattern.test(String(hostname || ""))) || null;
  }

  function getWatchId(pathname, hostname = "www.netflix.com") {
    return sites.getWatchId(pathname, siteForHost(hostname));
  }

  function shouldStartPlayback({ pathname, hostname, currentTime, paused, ended, readyState }) {
    return Boolean(getWatchId(pathname, hostname) && Number(currentTime) > 0 && paused === false && ended !== true && Number(readyState) >= 2);
  }

  const api = { getWatchId, shouldStartPlayback, siteForHost };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.SubtitlePlayback = api;
  root.NetflixPlayback = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
