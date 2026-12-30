import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import {
  buildS3Key,
  deleteObject,
  getObject,
  isAuthenticImageBuffer,
  isS3Configured,
  setS3ClientForTests,
  uploadObject,
} from '../../src/lib/objectStorage.ts';
import { GET as kycGet, POST as kycPost } from '../../src/app/api/v1/shop/upload-doc/route.ts';
import { GET as mediaGet } from '../../src/app/api/media/[...path]/route.ts';
import { GET as productImageGet, POST as productImagePost } from '../../src/app/api/products/image-upload/route.ts';
import { DELETE as adDelete, POST as adPost } from '../../src/app/api/advertisements/route.ts';
import { prisma } from '../../src/lib/prisma.ts';

function withS3TestEnv(fn: () => Promise<void>) {
  return async () => {
    const prevBucket = process.env.AWS_S3_BUCKET;
    const prevRegion = process.env.AWS_REGION;
    const prevKey = process.env.AWS_ACCESS_KEY_ID;
    const prevSecret = process.env.AWS_SECRET_ACCESS_KEY;

    process.env.AWS_S3_BUCKET = 'mymbmart';
    process.env.AWS_REGION = 'ap-south-1';
    process.env.AWS_ACCESS_KEY_ID = 'test-access-key';
    process.env.AWS_SECRET_ACCESS_KEY = 'test-secret-key';

    try {
      await fn();
    } finally {
      setS3ClientForTests(null);
      if (prevBucket === undefined) delete process.env.AWS_S3_BUCKET;
      else process.env.AWS_S3_BUCKET = prevBucket;
      if (prevRegion === undefined) delete process.env.AWS_REGION;
      else process.env.AWS_REGION = prevRegion;
      if (prevKey === undefined) delete process.env.AWS_ACCESS_KEY_ID;
      else process.env.AWS_ACCESS_KEY_ID = prevKey;
      if (prevSecret === undefined) delete process.env.AWS_SECRET_ACCESS_KEY;
      else process.env.AWS_SECRET_ACCESS_KEY = prevSecret;
    }
  };
}

test('buildS3Key maps all four categories to expected public/private prefixes', () => {
  assert.equal(buildS3Key('product', '../evil/chakki.jpg'), 'public/products/chakki.jpg');
  assert.equal(buildS3Key('advertisement', 'banner-1.png'), 'public/advertisements/banner-1.png');
  assert.equal(buildS3Key('site', 'LOgo.jpeg'), 'public/site/LOgo.jpeg');
  assert.equal(buildS3Key('kyc', 'gst-doc.pdf'), 'private/kyc/gst-doc.pdf');
});

test(
  'uploadObject, getObject, and deleteObject execute S3 commands with AES256 and handle NoSuchKey',
  withS3TestEnv(async () => {
    const store = new Map<string, { body: Buffer; contentType: string }>();
    const sentCommands: string[] = [];

    setS3ClientForTests({
      async send(cmd: any) {
        if (cmd instanceof PutObjectCommand) {
          sentCommands.push(`PUT:${cmd.input.Bucket}:${cmd.input.Key}`);
          assert.equal(cmd.input.ServerSideEncryption, 'AES256');
          assert.equal((cmd.input as any).ACL, undefined);
          store.set(cmd.input.Key!, {
            body: Buffer.from(cmd.input.Body as Buffer),
            contentType: cmd.input.ContentType || 'application/octet-stream',
          });
          return {};
        }
        if (cmd instanceof GetObjectCommand) {
          sentCommands.push(`GET:${cmd.input.Bucket}:${cmd.input.Key}`);
          const hit = store.get(cmd.input.Key!);
          if (!hit) {
            const err: any = new Error('NoSuchKey');
            err.name = 'NoSuchKey';
            throw err;
          }
          return {
            ContentType: hit.contentType,
            Body: { transformToByteArray: async () => hit.body },
          };
        }
        if (cmd instanceof DeleteObjectCommand) {
          sentCommands.push(`DEL:${cmd.input.Bucket}:${cmd.input.Key}`);
          store.delete(cmd.input.Key!);
          return {};
        }
        throw new Error('Unexpected command');
      },
    });

    assert.equal(isS3Configured(), true);
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const uploaded = await uploadObject({
      category: 'product',
      filename: 'test.png',
      body: pngBytes,
      contentType: 'image/png',
    });
    assert.equal(uploaded.bucket, 'mymbmart');
    assert.equal(uploaded.key, 'public/products/test.png');

    const fetched = await getObject({ category: 'product', filename: 'test.png' });
    assert.ok(fetched);
    assert.equal(fetched.contentType, 'image/png');
    assert.deepEqual(fetched.body, pngBytes);

    const missing = await getObject({ category: 'product', filename: 'does-not-exist.png' });
    assert.equal(missing, null);

    const deleted = await deleteObject({ category: 'product', filename: 'test.png' });
    assert.equal(deleted, true);
    assert.equal(await getObject({ category: 'product', filename: 'test.png' }), null);

    assert.deepEqual(sentCommands, [
      'PUT:mymbmart:public/products/test.png',
      'GET:mymbmart:public/products/test.png',
      'GET:mymbmart:public/products/does-not-exist.png',
      'DEL:mymbmart:public/products/test.png',
      'GET:mymbmart:public/products/test.png',
    ]);
  })
);

