import { randomUUID } from 'node:crypto';
import { AppError, errorBody } from '../domain/errors.ts';
import { entryCheck, isMonth, MAX_AMOUNT, putPrescription } from '../domain/settle.ts';
import type { Prescription } from '../domain/types.ts';
import type { Account } from '../lib/accounts.ts';
import { hospitalText, monthAt } from '../views/format.ts';
import { fieldsOf, json, type ApiResponse } from './answer.ts';
import { appPool, SNAPSHOT, transaction, WRITE } from './db.ts';
import { lockData, readMonth } from './store.ts';

// 처방을 보고 넣고 고친다. 처방 담당이 보는 것이라 율, 지급 기준, 정산 금액은 읽는 문장에도 답에도 넣지 않는다

type Draft = Omit<Prescription, 'id' | 'month'>;
/** 목록의 한 줄. version 은 고칠 때 함께 보내는 판이다 */
type Entry = Draft & { id: string; version: number };
type New = Draft & { requestId: string };
/** 넣은 답. 딜러, 제약사, 거래처, 금액이 모두 같은 처방이 그 달에 또 있으면 duplicate 가 있다. 막지는 않는다 */
type Added = { prescription: Entry; duplicate?: true };
/** 새로 넣는 것이면 요청 번호를, 고치는 것이면 처방의 ID 와 본 판을 준다 */
type Target = { requestId: string } | { id: string; version: number };

const COLUMNS = 'id, dealer_id AS "dealerId", pharma_id AS "pharmaId", hospital, amount, verified, version';
const FIRST_MONTH = '2000-01';
const BULK_ITEMS = 500;
/** 여러 줄 넣기의 본문 상한. 가장 긴 줄 500개가 들어간다 */
export const BULK_BYTES = 512 * 1024;
const MAX_VERSION = 2 ** 31 - 1;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** `GET /api/prescriptions/:month` — 처방이 없는 달도 빈 목록으로 연다. 이름은 딜러와 제약사 목록에서 찾는다 */
export async function getPrescriptions(month: string, account: Account, pool = appPool()): Promise<ApiResponse> {
  if (!isMonth(month)) throw new AppError('month_invalid');
  const body = await transaction(pool, SNAPSHOT, async (client) => {
    const confirmedAt = (await client.query<{ at: Date }>('SELECT confirmed_at AS at FROM confirmed_settlements WHERE month = $1', [month])).rows[0]?.at.toISOString();
    return {
      month,
      status: confirmedAt ? 'confirmed' : 'draft',
      ...(confirmedAt && { confirmedAt }),
      prescriptions: (await client.query<Entry>(`SELECT ${COLUMNS} FROM prescriptions WHERE month = $1 ORDER BY id`, [month])).rows,
      dealers: (await client.query('SELECT id, name FROM dealers ORDER BY id')).rows,
      pharmas: (await client.query('SELECT id, name FROM pharmas ORDER BY id')).rows,
    };
  });
  return json(account, body);
}

/** `POST /api/prescriptions/:month` */
export async function postPrescription(month: string, body: unknown, account: Account, now = new Date(), pool = appPool()): Promise<ApiResponse> {
  checkEntryMonth(month, now);
  const { requestId, ...draft } = readNew(body);
  return json(account, await savePrescription(month, draft, { requestId }, pool), 201);
}

/** `POST /api/prescriptions/:month/bulk` — 맞는 줄은 저장하고 틀린 줄은 그 줄의 오류로 답한다. 보낸 차례대로 답한다 */
export async function postPrescriptions(month: string, body: unknown, account: Account, now = new Date(), pool = appPool()): Promise<ApiResponse> {
  checkEntryMonth(month, now);
  const { items } = fieldsOf(body, ['items']);
  if (!Array.isArray(items)) throw new AppError('body_invalid');
  if (!items.length || items.length > BULK_ITEMS) throw new AppError('items_invalid');
  const ids = items.flatMap((item) => (typeof item?.requestId === 'string' ? [item.requestId.toLowerCase()] : []));
  if (new Set(ids).size !== ids.length) throw new AppError('body_invalid');
  const saved = await addPrescriptions(month, items.map((item) => attempt(() => readNew(item))), pool);
  return json(account, { results: saved.map((one) => (one instanceof AppError ? errorBody(one.code) : one)) });
}

