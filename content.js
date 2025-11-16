chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const videos = document.querySelectorAll("video");
  if (videos.length === 0) {
    // 応答しないと background.js でエラーになることがある
    sendResponse({ videos: [] });
    return false;
  }
  const video = videos[0]; // ページ内の最初の動画を対象とする

  switch (message.type) {
    // 現在の再生時間を返す
    case "getTime":
      sendResponse({ currentTime: video.currentTime });
      return true; // 非同期応答

    // ページ内の動画情報を返す
    case "getVideos":
      const videoData = Array.from(videos).map((v) => ({
        currentTime: v.currentTime,
        duration: v.duration,
      }));
      sendResponse({ videos: videoData });
      return true; // 非同期応答

    // 相対シーク（+n秒 / -n秒）
    case "seekRelative":
      const delta = message.delta || 0;
      const newTime = Math.max(0, video.currentTime + delta);
      video.currentTime = newTime;
      // background.js にシーク後の時間を返す
      sendResponse({ currentTime: newTime });
      return true; // 非同期応答を示す

    // 絶対シーク（指定時間へ）
    case "seekAbsolute":
      const targetTime = message.time;
      if (typeof targetTime === "number") {
        video.currentTime = Math.max(0, targetTime);
      }
      break;

    // 再生・一時停止
    case "controlPlayback":
      if (message.action === "play") {
        video.play().catch(() => {});
      } else if (message.action === "pause") {
        video.pause();
      }
      break;
  }
  return false; // 同期的に処理完了
});
