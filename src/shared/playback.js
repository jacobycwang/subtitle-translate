(function exposeNetflixPlayback(root) {
  "use strict";

  function getWatchId(pathname) {
    return String(pathname || "").match(/^\/watch\/([^/?#]+)/u)?.[1] || "";
  }

  function shouldStartPlayback({ pathname, currentTime, paused, ended, readyState }) {
    return Boolean(getWatchId(pathname) && Number(currentTime) > 0 && paused === false && ended !== true && Number(readyState) >= 2);
  }

  const api = { getWatchId, shouldStartPlayback };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.NetflixPlayback = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
