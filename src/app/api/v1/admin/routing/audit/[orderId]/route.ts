import { NextResponse } from 'next/server';
import { routingAuditLogs } from '@/lib/routingEngine';
import { isAdminAuthorized } from '@/lib/securityUtils';

// GET /api/v1/admin/routing/audit/:orderId
export async function GET(
  req: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  if (!isAdminAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized. Admin session required.' }, { status: 401 });
  }
  const { orderId } = await params;

  const matches = routingAuditLogs.filter((log) => log.orderId === orderId);

  return NextResponse.json({
    order_id: orderId,
    attempts: matches,
    count: matches.length,
  });
}
