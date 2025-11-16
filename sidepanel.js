// --- グローバル状態 ---
const DEFAULT_SYNC_STATE = {
  masterTabId: null,
  offsets: {}, // { [tabId]: offsetInSeconds }
};

let masterTabId = DEFAULT_SYNC_STATE.masterTabId;
let tabOffsets = { ...DEFAULT_SYNC_STATE.offsets };

const stateReadyPromise = hydrateStateFromStorage();

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") return;

  let shouldRender = false;

  if ("masterTabId" in changes) {
    const nextMaster = changes.masterTabId.newValue ?? null;
    const normalizedMaster =
      typeof nextMaster === "number" || nextMaster === null
        ? nextMaster
        : DEFAULT_SYNC_STATE.masterTabId;
    if (normalizedMaster !== masterTabId) {
      masterTabId = normalizedMaster;
      shouldRender = true;
    }
  }

  if ("offsets" in changes) {
    tabOffsets = normalizeOffsets(changes.offsets.newValue);
    shouldRender = true;
  }

  if (shouldRender) {
    loadVideoTabs();
  }
});

// --- グローバルコントロールのイベントリスナー ---
document.getElementById("play").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "playAll" });
});

document.getElementById("pause").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "pauseAll" });
});

document.getElementById("refresh-tabs").addEventListener("click", () => {
  loadVideoTabs();
});

// --- メイン処理 ---
document.addEventListener("DOMContentLoaded", async () => {
  await stateReadyPromise;
  await loadVideoTabs();
});

async function loadVideoTabs() {
  await stateReadyPromise;
  const listEl = document.getElementById("tabs-list");
  listEl.textContent = "動画のあるタブを検索中...";

  const targetTabs = await findTabsWithVideoElements();

  if (targetTabs.length === 0) {
    listEl.textContent = "対象の動画タブが見つかりません。";
    return;
  }

  let syncStateChanged = false;
  if (syncOffsetsWithTabs(targetTabs)) {
    syncStateChanged = true;
  }

  const currentMasterIsValid = targetTabs.some((tab) => tab.id === masterTabId);

  // マスターが未設定、または有効なタブから外れた場合は先頭のタブをマスターに設定
  if (!currentMasterIsValid && targetTabs.length > 0) {
    masterTabId = targetTabs[0].id;
    syncStateChanged = true;
  }

  if (syncStateChanged) {
    updateMasterAndOffsets();
  }

  // HTML 生成
  listEl.innerHTML = targetTabs
    .map((tab) => {
      const title = tab.title || "(no title)";
      const url = tab.url || "";
      const isMaster = tab.id === masterTabId;
      const offset = Number(tabOffsets[tab.id]) || 0;
      const sign = offset < 0 ? "-" : "+";
      const absOffset = Math.abs(offset);
      const minutes = Math.floor(absOffset / 60);
      const seconds = absOffset % 60;

      return `
        <div class="video-item ${isMaster ? "is-master" : ""}" data-tab-id="${
          tab.id
        }">
          <div class="tab-title">${isMaster ? "👑 " : ""}${title}</div>
          <div class="tab-url">${url}</div>
          <div class="tab-controls">
            <button class="focus-tab-btn">表示</button>
            ${
              !isMaster
                ? `
                <button class="set-master-btn">マスターに設定</button>
                <div class="offset-controls">
                  <select class="offset-sign">
                    <option value="+" ${sign === "+" ? "selected" : ""}>+</option>
                    <option value="-" ${sign === "-" ? "selected" : ""}>-</option>
                  </select>
                  <input type="number" class="offset-minutes" value="${minutes}" min="0" />
                  <span>分</span>
                  <input type="number" class="offset-seconds" value="${seconds}" min="0" max="59" />
                  <span>秒</span>
                  <button class="sync-btn">🔄 同期</button>
                </div>
                `
                : `<span>(マスタータブ)</span>`
            }
          </div>
        </div>
      `;
    })
    .join("");

  // 生成した要素にイベントリスナーを設定
  addEventListenersToItems();
}

async function findTabsWithVideoElements() {
  const allTabs = await chrome.tabs.query({});
  const inspections = await Promise.all(
    allTabs.map(async (tab) => {
      const tabId = tab.id;
      if (typeof tabId !== "number") {
        return null;
      }
      const url = tab.url || "";
      if (!url.startsWith("http")) {
        return null;
      }

      try {
        const response = await chrome.tabs.sendMessage(tabId, {
          type: "getVideos",
        });
        if (
          response &&
          Array.isArray(response.videos) &&
          response.videos.length
        ) {
          return tab;
        }
      } catch (error) {
        console.warn(`Failed to inspect tab ${tabId} for videos:`, error);
      }
      return null;
    }),
  );

  return inspections.filter(Boolean);
}

