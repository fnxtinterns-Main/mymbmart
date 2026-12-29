import '@/lib/envConfig';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';

/**
 * Safe JWT Secret getter that fails closed in production if unset
 */
export function getJwtSecret(): string {
  if (!process.env.JWT_SECRET) {
    try {
      require('dotenv').config();
    } catch {}
  }
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FATAL: JWT_SECRET environment variable is missing in production.');
    }
    const g = globalThis as typeof globalThis & { __mbmDevJwtSecret?: string };
    g.__mbmDevJwtSecret ??= crypto.randomBytes(32).toString('hex');
    return g.__mbmDevJwtSecret;
  }
  return secret;
}

/**
 * Timing-safe cryptographic HMAC-SHA256 signature verification for payment webhooks
 */
export function verifyWebhookSignature(rawPayload: string, signature?: string | null, customSecret?: string): boolean {
  if (!signature) return false;
  const secret = customSecret || process.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret) {
    console.error('PAYMENT_WEBHOOK_SECRET environment variable is missing.');
    return false;
  }
  try {
    const expected = crypto
      .createHmac('sha256', secret)
      .update(rawPayload)
      .digest('hex');
    
    if (signature.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(signature, 'utf8'), Buffer.from(expected, 'utf8'));
  } catch {
    return false;
  }
}

/**
 * PII Masking utility for CloudWatch and production server logs
 * Defends against over-matching order IDs, handles single-char emails safely.
 */
