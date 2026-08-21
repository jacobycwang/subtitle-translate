(function initSites(globalScope) {
  "use strict";

  const SITES = [
    {
      id: "netflix",
      label: "Netflix",
      hostPattern: /(?:^|\.)netflix\.com$/u,
      watchPathPattern: /^\/watch\/([^/?#]+)/u,
      videoSelector: ".watch-video video, [data-uia='player'] video, .nf-player-container video, video",
      playerRootSelector: ".watch-video, [data-uia='player'], .nf-player-container",
      nativeCueSelector: ".player-timedtext-text-container",
      titleSelectors: ["[data-uia='video-title']", ".video-title h4", ".video-title h3", ".ellipsize-text h4"],
      descriptionSelectors: ["[data-uia='video-synopsis']", ".video-synopsis", ".preview-modal-synopsis"],
      pageTitleSuffixPattern: /\s*[-–]\s*Netflix.*$/u,
      waitingHint: "只在 Netflix 播放頁翻譯",
    },
    {
      id: "tbs",
      label: "TBS FREE",
      hostPattern: /(?:^|\.)tbs\.co\.jp$/u,
      watchPathPattern: /^\/episode\/([^/?#]+)/u,
      videoSelector: ".streaks-player video, .video-js video, video",
      playerRootSelector: ".tbs-free-player-container, .video-core-container, .streaks-player",
      nativeCueSelector: ".vjs-text-track-display",
      titleSelectors: [".watch-content h1", ".episode-title", "[class*='episodeTitle']", "h1"],
      descriptionSelectors: [".episode-description", "[class*='episodeDetail'] p", "[class*='description']"],
      pageTitleSuffixPattern: /\s*[|｜]\s*(?:無料見逃し配信中.*|TBS.*)$/u,
      waitingHint: "只在 TBS FREE 播放頁翻譯",
    },
    {
      id: "tver",
      label: "TVer",
      live: true,
      hostPattern: /(?:^|\.)tver\.jp$/u,
      watchPathPattern: /^\/(?:live\/simul|live|episodes)\/([^/?#]+)/u,
      videoSelector: ".video-js video, video",
      playerRootSelector: "[class*='videoContainer'], [class*='player_container'], .video-js",
      nativeCueSelector: ".vjs-text-track-display",
      titleSelectors: ["[class*='titles_title']", "[class*='title_'] h1", "h1"],
      descriptionSelectors: ["[class*='description']", "[class*='detail'] p"],
      pageTitleSuffixPattern: /\s*[|｜]\s*(?:見逃し無料配信.*|TVer.*)$/u,
      waitingHint: "只在 TVer 播放頁翻譯",
    },
  ];

  const FALLBACK_HINT = "只在支援的播放頁翻譯";

  function findSite(location = globalScope.location) {
    const hostname = String(location?.hostname || "");
    return SITES.find((site) => site.hostPattern.test(hostname)) || null;
  }

  function getWatchId(pathname, site = findSite()) {
    if (!site) return "";
    return String(pathname || "").match(site.watchPathPattern)?.[1] || "";
  }

  function waitingHint(site = findSite()) {
    return site?.waitingHint || FALLBACK_HINT;
  }

  const api = { SITES, findSite, getWatchId, waitingHint };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  globalScope.SubtitleSites = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
