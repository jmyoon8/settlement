import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../domain/errors.ts';
import { checkSnapshot, confirmMonth, deepFreeze, isAmount, isMonth, settleMonth } from '../domain/settle.ts';
import type { Dataset, Settlement, SettlementRow } from '../domain/types.ts';
import { monthAt } from '../views/format.ts';
import { appPool, SNAPSHOT, transaction, WRITE } from './db.ts';

// 표의 모양과 DB 가 스스로 막는 것은 db/migrations 에 있다

type Kept = { version: string; months: Map<string, Dataset> };
const loaded = new WeakMap<Pool, Kept>();

/**
 * 정산 한 달에 드는 자료. 한 시점의 것만 읽고, 자료의 판(data_version)이 그대로면 앞에 읽은 것을 쓴다.
 * 여러 요청이 함께 쓰므로 얼려 둔다. 확정하거나 자료를 바꾸면 판이 달라져 다음 요청부터 보인다.
 */
export const loadMonth = (month: string, pool = appPool()): Promise<Dataset> => transaction(pool, SNAPSHOT, async (client) => (await reader(client, pool))(month));

/** 보는 달의 자료(data)와, 그 달까지 자료가 있는 최근 달들(이른 달이 먼저) */
export type Recent = { data: Dataset; recent: { month: string; data: Dataset }[] };

/** 추이에 드는 자료. 달마다 따로 읽으면 그 사이의 확정이나 수정이 섞이므로 모두 한 시점에서 읽는다 */
export const loadRecent = (month: string, count = 6, pool = appPool()): Promise<Recent> =>
  transaction(pool, SNAPSHOT, async (client) => {
    const read = await reader(client, pool);
    const { rows } = await client.query<{ month: string }>('SELECT month FROM (SELECT month FROM prescriptions UNION SELECT month FROM confirmed_settlements) m WHERE month <= $1 ORDER BY month DESC LIMIT $2', [month, count]);
    const recent: Recent['recent'] = [];
    for (const row of rows.reverse()) recent.push({ month: row.month, data: await read(row.month) });
    const last = recent.at(-1);
    return { data: last?.month === month ? last.data : await read(month), recent };
  });

/** 이 시점의 달을 읽는 함수. 자료의 판은 한 번만 본다 */
async function reader(client: PoolClient, pool: Pool) {
  const version = await versionOf(client, 'SELECT version FROM data_version');
  const known = loaded.get(pool);
  const kept = known?.version === version ? known : { version, months: new Map<string, Dataset>() };
  loaded.set(pool, kept);
  return async (month: string): Promise<Dataset> => {
    const before = kept.months.get(month);
    if (before) return before;
    const data = deepFreeze(await readMonth(client, month));
    // 빈 달은 기억하지 않는다. 없는 달을 계속 물어도 메모리가 늘지 않는다
    if (data.prescriptions.length || data.confirmed[month]) kept.months.set(month, data);
    return data;
  };
}

const settled = new WeakMap<Dataset, Map<string, Settlement>>();

/** 같은 자료의 같은 달은 한 번만 계산한다. 얼어 있는 자료만 기억한다 — 바뀔 수 있는 자료를 기억하면 옛 금액이 나간다 */
export function settleOnce(data: Dataset, month: string): Settlement {
  if (!Object.isFrozen(data)) return settleMonth(data, month);
  const months = settled.get(data) ?? new Map<string, Settlement>();
  const kept = months.get(month);
  if (kept) return kept;
  const result = deepFreeze(settleMonth(data, month));
  if (result.rows.length) settled.set(data, months.set(month, result));
  return result;
}

const versions = new WeakMap<Dataset, string>();

/**
 * 그 달의 확정에 드는 자료의 판. 대표가 화면에서 본 것과 확정할 때의 것이 같은지 견준다. 율과 확인하지 않은 처방까지 들어 있어 대표에게만 준다. 최소 정산 금액도 이 달까지 시작한 것만 들어 있다.
 * data_version 을 쓰지 않는 것은, 다른 달에 처방을 넣기만 해도 바뀌어 확정이 헛되이 거절되기 때문이다.
 */
