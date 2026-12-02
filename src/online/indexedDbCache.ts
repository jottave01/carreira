import type { AuthoritativeCheckpointEnvelope } from '../engine/authoritative/checkpoint';
import { MATCH_ENGINE_VERSION } from '../engine/matchEngine';
import type { MatchResult, NewsItem } from '../types/domain';

const DB_NAME = 'br26_online_cache_v1';
const DB_VERSION = 2;
const STORE_CHECKPOINTS = 'checkpoints';
const STORE_REPLAYS = 'replays';
const STORE_META = 'meta';
const STORE_NEWS = 'news';

export interface CachedCheckpointRecord {
  careerId: string;
  checkpointSeq: number;
  checkpointPath: string | null;
  stateHash: string | null;
  envelope: AuthoritativeCheckpointEnvelope;
  updatedAt: number;
}

export interface CachedReplayRecord<T = MatchResult> {
  key: string;
  careerId: string;
  fixtureId: string;
  rev: number;
  result: T;
  updatedAt: number;
}

export interface SyncMetaRecord {
  careerId: string;
  lastSeq: number;
  lastNewsId?: string;
  stateHash?: string | null;
  updatedAt: number;
}

export interface CachedNewsRecord {
  careerId: string;
  latestCreatedAt: string | null;
  items: NewsItem[];
  updatedAt: number;
}

const memCheckpoints = new Map<string, CachedCheckpointRecord>();
const memReplays = new Map<string, CachedReplayRecord<unknown>>();
const memMeta = new Map<string, SyncMetaRecord>();
const memNews = new Map<string, CachedNewsRecord>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_CHECKPOINTS)) {
          db.createObjectStore(STORE_CHECKPOINTS, { keyPath: 'careerId' });
        }
        if (!db.objectStoreNames.contains(STORE_REPLAYS)) {
          db.createObjectStore(STORE_REPLAYS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'careerId' });
        }
        if (!db.objectStoreNames.contains(STORE_NEWS)) {
          db.createObjectStore(STORE_NEWS, { keyPath: 'careerId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  return openCacheDb().then((db) => {
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const req = store.get(key);
        req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  });
}

function idbPut<T>(storeName: string, value: T): Promise<void> {
  return openCacheDb().then((db) => {
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(value);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  });
}

function idbDelete(storeName: string, key: string): Promise<void> {
  return openCacheDb().then((db) => {
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  });
}

export async function getCachedCheckpoint(
  careerId: string
): Promise<CachedCheckpointRecord | null> {
  if (!hasIndexedDb()) {
    return memCheckpoints.get(careerId) ?? null;
  }
  return idbGet<CachedCheckpointRecord>(STORE_CHECKPOINTS, careerId);
}

export async function setCachedCheckpoint(
  record: CachedCheckpointRecord
): Promise<void> {
  memCheckpoints.set(record.careerId, record);
  if (hasIndexedDb()) {
    await idbPut(STORE_CHECKPOINTS, record);
  }
}

function replayKey(careerId: string, fixtureId: string, rev: number): string {
  return `${MATCH_ENGINE_VERSION}:${careerId}:${fixtureId}:${rev}`;
}

export async function getCachedReplay<T = MatchResult>(
  careerId: string,
  fixtureId: string,
  rev: number
): Promise<T | null> {
  const key = replayKey(careerId, fixtureId, rev);
  if (!hasIndexedDb()) {
    return (memReplays.get(key)?.result as T | undefined) ?? null;
  }
  const rec = await idbGet<CachedReplayRecord<T>>(STORE_REPLAYS, key);
  return rec?.result ?? null;
}

export async function setCachedReplay<T = MatchResult>(
  careerId: string,
  fixtureId: string,
  rev: number,
  result: T
): Promise<void> {
  const rec: CachedReplayRecord<T> = {
    key: replayKey(careerId, fixtureId, rev),
    careerId,
    fixtureId,
    rev,
    result,
    updatedAt: Date.now(),
  };
  memReplays.set(rec.key, rec);
  if (hasIndexedDb()) {
    await idbPut(STORE_REPLAYS, rec);
  }
}

export async function getSyncMeta(careerId: string): Promise<SyncMetaRecord | null> {
  if (!hasIndexedDb()) {
    return memMeta.get(careerId) ?? null;
  }
  return idbGet<SyncMetaRecord>(STORE_META, careerId);
}

export async function setSyncMeta(meta: SyncMetaRecord): Promise<void> {
  memMeta.set(meta.careerId, meta);
  if (hasIndexedDb()) {
    await idbPut(STORE_META, meta);
  }
}

export async function getCachedNews(
  careerId: string
): Promise<CachedNewsRecord | null> {
  if (!hasIndexedDb()) {
    return memNews.get(careerId) ?? null;
  }
  return idbGet<CachedNewsRecord>(STORE_NEWS, careerId);
}

export async function mergeCachedNews(
  careerId: string,
  incoming: NewsItem[],
  latestCreatedAt: string | null
): Promise<CachedNewsRecord> {
  const existing = await getCachedNews(careerId);
  const byId = new Map<string, NewsItem>();
  for (const item of existing?.items ?? []) {
    byId.set(item.id, item);
  }
  for (const item of incoming) {
    byId.set(item.id, item);
  }
  const merged = Array.from(byId.values())
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 300);

  const rec: CachedNewsRecord = {
    careerId,
    latestCreatedAt: latestCreatedAt ?? existing?.latestCreatedAt ?? null,
    items: merged,
    updatedAt: Date.now(),
  };
  memNews.set(careerId, rec);
  if (hasIndexedDb()) {
    await idbPut(STORE_NEWS, rec);
  }
  return rec;
}

export async function clearCareerCache(careerId: string): Promise<void> {
  memCheckpoints.delete(careerId);
  memMeta.delete(careerId);
  memNews.delete(careerId);
  for (const [key, rec] of memReplays.entries()) {
    if (rec.careerId === careerId) memReplays.delete(key);
  }
  if (hasIndexedDb()) {
    await Promise.all([
      idbDelete(STORE_CHECKPOINTS, careerId),
      idbDelete(STORE_META, careerId),
      idbDelete(STORE_NEWS, careerId),
    ]);
  }
}

export function resetMemoryCacheForTests(): void {
  memCheckpoints.clear();
  memReplays.clear();
  memMeta.clear();
  memNews.clear();
  dbPromise = null;
}

/**
 * Decompresses gzipped JSON blobs from Supabase Storage natively via Web DecompressionStream.
 */
export async function gunzipJsonBuffer<T = unknown>(
  compressed: ArrayBuffer | Uint8Array
): Promise<T> {
  const bytes =
    compressed instanceof Uint8Array
      ? new Uint8Array(compressed)
      : new Uint8Array(compressed);
  if (typeof DecompressionStream !== 'undefined') {
    const stream = new Blob([bytes as BlobPart])
      .stream()
      .pipeThrough(new DecompressionStream('gzip'));
    const text = await new Response(stream).text();
    return JSON.parse(text) as T;
  }
  // Fallback if uncompressed UTF-8 JSON was passed in a mocked environment
  const text = new TextDecoder().decode(bytes);
  return JSON.parse(text) as T;
}
