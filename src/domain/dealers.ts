import type { Dataset, Settlement, SettlementRow } from './types.ts';

// 딜러 화면의 재료 가운데 정산 줄에 없는 것: 명단의 이름과 계약한 율.
// 여기서 나온 값은 가리기 전이다. 내보내기 전에 policy.ts 의 projectPart 를 거친다.

/** 그 달에 보일 딜러들. 명단의 모두와, 확정 사본에만 남은 딜러다. 그 달에 줄이 있으면 줄의 이름을 쓴다(확정할 때의 이름) */
export function dealersAt({ dealers }: Dataset, { rows }: Settlement): Pick<SettlementRow, 'dealerId' | 'dealerName'>[] {
  const names = new Map([...dealers.map((d) => [d.id, d.name] as const), ...rows.map((r) => [r.dealerId, r.dealerName] as const)]);
  return [...names]
    .map(([dealerId, dealerName]) => ({ dealerId, dealerName }))
    .sort((a, b) => a.dealerName.localeCompare(b.dealerName, 'ko') || a.dealerId.localeCompare(b.dealerId));
}

export type Contract = Pick<SettlementRow, 'pharmaName' | 'receivedRateBp' | 'dealerRateBp'>;

/** 그 딜러의 제약사마다의 율. 확정한 달은 사본에 적힌 율뿐이다. 지금 명단의 율은 그때의 율이 아닐 수 있어 섞지 않는다 */
export function contractsAt({ pharmas, dealers }: Dataset, { status, rows }: Settlement, dealerId: string): Contract[] {
  const rates = dealers.find((d) => d.id === dealerId)?.rates ?? {};
  const contracts =
    status === 'confirmed'
      ? rows.filter((r) => r.dealerId === dealerId).map(({ pharmaName, receivedRateBp, dealerRateBp }) => ({ pharmaName, receivedRateBp, dealerRateBp }))
      : pharmas.flatMap(({ id, name, receivedRateBp }) => (rates[id] === undefined ? [] : [{ pharmaName: name, receivedRateBp, dealerRateBp: rates[id] }]));
  return contracts.sort((a, b) => a.pharmaName.localeCompare(b.pharmaName, 'ko'));
}