export function monthVersion(data: Dataset): string {
  const version = versions.get(data) ?? createHash('sha256').update(JSON.stringify([data.pharmas, data.dealers, data.prescriptions, data.minimums])).digest('base64url');
  if (Object.isFrozen(data)) versions.set(data, version);
  return version;
}

/** 고를 수 있는 달. 처방이나 확정 기록이 있는 달이고, 최근 달이 먼저다 */
export const listMonths = (pool = appPool()): Promise<Pick<Settlement, 'month' | 'status'>[]> =>
  transaction(pool, SNAPSHOT, async (client) => {
    const { rows } = await client.query<Pick<Settlement, 'month' | 'status'>>(
      `SELECT month, CASE WHEN month IN (SELECT month FROM confirmed_settlements) THEN 'confirmed' ELSE 'draft' END AS status
       FROM (SELECT month FROM prescriptions UNION SELECT month FROM confirmed_settlements) m ORDER BY month DESC`,
    );
    return rows;
  });

export const thisMonth = () => monthAt(new Date());
/** 첫 화면에서 열 달. 자료가 하나도 없으면 이번 달이다 */
export const latestMonth = async (pool = appPool()): Promise<string> => (await listMonths(pool))[0]?.month ?? thisMonth();

export const dealerName = (id: string, pool = appPool()): Promise<string | undefined> =>
  transaction(pool, SNAPSHOT, async (client) => (await client.query<{ name: string }>('SELECT name FROM dealers WHERE id = $1', [id])).rows[0]?.name);

/**
 * 그 달을 확정해 사본을 남긴다. 되돌리는 기능은 없다.
 * 자료의 판을 잠그고 읽는다. 처방을 바꾸거나 확정하는 다른 사람도 같은 줄을 잠그므로, 확정한 금액과 원천이 어긋나지 않는다.
 * seen 은 화면에서 본 판(monthVersion)이다. 그 뒤에 자료가 바뀌었으면 확정하지 않는다. 명령으로 확정할 때는 없다.
 */
export async function confirm(month: string, at: Date, pool = appPool(), seen?: string): Promise<void> {
  // DB 에 담을 수 없는 글자가 질의까지 가지 않게 먼저 본다
  if (!isMonth(month)) throw new AppError('month_invalid');
  await transaction(pool, WRITE, async (client) => {
    await lockData(client);
    const data = await readMonth(client, month);
    const { confirmed } = confirmMonth(data, month, at);
    if (seen !== undefined && seen !== monthVersion(data)) throw new AppError('settlement_changed');
    await insertSnapshot(client, confirmed[month]!);
  });
}

/** 제약사의 최소 정산 금액을 그 달부터 바꾸고 제약사 이름을 돌려준다. 같은 달에 정한 것이 있으면 고친다. 확정한 달부터 바꿀 수는 없다 */
export function setMinimum(pharmaId: string, from: string, amount: number, pool = appPool()): Promise<string> {
  return transaction(pool, WRITE, async (client) => {
    await lockData(client);
    const pharma = (await client.query<{ name: string }>('SELECT name FROM pharmas WHERE id = $1', [pharmaId])).rows[0];
    if (!pharma) throw new AppError('pharma_invalid');
    if (!isMonth(from)) throw new AppError('month_invalid');
    if (!isAmount(amount)) throw new AppError('minimum_invalid');
    if ((await client.query('SELECT FROM confirmed_settlements WHERE month = $1', [from])).rowCount) throw new AppError('month_confirmed');
    await client.query('INSERT INTO pharma_minimums (pharma_id, from_month, amount) VALUES ($1, $2, $3) ON CONFLICT (pharma_id, from_month) DO UPDATE SET amount = excluded.amount', [pharmaId, from, amount]);
    return pharma.name;
  });
}

/** 쓰기 전에 잠근다. 다른 쓰기나 확정이 끝날 때까지 여기서 기다린다 */
export const lockData = (client: PoolClient) => versionOf(client, 'SELECT version FROM data_version FOR UPDATE');

async function versionOf(client: PoolClient, sql: string) {
  const version = (await client.query<{ version: string }>(sql)).rows[0]?.version;
  if (!version) throw new AppError('data_invalid', 'data_version');
  return version;
}

