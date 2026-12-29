import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  isValidPincode,
  normalizeIndianPhone,
  parseJsonBody,
  readBoundedInt,
  readFiniteCoord,
  readTrimmedString,
} from '../../src/lib/validation.ts';

function collectSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(full, out);
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

test('No $queryRawUnsafe or $executeRawUnsafe calls remain in src/', () => {
  const files = collectSourceFiles(path.resolve('src'));
  const offenders: string[] = [];
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    if (/\$queryRawUnsafe|\$executeRawUnsafe/.test(content)) {
      offenders.push(path.relative(process.cwd(), file));
    }
  }
  assert.deepEqual(offenders, []);
});

test('Validation helpers normalize valid inputs and reject invalid inputs', async () => {
  assert.equal(normalizeIndianPhone('+91 98765-43210'), '9876543210');
  assert.equal(normalizeIndianPhone('09876543210'), '9876543210');
  assert.equal(normalizeIndianPhone('1234567890'), null);
  assert.equal(normalizeIndianPhone('98765'), null);

  assert.equal(isValidPincode('834001'), true);
  assert.equal(isValidPincode('83400'), false);
  assert.equal(isValidPincode('83400a'), false);

  assert.equal(readBoundedInt('12', 1, 100), 12);
  assert.equal(readBoundedInt(-1, 0, 100), null);
  assert.equal(readBoundedInt('abc', 0, 100), null);

  assert.equal(readFiniteCoord('23.3441', -90, 90, 0), 23.3441);
  assert.equal(readFiniteCoord(999, -90, 90, 0), 0);

  assert.equal(readTrimmedString('  hello  ', 4), 'hell');
  assert.equal(readTrimmedString(123, 10), '');

  const badJsonReq = new Request('http://localhost/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{not-json',
  });
  const badParsed = await parseJsonBody(badJsonReq);
  assert.equal(badParsed.ok, false);
  if (!badParsed.ok) {
    assert.equal(badParsed.response.status, 400);
  }

  const arrayJsonReq = new Request('http://localhost/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '["a"]',
  });
  const arrParsed = await parseJsonBody(arrayJsonReq);
  assert.equal(arrParsed.ok, false);
});

test('Mutating routes return clean 400 errors on malformed JSON and invalid fields', async () => {
  const { POST: previewPost } = await import('../../src/app/api/checkout/preview/route.ts');
  const { POST: cancelPost } = await import('../../src/app/api/orders/cancel/route.ts');
  const { POST: producerPost } = await import('../../src/app/api/producer/register/route.ts');

  const badPreview = await previewPost(
    new Request('http://localhost/api/checkout/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.11' },
      body: '{invalid',
    })
  );
  assert.equal(badPreview.status, 400);

  const badCancel = await cancelPost(
    new Request('http://localhost/api/orders/cancel', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderId: '   ' }),
    })
  );
  assert.equal(badCancel.status, 400);

  const badProducer = await producerPost(
    new Request('http://localhost/api/producer/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ businessName: 'SHG Mart', contactPerson: 'Asha', phone: '12345' }),
    })
  );
  assert.equal(badProducer.status, 400);
});
