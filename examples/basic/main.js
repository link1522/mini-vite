import './style.css';

const el = document.getElementById('app');
el.textContent = 'Hello from mini-vite 👋2 ';
console.log('hi 123');

// 簡易接受 HMR：重新 import 會覆蓋 style 與此模組執行
// （真 Vite 會提供 import.meta.hot，這裡用 client 做到最少可用）
