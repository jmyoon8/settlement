import { respond } from '../../../../server/answer.ts';
import { getDashboard } from '../../../../server/api.ts';
import { loadMonth } from '../../../../server/store.ts';
import { headersOf } from '../../../../server/viewer.ts';

export async function GET(request: Request, ctx: RouteContext<'/api/dashboard/[month]'>) {
  const { month } = await ctx.params;
  return respond(request, 'readSettlement', (account, log) => getDashboard({ month, headers: headersOf(account) }, loadMonth, log));
}