test(
  'media/[...path] falls back to disk when S3 misses and never queries private/kyc',
  withS3TestEnv(async () => {
    const queriedKeys: string[] = [];
    setS3ClientForTests({
      async send(cmd: any) {
        if (cmd instanceof GetObjectCommand) {
          queriedKeys.push(cmd.input.Key!);
          const err: any = new Error('NoSuchKey');
          err.name = 'NoSuchKey';
          throw err;
        }
        return {};
      },
    });

    const res = await mediaGet(new Request('https://mymbmart.com/api/media/icon-32.png'), {
      params: Promise.resolve({ path: ['icon-32.png'] }),
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.ok(queriedKeys.includes('public/site/icon-32.png'));
    assert.ok(queriedKeys.includes('public/products/icon-32.png'));
    assert.equal(queriedKeys.some((k) => k.startsWith('private/kyc')), false);
  })
);

test(
  'KYC GET enforces admin authentication even when S3 is configured',
  withS3TestEnv(async () => {
    let s3Called = false;
    setS3ClientForTests({
      async send() {
        s3Called = true;
        return {};
      },
    });

    const res = await kycGet(new Request('https://mymbmart.com/api/v1/shop/upload-doc?file=gst-123.pdf'));
    assert.equal(res.status, 401);
    assert.equal(s3Called, false);
  })
);

test('isAuthenticImageBuffer and upload endpoints reject invalid file types and oversized payloads', async () => {
  assert.equal(isAuthenticImageBuffer(Buffer.from('not-an-image'), 'png'), false);
  assert.equal(isAuthenticImageBuffer(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00]), 'png'), true);
  assert.equal(isAuthenticImageBuffer(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'jpg'), true);

  // Oversized product image (> 7MB base64 string)
  const oversizedRes = await productImagePost(
    new Request('https://mymbmart.com/api/products/image-upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: 'p1',
        imageData: 'data:image/png;base64,' + 'A'.repeat(7 * 1024 * 1024 + 10),
      }),
    })
  );
  assert.equal(oversizedRes.status, 413);

  // Spoofed/invalid magic-byte advertisement upload (requires admin or partner session; test helper via admin secret header if unset)
  const prevAdmin = process.env.ADMIN_PIN;
  const prevEmail = process.env.ADMIN_EMAIL;
  const prevJwt = process.env.JWT_SECRET;
  process.env.ADMIN_EMAIL = 'admin@test.local';
  process.env.ADMIN_PIN = '123456';
  process.env.JWT_SECRET = 'unit-test-jwt-secret-32-chars-min!!';
  try {
    const jwt = (await import('jsonwebtoken')).default;
    const adminToken = jwt.sign({ role: 'ADMIN', email: 'admin@test.local' }, process.env.JWT_SECRET);
    const spoofedPayload = Buffer.from('<script>alert(1)</script>').toString('base64');
    const badAdRes = await adPost(
      new Request('https://mymbmart.com/api/advertisements', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://mymbmart.com',
          Cookie: `mbm_admin_token=${adminToken}`,
        },
        body: JSON.stringify({
          title: 'Bad Ad',
          durationValue: 1,
          durationUnit: 'DAYS',
          imageData: `data:image/png;base64,${spoofedPayload}`,
        }),
      })
    );
    assert.equal(badAdRes.status, 400);
  } finally {
    if (prevAdmin === undefined) delete process.env.ADMIN_PIN;
    else process.env.ADMIN_PIN = prevAdmin;
    if (prevEmail === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = prevEmail;
    if (prevJwt === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevJwt;
  }
});

