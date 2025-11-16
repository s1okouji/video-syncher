// --- 状態管理 ---
const DEFAULT_SYNC_STATE = {
  masterTabId: null,
  offsets: {}, // { [tabId]: offsetInSeconds }
};

let syncState = { ...DEFAULT_SYNC_STATE };

initializeSyncState();

// --- イベントリスナー ---

// ツールバーアイコンクリックでサイドパネルを開く
chrome.action.onClicked.addListener(async (tab) => {
  await chrome.sidePanel.open({ windowId: tab.windowId });
});

// キーボードショートカット
chrome.commands.onCommand.addListener(async (command) => {
  if (command === "seek-forward-1s") {
    await seekMasterAndSync(1);
  } else if (command === "seek-backward-1s") {
    await seekMasterAndSync(-1);
  }
});

// sidepanel.js からのメッセージを処理
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.type) {
    // sidepanelからマスターとオフセットの状態が送られてきた
    case "updateSyncState":
      applySyncStateUpdate(message.masterTabId, message.offsets, {
        persist: true,
      });
      console.log("Sync state updated:", syncState);
      break;

    // グローバルな再生/一時停止
    case "playAll":
      controlMasterAndSync("play");
      break;
    case "pauseAll":
      controlMasterAndSync("pause");
      break;

    // グローバルなシーク
    case "seekRelativeAll":
      seekMasterAndSync(message.delta || 0);
      break;

    // popupからの同期要求
    case "sync":
      const { offset, targetTabId } = message;

      if (
        targetTabId &&
        syncState.masterTabId &&
        syncState.masterTabId !== targetTabId
      ) {
        // 1. マスタータブから現在の再生時間を取得
        chrome.tabs.sendMessage(
          syncState.masterTabId,
          { type: "getTime" },
          (response) => {
            if (chrome.runtime.lastError) {
              console.warn(
                `Could not get time from master tab ${syncState.masterTabId}:`,
                chrome.runtime.lastError.message,
              );
              return;
            }

            if (response && typeof response.currentTime === "number") {
              const masterTime = response.currentTime;
              const targetTime = masterTime + offset;

              // 2. ターゲットタブをシーク
              chrome.tabs
                .sendMessage(targetTabId, {
                  type: "seekAbsolute",
                  time: targetTime,
                })
                .catch(() => {}); // エラーは無視
            }
          },
        );
      }
      return true; // 非同期処理

    // popupからの動画一覧取得要求
    case "getVideos":
      if (message.tabId) {
        chrome.tabs.sendMessage(
          message.tabId,
          { type: "getVideos" },
          (response) => {
            if (chrome.runtime.lastError) {
              console.warn(
                `Could not get videos from tab ${message.tabId}:`,
                chrome.runtime.lastError.message,
              );
              sendResponse({ videos: [] }); // エラー時
              return;
            }
            sendResponse(response);
          },
        );
      }
      return true; // 非同期応答
  }
  // 非同期処理がない場合は false を返す
  return false;
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") return;

  const nextMaster =
    "masterTabId" in changes
      ? (changes.masterTabId.newValue ?? null)
      : undefined;
  const nextOffsets =
    "offsets" in changes ? (changes.offsets.newValue ?? {}) : undefined;

  if (typeof nextMaster === "undefined" && typeof nextOffsets === "undefined") {
    return;
  }

  applySyncStateUpdate(nextMaster, nextOffsets);
});

// --- 同期実行関数 ---

// マスタータブを操作し、その結果を他のタブに同期させる
async function seekMasterAndSync(delta) {
  if (!syncState.masterTabId) return;

  try {
    // 1. マスタータブに相対シークを命令し、シーク後の時間を返してもらう
    const response = await chrome.tabs.sendMessage(syncState.masterTabId, {
      type: "seekRelative",
      delta: delta,
    });

    if (response && typeof response.currentTime === "number") {
      const masterTime = response.currentTime;

      // 2. 全ての管理対象タブに絶対時間でのシークを命令
      const allTabIds = Object.keys(syncState.offsets).map(Number);
      allTabIds.push(syncState.masterTabId); // マスターも念のため含める
      const uniqueTabIds = [...new Set(allTabIds)];

      for (const tabId of uniqueTabIds) {
        if (tabId === syncState.masterTabId) continue; // マスターは既にシーク済み

        const offset = syncState.offsets[tabId] || 0;
        const targetTime = masterTime + offset;

        chrome.tabs
          .sendMessage(tabId, { type: "seekAbsolute", time: targetTime })
          .catch(() => {});
      }
    }
  } catch (e) {
    console.warn(
      `Could not sync seek with master tab ${syncState.masterTabId}:`,
      e,
    );
  }
}

// 全ての管理対象タブに再生/一時停止を命令する
async function controlMasterAndSync(action) {
  const allTabIds = Object.keys(syncState.offsets).map(Number);
  if (syncState.masterTabId) {
    allTabIds.push(syncState.masterTabId);
  }
  const uniqueTabIds = [...new Set(allTabIds)];

  for (const tabId of uniqueTabIds) {
    chrome.tabs
      .sendMessage(tabId, { type: "controlPlayback", action })
      .catch((e) => {
        console.log(e);
      });
  }
}

async function initializeSyncState() {
  try {
    const stored = await chrome.storage.local.get(["masterTabId", "offsets"]);
    const initialMaster =
      typeof stored.masterTabId === "number" || stored.masterTabId === null
        ? stored.masterTabId
        : DEFAULT_SYNC_STATE.masterTabId;
    applySyncStateUpdate(initialMaster, stored.offsets ?? {});
  } catch (error) {
    console.warn("Failed to load sync state from storage:", error);
  }
}

function applySyncStateUpdate(masterTabId, offsets, { persist = false } = {}) {
  if (typeof masterTabId !== "undefined") {
    syncState.masterTabId =
      typeof masterTabId === "number" || masterTabId === null
        ? masterTabId
        : DEFAULT_SYNC_STATE.masterTabId;
  }

  if (typeof offsets !== "undefined") {
    syncState.offsets = normalizeOffsets(offsets);
  }

  if (persist) {
    chrome.storage.local
      .set({
        masterTabId: syncState.masterTabId,
        offsets: syncState.offsets,
      })
      .catch((error) =>
        console.warn("Failed to persist sync state to storage:", error),
      );
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeOffsets(rawOffsets) {
  if (!isPlainObject(rawOffsets)) {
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
