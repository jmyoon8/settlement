import { ROLES, type Role } from '@/lib/routes';
import { dayText } from '@/views/format';

// 화면 문구는 이 파일에 모은다. 구조와 쓰는 법은 docs/design-system.md 「UX 라이팅」에 있다.
// 칸 이름과 금액 글자는 여기서 짓지 않고 API 가 준 것을 쓴다. 그 역할이 못 보는 칸은 설명에서도 말하지 않는다.

// 문체: 제목·이름표·버튼은 명사로 끝내고, 문장은 「합니다」체로 쓴다. 정산을 처음 보는 사람도 아는 낱말만 쓴다(당월·절사·수령액 같은 말 대신 해당 월·버립니다·받을 금액).

/** 탭마다 제목은 하나, 설명은 역할마다 이 화면에서 확인할 것 하나. 대시보드는 「얼마」, 정산 내역은 「근거」 */
export const PAGE: Record<'dashboard' | 'list' | 'dealers', { title: string; desc: Record<Role, string> }> = {
  dealers: { title: '딜러', desc: { owner: '딜러별 정산과 계약을 확인합니다.', accountant: '딜러별 정산을 확인합니다.', viewer: '딜러별 지급 내역을 확인합니다.', dealer: '' } },
  dashboard: {
    title: '대시보드',
    desc: {
      owner: '해당 월에 회사에 남은 금액을 확인합니다',
      accountant: '해당 월에 받은 수수료와 딜러 지급액을 확인합니다',
      viewer: '해당 월에 딜러에게 지급할 금액을 확인합니다',
      dealer: '해당 월에 받을 금액을 확인합니다',
    },
  },
  list: {
    title: '정산 내역',
    desc: {
      owner: '정산별 금액과 계산 근거를 확인합니다',
      accountant: '정산별로 받은 수수료와 딜러 지급액을 확인합니다',
      viewer: '정산별 딜러 지급액을 확인합니다',
      dealer: '제약사별 받을 금액과 계산 근거를 확인합니다',
    },
  },
};

export const roleLabel = (role: Role) => ROLES.find((r) => r.value === role)?.label;

/** 배지는 상태, 설명은 그 상태에서 금액이 어떻게 되는지 */
export const STATUS = {
  draft: { badge: '정산 확정 전', desc: () => '확정되지 않은 달입니다. 금액이 변경될 수 있습니다.' },
  confirmed: {
    badge: '정산 확정',
    desc: (at?: string) => `${at ? `${dayText(at)}에 ` : ''}확정된 달입니다. 금액이 변경되지 않습니다.`,
  },
};

/** 칸 이름의 툴팁. 그 칸을 보는 역할에게만 뜨므로, 못 보는 다른 칸은 여기서도 말하지 않는다 */
export const HELP: Record<string, string> = {
  prescriptionAmount: '확인이 끝난 처방 금액을 모두 더한 값입니다.',
  thresholdMet: '제약사마다 정한 월 처방 금액을 넘어야 수수료가 지급됩니다. 회사 전체의 처방을 합쳐 판단합니다.',
  receivedRateBp: '처방 금액 중 제약사가 회사에 지급하는 비율입니다.',
  received: '제약사가 회사에 지급하는 수수료입니다. 1원 미만은 버립니다.',
  dealerRateBp: '처방 금액 중 딜러에게 지급하는 비율입니다. 계약마다 다릅니다.',
  payout: '딜러가 지급받는 금액입니다. 1원 미만은 버립니다.',
  companyMargin: '받은 수수료에서 딜러 지급액을 뺀 금액입니다.',
};

/** 글자 크기 버튼. 누르면 바뀔 상태를 적는다 */
export const TEXT_SIZE = { large: '글자 크게', normal: '글자 작게' };

export const LOGIN = {
  title: '로그인',
  desc: '역할에 따라 볼 수 있는 금액이 다릅니다',
  id: '아이디',
  password: '비밀번호',
  submit: '로그인',
  accounts: { title: '계정 목록', desc: '계정을 선택하면 바로 로그인합니다' },
  error: '로그인하지 못했습니다. 잠시 후 다시 시도해 주십시오.',
  logout: '로그아웃',
};

