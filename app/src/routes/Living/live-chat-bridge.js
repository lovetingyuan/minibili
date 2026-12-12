// Babel 将 __$ 前缀的函数转成源码字符串，供 WebView 执行。
function __$installLiveChatBridge() {
  if (
    window.__minibiliLiveChat ||
    location.origin !== "https://live.bilibili.com" ||
    !/^\/h5\/\d+\/?$/.test(location.pathname)
  ) {
    return;
  }

  // B 站每 30 秒发一次弹幕心跳。没有人发弹幕时仍然可以靠心跳判断连接。
  const SOCKET_IDLE_MS = 45000;
  const RECONNECT_GRACE_MS = 20000;
  const FOREGROUND_GRACE_MS = 5000;
  const RELOAD_INTERVAL_MS = 60000;
  const reloadKey = `minibili-live-chat-reload:${location.pathname}`;
  let appForeground = true;
  let checkAfter = 0;
  let reconnectStartedAt = 0;
  let lastPacketAt = Date.now();
  let socket;
  let player;
  let history;
  let items;
  let prompt;

  const isVisible = () => appForeground && !document.hidden;

  function syncScroll() {
    if (!isVisible() || !history?.isConnected || !history.clientHeight) {
      return;
    }
    // 网页锁住滚动后会把新消息放进缓冲区。点提示条可一并解锁和刷出积压消息。
    if (prompt?.style.display === "flex" && prompt.textContent.trim()) {
      prompt.click();
    }
    const bottom = history.scrollHeight - history.clientHeight;
    if (bottom - history.scrollTop > 1) {
      history.scrollTop = bottom;
    }
  }

  const chatObserver = new MutationObserver(syncScroll);
  const resizeObserver =
    typeof ResizeObserver === "function" ? new ResizeObserver(syncScroll) : null;

  function bindChat() {
    const nextHistory = document.getElementById("chat-history-list");
    const nextItems = document.getElementById("chat-items");
    const nextPrompt = document.getElementById("danmaku-buffer-prompt");
    if (history === nextHistory && items === nextItems && prompt === nextPrompt) {
      return;
    }
    chatObserver.disconnect();
    resizeObserver?.disconnect();
    history = nextHistory;
    items = nextItems;
    prompt = nextPrompt;
    if (items) {
      chatObserver.observe(items, { childList: true });
      resizeObserver?.observe(items);
    }
    if (history) {
      resizeObserver?.observe(history);
    }
    if (prompt) {
      chatObserver.observe(prompt, { attributes: true, attributeFilter: ["style"] });
    }
    syncScroll();
  }

  function recordPacket() {
    lastPacketAt = Date.now();
    reconnectStartedAt = 0;
  }

  // 在播放器建立连接前捕获弹幕 socket，让网页自己的 close 处理器负责重连。
  const NativeWebSocket = window.WebSocket;
  if (typeof NativeWebSocket === "function") {
    window.WebSocket = new Proxy(NativeWebSocket, {
      construct(target, args, newTarget) {
        const next = Reflect.construct(target, args, newTarget);
        const url = new URL(next.url);
        if (url.hostname.endsWith(".chat.bilibili.com") && url.pathname === "/sub") {
          socket = next;
          next.addEventListener("message", () => {
            if (socket === next) {
              recordPacket();
            }
          });
          next.addEventListener("close", () => {
            if (socket === next && !reconnectStartedAt) {
              reconnectStartedAt = Date.now();
            }
          });
        }
        return next;
      },
    });
  }

  function checkConnection() {
    if (!isVisible() || !navigator.onLine || !items?.isConnected) {
      return;
    }
    // Android 的文档开始注入可能晚于播放器建连，此时从播放器事件观察现有连接。
    const nextPlayer = window.playerInstance;
    if (!socket && nextPlayer !== player && typeof nextPlayer?.on === "function") {
      player = nextPlayer;
      const recordPlayerPacket = () => {
        if (!socket && player === nextPlayer) {
          recordPacket();
        }
      };
      player.on("receiveMessage", recordPlayerPacket);
      player.on("receiveOnlineCount", recordPlayerPacket);
    }

    const now = Date.now();
    const retrying = reconnectStartedAt > 0;
    const waitUntil = retrying
      ? reconnectStartedAt + RECONNECT_GRACE_MS
      : lastPacketAt + SOCKET_IDLE_MS;
    if (now < checkAfter || now < waitUntil) {
      return;
    }
    if (!retrying && socket && socket.readyState === NativeWebSocket.OPEN) {
      reconnectStartedAt = now;
      socket.close();
      return;
    }
    // 网页重试耗尽或没有可重连的 socket 时，重新加载当前房间。
    try {
      const lastReloadAt = Number(sessionStorage.getItem(reloadKey));
      if (now - lastReloadAt < RELOAD_INTERVAL_MS) {
        return;
      }
      sessionStorage.setItem(reloadKey, String(now));
    } catch {
      // WebView 禁用存储时仍可恢复，连接超时本身会限制重载频率。
    }
    checkAfter = now + RELOAD_INTERVAL_MS;
    location.reload();
  }

  function resume() {
    if (isVisible()) {
      checkAfter = Date.now() + FOREGROUND_GRACE_MS;
      bindChat();
      syncScroll();
    }
  }

  window.__minibiliLiveChat = {
    setForeground(foreground) {
      appForeground = foreground;
      resume();
    },
  };
  new MutationObserver(() => {
    if (!history?.isConnected || !items?.isConnected || !prompt?.isConnected) {
      bindChat();
    }
  }).observe(document, { childList: true, subtree: true });
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("pageshow", resume);
  window.addEventListener("online", resume);
  bindChat();
  window.setInterval(checkConnection, 2000);
}

export const LIVE_CHAT_BRIDGE_SCRIPT = `(${__$installLiveChatBridge})();true;`;
