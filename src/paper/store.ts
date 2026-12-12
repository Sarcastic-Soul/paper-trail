// Saved papers live in IndexedDB on the device (photos are too big for localStorage).
// Nothing leaves the phone except the photo sent to /api/scan.
import type { Frame } from "./image";
import { normalizeKind, type PaperKind } from "./prompt";

export type SavedPaper = {
  id: string;
  createdAt: number;
  updatedAt: number;
  kind: PaperKind | "unknown";
  title: string;
  frame: Frame;
  /** The OpenUI Lang program the model wrote. Replayed as-is when the paper is reopened. */
  program: string;
  /** Renderer state ($variables) so the paper reopens exactly as it was left. */
  state: Record<string, unknown>;
  /** "camera", "upload", or "sample:<id>". */
  source: string;
  /** What the person asked for, if they spoke a command. */
  command?: string;
  /** Which model wrote the program, and how long it took (shown in the code drawer). */
  model?: string;
  seconds?: number;
  /** True when the scan was cut short but enough was made to keep (the sheet says so on reopen). */
  partial?: boolean;
};

const DB = "paper-trail-v2";
const STORE = "papers";

/**
 * Some browsers (private or locked-down ones) refuse IndexedDB, or refuse a write when it is full.
 * Then papers are kept in memory instead, so the app still works until the tab is closed.
 * `persistent` turns false the first time that happens, so the UI can tell the person later.
 */
export const storage = { persistent: true };
const memory = new Map<string, SavedPaper>();

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB is not available"));
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB, 1);
    } catch (e) {
      return reject(e);
    }
    req.onupgradeneeded = () => {
      const s = req.result.createObjectStore(STORE, { keyPath: "id" });
      s.createIndex("updatedAt", "updatedAt");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB failed to open"));
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    try {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      // A write counts as saved when the transaction completes, not when the request is queued.
      if (mode === "readwrite") {
        t.oncomplete = () => resolve(req.result);
        t.onabort = () => reject(t.error ?? new Error("IndexedDB write aborted"));
      } else {
        req.onsuccess = () => resolve(req.result);
      }
      req.onerror = () => reject(req.error);
    } catch (e) {
      reject(e);
    }
  }).finally(() => db.close());
}

const failed = (e: unknown) => {
  storage.persistent = false;
  console.warn("[store] IndexedDB failed; keeping papers in memory for this session", e);
};

export const papers = {
  get: async (id: string): Promise<SavedPaper | undefined> => {
    const kept = memory.get(id);
    if (kept) return kept;
    try {
      return await tx<SavedPaper | undefined>("readonly", (s) => s.get(id));
    } catch (e) {
      failed(e);
      return undefined;
    }
  },
  put: async (p: SavedPaper): Promise<void> => {
    try {
      await tx("readwrite", (s) => s.put(p));
      memory.delete(p.id);
    } catch (e) {
      failed(e);
      memory.set(p.id, p);
    }
  },
  remove: async (id: string): Promise<void> => {
    memory.delete(id);
    try {
      await tx("readwrite", (s) => s.delete(id));
    } catch (e) {
      failed(e);
    }
  },
  /** Newest first. */
  list: async (): Promise<SavedPaper[]> => {
    let saved: SavedPaper[] = [];
    try {
      saved = await tx<SavedPaper[]>("readonly", (s) => s.getAll());
    } catch (e) {
      failed(e);
    }
    const all = new Map(saved.map((p) => [p.id, p]));
    for (const [id, p] of memory) all.set(id, p);
    return [...all.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  },
};

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** Read kind and title from the first line, e.g. `root = Paper("bill", "Table 12", [...])`. */
export function readHeader(program: string): { kind: SavedPaper["kind"]; title: string } {
  const m = program.match(/Paper\(\s*"([^"]*)"\s*,\s*"([^"]*)"/);
  // Any kind the model wrote ("receipt", "price list") is mapped to a known one; "unknown" is only for no header at all.
  return { kind: m ? normalizeKind(m[1]) : "unknown", title: m?.[2] || "Untitled paper" };
}

/** Save a new, not yet scanned paper and return its id. The paper view starts the scan. */
export async function createPaper(frame: Frame, source: string, extra: Partial<SavedPaper> = {}): Promise<string> {
  const now = Date.now();
  const id = newId();
  await papers.put({ id, createdAt: now, updatedAt: now, kind: "unknown", title: "New paper", frame, program: "", state: {}, source, ...extra });
  return id;
}
