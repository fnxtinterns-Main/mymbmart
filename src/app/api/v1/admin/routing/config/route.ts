import { NextResponse } from 'next/server';
import { routingEngine } from '@/lib/routingEngine';
import { isAdminAuthorized } from '@/lib/securityUtils';
import { getTtlCache, invalidateTtlCache, setTtlCache } from '@/lib/ttlCache';

const ROUTING_CONFIG_CACHE_KEY = 'routing:config';
const ROUTING_CONFIG_TTL_MS = 30_000;

// GET /api/v1/admin/routing/config
export async function GET(req: Request) {
  if (!isAdminAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized. Admin session required.' }, { status: 401 });
  }

  const cached = getTtlCache<any>(ROUTING_CONFIG_CACHE_KEY);
  if (cached) {
    return NextResponse.json({
      config: cached,
      history: routingEngine.getConfigHistory(),
      cacheHit: true,
    });
  }

  try {
    const { redisGet, isRedisConfigured } = await import('@/lib/redis');
    if (isRedisConfigured()) {
      const savedConfig = await redisGet<any>('routing:config');
      if (savedConfig) {
        routingEngine.updateConfig(savedConfig, 'System Redis');
      }
    }
  } catch {}

  const config = routingEngine.getConfig();
  const history = routingEngine.getConfigHistory();
  setTtlCache(ROUTING_CONFIG_CACHE_KEY, config, ROUTING_CONFIG_TTL_MS);

  return NextResponse.json({
    config,
    history,
    cacheHit: false,
  });
}

// PUT /api/v1/admin/routing/config
export async function PUT(req: Request) {
  if (!isAdminAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized. Admin session required.' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { weights, ...otherSettings } = body;

    const updated = routingEngine.updateConfig(
      {
        weights,
        ...otherSettings,
      },
      'Super Admin'
    );

    try {
      const { redisSet, isRedisConfigured } = await import('@/lib/redis');
      if (isRedisConfigured()) {
        await redisSet('routing:config', updated);
      }
    } catch {}

    invalidateTtlCache(ROUTING_CONFIG_CACHE_KEY);
    setTtlCache(ROUTING_CONFIG_CACHE_KEY, updated, ROUTING_CONFIG_TTL_MS);

    return NextResponse.json({
      success: true,
      message: 'Routing configuration updated successfully',
      config: updated,
    });
  } catch (error: any) {
    return NextResponse.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: error.message || 'Failed to update routing configuration',
          timestamp: new Date().toISOString(),
        }
      },
      { status: 400 }
    );
  }
}