/** `PUT /api/prescriptions/:month/:id` */
export async function editPrescription(month: string, id: string, body: unknown, account: Account, pool = appPool()): Promise<ApiResponse> {
  if (!isMonth(month)) throw new AppError('month_invalid');
  const { version, ...draft } = readDraft(body, 'version');
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > MAX_VERSION) throw new AppError('body_invalid');
  return json(account, await savePrescription(month, draft, { id, version }, pool));
}

/** 처방을 넣을 수 있는 달인지. 지우는 기능이 없고 첫 화면은 가장 최근 달이라, 해를 잘못 적은 처방 하나가 모두의 첫 화면과 달 목록을 바꾸지 않게 한다 */
function checkEntryMonth(month: string, now: Date) {
  if (!isMonth(month)) throw new AppError('month_invalid');
  if (month < FIRST_MONTH) throw new AppError('month_too_early');
  if (month > monthAt(now)) throw new AppError('month_future');
}

/** 틀린 줄의 오류를 던지지 않고 값으로 돌려준다 */
function attempt<T>(run: () => T): T | AppError {
  try {
    return run();
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
}

function readNew(body: unknown): New {
  const { requestId, ...draft } = readDraft(body, 'requestId');
  if (typeof requestId !== 'string' || !UUID.test(requestId)) throw new AppError('body_invalid');
  // DB 는 소문자로 돌려준다
  return { ...draft, requestId: requestId.toLowerCase() };
}

/** 화면이 보낸 것을 믿지 않고 칸마다 본다. 명단에 있는 딜러와 제약사인지는 저장할 때 본다 */
function readDraft<K extends string>(body: unknown, key: K): Draft & Record<K, unknown> {
  const { dealerId, pharmaId, hospital, amount, verified, [key]: extra } = fieldsOf(body, ['dealerId', 'pharmaId', 'hospital', 'amount', 'verified', key]);
  if (typeof dealerId !== 'string') throw new AppError('dealer_invalid');
  if (typeof pharmaId !== 'string') throw new AppError('pharma_invalid');
  const name = typeof hospital === 'string' ? hospitalText(hospital) : null;
  if (!name) throw new AppError('hospital_invalid');
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0 || amount > MAX_AMOUNT) throw new AppError('amount_invalid');
  if (typeof verified !== 'boolean') throw new AppError('verified_invalid');
  return { dealerId, pharmaId, hospital: name, amount, verified, [key]: extra } as Draft & Record<K, unknown>; // as: 바뀌는 칸 이름을 타입이 따라오지 못한다
}

/** 처방 하나를 넣거나 고친다. 확정과 같은 줄을 먼저 잠그고 읽으므로, 확정하는 사이에 온 것은 확정이 끝난 뒤 거절된다 */
export async function savePrescription(month: string, draft: Draft, target: Target, pool = appPool()): Promise<Added> {
  if ('requestId' in target) {
    const [added] = await addPrescriptions(month, [{ ...draft, ...target }], pool);
    if (added instanceof AppError) throw added;
    return added!;
  }
  const { id, version } = target;
  return transaction(pool, WRITE, async (client) => {
    await lockData(client);
    const data = await readMonth(client, month);
    // 짝을 보기 전에 판을 먼저 견준다. 나중에 견주면 틀린 판으로 짝만 바꿔 보내, 저장하지 않고도 거래하는 짝을 알아낸다
    if (!data.confirmed[month]) {
      if (!data.prescriptions.some((p) => p.id === id)) throw new AppError('prescription_unknown');
      const { rows } = await client.query<{ version: number }>('SELECT version FROM prescriptions WHERE id = $1', [id]);
      if (rows[0]?.version !== version) throw new AppError('prescription_changed');
    }
    putPrescription(data, { ...draft, id, month });
    const { rows } = await client.query<Entry>(`UPDATE prescriptions SET dealer_id = $2, pharma_id = $3, hospital = $4, amount = $5, verified = $6 WHERE id = $1 RETURNING ${COLUMNS}`, [id, draft.dealerId, draft.pharmaId, draft.hospital, draft.amount, draft.verified]);
    return { prescription: rows[0]! };
  });
}