function addEventListenersToItems() {
  document.querySelectorAll(".video-item").forEach((item) => {
    const tabId = Number(item.dataset.tabId);
    if (isNaN(tabId)) return;

    // 「表示」ボタン
    item.querySelector(".focus-tab-btn")?.addEventListener("click", () => {
      chrome.tabs.update(tabId, { active: true });
      chrome.tabs.get(tabId, (tab) =>
        chrome.windows.update(tab.windowId, { focused: true }),
      );
    });

    // 「マスターに設定」ボタン
    item.querySelector(".set-master-btn")?.addEventListener("click", () => {
      masterTabId = tabId;
      updateMasterAndOffsets();
      loadVideoTabs(); // UIを再描画
    });

    // オフセット関連の入力イベント
    const updateOffset = () => updateOffsetFromInputs(item, tabId);
    item
      .querySelector(".offset-sign")
      ?.addEventListener("change", updateOffset);
    item
      .querySelector(".offset-minutes")
      ?.addEventListener("change", updateOffset);
    item
      .querySelector(".offset-seconds")
      ?.addEventListener("change", updateOffset);

    // 「同期」ボタン
    item.querySelector(".sync-btn")?.addEventListener("click", () => {
      const offset = Number(tabOffsets[tabId]) || 0;
      chrome.runtime.sendMessage({
        type: "sync",
        targetTabId: tabId,
        offset: offset,
      });
    });
  });
}

function updateOffsetFromInputs(item, tabId) {
  const signEl = item.querySelector(".offset-sign");
  const minEl = item.querySelector(".offset-minutes");
  const secEl = item.querySelector(".offset-seconds");

  if (!signEl || !minEl || !secEl) return;

  const sign = signEl.value === "-" ? -1 : 1;
  const minutes = parseInt(minEl.value, 10) || 0;
  const seconds = parseInt(secEl.value, 10) || 0;

  tabOffsets[tabId] = sign * (minutes * 60 + seconds);
  updateMasterAndOffsets();
}

function updateMasterAndOffsets() {
  persistSyncState().catch((error) =>
    console.warn("Failed to persist sync state:", error),
  );
  chrome.runtime
    .sendMessage({
      type: "updateSyncState",
      masterTabId: masterTabId,
      offsets: tabOffsets,
    })
    .catch(() => {});
}

async function hydrateStateFromStorage() {
  try {
    const stored = await chrome.storage.local.get(["masterTabId", "offsets"]);
    if (typeof stored.masterTabId === "number" || stored.masterTabId === null) {
      masterTabId = stored.masterTabId;
    } else {
      masterTabId = DEFAULT_SYNC_STATE.masterTabId;
    }
    tabOffsets = normalizeOffsets(stored.offsets);
  } catch (error) {
    console.warn("Failed to load sync state from storage:", error);
    masterTabId = DEFAULT_SYNC_STATE.masterTabId;
    tabOffsets = { ...DEFAULT_SYNC_STATE.offsets };
  }
}

function persistSyncState() {
  return chrome.storage.local.set({
    masterTabId,
    offsets: tabOffsets,
  });
}

function normalizeOffsets(rawOffsets) {
  if (!rawOffsets || typeof rawOffsets !== "object") {
    return { ...DEFAULT_SYNC_STATE.offsets };
  }

  const sanitized = {};
  for (const [key, value] of Object.entries(rawOffsets)) {
    const numericValue = Number(value);
    if (Number.isFinite(numericValue)) {
      sanitized[key] = numericValue;
    }
  }
  return sanitized;
}

function syncOffsetsWithTabs(tabs) {
  const nextOffsets = {};
  let changed = false;

  for (const tab of tabs) {
    const key = String(tab.id);
    const existing = Number(tabOffsets[key]);
    if (Number.isFinite(existing)) {
      nextOffsets[key] = existing;
    } else {
      nextOffsets[key] = 0;
      changed = true;
    }
  }

  const prevKeys = Object.keys(tabOffsets);
  const nextKeys = Object.keys(nextOffsets);

  if (prevKeys.length !== nextKeys.length) {
    changed = true;
  } else {
    for (const key of nextKeys) {
      if (tabOffsets[key] !== nextOffsets[key]) {
        changed = true;
        break;
      }
    }
  }

  tabOffsets = nextOffsets;
  return changed;
}
