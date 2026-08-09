"use strict";

const form = document.querySelector("#api-form");
const apiKeyInput = document.querySelector("#api-key");
const statusElement = document.querySelector("#save-status");
const saveButton = document.querySelector("#save");
const clearButton = document.querySelector("#clear");

async function loadApiKey() {
  const stored = await chrome.storage.local.get("settings");
  apiKeyInput.value = stored.settings?.apiKey || "";
  const buildResult = await chrome.runtime.sendMessage({ type: "HAS_BUILD_API_KEY" });
  if (!apiKeyInput.value && buildResult?.hasKey) statusElement.textContent = "目前使用 .env build key。";
}

async function persistApiKey(apiKey) {
  const stored = await chrome.storage.local.get("settings");
  const settings = SubtitleSettings.mergeSettings({ ...stored.settings, apiKey: apiKey.trim() });
  await chrome.storage.local.set({ settings });
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  saveButton.disabled = true;
  form.dataset.state = "loading";
  statusElement.textContent = "儲存中…";
  try {
    await persistApiKey(apiKeyInput.value);
    form.dataset.state = "success";
    statusElement.textContent = apiKeyInput.value.trim() ? "瀏覽器 key 已儲存。" : "已改用 .env build key。";
  } catch (error) {
    form.dataset.state = "error";
    statusElement.textContent = `無法儲存：${error.message}`;
  } finally {
    saveButton.disabled = false;
  }
});

clearButton.addEventListener("click", async () => {
  apiKeyInput.value = "";
  await persistApiKey("");
  form.dataset.state = "success";
  statusElement.textContent = "瀏覽器 key 已清除。";
});

loadApiKey().catch((error) => {
  form.dataset.state = "error";
  statusElement.textContent = `無法讀取設定：${error.message}`;
});

