import { AppError } from './errors.ts';
import type { Dataset, Prescription, Settlement, SettlementRow } from './types.ts';

/** 처방 한 건·한 줄 합계의 상한(1,000억 원). 금액 × bp(최대 10,000)가 2^53 안에 머물게 한다. 율을 곱하지 않는 회사 전체 합계에는 걸지 않는다 */
export const MAX_AMOUNT = 100_000_000_000;
const MAX_RATE_BP = 10_000;

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const isMonth = (value: string) => MONTH.test(value);

/** 우리가 다루는 금액: 0원부터 상한까지의 원 단위 정수 */
export const isAmount = (value: number) => Number.isSafeInteger(value) && value >= 0 && value <= MAX_AMOUNT;

/** 금액 × 수수료율 — 원 미만은 내린다(회사·딜러 모두 같은 규칙). 정수만 곱해 소수 오차가 없다 */
export function applyRate(amount: number, rateBp: number): number {
  if (!isAmount(amount)) throw new AppError('amount_out_of_range');
  if (!Number.isInteger(rateBp) || rateBp < 0 || rateBp > MAX_RATE_BP) throw new AppError('data_invalid', 'rate out of range');
  return Math.floor((amount * rateBp) / MAX_RATE_BP);
}

/**
 * 한 달 정산. 확정한 달이면 확정 사본을 그대로 돌려준다(원천 자료가 바뀌어도 숫자가 바뀌지 않는다).
 * 확인된 처방만 센다. 제약사 지급 기준은 회사 전체의 그 제약사 처방 합계가 기준 금액을 「넘을」 때(초과) 채운 것으로 본다 —
 * 못 채운 제약사는 회사가 받는 돈이 0원이라 딜러에게 줄 돈과 회사 몫도 0원이다.
 * 최소 정산 금액이 있는 제약사는, 한 거래처의 처방을 모든 딜러만큼 더해 그보다 적으면 뺀다. 뺀 것은 지급 기준의 합계에도 넣지 않는다.
 */
export function settleMonth(data: Dataset, month: string): Settlement {
  if (!isMonth(month)) throw new AppError('month_invalid');
  const snapshot = data.confirmed[month];
  if (snapshot) return snapshot;

  const pharmas = byId(data.pharmas, 'pharma');
  // 확정 사본과 제약사별 합계는 제약사를 이름으로만 나눈다. 이름이 같으면 두 제약사가 하나로 읽힌다
  const names = new Set<string>();
  for (const { id, name } of data.pharmas) {
    if (names.has(name)) throw new AppError('data_invalid', `duplicate pharma name ${id}`);
    names.add(name);
  }
  const dealers = byId(data.dealers, 'dealer');
  const pharmaTotal = new Map<string, number>();
  const groups = new Map<string, { dealerId: string; pharmaId: string; amount: number; hospitals: Set<string>; excluded: number; excludedHospitals: Set<string> }>();
  const minimums = minimumsAt(data, month);
  const hospitalTotal = new Map<string, number>();
  const hospitalOf = (p: Prescription) => JSON.stringify([p.pharmaId, p.hospital.normalize('NFC').trim()]);
  const counted: Prescription[] = [];
  const seen = new Set<string>();
  for (const p of data.prescriptions) {
    // 같은 처방이 두 번 들면 두 번 지급하고, 달 형식이 틀리면 어느 달에도 들지 않는다. 둘 다 조용히 넘기지 않는다
    if (seen.has(p.id)) throw new AppError('data_invalid', `duplicate prescription ${p.id}`);
    seen.add(p.id);
    if (!isMonth(p.month)) throw new AppError('data_invalid', `month ${p.id}`);
    if (p.month !== month || !isVerified(p)) continue;
    checkPrescription(p);
    counted.push(p);
    if (minimums.has(p.pharmaId)) hospitalTotal.set(hospitalOf(p), addAmount(hospitalTotal.get(hospitalOf(p)) ?? 0, p.amount, Number.MAX_SAFE_INTEGER));
  }
  for (const p of counted) {
    const minimum = minimums.get(p.pharmaId);
    const excluded = minimum !== undefined && hospitalTotal.get(hospitalOf(p))! < minimum;
    const key = `${p.dealerId}\u0000${p.pharmaId}`;
    const group = groups.get(key) ?? { dealerId: p.dealerId, pharmaId: p.pharmaId, amount: 0, hospitals: new Set<string>(), excluded: 0, excludedHospitals: new Set<string>() };
    if (excluded) {
      group.excluded = addAmount(group.excluded, p.amount, MAX_AMOUNT);
      group.excludedHospitals.add(p.hospital);
    } else {
      group.amount = addAmount(group.amount, p.amount, MAX_AMOUNT);
      pharmaTotal.set(p.pharmaId, addAmount(pharmaTotal.get(p.pharmaId) ?? 0, p.amount, Number.MAX_SAFE_INTEGER));
    }
    group.hospitals.add(p.hospital);
    groups.set(key, group);
  }

  const rows: SettlementRow[] = [];
  for (const group of groups.values()) {
    const pharma = pharmas.get(group.pharmaId);
    const dealer = dealers.get(group.dealerId);
    if (!pharma || !dealer) throw new AppError('data_invalid', `unknown ${pharma ? 'dealer' : 'pharma'} ${pharma ? group.dealerId : group.pharmaId}`);
    const dealerRateBp = dealer.rates[pharma.id];
    if (dealerRateBp === undefined) throw new AppError('dealer_rate_missing', `${dealer.id}/${pharma.id}`);
    // 딜러에게 받는 것보다 많이 주는 계약은 회사 몫이 음수가 된다 — 계산하지 않고 멈춰 사람이 계약을 고치게 한다
    if (dealerRateBp > pharma.receivedRateBp) throw new AppError('rate_inverted', `${dealer.id}/${pharma.id}`);
    if (!Number.isSafeInteger(pharma.monthlyThreshold) || pharma.monthlyThreshold < 0) throw new AppError('data_invalid', `threshold ${pharma.id}`);
    const thresholdMet = (pharmaTotal.get(pharma.id) ?? 0) > pharma.monthlyThreshold;
    // 0원이 될 줄도 먼저 계산한다. 율은 화면에 나가므로 기준을 못 채웠어도 범위를 본다
    const full = { received: applyRate(group.amount, pharma.receivedRateBp), payout: applyRate(group.amount, dealerRateBp) };
    const { received, payout } = thresholdMet ? full : { received: 0, payout: 0 };
    rows.push({
      dealerId: dealer.id,
      dealerName: dealer.name,
      pharmaName: pharma.name,
      hospitals: [...group.hospitals].sort(),
      prescriptionAmount: group.amount,
      ...(minimums.size > 0 && { excludedAmount: group.excluded }),
      ...(group.excludedHospitals.size > 0 && { minimumAmount: minimums.get(pharma.id)!, excludedHospitals: [...group.excludedHospitals].sort() }),
      thresholdMet,
      receivedRateBp: pharma.receivedRateBp,
      received,
      dealerRateBp,
      payout,
      companyMargin: received - payout,
    });
  }
  // 이름이 같은 딜러의 줄이 섞이지 않게 ID 로도 나눈다
  rows.sort((a, b) => a.dealerName.localeCompare(b.dealerName, 'ko') || a.dealerId.localeCompare(b.dealerId) || a.pharmaName.localeCompare(b.pharmaName, 'ko'));
  return { month, status: 'draft', rows };
}

