import path from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

export type StorageCategory = 'product' | 'advertisement' | 'site' | 'kyc';

const PREFIX_BY_CATEGORY: Record<StorageCategory, string> = {
  product: 'public/products',
  advertisement: 'public/advertisements',
  site: 'public/site',
  kyc: 'private/kyc',
};

export interface S3LikeClient {
  send(command: any, options?: { abortSignal?: AbortSignal }): Promise<any>;
}

let cachedClient: S3LikeClient | null = null;
let cachedClientSignature = '';
let testClientOverride: S3LikeClient | null = null;

export function getS3BucketName(): string {
  return (process.env.AWS_S3_BUCKET || process.env.S3_BUCKET || '').trim();
}

export function getS3Region(): string {
  return (process.env.AWS_REGION || 'ap-south-1').trim();
}

export function isS3Configured(): boolean {
  if (testClientOverride && getS3BucketName()) return true;
  return Boolean(
    getS3BucketName() &&
      process.env.AWS_ACCESS_KEY_ID?.trim() &&
      process.env.AWS_SECRET_ACCESS_KEY?.trim()
  );
}

export function buildS3Key(category: StorageCategory, filename: string): string {
  const safeFilename = path.basename(filename);
  return `${PREFIX_BY_CATEGORY[category]}/${safeFilename}`;
}

export function setS3ClientForTests(client: S3LikeClient | null): void {
  testClientOverride = client;
}

function getS3Client(): S3LikeClient {
  if (testClientOverride) return testClientOverride;
  const region = getS3Region();
  const accessKeyId = (process.env.AWS_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.AWS_SECRET_ACCESS_KEY || '').trim();
  const signature = `${region}:${accessKeyId.length}:${secretAccessKey.length}`;

  if (!cachedClient || cachedClientSignature !== signature) {
    cachedClient = new S3Client({
      region,
      credentials: {
        accessKeyId,
        secretAccessKey,
        ...(process.env.AWS_SESSION_TOKEN?.trim()
          ? { sessionToken: process.env.AWS_SESSION_TOKEN.trim() }
          : {}),
      },
    });
    cachedClientSignature = signature;
  }
  return cachedClient;
}

/**
 * Validates authentic JPG, PNG, or WebP magic bytes to prevent spoofed uploads.
 */
export function isAuthenticImageBuffer(buffer: Buffer, ext: string): boolean {
  const normalized = ext.toLowerCase().replace('jpeg', 'jpg');
  if (normalized === 'jpg') {
    return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (normalized === 'png') {
    return (
      buffer.length > 4 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (normalized === 'webp') {
    return (
      buffer.length > 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

export async function uploadObject(opts: {
  category: StorageCategory;
  filename: string;
  body: Buffer;
  contentType: string;
}): Promise<{ key: string; bucket: string }> {
  const bucket = getS3BucketName();
  if (!bucket || !isS3Configured()) {
    throw new Error('AWS S3 object storage is not configured.');
  }
  const key = buildS3Key(opts.category, opts.filename);
  const client = getS3Client();

  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: opts.body,
      ContentType: opts.contentType,
      ServerSideEncryption: 'AES256',
    }),
    { abortSignal: AbortSignal.timeout(10000) }
  );

  return { key, bucket };
}

async function streamToBuffer(body: any): Promise<Buffer> {
  if (!body) return Buffer.alloc(0);
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (typeof body.transformToByteArray === 'function') {
    return Buffer.from(await body.transformToByteArray());
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function getObject(opts: {
  category: StorageCategory;
  filename: string;
}): Promise<{ body: Buffer; contentType: string } | null> {
  const bucket = getS3BucketName();
  if (!bucket || !isS3Configured()) return null;

  const key = buildS3Key(opts.category, opts.filename);
  const client = getS3Client();

  try {
    const res = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
      }),
      { abortSignal: AbortSignal.timeout(10000) }
    );
    const body = await streamToBuffer(res?.Body);
    return {
      body,
      contentType: res?.ContentType || 'application/octet-stream',
    };
  } catch (err: any) {
    const status = err?.$metadata?.httpStatusCode;
    if (err?.name === 'NoSuchKey' || err?.name === 'NotFound' || status === 404) {
      return null;
    }
    console.warn(`[ObjectStorage] S3 getObject warning for ${key}: ${err?.name || 'error'}`);
    return null;
  }
}

export async function deleteObject(opts: {
  category: StorageCategory;
  filename: string;
}): Promise<boolean> {
  const bucket = getS3BucketName();
  if (!bucket || !isS3Configured()) return false;

  const key = buildS3Key(opts.category, opts.filename);
  const client = getS3Client();

  try {
    await client.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: key,
      }),
      { abortSignal: AbortSignal.timeout(10000) }
    );
    return true;
  } catch (err: any) {
    console.warn(`[ObjectStorage] S3 deleteObject warning for ${key}: ${err?.name || 'error'}`);
    return false;
  }
}
