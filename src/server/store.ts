import { readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AppError } from '../domain/errors.ts';
import { checkSnapshot, deepFreeze, settleMonth } from '../domain/settle.ts';
import type { Dataset, Settlement } from '../domain/types.ts';

// 데이터베이스 대신 JSON 파일을 쓴다. 예시 자료는 data/seed.json, 확정 기록은 data/confirmed.json 에 둔다.
// import.meta.url 은 Next 번들에서 다른 곳을 가리켜, 프로젝트 폴더에서 실행한다고 보고 찾는다(npm 스크립트·next start 모두 그렇다)
export const SEED_PATH = join(process.cwd(), 'data', 'seed.json');
const CONFIRMED_PATH = join(process.cwd(), 'data', 'confirmed.json');

// 파일이 그대로면 앞에 읽은 자료를 쓴다. 여러 요청이 함께 쓰므로 얼려 둔다.
// 요청마다 파일의 시각과 크기를 보므로, 확정하거나 자료를 바꾸면 서버를 다시 띄우지 않아도 다음 요청부터 보인다
const loaded = new Map<string, { stamp: string; data: Dataset }>();

export function loadDataset(seedPath = SEED_PATH, confirmedPath = CONFIRMED_PATH): Dataset {
  const key = `${seedPath}\n${confirmedPath}`;
  // 읽기 전에 잰다. 읽는 사이에 바뀌면 다음 요청에서 시각이 달라 다시 읽는다
  const stamp = `${stampOf(seedPath)} ${stampOf(confirmedPath)}`;
  const kept = loaded.get(key);
  if (kept?.stamp === stamp) return kept.data;
  const data = deepFreeze(readDataset(seedPath, confirmedPath));
  loaded.set(key, { stamp, data });
  return data;
}

const settled = new WeakMap<Dataset, Map<string, Settlement>>();

/** 같은 자료의 같은 달은 한 번만 계산한다. 얼어 있는 자료만 기억한다 — 바뀔 수 있는 자료를 기억하면 옛 금액이 나간다 */
export function settleOnce(data: Dataset, month: string): Settlement {
  if (!Object.isFrozen(data)) return settleMonth(data, month);
  const months = settled.get(data) ?? new Map<string, Settlement>();
  const kept = months.get(month);
  if (kept) return kept;
  const result = deepFreeze(settleMonth(data, month));
  // 빈 달은 기억하지 않는다. 없는 달을 계속 물어도 메모리가 늘지 않는다
  if (result.rows.length) settled.set(data, months.set(month, result));
  return result;
}

function stampOf(path: string) {
  try {
    const { mtimeNs, size, ino } = statSync(/* turbopackIgnore: true */ path, { bigint: true });
    return `${mtimeNs}-${size}-${ino}`;
  } catch (error) {
    throw new AppError('data_invalid', `${path}: ${String(error)}`);
  }
}

function readDataset(seedPath: string, confirmedPath: string): Dataset {
  const seed = readJson(seedPath) as Partial<Dataset> | null;
  if (!Array.isArray(seed?.pharmas) || !Array.isArray(seed.dealers) || !Array.isArray(seed.prescriptions))
    throw new AppError('data_invalid', seedPath);
  // 확정 기록이 없거나 상했으면 멈춘다 — 빈 기록으로 보면 확정한 달이 조용히 다시 계산된다
  const confirmed = readJson(confirmedPath) as Dataset['confirmed'] | null;
  if (!confirmed || typeof confirmed !== 'object' || Array.isArray(confirmed) || !Object.values(confirmed).every((s) => Array.isArray(s?.rows)))
    throw new AppError('data_invalid', confirmedPath);
  for (const [month, snapshot] of Object.entries(confirmed)) checkSnapshot(month, snapshot);
  return { pharmas: seed.pharmas, dealers: seed.dealers, prescriptions: seed.prescriptions, confirmed };
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(/* turbopackIgnore: true */ path, 'utf8'));
  } catch (error) {
    throw new AppError('data_invalid', `${path}: ${String(error)}`);
  }
}

/** 옆에 다 쓴 뒤 이름을 바꾼다. 쓰다가 끊겨도 예전 확정 기록이 그대로 남고, 읽는 쪽은 반쯤 쓴 파일을 보지 않는다 */
export function saveConfirmed(confirmed: Dataset['confirmed'], path = CONFIRMED_PATH) {
  const text = `${JSON.stringify(confirmed, null, 2)}\n`;
  const draft = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(/* turbopackIgnore: true */ draft, text, 'utf8');
    renameSync(/* turbopackIgnore: true */ draft, path);
  } finally {
    rmSync(/* turbopackIgnore: true */ draft, { force: true });
  }
}
