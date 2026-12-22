import { bodyOf, respond } from '../../../../../server/answer.ts';
import { BULK_BYTES, postPrescriptions } from '../../../../../server/prescriptions.ts';

export async function POST(request: Request, ctx: RouteContext<'/api/prescriptions/[month]/bulk'>) {
  const { month } = await ctx.params;
  return respond(request, 'writePrescriptions', async (account) => postPrescriptions(month, await bodyOf(request, BULK_BYTES), account));
}
