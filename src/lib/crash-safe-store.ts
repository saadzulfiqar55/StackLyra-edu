/**
 * Tenant-Namespaced Browser Crash-Safe Durability & Write-Ahead Outbox (`v0.9.0`)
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

export function tenantStorageKeys(tenantId: string, userId?: string) {
  const userSuffix = userId ? `_${userId}` : "";
  return {
    idbName: `stacklyra_${tenantId}_db`,
    cacheKey: `stacklyra_${tenantId}${userSuffix}_workspace_cache_v2`,
    legacyCacheKey: `stacklyra_${tenantId}_workspace_cache_v1`,
    outboxKey: `stacklyra_${tenantId}_outbox_v1`,
    attendanceDraftKey: `stacklyra_${tenantId}_attendance_draft_v1`,
    feePosDraftKey: `stacklyra_${tenantId}_fee_pos_draft_v1`,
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

export function writeDurableTenantSnapshot(
  tenantId: string,
  key: string,
  value: unknown
): void {
  void idbPutKv(tenantId, key, value).then((storedInIdb) => {
    if (storedInIdb) {
      // Remove any legacy localStorage copy to stay well below the 5 MB quota.
      removeLocalStorageKey(key);
    } else {
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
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
  const idbVal = await idbGetKv<T>(tenantId, key);
  if (idbVal !== null && idbVal !== undefined) return idbVal;
  return readSyncTenantJson<T>(key);
}

export function writeTenantOutbox(
  tenantId: string,
  items: QueuedTenantMutation[]
): void {
  const { outboxKey } = tenantStorageKeys(tenantId);
  void idbSyncOutbox(tenantId, items).then((storedInIdb) => {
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
  const { cacheKey, legacyCacheKey, outboxKey, attendanceDraftKey, feePosDraftKey } =
    tenantStorageKeys(tenantId, userId);
  for (const key of [cacheKey, legacyCacheKey, outboxKey, attendanceDraftKey, feePosDraftKey]) {
    removeLocalStorageKey(key);
  }
  // Remove any per-user cached snapshots belonging to this tenant on shared devices.
  try {
    const prefix = `stacklyra_${tenantId}_`;
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(prefix) && k.includes("_workspace_cache_")) {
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
