import { bodyOf, respond } from '../../../../../server/answer.ts';
import { postConfirm } from '../../../../../server/api.ts';

export async function POST(request: Request, ctx: RouteContext<'/api/settlements/[month]/confirm'>) {
  const { month } = await ctx.params;
  return respond(request, 'confirmMonth', async (account) => postConfirm(month, await bodyOf(request), account));
}
