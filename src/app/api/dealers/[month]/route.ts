import { respond } from '../../../../server/answer.ts';
import { getDealers } from '../../../../server/dealers.ts';
import { loadMonth } from '../../../../server/store.ts';
import { headersOf } from '../../../../server/viewer.ts';

export async function GET(request: Request, ctx: RouteContext<'/api/dealers/[month]'>) {
  const { month } = await ctx.params;
  return respond(request, 'readDealers', (account, log) => getDealers({ month, headers: headersOf(account) }, loadMonth, log));
}
