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
};

const DB = "paper-trail-v2";
const STORE = "papers";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const s = req.result.createObjectStore(STORE, { keyPath: "id" });
      s.createIndex("updatedAt", "updatedAt");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).finally(() => db.close());
}

export const papers = {
  get: (id: string) => tx<SavedPaper | undefined>("readonly", (s) => s.get(id)),
  put: (p: SavedPaper) => tx("readwrite", (s) => s.put(p)),
  remove: (id: string) => tx("readwrite", (s) => s.delete(id)),
  /** Newest first. */
  list: async () => (await tx<SavedPaper[]>("readonly", (s) => s.getAll())).sort((a, b) => b.updatedAt - a.updatedAt),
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
