import type { Plugin } from '../types.js';

export function htmlPlugin(): Plugin {
  return {
    name: 'mini:html',
    async transformIndexHtml(html) {
      // 注入一段 HMR 客戶端腳本
      const client = `
<script type="module">
  import "/__mini_vite_hmr_client__";
</script>`;
      return html.replace('</head>', `${client}\n</head>`);
    }
  };
}
