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
