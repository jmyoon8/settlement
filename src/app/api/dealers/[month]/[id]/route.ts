import { respond } from '../../../../../server/answer.ts';
import { getDealer } from '../../../../../server/dealers.ts';
import { loadRecent } from '../../../../../server/store.ts';
import { headersOf } from '../../../../../server/viewer.ts';

export async function GET(request: Request, ctx: RouteContext<'/api/dealers/[month]/[id]'>) {
  const { month, id } = await ctx.params;
  return respond(request, 'readDealers', (account, log) => getDealer({ month, dealerId: id, headers: headersOf(account) }, loadRecent, log));
}