export async function readMonth(client: PoolClient, month: string): Promise<Dataset> {
  const pharmas = await client.query<Dataset['pharmas'][number]>('SELECT id, name, received_rate_bp AS "receivedRateBp", monthly_threshold AS "monthlyThreshold" FROM pharmas ORDER BY id');
  const dealers = await client.query<Dataset['dealers'][number]>(
    `SELECT d.id, d.name, d.kind, coalesce(jsonb_object_agg(r.pharma_id, r.rate_bp) FILTER (WHERE r.pharma_id IS NOT NULL), '{}') AS rates
     FROM dealers d LEFT JOIN dealer_rates r ON r.dealer_id = d.id GROUP BY d.id ORDER BY d.id`,
  );
  const minimums = await client.query<NonNullable<Dataset['minimums']>[number]>('SELECT pharma_id AS "pharmaId", from_month AS "from", amount FROM pharma_minimums WHERE from_month <= $1 ORDER BY pharma_id, from_month', [month]);
  const snapshot = await readSnapshot(client, month);
  // 확정한 달은 사본만 쓴다
  const prescriptions = snapshot
    ? []
    : (await client.query<Dataset['prescriptions'][number]>('SELECT id, month, dealer_id AS "dealerId", hospital, pharma_id AS "pharmaId", amount, verified FROM prescriptions WHERE month = $1 ORDER BY id', [month])).rows;
  return { pharmas: pharmas.rows, dealers: dealers.rows, minimums: minimums.rows, prescriptions, confirmed: snapshot ? { [month]: snapshot } : {} };
}

async function readSnapshot(client: PoolClient, month: string): Promise<Settlement | undefined> {
  const head = (await client.query<{ confirmedAt: Date }>('SELECT confirmed_at AS "confirmedAt" FROM confirmed_settlements WHERE month = $1', [month])).rows[0];
  if (!head) return undefined;
  const { rows } = await client.query<SettlementRow>(
    `SELECT dealer_id AS "dealerId", dealer_name AS "dealerName", pharma_name AS "pharmaName", hospitals, prescription_amount AS "prescriptionAmount",
       excluded_amount AS "excludedAmount", minimum_amount AS "minimumAmount", excluded_hospitals AS "excludedHospitals", threshold_met AS "thresholdMet",
       received_rate_bp AS "receivedRateBp", received, dealer_rate_bp AS "dealerRateBp", payout, company_margin AS "companyMargin"
     FROM confirmed_rows WHERE month = $1 ORDER BY position`,
    [month],
  );
  // 예전 사본에 없는 칸은 비어 있다. 계산과 화면이 아는 「칸이 없음」으로 바꾼다
  const known = rows.map((row) => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null)) as unknown as SettlementRow);
  const snapshot: Settlement = { month, status: 'confirmed', confirmedAt: head.confirmedAt.toISOString(), rows: known };
  checkSnapshot(month, snapshot);
  return snapshot;
}

/** 줄을 먼저 넣는다. 머리를 넣으면 그 달이 잠겨 줄을 더할 수 없다 */
export async function insertSnapshot(client: PoolClient, { month, confirmedAt, rows }: Settlement) {
  await client.query(
    `INSERT INTO confirmed_rows (month, position, dealer_id, dealer_name, pharma_name, hospitals, prescription_amount, threshold_met, received_rate_bp, received, dealer_rate_bp, payout, company_margin, excluded_amount, minimum_amount, excluded_hospitals)
     SELECT $1, position, "dealerId", "dealerName", "pharmaName", hospitals, "prescriptionAmount", "thresholdMet", "receivedRateBp", received, "dealerRateBp", payout, "companyMargin", "excludedAmount", "minimumAmount", "excludedHospitals"
     FROM jsonb_to_recordset($2) AS r (position integer, "dealerId" text, "dealerName" text, "pharmaName" text, hospitals text[], "prescriptionAmount" bigint, "thresholdMet" boolean,
       "receivedRateBp" integer, received bigint, "dealerRateBp" integer, payout bigint, "companyMargin" bigint, "excludedAmount" bigint, "minimumAmount" bigint, "excludedHospitals" text[])`,
    [month, JSON.stringify(rows.map((row, position) => ({ ...row, position })))],
  );
  await client.query('INSERT INTO confirmed_settlements (month, confirmed_at) VALUES ($1, $2)', [month, confirmedAt]);
}
