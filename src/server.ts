import http from 'node:http';
import fs from 'node:fs/promises';
import fssync from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import chokidar from 'chokidar';
import { init, parse } from 'es-module-lexer';
import { SimpleModuleGraph } from './moduleGraph.js';
import type { Plugin, ServerContext } from './types.js';
import { fileURLToPath } from 'node:url';

// === 輔助 ===
const PORT = 5173;
const ROOT = process.cwd();
const HMR_CLIENT_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  './hmrClient.js'
);

type UserConfig = { plugins?: Plugin[] };

// 動態載入 mini.config.ts（若沒有就回預設）
async function loadUserConfig(): Promise<UserConfig> {
  // 載入配置文件
  const cfgPath = path.resolve(ROOT, 'mini.config.ts');
  if (fssync.existsSync(cfgPath)) {
    const mod = await import(pathToFileUrl(cfgPath));
    return (mod.default || mod) as UserConfig;
  }
  return {};
}

function pathToFileUrl(p: string) {
  return 'file://' + p;
}

async function readFileIfExists(p: string) {
  try {
    return await fs.readFile(p, 'utf8');
  } catch {
    return null;
  }
}

// 解析相對 import 成絕對檔案路徑（不支援裸模組）
function resolveRelative(id: string, importer?: string) {
  if (id.startsWith('/') || id.startsWith('http')) return id; // 已是絕對 URL
  if (!importer) return null;
  const abs = new URL(id, 'file://' + importer).pathname;
  return abs;
}

// === 主程式 ===
async function main() {
  const user = await loadUserConfig();
  const plugins: Plugin[] = [
    // 使用者插件優先
    ...(user.plugins ?? []),
    // 內建插件（css / html 最後注入）
    (await import('./plugins/css.js')).cssPlugin(),
    (await import('./plugins/html.js')).htmlPlugin()
  ];

  const moduleGraph = new SimpleModuleGraph();

  // WebSocket
  const server = http.createServer(requestListener);
  const wss = new WebSocketServer({ noServer: true });
  const wsSend = (msg: any) => {
    const data = JSON.stringify(msg);
    wss.clients.forEach((c) => c.readyState === 1 && c.send(data));
  };

  // 讓插件能註冊開發期 middleware / 補資料
  const ctx: ServerContext = { root: ROOT, wsSend, moduleGraph };
  await Promise.all(plugins.map((p) => p.configureServer?.(ctx)));

  // HMR：watch 檔案
  const watcher = chokidar.watch([path.resolve(ROOT)], {
    ignored: (p) => p.includes('node_modules') || p.includes('/.git/'),
    ignoreInitial: true
  });

  watcher.on('change', async (file) => {
    // 查反向依賴，發 update
    const importers = Array.from(moduleGraph.getImporters(file));
    wsSend({ type: 'update', updates: importers.length ? importers : [file] });
    await Promise.all(
      plugins.map((p) =>
        p.handleHotUpdate?.({ file, modules: importers, server: ctx })
      )
    );
  });

  // 升級 WS
  server.on('upgrade', (req, socket, head) => {
    if (req.url === '/__mini_vite_ws__') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
        ws.send(JSON.stringify({ type: 'connected' }));
      });
    } else {
      socket.destroy();
    }
  });

  // HTTP server
  async function requestListener(
    req: http.IncomingMessage,
    res: http.ServerResponse
  ) {
    try {
      if (!req.url) return end404(res);
      const url = new URL(req.url, `http://${req.headers.host}`);
      // 1) 提供 HMR 客戶端
      if (url.pathname === '/__mini_vite_hmr_client__') {
        const code = await fs.readFile(HMR_CLIENT_PATH, 'utf8');
        res.setHeader('Content-Type', 'application/javascript');
        return res.end(code);
      }

      // 2) 提供範例（static 根：examples/basic）
      const isHtml = url.pathname.endsWith('.html') || url.pathname === '/';
      const targetPath = isHtml
        ? path.resolve(ROOT, 'examples/basic/index.html')
        : // 其餘當作檔案
          path.resolve(ROOT, decodeURIComponent(url.pathname).slice(1));

      // 3) HTML：transformIndexHtml
      if (isHtml) {
        let html = await fs.readFile(targetPath, 'utf8');
        for (const p of plugins) {
          if (p.transformIndexHtml) html = await p.transformIndexHtml(html);
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.end(html);
      }

      // 4) 其他：模組請求（.js/.ts/.css …）
      const id = toFileId(targetPath);
      const served = await serveModule(id, url.searchParams.has('t'));
      if (!served) return end404(res);
      // res.setHeader(
      //   'Content-Type',
      //   mime.getType(id) || 'application/javascript'
      // );
      res.setHeader('Content-Type', 'application/javascript');
      return res.end(served);
    } catch (e: any) {
      res.statusCode = 500;
      res.end(String(e?.stack || e));
    }
  }

  // 將檔案轉成 JS：resolve -> load -> read -> transform -> rewrite import
  async function serveModule(
    id: string,
    bypassCache = false
  ): Promise<string | null> {
    // resolveId（插件）
    for (const p of plugins) {
      if (p.resolveId) {
        const r = await p.resolveId(id, undefined);
        if (r) id = r;
      }
    }

    // load（插件）
    let code: string | null = null;
    for (const p of plugins) {
      if (p.load) {
        const r = await p.load(id);
        if (r != null) {
          code = r;
          break;
        }
      }
    }
    // fallback：讀檔
    if (code == null) {
      if (!fssync.existsSync(id)) return null;
      code = (await fs.readFile(id, 'utf8')) as string;
    }

    // transform（插件流水線）
    for (const p of plugins) {
      if (p.transform) {
        const out = await p.transform(code, id);
        if (out != null) code = typeof out === 'string' ? out : out.code;
      }
    }

    // 解析 import，建 module graph，並改寫 import 路徑為絕對 file 路徑
    await init;
    const [imports] = parse(code);
    const deps = new Set<string>();
    let transformed = '';
    let lastIndex = 0;

    for (const imp of imports) {
      const s = imp.s;
      const e = imp.e;
      const spec = code.slice(s, e);
      const resolved = spec.startsWith('.') ? resolveRelative(spec, id) : null;
      if (resolved) {
        deps.add(resolved);
        transformed += code.slice(lastIndex, s) + resolved;
        lastIndex = e;
      }
    }
    transformed += code.slice(lastIndex);

    // 更新圖
    moduleGraph.ensureEntry(id);
    moduleGraph.setDeps(id, deps);

    // 對 .ts 檔最小處理（交給瀏覽器 ESM，這裡不真轉譯，只是示意）
    if (id.endsWith('.ts')) {
      transformed = transformed.replace(/: *[^=;]+(?=[=;,)])/g, ''); // 直接拔型別（極簡示意）
    }

    return transformed;
  }

  function end404(res: http.ServerResponse) {
    res.statusCode = 404;
    res.end('Not found');
  }

  server.listen(PORT, () => {
    // eslint-disable-next-line no-console
    console.log(`[mini-vite] dev server running at http://localhost:${PORT}`);
  });
}

function toFileId(p: string) {
  return path.isAbsolute(p) ? p : path.resolve(process.cwd(), p);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