test(
  'product image upload cleans up S3 object if database update throws',
  withS3TestEnv(async () => {
    const prevDb = process.env.DATABASE_URL;
    const prevDevNode = process.env.NODE_ENV;
    // Point DATABASE_URL to an invalid port so prisma.product.updateMany throws after S3 upload
    process.env.DATABASE_URL = 'postgresql://postgres:bad@127.0.0.1:59999/nonexistent';
    const ops: string[] = [];

    setS3ClientForTests({
      async send(cmd: any) {
        if (cmd instanceof PutObjectCommand) {
          ops.push(`PUT:${cmd.input.Key}`);
          return {};
        }
        if (cmd instanceof DeleteObjectCommand) {
          ops.push(`DEL:${cmd.input.Key}`);
          return {};
        }
        return {};
      },
    });

    try {
      const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64');
      const res = await productImagePost(
        new Request('https://mymbmart.com/api/products/image-upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            productId: 'cleanup-test',
            imageData: `data:image/png;base64,${validPng}`,
          }),
        })
      );
      assert.equal(res.status, 500);
      assert.equal(ops.length, 2);
      assert.ok(ops[0].startsWith('PUT:public/products/cleanup-test-'));
      assert.equal(ops[1], ops[0].replace('PUT:', 'DEL:'));
    } finally {
      if (prevDb === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevDb;
      void prevDevNode;
    }
  })
);

test(
  'product & advertisement GET serve from S3 and fall back to StoredFile when S3 returns NoSuchKey',
  withS3TestEnv(async () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const jpgBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const store = new Map<string, { body: Buffer; contentType: string }>([
      ['public/products/prod-hit.png', { body: pngBytes, contentType: 'image/png' }],
      ['public/advertisements/ad-hit.jpg', { body: jpgBytes, contentType: 'image/jpeg' }],
    ]);

    setS3ClientForTests({
      async send(cmd: any) {
        if (cmd instanceof GetObjectCommand) {
          const hit = store.get(cmd.input.Key!);
          if (!hit) {
            const err: any = new Error('NoSuchKey');
            err.name = 'NoSuchKey';
            throw err;
          }
          return {
            ContentType: hit.contentType,
            Body: { transformToByteArray: async () => hit.body },
          };
        }
        return {};
      },
    });

    const origFindUnique = prisma.storedFile.findUnique;
    (prisma.storedFile as any).findUnique = async ({ where }: any) => {
      if (where.filename === 'legacy-db.png') {
        return { filename: 'legacy-db.png', category: 'product', mimeType: 'image/png', data: pngBytes };
      }
      return null;
    };

    try {
      const r1 = await productImageGet(new Request('https://mymbmart.com/api/products/image-upload?file=prod-hit.png'));
      assert.equal(r1.status, 200);
      assert.equal(r1.headers.get('content-type'), 'image/png');
      assert.deepEqual(Buffer.from(await r1.arrayBuffer()), pngBytes);

      const r2 = await productImageGet(new Request('https://mymbmart.com/api/products/image-upload?file=ad-hit.jpg'));
      assert.equal(r2.status, 200);
      assert.equal(r2.headers.get('content-type'), 'image/jpeg');
      assert.deepEqual(Buffer.from(await r2.arrayBuffer()), jpgBytes);

      const r3 = await productImageGet(new Request('https://mymbmart.com/api/products/image-upload?file=legacy-db.png'));
      assert.equal(r3.status, 200);
      assert.equal(r3.headers.get('content-type'), 'image/png');
      assert.deepEqual(Buffer.from(await r3.arrayBuffer()), pngBytes);
    } finally {
      (prisma.storedFile as any).findUnique = origFindUnique;
    }
  })
);

