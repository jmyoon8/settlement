import { bodyOf, respond } from '../../../../../server/answer.ts';
import { editPrescription } from '../../../../../server/prescriptions.ts';

export async function PUT(request: Request, ctx: RouteContext<'/api/prescriptions/[month]/[id]'>) {
  const { month, id } = await ctx.params;
  return respond(request, 'writePrescriptions', async (account) => editPrescription(month, id, await bodyOf(request), account));
}
