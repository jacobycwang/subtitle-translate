(function initNetflixAiSubtitles() {
  "use strict";

  const BRIDGE_SOURCE = "netflix-ai-subtitle-bridge";

  function getWatchId(pathname) {
    return String(pathname || "").match(/^\/watch\/([^/?#]+)/u)?.[1] || "";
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
    detail: initialWatchId ? "開始播放後自動翻譯" : "只在 Netflix 播放頁翻譯",
    forceNext: false,
    domFallback: [],
  };

  let overlay;
  let statusElement;
  let mainElement;
  let secondaryElement;
  let lastRenderedId = null;
  let translationPromise = null;

  function getPlaybackVideo() {
    if (!state.watchId) return null;
    return document.querySelector(".watch-video video, [data-uia='player'] video, .nf-player-container video, video");
  }

  function getPlayerRoot() {
    return document.fullscreenElement || document.querySelector(".watch-video, [data-uia='player'], .nf-player-container") || document.body;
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
    state.status = watchId ? "waiting" : "inactive";
    state.detail = watchId ? "開始播放後自動翻譯" : "只在 Netflix 播放頁翻譯";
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
    overlay.dataset.state = state.status;
    overlay.hidden = !state.playbackStarted || !state.settings?.enabled;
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
    if (justStarted) {
      state.playbackStarted = true;
      setStatus("waiting", state.cues.length ? "字幕已就緒，準備翻譯" : "等待日文字幕軌");
      if (state.cues.length) void translateCurrentTrack(state.forceNext).catch((error) => setStatus("error", error.message));
      state.forceNext = false;
    }

    const active = Boolean(state.settings?.enabled && state.playbackStarted);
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

  async function checkForCachedTranslations() {
    if (!state.cues.length || state.translations.size) return;
    try {
      const response = await chrome.runtime.sendMessage({
        type: "CHECK_CACHE",
        watchId: state.watchId,
        cues: state.cues,
        model: state.settings?.model,
      });
      if (response?.ok && response?.cached && response?.translations) {
        state.translations = new Map(response.translations.map(({ id, translation }) => [String(id), translation]));
        lastRenderedId = null;
        setStatus("ready", `已載入快取 · ${state.translations.size} 句`);
      }
    } catch {
      // Silent cache check fallback
    }
  }

  async function translateCurrentTrack(force = false) {
    if (!state.settings?.enabled || !state.playbackStarted || !state.watchId || !state.cues.length) return;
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

  function acceptTrack(cues, context = {}) {
    if (!state.watchId || state.watchId !== getWatchId(window.location.pathname) || cues.length < 8) return false;
    const sample = cues.slice(0, 120).map((cue) => cue.text).join("");
    const urlSuggestsJapanese = /(?:^|[?&/_-])(?:ja|jpn|ja-JP)(?:[?&/_=.-]|$)/iu.test(context.url || "");
    if (!urlSuggestsJapanese && SubtitleParser.japaneseScore(sample) < 0.18) return false;
    if (cues.length < state.cues.length && cues.at(-1)?.end <= state.cues.at(-1)?.end) return false;
    state.cues = cues;
    state.translations.clear();
    lastRenderedId = null;
    if (!state.playbackStarted) {
      setStatus("waiting", `已擷取字幕 · 播放後翻譯 ${cues.length} 句`);
      void checkForCachedTranslations();
      return true;
    }
    setStatus("captured", `已擷取整集字幕 · ${cues.length} 句`);
    void translateCurrentTrack(state.forceNext).catch((error) => setStatus("error", error.message));
    state.forceNext = false;
    return true;
  }

  function handleTrackPayload(message) {
    const cues = SubtitleParser.parseSubtitlePayload(message.body, message.contentType);
    acceptTrack(cues, message);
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
    if (!cue || !state.settings?.enabled || !state.playbackStarted) {
      clearRenderedCue();
      return;
    }
    mainElement.textContent = state.translations.get(String(cue.id)) || (state.status === "translating" ? "翻譯整集中…" : cue.text);
    secondaryElement.textContent = state.settings.showSecondary ? cue.text : "";
    secondaryElement.hidden = !state.settings.showSecondary;
    currentOverlay.classList.add("has-cue");
  }

  function animationLoop() {
    if (syncPlaybackState()) renderAt(currentVideoTime());
    else clearRenderedCue();
    requestAnimationFrame(animationLoop);
  }

  function captureDomFallback() {
    if (!state.playbackStarted || !state.watchId) return;
    const nativeContainer = document.querySelector(".player-timedtext-text-container");
    const text = nativeContainer?.textContent?.replace(/\s+/gu, " ").trim();
    if (!text || SubtitleParser.japaneseScore(text) < 0.18) return;
    const time = currentVideoTime();
    const previous = state.domFallback.at(-1);
    if (previous?.text === text) {
      previous.end = Math.max(previous.end, time + 1.5);
      return;
    }
    state.domFallback.push({ id: String(state.domFallback.length), start: Math.max(0, time - 0.25), end: time + 2.5, text });
    if (!state.cues.length) setStatus("capturing", `字幕軌未攔截，已即時收集 ${state.domFallback.length} 句`);
  }

  const domObserver = new MutationObserver(captureDomFallback);
  function startDomObserver() {
    if (!document.documentElement) return requestAnimationFrame(startDomObserver);
    domObserver.observe(document.documentElement, { childList: true, characterData: true, subtree: true });
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data?.source !== BRIDGE_SOURCE) return;
    if (event.data.type === "TRACK_PAYLOAD") handleTrackPayload(event.data);
    if (event.data.type === "METADATA" && state.watchId) state.metadata = { ...state.metadata, ...event.data.metadata };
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
          if (!state.playbackStarted) throw new Error("請先開始播放 Netflix 影片");
          state.forceNext = true;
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

  loadSettings().catch((error) => setStatus("error", error.message));
  startDomObserver();
  requestAnimationFrame(animationLoop);
})();
