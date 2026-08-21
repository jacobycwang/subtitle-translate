"use strict";

const elements = {
  enabled: document.querySelector("#enabled"),
  sourceLanguage: document.querySelector("#source-language"),
  targetLanguage: document.querySelector("#target-language"),
  engine: document.querySelector("#engine"),
  model: document.querySelector("#model"),
  modelField: document.querySelector("#model-field"),
  showSecondary: document.querySelector("#show-secondary"),
  fontScale: document.querySelector("#font-scale"),
  fontScaleValue: document.querySelector("#font-scale-value"),
  bottomOffset: document.querySelector("#bottom-offset"),
  bottomOffsetValue: document.querySelector("#bottom-offset-value"),
  translate: document.querySelector("#translate"),
  pageStatus: document.querySelector("#page-status"),
  statusPanel: document.querySelector(".status-panel"),
  cueCount: document.querySelector("#cue-count"),
  keyStatus: document.querySelector("#key-status"),
  openOptions: document.querySelector("#open-options"),
};

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function notifyPage() {
  const tab = await getActiveTab();
  if (!tab?.id) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "SETTINGS_UPDATED" });
  } catch {
    // An unsupported active tab has no content script.
  }
}

async function saveSettings() {
  const stored = await chrome.storage.local.get("settings");
  const settings = SubtitleSettings.mergeSettings({
    ...stored.settings,
    enabled: elements.enabled.checked,
    sourceLanguage: elements.sourceLanguage.value,
    targetLanguage: elements.targetLanguage.value,
    engine: elements.engine.value,
    model: elements.model.value,
    showSecondary: elements.showSecondary.checked,
    fontScale: Number(elements.fontScale.value),
    bottomOffset: Number(elements.bottomOffset.value),
  });
  await chrome.storage.local.set({ settings });
  elements.fontScaleValue.textContent = `${Math.round(settings.fontScale * 100)}%`;
  elements.bottomOffsetValue.textContent = `${settings.bottomOffset}%`;
  await notifyPage();
}

async function loadSettings() {
  const response = await chrome.runtime.sendMessage({ type: "GET_SETTINGS" });
  if (!response?.ok) throw new Error(response?.error || "無法讀取設定");
  const settings = response.settings;
  elements.enabled.checked = settings.enabled;
  elements.sourceLanguage.value = settings.sourceLanguage;
  elements.targetLanguage.value = settings.targetLanguage;
  elements.engine.value = settings.engine;
  elements.model.value = settings.model;
  syncEngineFields();
  elements.showSecondary.checked = settings.showSecondary;
  elements.fontScale.value = String(settings.fontScale);
  elements.fontScaleValue.textContent = `${Math.round(settings.fontScale * 100)}%`;
  elements.bottomOffset.value = String(settings.bottomOffset);
  elements.bottomOffsetValue.textContent = `${settings.bottomOffset}%`;
}

function syncEngineFields() {
  const usesGemini = elements.engine.value === "gemini";
  elements.modelField.hidden = !usesGemini;
  elements.keyStatus.hidden = !usesGemini;
}

function renderInactiveStatus(message) {
  elements.pageStatus.textContent = message;
  elements.statusPanel.dataset.state = "error";
  elements.cueCount.textContent = "...";
  elements.translate.disabled = true;
  elements.translate.dataset.state = "disabled";
  elements.translate.querySelector(".button-label").textContent = "等待日文字幕軌";
}

async function refreshPageStatus() {
  const tab = await getActiveTab();
  if (!tab?.id) {
    renderInactiveStatus("找不到目前分頁");
    return;
  }

  try {
    const response = await chrome.tabs.sendMessage(tab.id, { type: "GET_PAGE_STATUS" });
    if (!response?.ok) {
      renderInactiveStatus(response?.error || "請開啟 Netflix 或 TBS FREE 播放頁");
      return;
    }

    elements.pageStatus.textContent = response.detail || "就緒";
    elements.statusPanel.dataset.state = response.status || "waiting";

    if (response.cueCount) {
      elements.cueCount.textContent = `${response.translatedCount || 0}/${response.cueCount}`;
    } else {
      elements.cueCount.textContent = "...";
    }

    const isTranslating = response.status === "translating";
    const canRetranslate = !isTranslating && Boolean(response.cueCount);

    if (isTranslating) {
      elements.translate.disabled = true;
      elements.translate.dataset.state = "loading";
      elements.translate.querySelector(".button-label").textContent = "整集翻譯中…";
    } else if (canRetranslate) {
      elements.translate.disabled = false;
      elements.translate.dataset.state = "default";
      elements.translate.querySelector(".button-label").textContent = "重新翻譯這一集";
    } else {
      elements.translate.disabled = true;
      elements.translate.dataset.state = "disabled";
      elements.translate.querySelector(".button-label").textContent = "等待日文字幕軌";
    }
  } catch {
    renderInactiveStatus("請開啟 Netflix 或 TBS FREE 播放頁");
  }
}

async function refreshKeyStatus() {
  const [settingsResult, buildResult] = await Promise.all([
    chrome.storage.local.get("settings"),
    chrome.runtime.sendMessage({ type: "HAS_BUILD_API_KEY" }),
  ]);
  elements.keyStatus.textContent = settingsResult.settings?.apiKey || buildResult?.hasKey ? "API key 已設定" : "缺少 API key";
}

async function retranslate() {
  elements.translate.disabled = true;
  elements.translate.dataset.state = "loading";
  elements.translate.querySelector(".button-label").textContent = "整集翻譯中…";
  try {
    await saveSettings();
    const tab = await getActiveTab();
    const response = await chrome.tabs.sendMessage(tab.id, { type: "RETRANSLATE" });
    if (!response?.ok) throw new Error(response?.error || "無法重新翻譯");
    elements.translate.dataset.state = "success";
    elements.translate.querySelector(".button-label").textContent = "已完成整集翻譯 ✓";
    await refreshPageStatus();
  } catch (error) {
    elements.translate.dataset.state = "error";
    elements.translate.querySelector(".button-label").textContent = error.message;
  } finally {
    elements.translate.disabled = false;
    setTimeout(() => {
      void refreshPageStatus();
    }, 2500);
  }
}

for (const element of [elements.enabled, elements.engine, elements.model, elements.showSecondary, elements.fontScale, elements.bottomOffset]) {
  element.addEventListener("change", () => void saveSettings());
}
elements.engine.addEventListener("change", syncEngineFields);

elements.bottomOffset.addEventListener("input", () => {
  elements.bottomOffsetValue.textContent = `${elements.bottomOffset.value}%`;
});

elements.fontScale.addEventListener("input", () => {
  elements.fontScaleValue.textContent = `${Math.round(Number(elements.fontScale.value) * 100)}%`;
});
elements.translate.addEventListener("click", () => void retranslate());
elements.openOptions.addEventListener("click", () => chrome.runtime.openOptionsPage());

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "PAGE_STATUS_CHANGED") {
    void refreshPageStatus();
  }
});

const statusPoll = setInterval(() => {
  void refreshPageStatus();
}, 800);

window.addEventListener("unload", () => {
  clearInterval(statusPoll);
});

Promise.all([loadSettings(), refreshPageStatus(), refreshKeyStatus()]).catch((error) => {
  elements.pageStatus.textContent = error.message;
  elements.statusPanel.dataset.state = "error";
});
