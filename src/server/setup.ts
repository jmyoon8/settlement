import { readdirSync, readFileSync } from 'node:fs';
import type { Pool } from 'pg';
import { AppError } from '../domain/errors.ts';
import { checkSnapshot } from '../domain/settle.ts';
import type { Dataset } from '../domain/types.ts';
import { transaction, WRITE } from './db.ts';
import { insertSnapshot } from './store.ts';

// 데이터베이스를 준비하는 명령과 시험만 쓴다. 요청에 답할 때는 파일을 읽지 않는다
const root = new URL('../../', import.meta.url);
const MIGRATIONS = new URL('db/migrations/', root);

/** 아직 돌지 않은 db/migrations 의 SQL 을 번호 차례로 돌린다. 이미 돈 파일은 고치지 말고 새 번호로 더한다 */
export function migrate(pool: Pool): Promise<string[]> {
  return transaction(pool, WRITE, async (client) => {
    // 여럿이 함께 돌려도 차례로 하게 잠근다. 끝나면 저절로 풀린다
    await client.query("SELECT pg_advisory_xact_lock(hashtext('settlement migrations'))");
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await client.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    const names = readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql') && !done.has(name)).sort();
    for (const name of names) {
      await client.query(readFileSync(new URL(name, MIGRATIONS), 'utf8'));
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    }
    return names;
  });
}

/** 자료가 하나도 없을 때만 넣는다. 넣었으면 true */
export function seedIfEmpty(pool: Pool, read: () => Dataset): Promise<boolean> {
  return transaction(pool, WRITE, async (client) => {
    await client.query('SELECT version FROM data_version FOR UPDATE');
    const { rows } = await client.query<{ used: boolean }>('SELECT EXISTS (SELECT FROM pharmas) OR EXISTS (SELECT FROM dealers) OR EXISTS (SELECT FROM prescriptions) OR EXISTS (SELECT FROM confirmed_settlements) AS used');
    if (rows[0]?.used) return false;
    const data = read();
    await client.query('INSERT INTO pharmas SELECT id, name, "receivedRateBp", "monthlyThreshold" FROM jsonb_to_recordset($1) AS r (id text, name text, "receivedRateBp" integer, "monthlyThreshold" bigint)', [JSON.stringify(data.pharmas)]);
    await client.query('INSERT INTO dealers SELECT id, name, kind FROM jsonb_to_recordset($1) AS r (id text, name text, kind text)', [JSON.stringify(data.dealers)]);
    await client.query('INSERT INTO dealer_rates SELECT id, key, value::integer FROM jsonb_to_recordset($1) AS r (id text, rates jsonb), jsonb_each_text(rates)', [JSON.stringify(data.dealers)]);
    // 확정한 달을 잠그기 전에 그 달의 처방을 넣는다
    await client.query(
      `INSERT INTO prescriptions (id, month, dealer_id, pharma_id, hospital, amount, verified)
       SELECT id, month, "dealerId", "pharmaId", hospital, amount, verified
       FROM jsonb_to_recordset($1) AS r (id text, month text, "dealerId" text, "pharmaId" text, hospital text, amount bigint, verified boolean)`,
      [JSON.stringify(data.prescriptions)],
    );
    for (const snapshot of Object.values(data.confirmed)) await insertSnapshot(client, snapshot);
    return true;
  });
}

/** 예시 자료 파일을 읽는다. 처음 넣을 때의 원본이고, 넣은 뒤에는 데이터베이스의 것이 진짜다 */
export function readSeed(seedPath: string | URL = new URL('data/seed.json', root), confirmedPath: string | URL = new URL('data/confirmed.json', root)): Dataset {
  const seed = readJson(seedPath) as Partial<Dataset> | null;
  if (!Array.isArray(seed?.pharmas) || !Array.isArray(seed.dealers) || !Array.isArray(seed.prescriptions)) throw new AppError('data_invalid', String(seedPath));
  // 확정 사본이 없거나 상했으면 멈춘다 — 빈 것으로 보면 확정한 달이 조용히 다시 계산된다
  const confirmed = readJson(confirmedPath) as Dataset['confirmed'] | null;
  if (!confirmed || typeof confirmed !== 'object' || Array.isArray(confirmed) || !Object.values(confirmed).every((s) => Array.isArray(s?.rows))) throw new AppError('data_invalid', String(confirmedPath));
  for (const [month, snapshot] of Object.entries(confirmed)) checkSnapshot(month, snapshot);
  return { pharmas: seed.pharmas, dealers: seed.dealers, prescriptions: seed.prescriptions, confirmed };
}

function readJson(path: string | URL): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new AppError('data_invalid', `${path}: ${String(error)}`);
  }
}
