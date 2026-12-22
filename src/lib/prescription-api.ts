import type { EntryView, Place } from './routes.ts';
import { request } from './settlement-api.ts';

// 처방을 보고 넣고 고치는 요청. 보기는 처방 담당과 대표가, 넣기와 고치기는 처방 담당만 된다

export type PrescriptionInput = { dealerId: string; pharmaId: string; hospital: string; amount: number; verified: boolean };
/** version 은 고칠 때 그대로 돌려보낸다. 그사이 다른 사람이 고쳤으면 prescription_changed 를 던진다 */
export type Prescription = PrescriptionInput & { id: string; version: number };
/** 넣은 처방. 딜러, 제약사, 거래처, 금액이 모두 같은 처방이 그 달에 또 있으면 duplicate 가 있다. 저장은 되었으니 알리기만 한다 */
export type Added = Prescription & { duplicate?: true };
/** 여러 줄 넣기의 한 줄. 줄마다 newRequestId 로 만든 번호를 붙이고, 저장될 때까지 같은 것을 보낸다 */
export type BulkItem = PrescriptionInput & { requestId: string };
/** 한 줄의 답. 저장했거나, 그 줄만 거절했다 */
export type BulkResult = { prescription: Prescription; duplicate?: true } | { error: { code: string; message: string } };
/** 한 번에 보낼 수 있는 줄 수 */
export const BULK_ITEMS = 500;
type Named = { id: string; name: string };
/** 확정한 달(confirmed)은 넣거나 고칠 수 없다. 이름은 dealers 와 pharmas 에서 찾는다 */
export type Prescriptions = { month: string; status: 'draft' | 'confirmed'; confirmedAt?: string; prescriptions: Prescription[]; dealers: Named[]; pharmas: Named[] };

type Reader = Pick<Place, 'role' | 'dealerId' | 'month'>;
const urlOf = (month: string) => `/api/prescriptions/${month}`;

export const requestPrescriptions = (view: Reader, signal?: AbortSignal) => request<Prescriptions>(urlOf(view.month), view, signal ? { signal } : {});

/**
 * 처방을 넣는다. requestId 는 입력 창을 열 때 newRequestId 로 한 번 만들고, 저장될 때까지 같은 것을 보낸다.
 * 그러면 두 번 누르거나 답이 끊겨 다시 보내도 처방은 하나다. 저장된 뒤 또 넣을 때 새로 만든다.
 */
export const addPrescription = async (view: EntryView, input: PrescriptionInput, requestId: string): Promise<Added> => {
  const { prescription, duplicate } = await request<{ prescription: Prescription; duplicate?: true }>(urlOf(view.month), view, { method: 'post', data: { ...inputOf(input), requestId } });
  return { ...prescription, ...(duplicate && { duplicate }) };
};

/**
 * 처방 여러 줄을 한 번에 넣는다(1~500줄). 맞는 줄은 저장되고 틀린 줄은 그 줄의 오류로 온다. 답은 보낸 차례다.
 * 답이 끊겼으면 같은 것을 그대로 다시 보낸다. 이미 들어간 줄은 앞의 답이 다시 온다.
 * 달이 확정되었거나 요청 전체가 틀렸으면 ApiError 를 던진다. 다만 확정 전에 들어간 줄이 있으면 던지지 않고, 들어가지 못한 줄마다 month_confirmed 로 답한다.
 */
export const addPrescriptions = async (view: EntryView, items: BulkItem[]) =>
  (await request<{ results: BulkResult[] }>(`${urlOf(view.month)}/bulk`, view, { method: 'post', data: { items: items.map((item) => ({ ...inputOf(item), requestId: item.requestId })) } })).results;

export const editPrescription = async (view: EntryView, id: string, input: PrescriptionInput, version: number) =>
  (await request<{ prescription: Prescription }>(`${urlOf(view.month)}/${encodeURIComponent(id)}`, view, { method: 'put', data: { ...inputOf(input), version } })).prescription;

/** 서버는 모르는 칸을 거절한다. 목록의 한 줄을 그대로 넘겨도 입력 칸만 보낸다 */
const inputOf = ({ dealerId, pharmaId, hospital, amount, verified }: PrescriptionInput): PrescriptionInput => ({ dealerId, pharmaId, hospital, amount, verified });

/** crypto.randomUUID 는 https 와 localhost 에만 있다. 내부망 주소로 연 휴대폰에서도 되게 직접 만든다 */
export function newRequestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
