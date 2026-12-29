import { NextResponse } from 'next/server';
import { isRedisConfigured, redisCommand, redisDel } from '@/lib/redis';

export interface RateLimitConfig {
  prefix: string;
  identifier: string;
  maxRequests: number;
  windowSeconds: number;
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  remaining: number;
  retryAfterSeconds: number;
  source: 'redis' | 'memory';
}

interface MemoryBucket {
  count: number;
  resetAt: number;
}

const globalForRateLimit = globalThis as typeof globalThis & {
  __mbmRateLimitMap?: Map<string, MemoryBucket>;
};

const memoryBuckets: Map<string, MemoryBucket> =
  globalForRateLimit.__mbmRateLimitMap ||
  (globalForRateLimit.__mbmRateLimitMap = new Map<string, MemoryBucket>());

function pruneExpiredBuckets(now: number) {
  if (memoryBuckets.size < 2000) return;
  for (const [key, entry] of memoryBuckets.entries()) {
    if (entry.resetAt <= now) {
      memoryBuckets.delete(key);
    }
  }
}

export function getClientIp(req: Request): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  return 'unknown-ip';
}

function buildKey(prefix: string, identifier: string): string {
  return `rate-limit:${prefix}:${identifier}`;
}

function consumeMemoryBucket(key: string, maxRequests: number, windowSeconds: number): RateLimitResult {
  const now = Date.now();
  pruneExpiredBuckets(now);

  const existing = memoryBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    memoryBuckets.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return {
      allowed: true,
      count: 1,
      remaining: Math.max(0, maxRequests - 1),
      retryAfterSeconds: windowSeconds,
      source: 'memory',
    };
  }

  existing.count += 1;
  const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
  return {
    allowed: existing.count <= maxRequests,
    count: existing.count,
    remaining: Math.max(0, maxRequests - existing.count),
    retryAfterSeconds,
    source: 'memory',
  };
}

/**
 * Atomically consumes one request token using Upstash Redis when available,
 * falling back seamlessly to per-process memory if Redis is unconfigured or unreachable.
 */
export async function checkRateLimit(config: RateLimitConfig): Promise<RateLimitResult> {
  const key = buildKey(config.prefix, config.identifier);

  if (isRedisConfigured()) {
    try {
      const countRaw = await redisCommand('incr', key);
      const count = Number(countRaw);
      if (Number.isFinite(count) && count > 0) {
        if (count === 1) {
          await redisCommand('expire', key, config.windowSeconds);
        }
        return {
          allowed: count <= config.maxRequests,
          count,
          remaining: Math.max(0, config.maxRequests - count),
          retryAfterSeconds: config.windowSeconds,
          source: 'redis',
        };
      }
    } catch {
      // Fall through to in-memory limiter if Redis fails
    }
  }

  return consumeMemoryBucket(key, config.maxRequests, config.windowSeconds);
}

/**
 * Reads current failure count without incrementing (for login lockout checks).
 */
export async function isRateLimited(config: RateLimitConfig): Promise<RateLimitResult> {
  const key = buildKey(config.prefix, config.identifier);

  if (isRedisConfigured()) {
    try {
      const raw = await redisCommand('get', key);
      if (raw !== null && raw !== undefined) {
        const count = Number(raw);
        if (Number.isFinite(count)) {
          return {
            allowed: count < config.maxRequests,
            count,
            remaining: Math.max(0, config.maxRequests - count),
            retryAfterSeconds: config.windowSeconds,
            source: 'redis',
          };
        }
      }
    } catch {
      // Fall through to memory
    }
  }

  const now = Date.now();
  const existing = memoryBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    return {
      allowed: true,
      count: 0,
      remaining: config.maxRequests,
      retryAfterSeconds: config.windowSeconds,
      source: 'memory',
    };
  }

  const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
  return {
    allowed: existing.count < config.maxRequests,
    count: existing.count,
    remaining: Math.max(0, config.maxRequests - existing.count),
    retryAfterSeconds,
    source: 'memory',
  };
}

/**
 * Resets a rate-limit counter (e.g. after successful login).
 */
export async function resetRateLimit(prefix: string, identifier: string): Promise<void> {
  const key = buildKey(prefix, identifier);
  memoryBuckets.delete(key);
  if (isRedisConfigured()) {
    try {
      await redisDel(key);
    } catch {
      // Ignore Redis cleanup failure
    }
  }
}

export function rateLimitExceededResponse(
  retryAfterSeconds: number,
  message = 'Too many requests. Please slow down and try again shortly.'
) {
  return NextResponse.json(
    { success: false, message },
    {
      status: 429,
      headers: {
        'Retry-After': String(Math.max(1, retryAfterSeconds)),
        'X-RateLimit-Remaining': '0',
      },
    }
  );
}
