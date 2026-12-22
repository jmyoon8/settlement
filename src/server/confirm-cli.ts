import { AppError } from '../domain/errors.ts';
import { confirmMonth } from '../domain/settle.ts';
import { loadDataset, saveConfirmed } from './store.ts';

// npm run confirm -- 2026-10 — 그 달을 확정해 사본을 data/confirmed.json 에 남긴다(확정 화면은 없다)
const month = process.argv[2] ?? '';
try {
  const next = confirmMonth(loadDataset(), month, new Date());
  saveConfirmed(next.confirmed);
  console.log(`${month} 정산을 확정했습니다.`);
} catch (error) {
  console.error(error instanceof AppError ? `확정하지 못했습니다: ${error.message}${error.detail ? ` (${error.detail})` : ''}` : error);
  process.exitCode = 1;
}
