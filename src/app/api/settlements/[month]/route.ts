import { respond } from '../../../../server/answer.ts';
import { getSettlement } from '../../../../server/api.ts';
import { loadMonth } from '../../../../server/store.ts';
import { headersOf } from '../../../../server/viewer.ts';

export async function GET(request: Request, ctx: RouteContext<'/api/settlements/[month]'>) {
  const { month } = await ctx.params;
  const query = new URL(request.url).searchParams;
  return respond(request, 'readSettlement', (account, log) =>
    getSettlement(
      { month, format: query.get('format'), dealer: query.getAll('dealer'), pharma: query.getAll('pharma'), met: query.get('met'), q: query.get('q'), headers: headersOf(account) },
      loadMonth,
      log,
    ),
  );
}
