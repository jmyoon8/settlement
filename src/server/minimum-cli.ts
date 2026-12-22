import { won } from '../views/format.ts';
import { reportFailure } from './cli.ts';
import { setMinimum } from './store.ts';

// npm run minimum -- ph-hanbit 2027-01 100000 — 제약사의 최소 정산 금액을 그 달부터 정한다. 0 이면 없앤다(화면은 없다)
const [pharmaId = '', from = '', text = '', ...rest] = process.argv.slice(2);
try {
  // 「10만」이나 1e3 을 짐작해서 읽지 않는다
  const amount = /^\d+$/.test(text) && !rest.length ? Number(text) : NaN;
  const name = await setMinimum(pharmaId, from, amount);
  console.log(`${name}의 최소 정산 금액을 ${from}부터 ${amount ? `${won(amount)}으로 정했습니다` : '없앴습니다'}.`);
} catch (error) {
  reportFailure('정하지 못했습니다', error);
}
