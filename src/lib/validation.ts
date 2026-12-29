import { NextResponse } from 'next/server';

export function validationError(message: string, status: number = 400): NextResponse {
  return NextResponse.json({ success: false, error: message, message }, { status });
}

export async function parseJsonBody<T extends Record<string, any> = Record<string, any>>(
  req: Request
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, response: validationError('Request body must be a JSON object.') };
    }
    return { ok: true, data: parsed as T };
  } catch {
    return { ok: false, response: validationError('Invalid JSON request body.') };
  }
}

export function readTrimmedString(val: unknown, maxLen: number = 500): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export function normalizeIndianPhone(val: unknown): string | null {
  if (typeof val !== 'string' && typeof val !== 'number') return null;
  let digits = String(val).replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

export function isValidPincode(val: unknown): boolean {
  if (typeof val !== 'string' && typeof val !== 'number') return false;
  return /^\d{6}$/.test(String(val).trim());
}

export function readBoundedInt(val: unknown, min: number, max: number): number | null {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  const intVal = Math.trunc(num);
  if (intVal < min || intVal > max) return null;
  return intVal;
}

export function readFiniteCoord(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (typeof val !== 'number' && typeof val !== 'string') return fallback;
  if (!Number.isFinite(num) || num < min || num > max) return fallback;
  return num;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
}

export function paginateSlice<T>(
  items: T[],
  searchParams: URLSearchParams,
  defaultLimit: number = 25,
  maxLimit: number = 100
): { items: T[]; pagination: PaginationMeta } {
  const rawPage = parseInt(searchParams.get('page') || '1', 10);
  const rawLimit = parseInt(searchParams.get('limit') || String(defaultLimit), 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(maxLimit, rawLimit) : defaultLimit;
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const start = (page - 1) * limit;
  const sliced = items.slice(start, start + limit);
  return {
    items: sliced,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasMore: page < totalPages,
    },
  };
}
