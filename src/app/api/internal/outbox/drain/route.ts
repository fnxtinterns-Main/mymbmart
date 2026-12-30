import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { outboxWorker } from '@/lib/outboxWorker';

export const dynamic = 'force-dynamic';

const MAX_DRAIN_BATCH = 25;
const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
};

/**
 * Constant-time Bearer token comparison that handles unequal lengths safely.
 */
export function verifyBearerSecret(authHeader: string | null, expectedSecret: string | undefined): boolean {
  if (!authHeader || !expectedSecret) return false;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const provided = match[1].trim();
  if (!provided) return false;

  const providedDigest = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expectedSecret, 'utf8').digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest) && provided.length === expectedSecret.length;
}

export async function handleOutboxDrain(
  req: NextRequest | Request,
  processBatchFn: (limit: number) => Promise<{ claimed: number; succeeded: number; failed: number }> = (limit) =>
    outboxWorker.processBatch(limit)
): Promise<NextResponse> {
  const configuredSecret = process.env.OUTBOX_CRON_SECRET?.trim();
  if (!configuredSecret) {
    return NextResponse.json(
      { ok: false, error: 'Outbox drain endpoint is not configured.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const authHeader = req.headers.get('authorization');
  if (!verifyBearerSecret(authHeader, configuredSecret)) {
    return NextResponse.json(
      { ok: false, error: 'Unauthorized' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  let limit = MAX_DRAIN_BATCH;
  try {
    const url = new URL(req.url);
    const rawLimit = Number(url.searchParams.get('limit'));
    if (Number.isFinite(rawLimit) && rawLimit > 0) {
      limit = Math.min(MAX_DRAIN_BATCH, Math.floor(rawLimit));
    }
  } catch {
    // Keep default MAX_DRAIN_BATCH if URL parsing is unavailable
  }

  try {
    const stats = await processBatchFn(limit);
    return NextResponse.json(
      {
        ok: true,
        claimed: stats.claimed,
        succeeded: stats.succeeded,
        failed: stats.failed,
        processedAt: new Date().toISOString(),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    console.error('[OutboxDrain] Batch processing failed:', err?.message || 'unknown_error');
    return NextResponse.json(
      { ok: false, error: 'Outbox batch processing failed.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  return handleOutboxDrain(req);
}
