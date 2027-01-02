import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isRedisConfigured, redisCommand } from '@/lib/redis';
import { getS3BucketName, getS3Region, isS3Configured } from '@/lib/objectStorage';

export const dynamic = 'force-dynamic';

export async function GET() {
  const timestamp = new Date().toISOString();

  let dbStatus: 'UP' | 'DOWN' | 'UNCONFIGURED' = process.env.DATABASE_URL ? 'UP' : 'UNCONFIGURED';
  let dbLatencyMs: number | null = null;
  if (process.env.DATABASE_URL) {
    const start = Date.now();
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbLatencyMs = Date.now() - start;
    } catch (err) {
      console.error('Healthcheck DB probe failed:', err);
      dbStatus = 'DOWN';
      dbLatencyMs = Date.now() - start;
    }
  }

  let redisStatus: 'UP' | 'DOWN' | 'UNCONFIGURED' = isRedisConfigured() ? 'UP' : 'UNCONFIGURED';
  let redisLatencyMs: number | null = null;
  if (isRedisConfigured()) {
    const start = Date.now();
    const pong = await redisCommand('ping');
    redisLatencyMs = Date.now() - start;
    if (pong !== 'PONG') {
      redisStatus = 'DOWN';
    }
  }

  let registeredShops = 0;
  let serviceablePincodes = 0;
  let productCount = 0;
  let inventoryRows = 0;
  let ledgerTransactions = 0;
  let storedFilesCount = 0;
  let outboxPending = 0;
  let outboxProcessing = 0;
  let outboxFailed = 0;

  if (dbStatus === 'UP') {
    try {
      [
        registeredShops,
        serviceablePincodes,
        productCount,
        inventoryRows,
        ledgerTransactions,
        storedFilesCount,
        outboxPending,
        outboxProcessing,
        outboxFailed,
      ] = await Promise.all([
        prisma.store.count(),
        prisma.serviceablePincode.count(),
        prisma.product.count(),
        prisma.storeInventory.count(),
        prisma.ledgerTransaction.count(),
        prisma.storedFile.count(),
        prisma.outboxEvent.count({ where: { status: 'PENDING' } }),
        prisma.outboxEvent.count({ where: { status: 'PROCESSING' } }),
        prisma.outboxEvent.count({ where: { status: 'FAILED' } }),
      ]);
    } catch (err) {
      console.error('Healthcheck subsystem probe failed:', err);
    }
  }

  const hasExternalObjectStorage = isS3Configured();
  const isDegraded = dbStatus === 'DOWN' || redisStatus === 'DOWN';

  const healthData = {
    status: isDegraded ? 'DEGRADED' : 'HEALTHY',
    version: '1.0.0',
    commitSha: process.env.GIT_SHA || process.env.VERCEL_GIT_COMMIT_SHA || 'local',
    buildId: process.env.NEXT_PUBLIC_APP_BUILD_ID || 'unknown',
    environment: process.env.NODE_ENV || 'development',
    memoryUsageMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
    timestamp,
    checks: {
      database: {
        status: dbStatus,
        latencyMs: dbLatencyMs,
        connectionPool: dbStatus === 'UP' ? 'active' : 'unavailable',
      },
      redis: {
        status: redisStatus,
        latencyMs: redisLatencyMs,
      },
      email: {
        status:
          process.env.SMTP_PASS || process.env.RESEND_API_KEY || process.env.BREVO_API_KEY
            ? 'CONFIGURED'
            : 'UNCONFIGURED',
      },
      routingEngine: {
        status: dbStatus,
        registeredShops,
        serviceablePincodes,
      },
      stockLedger: {
        status: dbStatus,
        immutableEnforcement: 'STRICT',
        productCount,
        inventoryRows,
        ledgerTransactions,
      },
      objectStorage: hasExternalObjectStorage
        ? {
            status: 'CONFIGURED',
            service: 'AWS S3',
            bucket: getS3BucketName(),
            region: getS3Region(),
            externalObjectStorage: 'CONFIGURED',
            connectivityVerified: false,
            storedFilesCount,
          }
        : {
            status: dbStatus,
            service: 'PostgreSQL StoredFile',
            externalObjectStorage: 'UNCONFIGURED',
            storedFilesCount,
          },
      queueWorker: {
        status: dbStatus,
        engine: 'PostgreSQL OutboxEvent',
        pendingCount: outboxPending,
        processingCount: outboxProcessing,
        failedCount: outboxFailed,
      },
    },
    uptimeSeconds: Math.floor(process.uptime()),
  };

  return NextResponse.json(healthData, { status: isDegraded ? 503 : 200 });
}