/** 그 달에 쓰는 제약사별 최소 정산 금액. 그 달까지 시작한 것 가운데 가장 늦은 것이고, 0원이면 없는 것이다 */
function minimumsAt({ minimums = [] }: Dataset, month: string): Map<string, number> {
  const latest = new Map<string, (typeof minimums)[number]>();
  for (const m of minimums) {
    if (!isMonth(m.from) || !isAmount(m.amount)) throw new AppError('data_invalid', `minimum ${m.pharmaId}`);
    const known = latest.get(m.pharmaId);
    if (known?.from === m.from) throw new AppError('data_invalid', `duplicate minimum ${m.pharmaId}`);
    if (m.from <= month && (!known || known.from < m.from)) latest.set(m.pharmaId, m);
  }
  return new Map([...latest.values()].filter((m) => m.amount > 0).map((m) => [m.pharmaId, m.amount]));
}

/** 그 달을 확정한다 — 지금 계산을 사본으로 얼려 둔다. 이미 확정한 달은 다시 확정하지 않고, 줄이 없는 달은 푸는 기능이 없어 거절한다 */
export function confirmMonth(data: Dataset, month: string, at: Date): Dataset {
  if (data.confirmed[month]) throw new AppError('month_confirmed');
  const draft = settleMonth(data, month);
  if (!draft.rows.length) throw new AppError('month_empty');
  const snapshot: Settlement = deepFreeze({ ...draft, status: 'confirmed', confirmedAt: at.toISOString() });
  // 다시 읽지 못할 사본을 저장하면 모든 달이 멈춘다
  checkSnapshot(month, snapshot);
  return { ...data, confirmed: { ...data.confirmed, [month]: snapshot } };
}

/** 처방을 넣는다. 같은 ID 가 있으면 바꾼다. 확정한 달에는 넣을 수 없다 */
export function putPrescription(data: Dataset, p: Prescription): Dataset {
  entryCheck(data, p.month)(p);
  return { ...data, prescriptions: [...data.prescriptions.filter((x) => x.id !== p.id), p] };
}

/**
 * 한 달에 넣을 처방을 하나씩 보는 함수를 만든다. 통과한 처방은 넣은 것으로 치고 다음 처방의 한도에 더한다.
 * 넣으면 그 달의 정산이 통째로 멈출 처방은 받지 않는다. 확인하지 않은 처방도 나중에 확인하면 멈추므로 짝은 똑같이 본다.
 */
