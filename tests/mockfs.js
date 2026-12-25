(() => {
  const NF = () => { const e = new Error('A requested file or directory could not be found at the time an operation was processed.'); e.name = 'NotFoundError'; return e; };
  const mk = (kind, name, parent) => ({ kind, name, parent, children: kind === 'directory' ? new Map() : null, data: new Uint8Array(0), mtime: Date.now() });
  const alive = n => { while (n) { if (n.dead) return false; if (!n.parent) return true; if (n.parent.children.get(n.name) !== n) return false; n = n.parent; } return true; };
  window.__FAIL = { writeAfter: -1, count: 0 };
  class FH { constructor(n){ this.n = n; this.kind = 'file'; this.name = n.name; }
    async getFile(){ if (!alive(this.n)) throw NF(); const n = this.n; return new File([n.data], n.name, { lastModified: n.mtime }); }
    async createWritable(){ if (!alive(this.n)) throw NF(); const n = this.n, chunks = [];
      return { write: async d => { if (__FAIL.writeAfter >= 0 && ++__FAIL.count > __FAIL.writeAfter) { const e = new Error('There is not enough space on the disk (quota)'); e.name = 'QuotaExceededError'; throw e; } chunks.push(typeof d === 'string' ? new TextEncoder().encode(d) : new Uint8Array(d instanceof ArrayBuffer ? d : d.buffer || d)); },
        close: async () => { const len = chunks.reduce((a, c) => a + c.length, 0), u = new Uint8Array(len); let o = 0; for (const c of chunks) { u.set(c, o); o += c.length; } n.data = u; n.mtime = Date.now(); } }; }
    async isSameEntry(o){ return o && o.n === this.n; } async queryPermission(){ return 'granted'; } async requestPermission(){ return 'granted'; } }
  class DH { constructor(n){ this.n = n; this.kind = 'directory'; this.name = n.name; }
    async getFileHandle(name, o = {}){ if (!alive(this.n)) throw NF(); let c = this.n.children.get(name); if (!c) { if (!o.create) throw NF(); c = mk('file', name, this.n); this.n.children.set(name, c); } if (c.kind !== 'file') { const e = new Error('type'); e.name = 'TypeMismatchError'; throw e; } return new FH(c); }
    async getDirectoryHandle(name, o = {}){ if (!alive(this.n)) throw NF(); let c = this.n.children.get(name); if (!c) { if (!o.create) throw NF(); c = mk('directory', name, this.n); this.n.children.set(name, c); } return new DH(c); }
    async removeEntry(name, o = {}){ if (!alive(this.n)) throw NF(); const c = this.n.children.get(name); if (!c) throw NF(); if (c.kind === 'directory' && c.children.size && !o.recursive) { const e = new Error('not empty'); e.name = 'InvalidModificationError'; throw e; } this.n.children.delete(name); }
    async *entries(){ if (!alive(this.n)) throw NF(); for (const [k, c] of [...this.n.children]) yield [k, c.kind === 'file' ? new FH(c) : new DH(c)]; }
    async *keys(){ for await (const [k] of this.entries()) yield k; }
    async *values(){ for await (const [, v] of this.entries()) yield v; }
    async isSameEntry(o){ return o && o.n === this.n; }
    async resolve(o){ const path = []; let n = o.n; while (n) { if (n === this.n) return path.reverse(); path.push(n.name); n = n.parent; } return null; }
    async queryPermission(){ return 'granted'; } async requestPermission(){ return 'granted'; } }
  const ROOT = mk('directory', 'PC', null);
  window.__mk = path => { let n = ROOT; for (const p of path.split('/')) { let c = n.children.get(p); if (!c) { c = mk('directory', p, n); n.children.set(p, c); } n = c; } return new DH(n); };
  window.__pick = []; window.showDirectoryPicker = async opts => { window.__lastPickOpts = opts; if (!__pick.length) { const e = new Error('abort'); e.name = 'AbortError'; throw e; } return __pick.shift(); };
  window.__tree = (dh) => { const out = []; const w = (n, p) => { for (const [k, c] of n.children) { const q = p ? p + '/' + k : k; if (c.kind === 'file') out.push(q + ' (' + c.data.length + ')'); else { out.push(q + '/'); w(c, q); } } }; w(dh.n, ''); return out; };
  window.__read = async (dh, path) => { const parts = path.split('/'); const nm = parts.pop(); let d = dh; for (const p of parts) d = await d.getDirectoryHandle(p); return (await (await d.getFileHandle(nm)).getFile()).text(); };
  /* IDB can't clone mock handles: keep them in memory */
  const put0 = IDBObjectStore.prototype.put; window.__idbHandles = {};
  IDBObjectStore.prototype.put = function(v, k){ if (v instanceof DH) { __idbHandles[k] = v; v = { __mock: k }; } return put0.call(this, v, k); };
})();
