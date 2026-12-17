/**
 * Tenant-Namespaced Browser Crash-Safe Durability & Write-Ahead Outbox (`v0.9.5`)
 *
 * Isolates every school's IndexedDB (`stacklyra_${tenantId}_db`) so multi-tenant
 * browser sessions never mix cached rosters, attendance drafts, or queued fee
 * collections. IndexedDB is the primary store (avoiding the 5 MB `localStorage`
 * cap and keeping outbox payloads out of plaintext `localStorage` on shared PCs);
 * `localStorage` is used only as a graceful fallback when IndexedDB is unavailable.
 */

export interface QueuedTenantMutation {
  id: string;
  tenantId: string;
  url: string;
  method: "POST" | "PUT" | "PATCH";
  payload: Record<string, unknown>;
  idempotencyKey: string;
  createdAt: string;
  label: string;
  /** The signed-in user who queued it. Only that user's session may replay it. */
  userId?: string;
  /** Set when the server rejected it (4xx). Failed items are never auto-retried. */
  failedAt?: string;
  lastError?: string;
}

const STORE_KV = "kv";
const STORE_OUTBOX = "outbox";
const IDB_VERSION = 1;
const SNAPSHOT_TTL_MS = 4 * 60 * 60 * 1000; // 4-hour cache expiry on shared school PCs
const clearGenByTenant = new Map<string, number>();

function getClearGen(tenantId: string): number {
  return clearGenByTenant.get(tenantId) ?? 0;
}

export function tenantStorageKeys(tenantId: string, userId?: string) {
  const userSuffix = userId ? `_${userId}` : "";
  return {
    idbName: `stacklyra_${tenantId}_db`,
    cacheKey: `stacklyra_${tenantId}${userSuffix}_workspace_cache_v2`,
    legacyCacheKey: `stacklyra_${tenantId}_workspace_cache_v1`,
    outboxKey: `stacklyra_${tenantId}_outbox_v1`,
    attendanceDraftKey: `stacklyra_${tenantId}${userSuffix}_attendance_draft_v1`,
    feePosDraftKey: `stacklyra_${tenantId}${userSuffix}_fee_pos_draft_v1`,
  };
}

function openTenantIdb(tenantId: string): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  const { idbName } = tenantStorageKeys(tenantId);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(idbName, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_KV)) {
          db.createObjectStore(STORE_KV);
        }
        if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
          db.createObjectStore(STORE_OUTBOX, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPutKv(
  tenantId: string,
  key: string,
  value: unknown
): Promise<boolean> {
  const db = await openTenantIdb(tenantId);
  if (!db) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, "readwrite");
      tx.objectStore(STORE_KV).put(value, key);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

async function idbGetKv<T>(tenantId: string, key: string): Promise<T | null> {
  const db = await openTenantIdb(tenantId);
  if (!db) return null;
  return new Promise<T | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, "readonly");
      const req = tx.objectStore(STORE_KV).get(key);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as T) ?? null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function idbSyncOutbox(
  tenantId: string,
  items: QueuedTenantMutation[]
): Promise<boolean> {
  const db = await openTenantIdb(tenantId);
  if (!db) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_OUTBOX, "readwrite");
      const store = tx.objectStore(STORE_OUTBOX);
      store.clear();
      for (const item of items) {
        store.put(item);
      }
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

