// 這個檔案會被當作 ESM 提供給瀏覽器端
const ws = new WebSocket(`ws://${location.host}/__mini_vite_ws__`);

ws.onmessage = async (e) => {
  const msg = JSON.parse(e.data);
  if (msg.type === 'connected') {
    console.debug('[mini-vite] connected');
  } else if (msg.type === 'update') {
    // 最土砲：對每個受影響模組，強制重新 import（加時間戳避免快取）
    for (const id of msg.updates) {
      let newUrl = id + (id.includes('?') ? '&' : '?') + 't=' + Date.now();
      newUrl = newUrl.replace('D:\\side\\mini-vite', '..').replace('\\', '/');
      try {
        await import(newUrl);
        console.debug('[mini-vite] hot updated', id);
      } catch (err) {
        console.warn('[mini-vite] HMR fallback reload', id, err);
        location.reload();
      }
    }
  }
};

// 提供很簡單的 API（模擬 import.meta.hot.accept）
export function accept(cb) {
  cb?.();
}
