import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  getS3BucketName,
  getS3Region,
  isS3Configured,
} from '../src/lib/objectStorage.ts';

async function streamToString(body) {
  if (!body) return '';
  if (typeof body.transformToString === 'function') {
    return body.transformToString('utf8');
  }
  const chunks = [];
  for await (const chunk of body) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function main() {
  const bucket = getS3BucketName() || 'mymbmart';
  const region = getS3Region() || 'ap-south-1';

  if (!isS3Configured()) {
    console.error(
      'Missing AWS S3 environment variables. Set AWS_S3_BUCKET, AWS_REGION, AWS_ACCESS_KEY_ID, and AWS_SECRET_ACCESS_KEY in your PowerShell session before running.'
    );
    process.exit(1);
  }

  const key = `public/site/__connectivity_test__/connectivity-${Date.now()}.txt`;
  const expectedBody = 'MegaBachatMart S3 connectivity test.';

  const client = new S3Client({
    region,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID.trim(),
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY.trim(),
      ...(process.env.AWS_SESSION_TOKEN?.trim()
        ? { sessionToken: process.env.AWS_SESSION_TOKEN.trim() }
        : {}),
    },
  });

  console.log(`Target Bucket: ${bucket} | Region: ${region}`);
  console.log(`Test Object Key: ${key}`);

  let uploaded = false;
  let deleted = false;

  try {
    // 1. PutObject
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: Buffer.from(expectedBody, 'utf8'),
        ContentType: 'text/plain; charset=utf-8',
        ServerSideEncryption: 'AES256',
      }),
      { abortSignal: AbortSignal.timeout(10000) }
    );
    uploaded = true;
    console.log('PASS [1/4] PutObjectCommand succeeded (AES256, no public ACL).');

    // 2. GetObject & content verification
    const getRes = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: key }),
      { abortSignal: AbortSignal.timeout(10000) }
    );
    const actualBody = await streamToString(getRes.Body);
    if (actualBody !== expectedBody) {
      throw new Error(`Content mismatch: expected "${expectedBody}", got "${actualBody}"`);
    }
    console.log('PASS [2/4] GetObjectCommand succeeded and content matched.');

    // 3. DeleteObject
    await client.send(
      new DeleteObjectCommand({ Bucket: bucket, Key: key }),
      { abortSignal: AbortSignal.timeout(10000) }
    );
    deleted = true;
    console.log('PASS [3/4] DeleteObjectCommand succeeded.');

    // 4. Verify deletion (NoSuchKey = confirmed absent; 403 AccessDenied = expected without s3:ListBucket)
    let deleteStatus = 'unknown';
    try {
      await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
        { abortSignal: AbortSignal.timeout(10000) }
      );
      throw new Error('Object still exists after DeleteObjectCommand.');
    } catch (err) {
      const status = err?.$metadata?.httpStatusCode;
      if (err?.name === 'NoSuchKey' || err?.name === 'NotFound' || status === 404) {
        deleteStatus = 'confirmed_absent';
      } else if (err?.name === 'AccessDenied' || status === 403) {
        deleteStatus = 'accepted_restricted_iam';
      } else {
        throw err;
      }
    }
    if (deleteStatus === 'confirmed_absent') {
      console.log('PASS [4/4] Verified temporary object no longer exists (NoSuchKey).');
    } else {
      console.log(
        'PASS [4/4] DeleteObjectCommand was accepted; final GetObject returned 403 AccessDenied (expected without s3:ListBucket, so absence could not be independently verified).'
      );
    }
  } finally {
    if (uploaded && !deleted) {
      try {
        await client.send(
          new DeleteObjectCommand({ Bucket: bucket, Key: key }),
          { abortSignal: AbortSignal.timeout(10000) }
        );
        console.log(`Cleanup: deleted temporary test object ${key}.`);
      } catch (cleanupErr) {
        console.warn(
          `Cleanup warning: failed to delete temporary test object ${key}:`,
          cleanupErr?.name || 'Error'
        );
      }
    }
  }
}

main().catch((err) => {
  console.error('LIVE S3 CONNECTIVITY TEST FAILED:', err?.name || 'Error', err?.message || err);
  process.exit(1);
});