async function idbListOutbox(
  tenantId: string
): Promise<QueuedTenantMutation[] | null> {
  const db = await openTenantIdb(tenantId);
  if (!db) return null;
  return new Promise<QueuedTenantMutation[] | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_OUTBOX, "readonly");
      const req = tx.objectStore(STORE_OUTBOX).getAll();
      req.onsuccess = () => {
        db.close();
        const rows = (req.result as QueuedTenantMutation[]) || [];
        rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        resolve(rows);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

function readSyncTenantJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function removeLocalStorageKey(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

interface SnapshotEnvelope<T> {
  __envelope: "stacklyra_snap_v2";
  savedAt: number;
  data: T;
}

function unwrapSnapshot<T>(raw: unknown): T | null {
  if (raw === null || raw === undefined) return null;
  if (
    typeof raw === "object" &&
    raw !== null &&
    "__envelope" in raw &&
    (raw as { __envelope?: unknown }).__envelope === "stacklyra_snap_v2"
  ) {
    const env = raw as SnapshotEnvelope<T>;
    if (typeof env.savedAt !== "number" || Date.now() - env.savedAt > SNAPSHOT_TTL_MS) {
      return null;
    }
    return env.data;
  }
  return raw as T;
}

export function writeDurableTenantSnapshot(
  tenantId: string,
  key: string,
  value: unknown
): void {
  const gen = getClearGen(tenantId);
  const wrapped: SnapshotEnvelope<unknown> = {
    __envelope: "stacklyra_snap_v2",
    savedAt: Date.now(),
    data: value,
  };
  void idbPutKv(tenantId, key, wrapped).then((storedInIdb) => {
    if (getClearGen(tenantId) !== gen) return;
    if (storedInIdb) {
      // Remove any legacy localStorage copy to stay well below the 5 MB quota.
      removeLocalStorageKey(key);
    } else {
      try {
        window.localStorage.setItem(key, JSON.stringify(wrapped));
      } catch {
        // Storage unavailable or full
      }
    }
  });
}

export async function readDurableTenantSnapshotAsync<T>(
  tenantId: string,
  key: string
): Promise<T | null> {
  const idbVal = await idbGetKv<unknown>(tenantId, key);
  const unwrappedIdb = unwrapSnapshot<T>(idbVal);
  if (unwrappedIdb !== null) return unwrappedIdb;
  const lsVal = readSyncTenantJson<unknown>(key);
  return unwrapSnapshot<T>(lsVal);
}

export function writeTenantOutbox(
  tenantId: string,
  items: QueuedTenantMutation[]
): void {
  const gen = getClearGen(tenantId);
  const { outboxKey } = tenantStorageKeys(tenantId);
  void idbSyncOutbox(tenantId, items).then((storedInIdb) => {
    if (getClearGen(tenantId) !== gen) return;
    if (storedInIdb) {
      // Never leave a duplicate plaintext outbox copy in localStorage on shared PCs.
      removeLocalStorageKey(outboxKey);
    } else {
      try {
        window.localStorage.setItem(outboxKey, JSON.stringify(items));
      } catch {
        // Storage unavailable or full
      }
    }
  });
}

export async function readTenantOutboxAsync(
  tenantId: string
): Promise<QueuedTenantMutation[]> {
  const { outboxKey } = tenantStorageKeys(tenantId);
  const idbItems = await idbListOutbox(tenantId);
  const lsItems = readSyncTenantJson<QueuedTenantMutation[]>(outboxKey);

  if (idbItems !== null) {
    // One-time transparent migration from legacy localStorage outbox to IndexedDB.
    if (idbItems.length === 0 && Array.isArray(lsItems) && lsItems.length > 0) {
      const migrated = await idbSyncOutbox(tenantId, lsItems);
      if (migrated) removeLocalStorageKey(outboxKey);
      return lsItems;
    }
    if (lsItems !== null) removeLocalStorageKey(outboxKey);
    return idbItems;
  }

  return Array.isArray(lsItems) ? lsItems : [];
}

/**
 * Removes cached school data (workspace snapshot with student/guardian/fee
 * records, attendance and fee drafts) from this browser. Called on sign-out so
 * the next person on a shared office PC cannot read it. User-owned IndexedDB
 * outbox items are preserved for replay by that user (any legacy localStorage
 * outbox copy is scrubbed).
 */
export async function clearTenantWorkspaceCache(
  tenantId: string,
  userId?: string
): Promise<void> {
  if (typeof window === "undefined") return;
  // Bump generation so any in-flight async snapshot write cannot resurrect PII after sign-out.
  clearGenByTenant.set(tenantId, getClearGen(tenantId) + 1);
  const { cacheKey, legacyCacheKey, outboxKey, attendanceDraftKey, feePosDraftKey } =
    tenantStorageKeys(tenantId, userId);
  for (const key of [cacheKey, legacyCacheKey, outboxKey, attendanceDraftKey, feePosDraftKey]) {
    removeLocalStorageKey(key);
  }
  // Remove any per-user cached snapshots and drafts belonging to this tenant on shared devices.
  try {
    const prefix = `stacklyra_${tenantId}_`;
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (
        k &&
        k.startsWith(prefix) &&
        (k.includes("_workspace_cache_") || k.includes("_draft_"))
      ) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) window.localStorage.removeItem(k);
  } catch {
    // ignore
  }
  const db = await openTenantIdb(tenantId);
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, "readwrite");
      tx.objectStore(STORE_KV).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
