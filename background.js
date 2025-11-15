chrome.commands.onCommand.addListener(async (command) => {
  if (command === "seek-forward-1s") {
    await seekAllTabs(1);
  } else if (command === "seek-backward-1s") {
    await seekAllTabs(-1);
  }
});

// popup からのメッセージ
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "seekRelativeAll") {
    seekAllTabs(message.delta || 0);
  } else if (message.type === "playAll") {
    controlAllTabs("play");
  } else if (message.type === "pauseAll") {
    controlAllTabs("pause");
  }
});

// 共通処理: 全タブの動画を相対シーク
async function seekAllTabs(delta) {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.id) continue;
    chrome.tabs.sendMessage(tab.id, {
      type: "seekRelative",
      delta
    }).catch(() => {});
  }
}

// 共通処理: 全タブの動画を play/pause
async function controlAllTabs(action) {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.id) continue;
    chrome.tabs.sendMessage(tab.id, {
      type: "controlPlayback",
      action
    }).catch(() => {});
  }
}
