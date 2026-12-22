// 처방이 많을 때 실제로 실행되는 SQL 을 잰다. 시험용 데이터베이스에 새 schema 를 만들고 끝나면 지운다.
// node --env-file-if-exists=.env.local tests/bench/sql.ts [달 수] [한 달의 처방 수] [mixed: 달을 섞어 넣기]
import { openDb } from '../db.ts';
import { readSeed } from '../../src/server/setup.ts';

const [months, perMonth] = [Number(process.argv[2] ?? 36), Number(process.argv[3] ?? 5_000)];
// 처방은 보통 달마다 차례로 쌓인다. mixed 는 같은 달의 줄이 표 곳곳에 흩어진 가장 나쁜 경우다
const mixed = process.argv[4] === 'mixed';
const MONTH = '2024-07';
const QUERY = `SELECT id, month, dealer_id AS "dealerId", hospital, pharma_id AS "pharmaId", amount, verified FROM prescriptions WHERE month = $1 ORDER BY id`;
const { pool, drop } = await openDb({ ...readSeed(), prescriptions: [], confirmed: {} });

type Node = { 'Node Type': string; Plans?: Node[]; 'Index Name'?: string; 'Sort Method'?: string };
const nodes = (n: Node): string[] => [[n['Node Type'], n['Index Name'], n['Sort Method']].filter(Boolean).join(' '), ...(n.Plans ?? []).flatMap(nodes)];

async function measure(label: string) {
  await pool.query('VACUUM ANALYZE prescriptions');
  const times: number[] = [];
  let plan = '';
  let buffers = 0;
  for (let i = 0; i < 31; i++) {
    const { rows } = await pool.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${QUERY}`, [MONTH]);
    const top = rows[0]['QUERY PLAN'][0];
    times.push(top['Execution Time']);
    buffers = top.Plan['Shared Hit Blocks'] + top.Plan['Shared Read Blocks'];
    plan = nodes(top.Plan).join(' ← ');
  }
  times.sort((a, b) => a - b);
  console.log(`${label}\n  중앙값 ${times[15]!.toFixed(2)}ms, 95% ${times[29]!.toFixed(2)}ms, 읽은 블록 ${buffers}\n  ${plan}`);
}

try {
  await pool.query(
    `INSERT INTO prescriptions (id, month, dealer_id, pharma_id, hospital, amount, verified)
     SELECT 'rx-' || md5(m || '-' || n), to_char(date '2024-01-01' + make_interval(months => m), 'YYYY-MM'),
       d.ids[1 + n % cardinality(d.ids)], p.ids[1 + (n / 7) % cardinality(p.ids)], '병원 ' || n % 400, 100000 + n * 10, n % 20 <> 0
     FROM generate_series(1, $2::int) n, generate_series(0, $1::int - 1) m,
       (SELECT array_agg(id ORDER BY id) ids FROM dealers) d, (SELECT array_agg(id ORDER BY id) ids FROM pharmas) p
     ORDER BY ${mixed ? '' : 'm, '}md5(n || '/' || m)`,
    [months, perMonth],
  );
  console.log(`처방 ${(months * perMonth).toLocaleString()}줄, 한 달 ${perMonth.toLocaleString()}줄, ${mixed ? '달을 섞어 넣음' : '달마다 차례로 넣음'}`);
  await measure('지금 색인');
  const { rows } = await pool.query<{ indexdef: string }>("SELECT indexdef FROM pg_indexes WHERE schemaname = current_schema() AND tablename = 'prescriptions'");
  console.log('  ' + rows.map((r) => r.indexdef.replace(/.* USING /, '')).join(', '));
  await pool.query('DROP INDEX prescriptions_month');
  await measure('달 색인 없음');
  await pool.query('CREATE INDEX prescriptions_month_id ON prescriptions (month, id)');
  await measure('(month, id) 색인');
} finally {
  await drop();
}