test(
  'KYC multipart upload, base64 upload, and authorized admin GET use private/kyc/ with no-store headers',
  withS3TestEnv(async () => {
    const store = new Map<string, { body: Buffer; contentType: string }>();
    setS3ClientForTests({
      async send(cmd: any) {
        if (cmd instanceof PutObjectCommand) {
          store.set(cmd.input.Key!, {
            body: Buffer.from(cmd.input.Body as Buffer),
            contentType: cmd.input.ContentType || 'application/octet-stream',
          });
          return {};
        }
        if (cmd instanceof GetObjectCommand) {
          const hit = store.get(cmd.input.Key!);
          if (!hit) {
            const err: any = new Error('NoSuchKey');
            err.name = 'NoSuchKey';
            throw err;
          }
          return {
            ContentType: hit.contentType,
            Body: { transformToByteArray: async () => hit.body },
          };
        }
        return {};
      },
    });

    const pdfBytes = Buffer.from('%PDF-1.4\n%test', 'ascii');
    const fd = new FormData();
    fd.append('docType', 'gst');
    fd.append('file', new File([pdfBytes], 'gst-cert.pdf', { type: 'application/pdf' }));

    const multipartRes = await kycPost(
      new Request('https://mymbmart.com/api/v1/shop/upload-doc', { method: 'POST', body: fd })
    );
    assert.equal(multipartRes.status, 200);
    const mpBody = await multipartRes.json();
    assert.equal(mpBody.success, true);
    const mpFilename = new URL(`https://mymbmart.com${mpBody.url}`).searchParams.get('file')!;
    assert.ok(store.has(`private/kyc/${mpFilename}`));

    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const b64Res = await kycPost(
      new Request('https://mymbmart.com/api/v1/shop/upload-doc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          docType: 'pan',
          fileName: 'pan.png',
          fileData: `data:image/png;base64,${pngBytes.toString('base64')}`,
        }),
      })
    );
    assert.equal(b64Res.status, 200);
    const b64Body = await b64Res.json();
    const b64Filename = new URL(`https://mymbmart.com${b64Body.url}`).searchParams.get('file')!;
    assert.ok(store.has(`private/kyc/${b64Filename}`));

    // Authorized admin GET retrieves private/kyc/ with private no-store headers
    const prevEmail = process.env.ADMIN_EMAIL;
    const prevPin = process.env.ADMIN_PIN;
    const prevJwt = process.env.JWT_SECRET;
    process.env.ADMIN_EMAIL = 'admin@test.local';
    process.env.ADMIN_PIN = '123456';
    process.env.JWT_SECRET = 'unit-test-jwt-secret-32-chars-min!!';
    try {
      const jwt = (await import('jsonwebtoken')).default;
      const adminToken = jwt.sign({ role: 'ADMIN', email: 'admin@test.local' }, process.env.JWT_SECRET);
      const getRes = await kycGet(
        new Request(`https://mymbmart.com/api/v1/shop/upload-doc?file=${mpFilename}`, {
          headers: {
            Origin: 'https://mymbmart.com',
            Cookie: `mbm_admin_token=${adminToken}`,
          },
        })
      );
      assert.equal(getRes.status, 200);
      assert.equal(getRes.headers.get('content-type'), 'application/pdf');
      assert.match(getRes.headers.get('cache-control') || '', /private.*no-store/);
      assert.deepEqual(Buffer.from(await getRes.arrayBuffer()), pdfBytes);
    } finally {
      if (prevEmail === undefined) delete process.env.ADMIN_EMAIL;
      else process.env.ADMIN_EMAIL = prevEmail;
      if (prevPin === undefined) delete process.env.ADMIN_PIN;
      else process.env.ADMIN_PIN = prevPin;
      if (prevJwt === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevJwt;
    }
  })
);