export const COPY = {
  count: (n: number) => `${n}건`,
  top: '맨 위로',
  total: (n: number, found = false) => `${found ? '검색 결과' : '전체'} ${n}건 합계`,
  search: {
    // 그 역할이 볼 수 있어서 실제로 찾아지는 칸만 적는다
    label: { owner: '딜러, 제약사, 거래처', accountant: '딜러, 제약사, 거래처', viewer: '딜러, 제약사', dealer: '제약사, 거래처' } satisfies Record<Role, string>,
    desc: (q: string) => `「${q}」 검색`, empty: '검색 결과가 없습니다',
    hint: '다른 이름으로 검색해 주십시오', none: '맞는 이름이 없습니다', hospital: '거래처',
  },
  sort: { label: '정렬', note: '누른 차례대로 정렬합니다', name: (c: string) => `${c} 가나다순`, nameDesc: (c: string) => `${c} 가나다 역순`, high: (c: string) => `${c} 높은 순`, low: (c: string) => `${c} 낮은 순` },
  filter: { title: '필터', dealer: '딜러', pharma: '제약사', met: '지급 기준', reset: '초기화', apply: '적용', on: '적용한 조건' },
  pager: { label: '목록 위치 이동', prev: '이전 위치', next: '다음 위치', page: (n: number) => `${n}페이지`, range: (from: number, to: number) => `${from}–${to}번째` },
  columns: {
    label: '칸 너비 조절', name: (c: string) => `${c} 칸 너비`, reset: '기본 너비', resetHint: '모든 칸을 기본 너비로 되돌립니다',
    hint: '좌우로 끌면 칸 너비가 바뀝니다. 두 번 누르면 기본 너비로 돌아갑니다.',
  },
  detail: '상세 보기',
  basis: '계산 근거',
  totalBasis: '합계 근거',
  rounding: '1원 미만은 버립니다',
  totalRounding: '정산마다 1원 미만을 버린 뒤 더합니다',
  allDealers: '전체 딜러',
  notice: { title: '알림', missed: (n: number) => `지급 기준 미충족으로 지급액이 없는 정산 ${n}건`, error: '알림을 불러오지 못했습니다. 창을 닫고 다시 열어 주십시오.' },
  loading: '정산을 불러오는 중입니다',
  loaded: (n: number) => `정산 ${n}건을 불러왔습니다`,
  empty: { title: '해당 월에 정산할 처방이 없습니다', desc: '다른 월을 선택해 주십시오' },
  error: '정산을 불러오지 못했습니다. 잠시 후 다시 시도해 주십시오.',
  retry: '다시 시도',
  downloadError: '파일을 내려받지 못했습니다. 잠시 후 다시 시도해 주십시오.',
  /** 한 달 확정. 되돌릴 수 없어서 무엇이 굳는지를 단추 앞에 모두 적는다 */
  confirm: {
    button: '정산 확정', busy: '확정하는 중', cancel: '취소', close: '닫기', recheck: '다시 확인',
    title: (month: string) => `${month} 정산 확정`,
    desc: '해당 월 전체를 확정합니다. 금액을 확인해 주십시오.',
    whole: '검색이나 필터와 상관없이 해당 월 전체를 확정합니다. 금액을 확인해 주십시오.',
    count: '정산 건수',
    forever: '확정은 되돌릴 수 없습니다.',
    locked: (month: string) => `확정하면 ${month}의 처방을 넣거나 고칠 수 없습니다.`,
    unverified: (n: number) => `미확인 처방 ${n}건이 있습니다`,
    left: '지금 확정하면 이 처방은 정산에서 빠지고, 나중에 더할 수 없습니다.',
    agree: (n: number) => `미확인 처방 ${n}건을 빼고 확정합니다`,
    changed: '확인하는 사이에 정산 자료가 변경되었습니다. 새 금액을 확인한 뒤 다시 확정해 주십시오.',
    lost: '아직 확정되지 않았습니다. 금액을 확인한 뒤 다시 시도해 주십시오.',
    unsure: '확정되었는지 확인하지 못했습니다. 연결 상태를 확인한 뒤 「다시 확인」을 눌러 주십시오.',
    done: { title: '정산 확정 완료', desc: (month: string) => `${month} 정산을 확정했습니다. 금액이 더 이상 변경되지 않습니다.` },
    found: { title: '정산 확정 완료', desc: (month: string) => `응답이 끊겨 다시 확인했습니다. ${month} 정산은 확정되었습니다.` },
    already: { title: '이미 확정된 달', desc: (month: string) => `${month} 정산은 이미 확정되어 있습니다. 목록에서 확정된 금액을 확인해 주십시오.` },
    empty: { title: '확정할 정산 없음', desc: (month: string) => `${month}에 정산할 처방이 없어 확정할 수 없습니다.` },
  },
};
