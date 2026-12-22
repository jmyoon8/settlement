import { json, respond } from '../../../server/answer.ts';
import { listMonths } from '../../../server/store.ts';

/** 고를 수 있는 달. 달마다 확정했는지만 있고 금액이나 이름이 없어 누구에게나 같은 것을 준다 */
export const GET = (request: Request) => respond(request, 'readMonths', async (account) => json(account, { months: await listMonths() }));
