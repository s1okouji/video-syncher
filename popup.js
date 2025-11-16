document.getElementById("back1").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "seekRelativeAll", delta: -1 });
});

document.getElementById("forward1").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "seekRelativeAll", delta: 1 });
});

document.getElementById("play").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "playAll" });
});

document.getElementById("pause").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "pauseAll" });
});

// ⭐ ポップアップ起動時に動画一覧を取得する
document.addEventListener("DOMContentLoaded", async () => {
  const videoListDiv = document.getElementById("video-list");

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    videoListDiv.textContent = "タブが取得できません。";
    return;
  }

  // background に「video一覧を取ってきて」と依頼
  chrome.runtime.sendMessage(
    { type: "getVideos", tabId: tab.id },
    (response) => {
      if (!response || !response.videos) {
        videoListDiv.textContent = "動画が見つかりませんでした。";
        return;
      }

      const videos = response.videos;
      const title = tab.title || "(no title)";

      if (videos.length === 0) {
        videoListDiv.textContent = "動画がありません。";
        return;
      }

      // 一覧描画
      videoListDiv.innerHTML = videos
        .map(
          (v, i) => `
        <div class="video-item">
          <b>#${i + 1}</b><br>
          Tab Title: ${title}<br>
          currentTime: ${v.currentTime.toFixed(2)} 秒<br>
          duration: ${v.duration ? v.duration.toFixed(2) : "0"} 秒
        </div>
      `,
        )
        .join("");
    },
  );
});
