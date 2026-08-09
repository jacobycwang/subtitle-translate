(function installNetflixSubtitleBridge() {
  "use strict";

  if (window.__netflixAiSubtitleBridgeInstalled) return;
  window.__netflixAiSubtitleBridgeInstalled = true;

  const SOURCE = "netflix-ai-subtitle-bridge";
  const seenPayloads = new Set();

  function isWatchRoute() {
    return /^\/watch\/[^/?#]+/u.test(window.location.pathname);
  }

  function looksLikeSubtitle(url, contentType = "") {
    return /timedtext|subtitle|captions?|\.vtt(?:\?|$)|\.ttml(?:\?|$)|\.dfxp(?:\?|$)/iu.test(url) || /text\/(?:vtt|xml)|ttml|dfxp/iu.test(contentType);
  }

  function emit(type, payload) {
    window.postMessage({ source: SOURCE, type, ...payload }, window.location.origin);
  }

  async function inspectResponse(response, fallbackUrl = "") {
    try {
      if (!isWatchRoute()) return;
      const url = response.url || fallbackUrl;
      const contentType = response.headers?.get?.("content-type") || "";
      if (!looksLikeSubtitle(url, contentType)) return;
      const body = await response.clone().text();
      if (!body || body.length > 5_000_000) return;
      const fingerprint = `${url}|${body.length}|${body.slice(0, 80)}`;
      if (seenPayloads.has(fingerprint)) return;
      seenPayloads.add(fingerprint);
      emit("TRACK_PAYLOAD", { url, contentType, body });
    } catch {
      // Some streaming responses cannot be cloned; XHR and DOM capture remain available.
    }
  }

  const nativeFetch = window.fetch;
  window.fetch = function bridgedFetch(...argumentsList) {
    const requestUrl = typeof argumentsList[0] === "string" ? argumentsList[0] : argumentsList[0]?.url || "";
    return nativeFetch.apply(this, argumentsList).then((response) => {
      void inspectResponse(response, requestUrl);
      return response;
    });
  };

  const nativeOpen = XMLHttpRequest.prototype.open;
  const nativeSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function bridgedOpen(method, url, ...rest) {
    this.__netflixAiSubtitleUrl = String(url || "");
    return nativeOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function bridgedSend(...argumentsList) {
    this.addEventListener("load", () => {
      try {
        if (!isWatchRoute()) return;
        const contentType = this.getResponseHeader("content-type") || "";
        if (!looksLikeSubtitle(this.responseURL || this.__netflixAiSubtitleUrl, contentType)) return;
        const body = typeof this.responseText === "string" ? this.responseText : "";
        if (!body || body.length > 5_000_000) return;
        const url = this.responseURL || this.__netflixAiSubtitleUrl;
        const fingerprint = `${url}|${body.length}|${body.slice(0, 80)}`;
        if (seenPayloads.has(fingerprint)) return;
        seenPayloads.add(fingerprint);
        emit("TRACK_PAYLOAD", { url, contentType, body });
      } catch {
        // Binary XHR responses throw when responseText is accessed.
      }
    });
    return nativeSend.apply(this, argumentsList);
  };

  function collectMetadata() {
    const titleSelectors = ["[data-uia='video-title']", ".video-title h4", ".video-title h3", ".ellipsize-text h4"];
    const descriptionSelectors = ["[data-uia='video-synopsis']", ".video-synopsis", ".preview-modal-synopsis"];
    const titles = titleSelectors.flatMap((selector) => [...document.querySelectorAll(selector)].map((element) => element.textContent?.trim())).filter(Boolean);
    const descriptions = descriptionSelectors.flatMap((selector) => [...document.querySelectorAll(selector)].map((element) => element.textContent?.trim())).filter(Boolean);
    return {
      pageTitle: document.title.replace(/\s*[-–]\s*Netflix.*$/u, "").trim(),
      title: titles[0] || "",
      episode: titles.slice(1).join(" · "),
      description: descriptions[0] || "",
      url: window.location.href,
    };
  }

  let lastMetadata = "";
  function emitMetadata() {
    const metadata = collectMetadata();
    const serialized = JSON.stringify(metadata);
    if (serialized === lastMetadata) return;
    lastMetadata = serialized;
    emit("METADATA", { metadata });
  }

  const metadataObserver = new MutationObserver(emitMetadata);
  function startMetadataObserver() {
    if (!document.documentElement) return requestAnimationFrame(startMetadataObserver);
    metadataObserver.observe(document.documentElement, { childList: true, subtree: true });
    emitMetadata();
  }
  startMetadataObserver();
  window.addEventListener("popstate", emitMetadata);
})();
