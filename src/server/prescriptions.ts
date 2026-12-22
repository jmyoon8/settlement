import { randomUUID } from 'node:crypto';
import { AppError } from '../domain/errors.ts';
import { isMonth, MAX_AMOUNT, putPrescription } from '../domain/settle.ts';
import type { Prescription } from '../domain/types.ts';
import type { Account } from '../lib/accounts.ts';
import { monthAt } from '../views/format.ts';
import { fieldsOf, json, type ApiResponse } from './answer.ts';
import { appPool, SNAPSHOT, transaction, WRITE } from './db.ts';
import { lockData, readMonth } from './store.ts';

// 처방을 보고 넣고 고친다. 처방 담당이 보는 것이라 율, 지급 기준, 정산 금액은 읽는 문장에도 답에도 넣지 않는다

type Draft = Omit<Prescription, 'id' | 'month'>;
/** 목록의 한 줄. version 은 고칠 때 함께 보내는 판이다 */
type Entry = Draft & { id: string; version: number };
/** 새로 넣는 것이면 요청 번호를, 고치는 것이면 처방의 ID 와 본 판을 준다 */
type Target = { requestId: string } | { id: string; version: number };

const COLUMNS = 'id, dealer_id AS "dealerId", pharma_id AS "pharmaId", hospital, amount, verified, version';
const FIRST_MONTH = '2000-01';
const HOSPITAL_LENGTH = 100;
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
  if (!isMonth(month)) throw new AppError('month_invalid');
  const { requestId, ...draft } = readDraft(body, 'requestId');
  if (typeof requestId !== 'string' || !UUID.test(requestId)) throw new AppError('body_invalid');
  // 지우는 기능이 없고 첫 화면은 가장 최근 달이다. 해를 잘못 적은 처방 하나가 모두의 첫 화면과 달 목록을 바꾸지 않게 한다
  if (month < FIRST_MONTH) throw new AppError('month_too_early');
  if (month > monthAt(now)) throw new AppError('month_future');
  return json(account, { prescription: await savePrescription(month, draft, { requestId }, pool) }, 201);
}

/** `PUT /api/prescriptions/:month/:id` */
export async function editPrescription(month: string, id: string, body: unknown, account: Account, pool = appPool()): Promise<ApiResponse> {
  if (!isMonth(month)) throw new AppError('month_invalid');
  const { version, ...draft } = readDraft(body, 'version');
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > MAX_VERSION) throw new AppError('body_invalid');
  return json(account, { prescription: await savePrescription(month, draft, { id, version }, pool) });
}

/** 화면이 보낸 것을 믿지 않고 칸마다 본다. 명단에 있는 딜러와 제약사인지는 저장할 때 본다 */
function readDraft<K extends string>(body: unknown, key: K): Draft & Record<K, unknown> {
  const { dealerId, pharmaId, hospital, amount, verified, [key]: extra } = fieldsOf(body, ['dealerId', 'pharmaId', 'hospital', 'amount', 'verified', key]);
  if (typeof dealerId !== 'string') throw new AppError('dealer_invalid');
  if (typeof pharmaId !== 'string') throw new AppError('pharma_invalid');
  // 한글을 풀어 쓴 글자로 보내는 기기가 있다. 모아 두지 않으면 같은 거래처가 둘로 보인다
  const name = typeof hospital === 'string' ? hospital.normalize('NFC').trim() : '';
  // 보이지 않는 글자와 DB 에 담을 수 없는 글자는 받지 않는다
  if (!name || name.length > HOSPITAL_LENGTH || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(name)) throw new AppError('hospital_invalid');
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0 || amount > MAX_AMOUNT) throw new AppError('amount_invalid');
  if (typeof verified !== 'boolean') throw new AppError('verified_invalid');
  return { dealerId, pharmaId, hospital: name, amount, verified, [key]: extra } as Draft & Record<K, unknown>; // as: 바뀌는 칸 이름을 타입이 따라오지 못한다
}

/**
 * 처방을 넣거나 고친다. 확정과 같은 줄을 먼저 잠그고 읽으므로, 확정하는 사이에 온 것은 확정이 끝난 뒤 거절된다.
 * 넣은 요청이 또 오면 앞에 넣은 것을 돌려준다.
 */
export function savePrescription(month: string, draft: Draft, target: Target, pool = appPool()): Promise<Entry> {
  return transaction(pool, WRITE, async (client) => {
    await lockData(client);
    if ('requestId' in target) {
      const { rows } = await client.query<Entry & { month: string }>(`SELECT month, ${COLUMNS} FROM prescriptions WHERE request_id = $1`, [target.requestId]);
      if (rows[0]) {
        const { month: savedMonth, ...saved } = rows[0];
        if (savedMonth !== month || (Object.keys(draft) as (keyof Draft)[]).some((key) => saved[key] !== draft[key])) throw new AppError('prescription_duplicate');
        return saved;
      }
    }
    const data = await readMonth(client, month);
    const id = 'id' in target ? target.id : randomUUID();
    // 짝을 보기 전에 판을 먼저 견준다. 나중에 견주면 틀린 판으로 짝만 바꿔 보내, 저장하지 않고도 거래하는 짝을 알아낸다
    if ('id' in target && !data.confirmed[month]) {
      if (!data.prescriptions.some((p) => p.id === id)) throw new AppError('prescription_unknown');
      const { rows } = await client.query<{ version: number }>('SELECT version FROM prescriptions WHERE id = $1', [id]);
      if (rows[0]?.version !== target.version) throw new AppError('prescription_changed');
    }
    putPrescription(data, { ...draft, id, month });
    const values = [id, draft.dealerId, draft.pharmaId, draft.hospital, draft.amount, draft.verified];
    const { rows } =
      'id' in target
        ? await client.query<Entry>(`UPDATE prescriptions SET dealer_id = $2, pharma_id = $3, hospital = $4, amount = $5, verified = $6 WHERE id = $1 RETURNING ${COLUMNS}`, values)
        : await client.query<Entry>(`INSERT INTO prescriptions (id, dealer_id, pharma_id, hospital, amount, verified, month, request_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${COLUMNS}`, [...values, month, target.requestId]);
    return rows[0]!;
  });
}