export function maskPII(text: string): string {
  if (!text) return '';
  return text
    // Mask 10-digit Indian phone numbers starting with 6-9: e.g. 9874561230 -> 98XXXX1230
    .replace(/(?<![A-Za-z0-9_-])([6-9]\d)\d{4}(\d{4})(?![A-Za-z0-9_-])/g, '$1XXXX$2')
    // Mask Indian PAN card: ABCDE1234F -> ABCXXXX34F
    .replace(/\b([A-Z]{3})[A-Z]{2}[0-9]{2}([0-9]{2}[A-Z]{1})\b/g, '$1XXXX$2')
    // Mask 12-digit Aadhaar card (e.g. 2345 6789 0123 -> XXXX-XXXX-0123; avoids prefix like ORD-123456789012)
    .replace(/(?<![A-Za-z0-9_-])([2-9]\d{3})[\s-]?(\d{4})[\s-](\d{4})(?![A-Za-z0-9_-])/g, 'XXXX-XXXX-$3')
    // Mask email addresses: handles single-char 'a@b.com' -> 'a***@b.com', 'ab@c.com' -> 'a***b@c.com', 'rahul@gmail.com' -> 'r***l@gmail.com'
    .replace(/\b([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/g, (_match, local, domain) => {
      if (local.length === 1) return `${local}***@${domain}`;
      if (local.length === 2) return `${local[0]}***${local[1]}@${domain}`;
      return `${local[0]}***${local[local.length - 1]}@${domain}`;
    });
}

/**
 * Split Payment Calculator
 */
export function calculateSplitPayment(totalPayable: number, requestedWalletCredits: number, userWalletBalance: number) {
  // Closed-loop credit max 40% cap
  const maxAllowedFromWallet = Math.min(userWalletBalance, Math.round(totalPayable * 0.40));
  const walletDeducted = Math.min(requestedWalletCredits, maxAllowedFromWallet);
  const remainingGatePayable = Math.max(0, totalPayable - walletDeducted);

  return {
    totalPayable,
    walletDeducted,
    gatewayPayable: remainingGatePayable,
    isSplitPayment: walletDeducted > 0 && remainingGatePayable > 0,
  };
}

/**
 * Cart Abandonment Detector (Triggers re-engagement after idle threshold)
 */
export function isCartAbandoned(lastActivityTimestamp: string, idleThresholdHours = 24): boolean {
  const lastActive = new Date(lastActivityTimestamp).getTime();
  if (isNaN(lastActive)) return false;
  const now = Date.now();
  const diffHours = (now - lastActive) / (1000 * 60 * 60);
  return diffHours >= idleThresholdHours;
}

/**
 * Post-Delivery Return & Refund Processor
 */
export function processReturnRequest(order: {
  id: string;
  status: string;
  cashbackEarnable: number;
  cashbackCredited: boolean;
  totalPayable: number;
  creditDeduction: number;
}) {
  if (order.status !== 'DELIVERED') {
    throw new Error('Only delivered orders can initiate a post-delivery return request.');
  }

  return {
    orderId: order.id,
    returnStatus: 'REVERSE_PICKUP_INITIATED',
    cashbackReversed: order.cashbackCredited ? order.cashbackEarnable : 0,
    cashbackCredited: false,
    walletWithdrawalLocked: true, // Lock wallet withdrawal until warehouse physical QA inspection
    refundOnInspectionApproval: {
      gatewayRefund: Math.max(0, order.totalPayable),
      walletCreditReimbursement: order.creditDeduction,
    }
  };
}

export function isTrustedOriginValue(origin: string, reqHost?: string | null): boolean {
  if (!origin) return false;
  if (
    origin === 'https://admin.mymbmart.com' ||
    origin === 'https://mymbmart.com' ||
    origin === 'https://www.mymbmart.com' ||
    origin.startsWith('http://localhost:') ||
    origin.startsWith('http://127.0.0.1:')
  ) {
    return true;
  }
  if (reqHost) {
    try {
      const parsed = new URL(origin);
      if (parsed.host.toLowerCase() === reqHost.toLowerCase()) return true;
    } catch {}
  }
  return false;
}

/**
 * Defense-in-depth CSRF check for state-changing requests.
 */
export function isTrustedCsrfOrigin(req: Request): boolean {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const host = req.headers.get('host');
  const origin = req.headers.get('origin');
  if (origin) {
    return isTrustedOriginValue(origin, host);
  }
  const referer = req.headers.get('referer');
  if (referer) {
    try {
      return isTrustedOriginValue(new URL(referer).origin, host);
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Verifies admin session cookie or Bearer authorization token.
 * Strictly verifies cryptographic JWT or constant-time PIN match. Never trusts plaintext cookies.
 */
export function isAdminAuthorized(req: Request): boolean {
  if (!isTrustedCsrfOrigin(req)) {
    return false;
  }
  if (!process.env.ADMIN_PIN) {
    try {
      require('dotenv').config();
    } catch {}
  }
  const cookieHeader = req.headers.get('cookie') || '';
  const authHeader = req.headers.get('authorization') || '';
  const ADMIN_PIN = process.env.ADMIN_PIN;

  // 1. Direct Bearer PIN or signed Admin JWT check
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (ADMIN_PIN && token.length === ADMIN_PIN.length) {
      try {
        if (crypto.timingSafeEqual(Buffer.from(token), Buffer.from(ADMIN_PIN))) {
          return true;
        }
      } catch {}
    }
    try {
      const decoded: any = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
      if (decoded && decoded.role === 'ADMIN') return true;
    } catch {}
  }

  // 2. Cryptographic signed JWT check (strictly verifies mbm_admin_token)
  const adminTokenMatch = cookieHeader.match(/mbm_admin_token=([^;]+)/);
  if (adminTokenMatch) {
    try {
      const decoded: any = jwt.verify(adminTokenMatch[1], getJwtSecret(), { algorithms: ['HS256'] });
      if (decoded && decoded.role === 'ADMIN') return true;
    } catch {}
  }

  return false;
}

export interface AuthenticatedCustomer {
  userId?: string;
  memberId?: string;
  phone?: string;
  email?: string;
  role?: string;
}

/**
 * Extracts and cryptographically verifies the signed customer JWT from mbm_session cookie or Bearer header.
 * Never trusts client-writable mbm_user_data cookies.
 */
export function getAuthenticatedCustomer(req: Request): AuthenticatedCustomer | null {
  const cookieHeader = req.headers.get('cookie') || '';
  const authHeader = req.headers.get('authorization') || '';
  const sessionMatch = cookieHeader.match(/mbm_session=([^;]+)/);
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const token = sessionMatch?.[1] || bearer;
  if (!token) return null;

  try {
    const decoded: any = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
    if (!decoded || (!decoded.userId && !decoded.memberId && !decoded.phone && !decoded.email)) {
      return null;
    }
    return {
      userId: decoded.userId,
      memberId: decoded.memberId,
      phone: decoded.phone,
      email: decoded.email,
      role: decoded.role,
    };
  } catch {
    return null;
  }
}

/**
 * Returns strict CORS headers for trusted MegaBachatMart origins.
 */
export function getAllowedCorsHeaders(
  req: Request,
  methods = 'GET, POST, OPTIONS'
): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  if (!isTrustedOriginValue(origin, req.headers.get('host'))) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Vary': 'Origin',
  };
}

