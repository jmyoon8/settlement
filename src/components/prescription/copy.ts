import type { PasteCode } from '@/lib/paste-rows';
import { ROLES } from '@/lib/routes';
import { dayText } from '@/views/format';

// 처방 담당 화면의 문구. 쓰는 법은 src/components/copy.ts 와 같다. 이 역할이 못 보는 수수료율과 정산 금액은 여기서도 말하지 않는다

export const PRESCRIBER = ROLES.find((r) => r.value === 'prescriber')!.label;

export const ENTRY_PAGE = { title: '처방 내역', desc: '딜러가 가져온 처방을 등록하고 확인 여부를 관리합니다' };

export const ENTRY = {
  dealer: '딜러',
  pharma: '제약사',
  hospital: '거래처',
  amount: '처방 금액',
  verified: '확인 여부',
  verifiedText: (on: boolean) => (on ? '확인' : '미확인'),
  add: '처방 등록',
  bulk: '엑셀 붙여 넣기',
  save: '저장',
  edit: '수정',
  editName: (name: string) => `${name} 수정`,
  list: '처방 목록',
  count: (shown: number, all: number) => (shown === all ? `${all}건` : `${all}건 중 ${shown}건`),
  onlyUnverified: '미확인만 보기',
  search: '딜러, 제약사, 거래처',
  readOnly: (at?: string) => `${at ? `${dayText(at)}에 ` : ''}확정된 달입니다. 처방을 등록하거나 수정할 수 없습니다.`,
  loading: '처방을 불러오는 중입니다',
  loaded: (n: number) => `처방 ${n}건을 불러왔습니다`,
  error: '처방을 불러오지 못했습니다. 잠시 후 다시 시도해 주십시오.',
  empty: { title: '해당 월에 등록한 처방이 없습니다', desc: '「처방 등록」을 눌러 첫 처방을 등록해 주십시오', readOnly: '다른 월을 선택해 주십시오' },
  notFound: { title: '조건에 맞는 처방이 없습니다', desc: '조건을 바꾸거나 초기화해 주십시오' },
  /** 저장하려는 사이에 확정되었다. 저장된 줄로 알지 않게 무엇이 빠졌는지 적는다 */
  closed: (name: string, amount: string) => `입력하는 사이에 확정된 달이 되어, 방금 입력한 처방(${name} ${amount})은 저장되지 않았습니다.`,
};

export const FORM = {
  add: '처방 등록',
  edit: '처방 수정',
  pick: '이름 입력 또는 선택',
  none: '맞는 이름이 없습니다',
  open: (name: string) => `${name} 목록 열기`,
  hospital: '거래처 이름',
  won: '원',
  verified: '확인을 마친 처방',
  verifiedHint: '확인을 마친 처방만 정산에 포함됩니다',
  keys: 'Enter를 누르면 다음 칸으로 이동하고, 처방 금액에서 누르면 저장합니다',
  save: ENTRY.save,
  /** 앞에 거래처 이름이 온다 */
  saved: (amount: string, n: number) => `${amount}을 저장했습니다. 이번에 ${n}건`,
  duplicate: '딜러, 제약사, 거래처, 처방 금액이 모두 같은 처방이 이 달에 또 있습니다. 두 번 등록한 것이 아닌지 목록에서 확인해 주십시오.',
  now: (text: string) => `저장된 값: ${text}`,
  /** 겹친 수정. 앞 문장은 API 가 준다 */
  kept: '입력한 내용은 그대로 두었습니다. 저장하면 저장된 값이 입력한 내용으로 바뀝니다.',
  useNow: '저장된 값 불러오기',
  /** 답을 받지 못했다. 저장되었는지 알 수 없지만 다시 보내도 처방은 하나다 */
  lost: '저장되었는지 확인하지 못했습니다. 다시 저장해 주십시오. 다시 저장해도 처방이 중복되지 않습니다.',
  leave: { title: '저장하지 않은 내용이 있습니다', desc: '닫으면 입력한 내용이 사라집니다.', stay: '계속 입력', go: '저장하지 않고 닫기' },
};

