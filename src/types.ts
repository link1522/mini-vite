export type TransformResult = string | { code: string; map?: any };

export type Plugin = {
  name: string;

  // Rollup-like
  resolveId?(
    id: string,
    importer?: string
  ): Promise<string | null> | string | null;
  load?(id: string): Promise<string | null> | string | null;
  transform?(
    code: string,
    id: string
  ): Promise<TransformResult | null> | TransformResult | null;

  // Vite-like
  configureServer?(ctx: ServerContext): void | Promise<void>;
  transformIndexHtml?(html: string): Promise<string> | string;
  handleHotUpdate?(ctx: HmrContext): void | Promise<void>;
};

export type ServerContext = {
  root: string;
  wsSend: (msg: any) => void;
  moduleGraph: ModuleGraph;
};

export type HmrContext = {
  file: string;
  modules: string[]; // affected ids
  server: ServerContext;
};

// forward decl to avoid circular import type-only
export type ModuleGraph = {
  setDeps(id: string, deps: Set<string>): void;
  getImporters(id: string): Set<string>;
  ensureEntry(id: string): void;
};
