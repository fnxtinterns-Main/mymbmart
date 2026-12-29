import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import {
  getAllowedCorsHeaders,
  getJwtSecret,
  isAdminAuthorized,
} from '../../src/lib/securityUtils.ts';

function collectSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectSourceFiles(full, out);
    else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

test('No admin token is read or stored in sessionStorage or localStorage', () => {
  const files = collectSourceFiles(path.resolve('src'));
  const offenders: string[] = [];
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    if (
      /sessionStorage\.(getItem|setItem)\(\s*['"]mbm_admin_token['"]/.test(content) ||
      /localStorage\.(getItem|setItem)\(\s*['"]mbm_admin_token['"]/.test(content)
    ) {
      offenders.push(path.relative(process.cwd(), file));
    }
  }
  assert.deepEqual(offenders, []);
});

test('CORS allows explicit trusted origins with credentials and rejects untrusted origins', () => {
  const adminCors = getAllowedCorsHeaders(
    new Request('https://mymbmart.com/api/advertisements', {
      headers: { origin: 'https://admin.mymbmart.com' },
    })
  );
  assert.equal(adminCors['Access-Control-Allow-Origin'], 'https://admin.mymbmart.com');
  assert.equal(adminCors['Access-Control-Allow-Credentials'], 'true');
  assert.equal(adminCors['Vary'], 'Origin');

  const evilCors = getAllowedCorsHeaders(
    new Request('https://mymbmart.com/api/advertisements', {
      headers: { origin: 'https://evil.example' },
    })
  );
  assert.deepEqual(evilCors, {});
});

test('CSRF protection rejects state-changing admin requests from untrusted Origin even with valid cookie', () => {
  const token = jwt.sign({ role: 'ADMIN', email: 'admin@mymbmart.com' }, getJwtSecret(), {
    expiresIn: '1h',
    algorithm: 'HS256',
  });

  const trustedPost = new Request('https://mymbmart.com/api/advertisements', {
    method: 'POST',
    headers: {
      origin: 'https://admin.mymbmart.com',
      cookie: `mbm_admin_token=${token}`,
    },
  });
  assert.equal(isAdminAuthorized(trustedPost), true);

  const evilPost = new Request('https://mymbmart.com/api/advertisements', {
    method: 'POST',
    headers: {
      origin: 'https://evil.example',
      cookie: `mbm_admin_token=${token}`,
    },
  });
  assert.equal(isAdminAuthorized(evilPost), false);
});

test('POST /api/admin/logout clears mbm_admin_token and mbm_admin_authenticated cookies', async () => {
  const { POST } = await import('../../src/app/api/admin/logout/route.ts');
  const res = await POST(
    new Request('https://admin.mymbmart.com/api/admin/logout', {
      method: 'POST',
      headers: {
        host: 'admin.mymbmart.com',
        origin: 'https://admin.mymbmart.com',
      },
    })
  );
  assert.equal(res.status, 200);
  const setCookie = res.headers.get('set-cookie') || '';
  assert.match(setCookie, /mbm_admin_token=;/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /Max-Age=0/i);
  assert.match(setCookie, /mbm_admin_authenticated=;/);
});