/** 엑셀 붙여 넣기. 「줄」은 붙여 넣은 표의 줄이고 「건」은 저장할 처방이다 */
export const BULK = {
  title: ENTRY.bulk,
  text: '엑셀에서 복사한 표',
  hint: '딜러, 제약사, 거래처, 처방 금액, 확인 여부의 차례로 복사해 주십시오. 머리글이 함께 있어도 됩니다. 확인 여부가 비어 있으면 미확인으로 저장합니다.',
  placeholder: '여기에 붙여 넣어 주십시오',
  row: '줄',
  none: '붙여 넣으면 저장하기 전에 줄마다 맞는지 보여 드립니다',
  count: (good: number, bad: number) => `저장할 수 있는 처방 ${good}건${bad ? `, 고칠 줄 ${bad}줄` : ''}`,
  good: (n: number) => `저장할 처방 ${n}건`,
  bad: (n: number) => `고칠 줄 ${n}줄`,
  reason: (row: number, message: string) => `${row}번째 줄: ${message}`,
  hidden: (n: number) => `이 밖에 ${n}줄이 더 있습니다`,
  save: (good: number, bad: number) => (bad ? `맞는 ${good}건만 저장` : `${good}건 저장`),
  over: (n: number, max: number) => `한 번에 ${max}건까지 저장할 수 있습니다. 지금 ${n}건이니 나누어 붙여 넣어 주십시오.`,
  saved: (saved: number, left: number) => (saved ? `${saved}건을 저장했습니다${left ? `. ${left}줄은 저장하지 않았습니다` : ''}` : '저장한 처방이 없습니다'),
  left: (n: number) => `저장하지 않은 줄 ${n}줄`,
  same: (n: number) => `같은 처방이 또 있는 줄 ${n}줄`,
  sameDesc: '저장은 되었습니다. 딜러, 제약사, 거래처, 처방 금액이 모두 같은 처방이 이 달에 또 있으니, 두 번 등록한 것이 아닌지 목록에서 확인해 주십시오.',
  fix: (n: number) => `저장하지 않은 ${n}줄 고치기`,
  close: '닫기',
  more: '이어서 붙여 넣기',
  /** 저장하려는 사이에 확정되었다. unsure 는 앞서 보낸 것의 답을 받지 못했다는 뜻이다 */
  closed: (n: number, unsure: boolean) =>
    unsure
      ? `입력하는 사이에 확정된 달이 되었습니다. 붙여 넣은 처방 ${n}건이 저장되었는지 목록에서 확인해 주십시오.`
      : `입력하는 사이에 확정된 달이 되어, 붙여 넣은 처방 ${n}건은 저장되지 않았습니다.`,
  wrong: {
    columns_invalid: '칸의 수가 맞지 않습니다. 딜러, 제약사, 거래처, 처방 금액, 확인 여부만 이 차례로 복사해 주십시오.',
    dealer_unknown: '등록된 딜러가 아닙니다. 이름을 확인해 주십시오.',
    dealer_ambiguous: '이름이 같은 딜러가 둘 이상입니다. 이 줄은 「처방 등록」에서 딜러를 골라 저장해 주십시오.',
    pharma_unknown: '등록된 제약사가 아닙니다. 이름을 확인해 주십시오.',
    pharma_ambiguous: '이름이 같은 제약사가 둘 이상입니다. 이 줄은 「처방 등록」에서 제약사를 골라 저장해 주십시오.',
    hospital_invalid: '거래처 이름을 백 자 이내로 입력해 주십시오.',
    amount_invalid: '처방 금액은 천억 원을 넘지 않는 원 단위 정수로 입력해 주십시오.',
    verified_invalid: '확인 여부는 「확인」이나 「미확인」으로 입력해 주십시오.',
  } satisfies Record<PasteCode, string>,
};
