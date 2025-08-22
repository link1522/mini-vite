import type { Plugin, TransformResult } from '../types.js';

export function cssPlugin(): Plugin {
  return {
    name: 'mini:css',
    async resolveId(id, importer) {
      if (id.endsWith('.css')) {
        // 將相對路徑轉成絕對 URL-like id（不處理裸模組）
        if (importer && id.startsWith('.')) {
          const url = new URL(id, 'file://' + importer).pathname;
          return url;
        }
      }
      return null;
    },
    async load(id) {
      if (id.endsWith('.css')) {
        // 回傳原始內容讓 transform 處理
        // 實作交給 server 讀檔（此處不讀檔）
        return null;
      }
      return null;
    },
    async transform(code, id): Promise<TransformResult | null> {
      if (!id.endsWith('.css')) return null;
      const escaped = code
        .replace(/\\/g, '\\\\')
        .replace(/`/g, '\\`')
        .replace(/\$\{/g, '\\${'); // 避免 template 字面量插值

      const js = `
const css = \`${escaped}\`;
let style = document.querySelector('style[data-mini-css="${id}"]');
if (!style) {
  style = document.createElement('style');
  style.setAttribute('data-mini-css', '${id}');
  document.head.appendChild(style);
}
style.textContent = css;
export default css;`;
      return { code: js };
    }
  };
}
