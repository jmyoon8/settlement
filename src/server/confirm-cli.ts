import { reportFailure } from './cli.ts';
import { confirm } from './store.ts';

// npm run confirm -- 2026-10 — 그 달을 확정해 사본을 데이터베이스에 남긴다(확정 화면은 없다)
const month = process.argv[2] ?? '';
try {
  await confirm(month, new Date());
  console.log(`${month} 정산을 확정했습니다.`);
} catch (error) {
  reportFailure('확정하지 못했습니다', error);
}