test(
  'advertisement DELETE triggers DeleteObjectCommand and POST DB failure triggers S3 cleanup',
  withS3TestEnv(async () => {
    const ops: string[] = [];
    setS3ClientForTests({
      async send(cmd: any) {
        if (cmd instanceof PutObjectCommand) {
          ops.push(`PUT:${cmd.input.Key}`);
          return {};
        }
        if (cmd instanceof DeleteObjectCommand) {
          ops.push(`DEL:${cmd.input.Key}`);
          return {};
        }
        return {};
      },
    });

    const prevEmail = process.env.ADMIN_EMAIL;
    const prevPin = process.env.ADMIN_PIN;
    const prevJwt = process.env.JWT_SECRET;
    const prevDb = process.env.DATABASE_URL;
    process.env.ADMIN_EMAIL = 'admin@test.local';
    process.env.ADMIN_PIN = '123456';
    process.env.JWT_SECRET = 'unit-test-jwt-secret-32-chars-min!!';
    process.env.DATABASE_URL = 'postgresql://postgres:bad@127.0.0.1:59999/nonexistent';

    const origFindMany = prisma.storedFile.findMany;
    const origFindUnique = prisma.storedFile.findUnique;
    const origUpsert = prisma.storedFile.upsert;
    const origDeleteMany = prisma.storedFile.deleteMany;

    const existingAd = {
      id: 'ad-del-test-1',
      title: 'Test Ad',
      imageUrl: '/api/products/image-upload?file=ad-del-test-1.png',
      placement: 'MARQUEE',
      durationValue: 7,
      durationUnit: 'days',
      status: 'APPROVED',
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86400_000).toISOString(),
    };

    (prisma.storedFile as any).findMany = async () => [
      {
        filename: 'ad-item-ad-del-test-1.json',
        category: 'advertisement-item',
        mimeType: 'application/json',
        size: 100,
        data: Buffer.from(JSON.stringify(existingAd), 'utf8'),
      },
    ];
    (prisma.storedFile as any).findUnique = async () => null;
    (prisma.storedFile as any).deleteMany = async () => ({ count: 1 });
    (prisma.storedFile as any).upsert = async () => {
      throw new Error('Simulated advertisement DB upsert failure');
    };

    try {
      const jwt = (await import('jsonwebtoken')).default;
      const adminToken = jwt.sign({ role: 'ADMIN', email: 'admin@test.local' }, process.env.JWT_SECRET);

      // 1. DELETE advertisement triggers S3 DeleteObjectCommand
      const delRes = await adDelete(
        new Request('https://mymbmart.com/api/advertisements?id=ad-del-test-1', {
          method: 'DELETE',
          headers: {
            Origin: 'https://mymbmart.com',
            Cookie: `mbm_admin_token=${adminToken}`,
          },
        })
      );
      assert.equal(delRes.status, 200);
      assert.ok(ops.includes('DEL:public/advertisements/ad-del-test-1.png'));

      // 2. POST DB failure triggers S3 cleanup of newly uploaded advertisement image
      ops.length = 0;
      const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64');
      const postRes = await adPost(
        new Request('https://mymbmart.com/api/advertisements', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://mymbmart.com',
            Cookie: `mbm_admin_token=${adminToken}`,
          },
          body: JSON.stringify({
            title: 'Cleanup Ad',
            durationValue: 1,
            durationUnit: 'days',
            imageData: `data:image/png;base64,${validPng}`,
          }),
        })
      );
      assert.equal(postRes.status, 500);
      assert.equal(ops.length, 2);
      assert.ok(ops[0].startsWith('PUT:public/advertisements/'));
      assert.equal(ops[1], ops[0].replace('PUT:', 'DEL:'));
    } finally {
      (prisma.storedFile as any).findMany = origFindMany;
      (prisma.storedFile as any).findUnique = origFindUnique;
      (prisma.storedFile as any).upsert = origUpsert;
      (prisma.storedFile as any).deleteMany = origDeleteMany;
      if (prevEmail === undefined) delete process.env.ADMIN_EMAIL;
      else process.env.ADMIN_EMAIL = prevEmail;
      if (prevPin === undefined) delete process.env.ADMIN_PIN;
      else process.env.ADMIN_PIN = prevPin;
      if (prevJwt === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevJwt;
      if (prevDb === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevDb;
    }
  })
);
