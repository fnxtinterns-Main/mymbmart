interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const g = globalThis as typeof globalThis & {
  __mbmTtlCache?: Map<string, CacheEntry<unknown>>;
};

const cacheMap = (g.__mbmTtlCache ??= new Map<string, CacheEntry<unknown>>());

export function getTtlCache<T>(key: string): T | null {
  const entry = cacheMap.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cacheMap.delete(key);
    return null;
  }
  return entry.value as T;
}

export function setTtlCache<T>(key: string, value: T, ttlMs: number): T {
  if (cacheMap.size >= 500) {
    const now = Date.now();
    for (const [k, v] of cacheMap.entries()) {
      if (now > v.expiresAt) cacheMap.delete(k);
    }
    if (cacheMap.size >= 500) {
      const oldestKey = cacheMap.keys().next().value;
      if (oldestKey) cacheMap.delete(oldestKey);
    }
  }
  cacheMap.set(key, { value, expiresAt: Date.now() + ttlMs });
  return value;
}

export function invalidateTtlCache(key: string): void {
  cacheMap.delete(key);
}

export function clearTtlCache(): void {
  cacheMap.clear();
}
