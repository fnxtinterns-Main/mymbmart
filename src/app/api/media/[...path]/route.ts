import { NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import { prisma } from '@/lib/prisma';
import { getObject, isS3Configured } from '@/lib/objectStorage';

export const dynamic = 'force-dynamic';

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

async function readPublicFallback(segments: string[], safeFilename: string): Promise<{ data: Buffer; mimeType: string } | null> {
  const publicRoot = path.resolve(process.cwd(), 'public');
  const cleanSegments = segments.map((s) => path.basename(s)).filter(Boolean);

  const candidates = [
    path.resolve(publicRoot, ...cleanSegments),
    path.resolve(publicRoot, 'images', ...cleanSegments),
    path.resolve(publicRoot, 'images', safeFilename),
    path.resolve(publicRoot, safeFilename),
  ];

  for (const candidate of candidates) {
    if (!candidate.startsWith(publicRoot + path.sep)) continue;
    try {
      const stat = await fs.stat(candidate);
      if (stat.isFile()) {
        const data = await fs.readFile(candidate);
        const ext = path.extname(candidate).toLowerCase();
        return { data, mimeType: MIME_BY_EXT[ext] || 'application/octet-stream' };
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ path: string[] }> }
) {
  try {
    const resolved = await context.params;
    const segments = resolved?.path || [];
    const requested = segments[segments.length - 1];
    if (!requested) {
      return NextResponse.json({ success: false, message: 'Filename is required.' }, { status: 400 });
    }

    const safeFilename = path.basename(requested);

    // 1. Check AWS S3 (site / product prefixes only; never expose private KYC)
    if (isS3Configured()) {
      const s3Obj =
        (await getObject({ category: 'site', filename: safeFilename })) ||
        (await getObject({ category: 'product', filename: safeFilename }));
      if (s3Obj) {
        return new NextResponse(new Uint8Array(s3Obj.body), {
          headers: {
            'Content-Type': s3Obj.contentType,
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
    }

    // 2. Check PostgreSQL StoredFile (gracefully fall back to disk if DB/table unavailable)
    try {
      const record = await prisma.storedFile.findUnique({
        where: { filename: safeFilename },
      });

      if (record) {
        // Never expose private KYC files through the public media endpoint
        if (record.category !== 'site' && record.category !== 'product') {
          return NextResponse.json({ success: false, message: 'Media not found.' }, { status: 404 });
        }

        return new NextResponse(Buffer.from(record.data), {
          headers: {
            'Content-Type': record.mimeType,
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
    } catch {
      // Fall back to public/ on disk if StoredFile table is not migrated or DB is unreachable
    }

    // 2. Fallback to static files in public/ or public/images/
    const diskFile = await readPublicFallback(segments, safeFilename);
    if (diskFile) {
      return new NextResponse(new Uint8Array(diskFile.data), {
        headers: {
          'Content-Type': diskFile.mimeType,
          'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    return NextResponse.json({ success: false, message: 'Media not found.' }, { status: 404 });
  } catch {
    return NextResponse.json({ success: false, message: 'Failed to load media.' }, { status: 500 });
  }
}
