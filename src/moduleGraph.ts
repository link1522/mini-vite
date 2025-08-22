export class SimpleModuleGraph {
  // id -> deps
  private deps = new Map<string, Set<string>>();
  // id -> importers
  private importers = new Map<string, Set<string>>();

  ensureEntry(id: string) {
    if (!this.deps.has(id)) this.deps.set(id, new Set());
    if (!this.importers.has(id)) this.importers.set(id, new Set());
  }

  setDeps(id: string, deps: Set<string>) {
    this.ensureEntry(id);

    // remove old reverse edges
    const prev = this.deps.get(id)!;
    for (const d of prev) {
      this.importers.get(d)?.delete(id);
    }

    // set new deps
    this.deps.set(id, deps);
    for (const d of deps) {
      this.ensureEntry(d);
      this.importers.get(d)!.add(id);
    }
  }

  getImporters(id: string): Set<string> {
    return new Set(this.importers.get(id) ?? []);
  }
}
