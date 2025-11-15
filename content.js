chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "seekRelative") {
    const delta = message.delta || 0;
    const videos = document.querySelectorAll("video");
    videos.forEach((video) => {
      const newTime = Math.max(0, video.currentTime + delta);
      video.currentTime = newTime;
    });
  }

  if (message.type === "controlPlayback") {
    const videos = document.querySelectorAll("video");
    videos.forEach((video) => {
      if (message.action === "play") {
        video.play().catch(() => {});
      } else if (message.action === "pause") {
        video.pause();
      }
    });
  }
});
