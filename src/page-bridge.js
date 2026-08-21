(function installSubtitleBridge() {
  "use strict";

  if (window.__netflixAiSubtitleBridgeInstalled) return;
  window.__netflixAiSubtitleBridgeInstalled = true;

  const SOURCE = "netflix-ai-subtitle-bridge";
  const seenPayloads = new Set();

  function looksLikeSubtitle(url, contentType = "") {
    if (/thumbnail|sprite|storyboard/iu.test(url)) return false;
    return /timedtext|subtitle|captions?|\/track\/|\.vtt(?:\?|$)|\.ttml(?:\?|$)|\.dfxp(?:\?|$)/iu.test(url) || /text\/(?:vtt|xml)|ttml|dfxp/iu.test(contentType);
  }

  function emit(type, payload) {
    window.postMessage({ source: SOURCE, type, ...payload }, window.location.origin);
  }

  function emitPayload(url, contentType, body) {
    if (!body || body.length > 5_000_000) return;
    const fingerprint = `${url}|${body.length}|${body.slice(0, 80)}`;
    if (seenPayloads.has(fingerprint)) return;
    seenPayloads.add(fingerprint);
    emit("TRACK_PAYLOAD", { url, contentType, body });
  }

  async function inspectResponse(response, fallbackUrl = "") {
    try {
      const url = response.url || fallbackUrl;
      const contentType = response.headers?.get?.("content-type") || "";
      if (!looksLikeSubtitle(url, contentType)) return;
      emitPayload(url, contentType, await response.clone().text());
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
        const url = this.responseURL || this.__netflixAiSubtitleUrl;
        const contentType = this.getResponseHeader("content-type") || "";
        if (!looksLikeSubtitle(url, contentType)) return;
        emitPayload(url, contentType, typeof this.responseText === "string" ? this.responseText : "");
      } catch {
        // Binary XHR responses throw when responseText is accessed.
      }
    });
    return nativeSend.apply(this, argumentsList);
  };
})();