/** 같은 처방인지 견줄 때 보는 네 칸. 확인 여부는 보지 않는다. 거래처는 readDraft 가 저장하는 모양으로 맞춘다 */
const contentOf = ({ dealerId, pharmaId, hospital, amount }: Draft) => JSON.stringify([dealerId, pharmaId, hospital.normalize('NFC').trim(), amount]);

/**
 * 처방 여러 건을 한 번 잠그고 한 번 읽어 넣는다. 이미 틀린 줄(AppError)은 그대로 돌려준다. 넣은 요청이 또 오면 앞에 넣은 것을 돌려준다.
 * 확정한 달이어도 그 달에 이미 들어간 줄은 들어갔다고 답한다. 답이 끊긴 사이에 확정됐을 수 있다. 나머지 줄은 줄마다 거절하고, 들어간 줄이 하나도 없으면 전체를 거절한다.
 * 틀린 줄이 있어도 맞는 줄은 저장한다. 모두 되돌리면, 틀린 줄을 하나 섞어 저장 없이 거래하는 짝을 모두 알아낼 수 있다.
 */
export function addPrescriptions(month: string, items: (New | AppError)[], pool = appPool()): Promise<(Added | AppError)[]> {
  return transaction(pool, WRITE, async (client) => {
    await lockData(client);
    const { rows } = await client.query<Entry & { month: string; requestId: string }>(`SELECT month, request_id AS "requestId", ${COLUMNS} FROM prescriptions WHERE request_id = ANY ($1::uuid[])`, [items.flatMap((item) => (item instanceof AppError ? [] : [item.requestId]))]);
    const known = new Map(rows.map(({ requestId, ...saved }) => [requestId, saved]));
    const data = await readMonth(client, month);
    const again = items.every((item) => !(item instanceof AppError) && known.has(item.requestId));
    const closed = !!data.confirmed[month] && rows.some((row) => row.month === month);
    const check = again || closed ? undefined : entryCheck(data, month);
    const fresh: (New & { id: string; month: string })[] = [];
    const saved = items.map((item) =>
      attempt((): Entry => {
        if (item instanceof AppError) throw closed ? new AppError('month_confirmed') : item;
        const { requestId, ...draft } = item;
        const old = known.get(requestId);
        if (old) {
          const { month: savedMonth, ...entry } = old;
          if (savedMonth !== month || (Object.keys(draft) as (keyof Draft)[]).some((key) => entry[key] !== draft[key])) throw new AppError('prescription_duplicate');
          return entry;
        }
        if (closed) throw new AppError('month_confirmed');
        const id = randomUUID();
        check?.({ ...draft, id, month });
        fresh.push({ ...item, id, month });
        return { id, ...draft, version: 1 };
      }),
    );
    if (fresh.length)
      await client.query(
        `INSERT INTO prescriptions (id, dealer_id, pharma_id, hospital, amount, verified, month, request_id)
         SELECT id, "dealerId", "pharmaId", hospital, amount, verified, month, "requestId"
         FROM jsonb_to_recordset($1) AS r (id text, "dealerId" text, "pharmaId" text, hospital text, amount bigint, verified boolean, month text, "requestId" uuid)`,
        [JSON.stringify(fresh)],
      );
    const same = new Map<string, number>();
    for (const p of [...data.prescriptions, ...fresh]) same.set(contentOf(p), (same.get(contentOf(p)) ?? 0) + 1);
    return saved.map((one) => (one instanceof AppError ? one : { prescription: one, ...((same.get(contentOf(one)) ?? 0) > 1 && { duplicate: true as const }) }));
  });
}
