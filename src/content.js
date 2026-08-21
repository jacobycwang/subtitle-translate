(function initNetflixAiSubtitles() {
  "use strict";

  const BRIDGE_SOURCE = "netflix-ai-subtitle-bridge";

  const site = SubtitleSites.findSite();

  function getWatchId(pathname) {
    return SubtitleSites.getWatchId(pathname, site);
  }

  function shouldStartPlayback({ pathname, currentTime, paused, ended, readyState }) {
    return Boolean(getWatchId(pathname) && Number(currentTime) > 0 && paused === false && ended !== true && Number(readyState) >= 2);
  }

  const initialWatchId = getWatchId(window.location.pathname);
  const state = {
    settings: null,
    metadata: {},
    cues: [],
    translations: new Map(),
    trackFingerprint: "",
    watchId: initialWatchId,
    playbackStarted: false,
    status: initialWatchId ? "waiting" : "inactive",
    detail: initialWatchId ? "等待日文字幕軌" : SubtitleSites.waitingHint(site),
    forceNext: false,
    domFallback: [],
    liveOffset: null,
    liveNextId: 0,
    liveSeen: new Set(),
  };

  const LIVE_TRANSLATE_DEBOUNCE_MS = 1500;
  const LIVE_DOM_CUE_SECONDS = 12;
  const LIVE_CUE_HISTORY = 400;
  let liveTranslateTimer = null;

  let overlay;
  let statusElement;
  let mainElement;
  let secondaryElement;
  let lastRenderedId = null;
  let translationPromise = null;

  function getPlaybackVideo() {
    if (!state.watchId) return null;
    return document.querySelector(site.videoSelector);
  }

  function getPlayerRoot() {
    return document.fullscreenElement || document.querySelector(site.playerRootSelector) || document.body;
  }

  function clearRenderedCue() {
    lastRenderedId = null;
    if (!overlay) return;
    mainElement.textContent = "";
    secondaryElement.textContent = "";
    overlay.classList.remove("has-cue");
  }

  function resetForWatch(watchId) {
    state.watchId = watchId;
    state.playbackStarted = false;
    state.cues = [];
    state.translations.clear();
    state.trackFingerprint = "";
    state.domFallback = [];
    state.forceNext = false;
    state.liveOffset = null;
    state.liveNextId = 0;
    state.liveSeen = new Set();
    state.status = watchId ? "waiting" : "inactive";
    state.detail = watchId ? "等待日文字幕軌" : SubtitleSites.waitingHint(site);
    document.documentElement.classList.remove("nats-active");
    clearRenderedCue();
    if (overlay) {
      overlay.hidden = true;
      if (!watchId) overlay.remove();
    }
  }

  function ensureOverlay() {
    if (!document.body || !state.watchId) return null;
    if (!overlay) {
      overlay = document.createElement("section");
      overlay.id = "nats-overlay";
      overlay.setAttribute("aria-live", "polite");
      overlay.innerHTML = '<div class="nats-status" role="status"></div><div class="nats-cues"><p class="nats-main"></p><p class="nats-secondary" lang="ja"></p></div>';
      statusElement = overlay.querySelector(".nats-status");
      mainElement = overlay.querySelector(".nats-main");
      secondaryElement = overlay.querySelector(".nats-secondary");
    }
    const root = getPlayerRoot();
    if (overlay.parentElement !== root) root.append(overlay);
    const scale = state.settings?.fontScale || 1;
    overlay.style.setProperty("--nats-main-min", `${22 * scale}px`);
    overlay.style.setProperty("--nats-main-fluid", `${2.3 * scale}vw`);
    overlay.style.setProperty("--nats-main-max", `${38 * scale}px`);
    overlay.style.setProperty("--nats-secondary-min", `${15 * scale}px`);
    overlay.style.setProperty("--nats-secondary-fluid", `${1.45 * scale}vw`);
    overlay.style.setProperty("--nats-secondary-max", `${22 * scale}px`);
    overlay.style.setProperty("--nats-cue-bottom", `${state.settings?.bottomOffset ?? 13}vh`);
    overlay.dataset.state = state.status;
    overlay.hidden = !state.watchId || !state.settings?.enabled;
    statusElement.textContent = state.detail;
    return overlay;
  }

  function notifyStatusChanged() {
    ensureOverlay();
    chrome.runtime.sendMessage({
      type: "PAGE_STATUS_CHANGED",
      status: state.status,
      detail: state.detail,
      cueCount: state.cues.length,
      translatedCount: state.translations.size,
      playbackStarted: state.playbackStarted,
      metadata: state.metadata,
      watchId: state.watchId,
    }).catch(() => {
      // Ignore background/popup messaging errors
    });
  }

  function setStatus(status, detail) {
    state.status = status;
    state.detail = detail;
    notifyStatusChanged();
  }

  function syncPlaybackState() {
    const watchId = getWatchId(window.location.pathname);
    if (watchId !== state.watchId) resetForWatch(watchId);

    const video = getPlaybackVideo();
    const justStarted = !state.playbackStarted && video && shouldStartPlayback({
      pathname: window.location.pathname,
      currentTime: video.currentTime,
      paused: video.paused,
      ended: video.ended,
      readyState: video.readyState,
    });
    if (justStarted) state.playbackStarted = true;

    const active = Boolean(state.settings?.enabled && state.watchId);
    document.documentElement.classList.toggle("nats-active", active);
    const currentOverlay = ensureOverlay();
    if (currentOverlay) currentOverlay.hidden = !active;
    return active;
  }

  async function loadSettings() {
    const response = await chrome.runtime.sendMessage({ type: "GET_SETTINGS" });
    if (!response?.ok) throw new Error(response?.error || "無法讀取設定");
    state.settings = response.settings;
    lastRenderedId = null;
    const active = syncPlaybackState();
    if (active && state.cues.length) void translateCurrentTrack().catch((error) => setStatus("error", error.message));
  }

  function fingerprintCues(cues) {
    return `${cues.length}|${cues[0]?.text || ""}|${cues.at(-1)?.text || ""}|${cues.at(-1)?.end || 0}`;
  }

  async function translateCurrentTrack(force = false) {
    if (!state.settings?.enabled || !state.watchId || !state.cues.length) return;
    if (translationPromise) return translationPromise;
    const fingerprint = fingerprintCues(state.cues);
    if (!force && fingerprint === state.trackFingerprint && state.translations.size) return;
    state.trackFingerprint = fingerprint;
    setStatus("translating", `整集翻譯中 · ${state.cues.length} 句`);
    translationPromise = chrome.runtime.sendMessage({
      type: "TRANSLATE_EPISODE",
      watchId: state.watchId,
      cues: state.cues,
      metadata: state.metadata,
      model: state.settings.model,
      force,
    }).then((response) => {
      if (!response?.ok) throw new Error(response?.error || "Gemini 翻譯失敗");
      state.translations = new Map(response.translations.map(({ id, translation }) => [String(id), translation]));
      lastRenderedId = null;
      const missing = state.cues.length - state.translations.size;
      setStatus("ready", `${response.cached ? "已載入快取" : "整集翻譯完成"} · ${state.translations.size} 句${missing > 0 ? ` · 缺 ${missing} 句` : ""}`);
    }).finally(() => {
      translationPromise = null;
    });
    return translationPromise;
  }

  function liveMediaOffset(firstCueStart) {
    const video = getPlaybackVideo();
    const buffered = video?.buffered;
    const edge = buffered?.length ? buffered.end(buffered.length - 1) : video?.currentTime || 0;
    return firstCueStart - edge;
  }

  async function translateLiveBatch() {
    if (!state.settings?.enabled || !state.cues.length) return;
    const pending = state.cues.filter((cue) => !state.translations.has(String(cue.id)));
    if (!pending.length || translationPromise) return;
    setStatus("translating", `直播翻譯中 · ${pending.length} 句`);
    translationPromise = chrome.runtime.sendMessage({
      type: "TRANSLATE_EPISODE",
      watchId: state.watchId,
      cues: pending,
      metadata: state.metadata,
      model: state.settings.model,
      live: true,
    }).then((response) => {
      if (!response?.ok) throw new Error(response?.error || "Gemini 翻譯失敗");
      for (const { id, translation } of response.translations) state.translations.set(String(id), translation);
      lastRenderedId = null;
      setStatus("ready", `直播字幕已同步 · ${state.translations.size} 句`);
    }).finally(() => {
      translationPromise = null;
    });
    return translationPromise;
  }

  function scheduleLiveTranslation() {
    if (liveTranslateTimer) return;
    liveTranslateTimer = setTimeout(() => {
      liveTranslateTimer = null;
      void translateLiveBatch().catch((error) => setStatus("error", error.message));
    }, LIVE_TRANSLATE_DEBOUNCE_MS);
  }

  const LIVE_OFFSET_DRIFT_SECONDS = 30;

  function mergeSimultaneousCues(cues) {
    return cues.reduce((merged, cue) => {
      const previous = merged.at(-1);
      if (previous && previous.start === cue.start && previous.end === cue.end) previous.text += `\n${cue.text}`;
      else merged.push({ ...cue });
      return merged;
    }, []);
  }

  function acceptLiveTrack(cues) {
    const fresh = mergeSimultaneousCues(cues.filter((cue) => cue.text && !state.liveSeen.has(`${cue.start}|${cue.text}`)));
    if (!fresh.length) return false;
    for (const cue of cues) state.liveSeen.add(`${cue.start}|${cue.text}`);
    const drifted = state.liveOffset !== null && Math.abs(fresh[0].start - state.liveOffset - (getPlaybackVideo()?.currentTime ?? 0)) > LIVE_OFFSET_DRIFT_SECONDS;
    if (state.liveOffset === null || drifted) state.liveOffset = liveMediaOffset(fresh[0].start);
    for (const cue of fresh) {
      state.cues.push({ id: String(state.liveNextId++), start: cue.start - state.liveOffset, end: cue.end - state.liveOffset, text: cue.text });
    }
    if (state.cues.length > LIVE_CUE_HISTORY) {
      for (const dropped of state.cues.splice(0, state.cues.length - LIVE_CUE_HISTORY)) state.translations.delete(String(dropped.id));
    }
    setStatus("captured", `直播字幕收集中 · ${state.cues.length} 句`);
    scheduleLiveTranslation();
    return true;
  }

  function acceptTrack(cues, context = {}) {
    if (!state.watchId || state.watchId !== getWatchId(window.location.pathname) || cues.length < 8) return false;
    const sample = cues.slice(0, 120).map((cue) => cue.text).join("");
    const urlSuggestsJapanese = /(?:^|[?&/_-])(?:ja|jpn|ja-JP)(?:[?&/_=.-]|$)/iu.test(context.url || "");
    if (!urlSuggestsJapanese && SubtitleParser.japaneseScore(sample) < 0.18) return false;
    if (cues.length < state.cues.length && cues.at(-1)?.end <= state.cues.at(-1)?.end) return false;
    state.cues = cues;
    state.translations.clear();
    lastRenderedId = null;
    setStatus("captured", `已擷取整集字幕 · ${cues.length} 句`);
    void translateCurrentTrack(state.forceNext).catch((error) => setStatus("error", error.message));
    state.forceNext = false;
    return true;
  }

  function handleTrackPayload(message) {
    const cues = SubtitleParser.parseSubtitlePayload(message.body, message.contentType);
    if (!state.watchId || state.watchId !== getWatchId(window.location.pathname)) return;
    if (site.live) acceptLiveTrack(cues);
    else acceptTrack(cues, message);
  }

  function currentVideoTime() {
    return getPlaybackVideo()?.currentTime ?? 0;
  }

  function renderAt(time) {
    const currentOverlay = ensureOverlay();
    if (!currentOverlay) return;
    const cue = SubtitleParser.findCue(state.cues, time);
    if (cue?.id === lastRenderedId) return;
    lastRenderedId = cue?.id ?? null;
    if (!cue || !state.settings?.enabled) {
      clearRenderedCue();
      return;
    }
    mainElement.textContent = state.translations.get(String(cue.id)) || cue.text;
    secondaryElement.textContent = state.settings.showSecondary ? cue.text : "";
    secondaryElement.hidden = !state.settings.showSecondary;
    currentOverlay.classList.add("has-cue");
  }

  function animationLoop() {
    if (syncPlaybackState()) renderAt(currentVideoTime());
    else clearRenderedCue();
    requestAnimationFrame(animationLoop);
  }

  let lastMetadata = "";
  function captureMetadata() {
    if (!site || !state.watchId) return;
    const pick = (selectors) => selectors.flatMap((selector) => [...document.querySelectorAll(selector)].map((element) => element.textContent?.trim())).filter(Boolean);
    const titles = pick(site.titleSelectors);
    const metadata = {
      pageTitle: document.title.replace(site.pageTitleSuffixPattern, "").trim(),
      title: titles[0] || "",
      episode: titles.slice(1).join(" · "),
      description: pick(site.descriptionSelectors)[0] || "",
      url: window.location.href,
    };
    const serialized = JSON.stringify(metadata);
    if (serialized === lastMetadata) return;
    lastMetadata = serialized;
    state.metadata = metadata;
  }

  function appendLiveDomCue(text, time) {
    const previous = state.cues.at(-1);
    if (previous?.text === text) {
      previous.end = Math.max(previous.end, time + LIVE_DOM_CUE_SECONDS);
      return;
    }
    if (previous) previous.end = Math.min(previous.end, Math.max(previous.start + 0.1, time));
    state.cues.push({ id: String(state.liveNextId++), start: Math.max(0, time - 0.2), end: time + LIVE_DOM_CUE_SECONDS, text });
    if (state.cues.length > LIVE_CUE_HISTORY) {
      for (const dropped of state.cues.splice(0, state.cues.length - LIVE_CUE_HISTORY)) state.translations.delete(String(dropped.id));
    }
    setStatus("captured", `直播字幕收集中 · ${state.cues.length} 句`);
    scheduleLiveTranslation();
  }

  function captureDomFallback() {
    if (!state.playbackStarted || !state.watchId) return;
    const nativeContainer = document.querySelector(site.nativeCueSelector);
    const text = nativeContainer?.textContent?.replace(/\s+/gu, " ").trim();
    if (!text || SubtitleParser.japaneseScore(text) < 0.18) return;
    const time = currentVideoTime();
    if (site.live) return appendLiveDomCue(text, time);
    const previous = state.domFallback.at(-1);
    if (previous?.text === text) {
      previous.end = Math.max(previous.end, time + 1.5);
      return;
    }
    state.domFallback.push({ id: String(state.domFallback.length), start: Math.max(0, time - 0.25), end: time + 2.5, text });
    if (!state.cues.length) setStatus("capturing", `字幕軌未攔截，已即時收集 ${state.domFallback.length} 句`);
  }

  function observeDom() {
    captureMetadata();
    captureDomFallback();
  }

  const domObserver = new MutationObserver(observeDom);
  function startDomObserver() {
    if (!document.documentElement) return requestAnimationFrame(startDomObserver);
    domObserver.observe(document.documentElement, { childList: true, characterData: true, subtree: true });
    observeDom();
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data?.source !== BRIDGE_SOURCE) return;
    if (event.data.type === "TRACK_PAYLOAD") handleTrackPayload(event.data);
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "GET_PAGE_STATUS") {
      syncPlaybackState();
      sendResponse({
        ok: true,
        status: state.status,
        detail: state.detail,
        cueCount: state.cues.length,
        translatedCount: state.translations.size,
        playbackStarted: state.playbackStarted,
        metadata: state.metadata,
      });
      return false;
    }
    if (message?.type === "RETRANSLATE") {
      loadSettings()
        .then(() => {
          state.forceNext = true;
          if (site.live) return translateLiveBatch();
          if (!state.cues.length && state.domFallback.length >= 2) state.cues = [...state.domFallback];
          return translateCurrentTrack(true);
        })
        .then(() => sendResponse({ ok: true }))
        .catch((error) => {
          setStatus("error", error.message);
          sendResponse({ ok: false, error: error.message });
        });
      return true;
    }
    if (message?.type === "SETTINGS_UPDATED") {
      loadSettings().then(() => sendResponse({ ok: true })).catch((error) => sendResponse({ ok: false, error: error.message }));
      return true;
    }
    return false;
  });

  if (site) {
    loadSettings().catch((error) => setStatus("error", error.message));
    startDomObserver();
    requestAnimationFrame(animationLoop);
  }
})();
