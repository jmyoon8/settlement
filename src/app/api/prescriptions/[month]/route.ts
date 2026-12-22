import { bodyOf, respond } from '../../../../server/answer.ts';
import { getPrescriptions, postPrescription } from '../../../../server/prescriptions.ts';

type Context = RouteContext<'/api/prescriptions/[month]'>;

export async function GET(request: Request, ctx: Context) {
  const { month } = await ctx.params;
  return respond(request, 'readPrescriptions', (account) => getPrescriptions(month, account));
}

export async function POST(request: Request, ctx: Context) {
  const { month } = await ctx.params;
  return respond(request, 'writePrescriptions', async (account) => postPrescription(month, await bodyOf(request), account));
}
