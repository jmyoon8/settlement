import type { Pool, PoolClient } from 'pg';
import { AppError } from '../domain/errors.ts';
import { checkSnapshot, confirmMonth, deepFreeze, settleMonth } from '../domain/settle.ts';
import type { Dataset, Settlement, SettlementRow } from '../domain/types.ts';
import { appPool, SNAPSHOT, transaction, WRITE } from './db.ts';

// 표의 모양과 DB 가 스스로 막는 것은 db/migrations 에 있다

type Kept = { version: string; months: Map<string, Dataset> };
const loaded = new WeakMap<Pool, Kept>();

/**
 * 정산 한 달에 드는 자료. 한 시점의 것만 읽고, 자료의 판(data_version)이 그대로면 앞에 읽은 것을 쓴다.
 * 여러 요청이 함께 쓰므로 얼려 둔다. 확정하거나 자료를 바꾸면 판이 달라져 다음 요청부터 보인다.
 */
export function loadMonth(month: string, pool = appPool()): Promise<Dataset> {
  return transaction(pool, SNAPSHOT, async (client) => {
    const version = await versionOf(client, 'SELECT version FROM data_version');
    let kept = loaded.get(pool);
    if (kept?.version !== version) loaded.set(pool, (kept = { version, months: new Map() }));
    const known = kept.months.get(month);
    if (known) return known;
    const data = deepFreeze(await readMonth(client, month));
    // 빈 달은 기억하지 않는다. 없는 달을 계속 물어도 메모리가 늘지 않는다
    if (data.prescriptions.length || data.confirmed[month]) kept.months.set(month, data);
    return data;
  });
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

export const dealerName = (id: string, pool = appPool()): Promise<string | undefined> =>
  transaction(pool, SNAPSHOT, async (client) => (await client.query<{ name: string }>('SELECT name FROM dealers WHERE id = $1', [id])).rows[0]?.name);

/**
 * 그 달을 확정해 사본을 남긴다. 되돌리는 기능은 없다.
 * 자료의 판을 잠그고 읽는다. 처방을 바꾸거나 확정하는 다른 사람도 같은 줄을 잠그므로, 확정한 금액과 원천이 어긋나지 않는다.
 */
export function confirm(month: string, at: Date, pool = appPool()): Promise<void> {
  return transaction(pool, WRITE, async (client) => {
    await versionOf(client, 'SELECT version FROM data_version FOR UPDATE');
    const { confirmed } = confirmMonth(await readMonth(client, month), month, at);
    await insertSnapshot(client, confirmed[month]!);
  });
}

async function versionOf(client: PoolClient, sql: string) {
  const version = (await client.query<{ version: string }>(sql)).rows[0]?.version;
  if (!version) throw new AppError('data_invalid', 'data_version');
  return version;
}

async function readMonth(client: PoolClient, month: string): Promise<Dataset> {
  const pharmas = await client.query<Dataset['pharmas'][number]>('SELECT id, name, received_rate_bp AS "receivedRateBp", monthly_threshold AS "monthlyThreshold" FROM pharmas ORDER BY id');
  const dealers = await client.query<Dataset['dealers'][number]>(
    `SELECT d.id, d.name, d.kind, coalesce(jsonb_object_agg(r.pharma_id, r.rate_bp) FILTER (WHERE r.pharma_id IS NOT NULL), '{}') AS rates
     FROM dealers d LEFT JOIN dealer_rates r ON r.dealer_id = d.id GROUP BY d.id ORDER BY d.id`,
  );
  const snapshot = await readSnapshot(client, month);
  // 확정한 달은 사본만 쓴다
  const prescriptions = snapshot
    ? []
    : (await client.query<Dataset['prescriptions'][number]>('SELECT id, month, dealer_id AS "dealerId", hospital, pharma_id AS "pharmaId", amount, verified FROM prescriptions WHERE month = $1 ORDER BY id', [month])).rows;
  return { pharmas: pharmas.rows, dealers: dealers.rows, prescriptions, confirmed: snapshot ? { [month]: snapshot } : {} };
}

async function readSnapshot(client: PoolClient, month: string): Promise<Settlement | undefined> {
  const head = (await client.query<{ confirmedAt: Date }>('SELECT confirmed_at AS "confirmedAt" FROM confirmed_settlements WHERE month = $1', [month])).rows[0];
  if (!head) return undefined;
  const { rows } = await client.query<SettlementRow>(
    `SELECT dealer_id AS "dealerId", dealer_name AS "dealerName", pharma_name AS "pharmaName", hospitals, prescription_amount AS "prescriptionAmount", threshold_met AS "thresholdMet",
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
    `INSERT INTO confirmed_rows (month, position, dealer_id, dealer_name, pharma_name, hospitals, prescription_amount, threshold_met, received_rate_bp, received, dealer_rate_bp, payout, company_margin)
     SELECT $1, position, "dealerId", "dealerName", "pharmaName", hospitals, "prescriptionAmount", "thresholdMet", "receivedRateBp", received, "dealerRateBp", payout, "companyMargin"
     FROM jsonb_to_recordset($2) AS r (position integer, "dealerId" text, "dealerName" text, "pharmaName" text, hospitals text[], "prescriptionAmount" bigint, "thresholdMet" boolean,
       "receivedRateBp" integer, received bigint, "dealerRateBp" integer, payout bigint, "companyMargin" bigint)`,
    [month, JSON.stringify(rows.map((row, position) => ({ ...row, position })))],
  );
  await client.query('INSERT INTO confirmed_settlements (month, confirmed_at) VALUES ($1, $2)', [month, confirmedAt]);
}
