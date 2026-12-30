import { NextRequest } from 'next/server';
import { handleOutboxDrain } from '@/lib/outboxDrain';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  return handleOutboxDrain(req);
}