export function entryCheck(data: Dataset, month: string): (p: Prescription) => void {
  if (!isMonth(month)) throw new AppError('month_invalid');
  if (data.confirmed[month]) throw new AppError('month_confirmed');
  const dealers = byId(data.dealers, 'dealer');
  const pharmas = byId(data.pharmas, 'pharma');
  const kept = new Map(data.prescriptions.map((p) => [p.id, p]));
  const lines = new Map<string, number>();
  const lineOf = (p: Prescription) => JSON.stringify([p.dealerId, p.pharmaId]);
  // 정산에 드는 것만 센다
  const counted = (p: Prescription) => (p.verified && p.month === month ? p.amount : 0);
  for (const p of data.prescriptions) lines.set(lineOf(p), (lines.get(lineOf(p)) ?? 0) + counted(p));
  return (p) => {
    checkPrescription(p);
    const dealer = dealers.get(p.dealerId);
    if (!dealer) throw new AppError('dealer_invalid');
    const pharma = pharmas.get(p.pharmaId);
    if (!pharma) throw new AppError('pharma_invalid');
    const rateBp = dealer.rates[pharma.id];
    if (rateBp === undefined || rateBp > pharma.receivedRateBp) throw new AppError('pair_invalid', `${dealer.id}/${pharma.id}`);
    const line = lineOf(p);
    const old = kept.get(p.id);
    const sum = (lines.get(line) ?? 0) - (old && lineOf(old) === line ? counted(old) : 0) + counted(p);
    if (counted(p) && sum > MAX_AMOUNT) throw new AppError('line_out_of_range', `${dealer.id}/${pharma.id}`);
    if (old) lines.set(lineOf(old), lines.get(lineOf(old))! - counted(old));
    lines.set(line, sum);
    kept.set(p.id, p);
  };
}

/**
 * 파일에서 읽은 확정 사본의 숫자가 서로 맞는지 본다. 안 맞으면 멈출 뿐, 다시 계산한 값으로 바꿔 내보내지 않는다 — 확정한 금액은 그대로여야 한다.
 * 율은 원천 자료가 아니라 사본에 적힌 것을 쓴다. 예전 사본에 없는 칸은 건너뛴다.
 * 줄을 통째로 지운 사본은 잡지 못한다.
 */
export function checkSnapshot(month: string, snapshot: Settlement) {
  const broken = (why: string) => new AppError('data_invalid', `confirmed ${month}: ${why}`);
  if (!isMonth(month) || snapshot.month !== month) throw broken('month');
  if (snapshot.status !== 'confirmed') throw broken('status');
  if (!snapshot.rows.length) throw broken('empty');
  const seen = new Set<string>();
  for (const row of snapshot.rows as Partial<SettlementRow>[]) {
    const { prescriptionAmount, received, payout, companyMargin } = row;
    for (const amount of [prescriptionAmount, row.excludedAmount, row.minimumAmount, received, payout, companyMargin]) if (amount !== undefined && !isAmount(amount)) throw broken('amount');
    if (received !== undefined && payout !== undefined && companyMargin !== undefined && received - payout !== companyMargin) throw broken('margin');
    if (row.thresholdMet === false && (received || payout)) throw broken('threshold');
    for (const [rateBp, money] of [[row.receivedRateBp, received], [row.dealerRateBp, payout]]) {
      if (prescriptionAmount === undefined || rateBp === undefined) continue;
      const expected = applyRate(prescriptionAmount, rateBp);
      if (row.thresholdMet && money !== undefined && money !== expected) throw broken('rate');
    }
    const key = JSON.stringify([row.dealerId, row.pharmaName]);
    if (seen.has(key)) throw broken('duplicate row');
    seen.add(key);
  }
}

function byId<T extends { id: string }>(list: readonly T[], kind: string): Map<string, T> {
  const map = new Map(list.map((x) => [x.id, x]));
  if (map.size !== list.length) throw new AppError('data_invalid', `duplicate ${kind} id`);
  return map;
}

/** 글자 "false" 를 참으로 읽지 않게 참·거짓만 받는다 */
function isVerified(p: Prescription) {
  if (typeof p.verified !== 'boolean') throw new AppError('data_invalid', `verified ${p.id}`);
  return p.verified;
}

function checkPrescription(p: Prescription) {
  if (typeof p.hospital !== 'string' || !p.hospital.trim()) throw new AppError('data_invalid', `hospital ${p.id}`);
  if (!isAmount(p.amount)) throw new AppError('amount_out_of_range', p.id);
}

function addAmount(a: number, b: number, max: number) {
  const sum = a + b;
  if (sum > max) throw new AppError('amount_out_of_range', 'sum');
  return sum;
}

/** 함께 쓰는 자료를 누구도 바꾸지 못하게 얼린다 */
export function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
}
