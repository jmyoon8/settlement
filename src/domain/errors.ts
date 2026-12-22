// 오류는 정해진 코드와 정해진 문장만 낸다. 문장에 값을 끼워 넣지 않는다 — 오류 메시지는 역할을 가리지 않고
// 누구에게나 가므로, 금액·수수료율·다른 딜러 이름이 섞이면 그대로 샌다.

// 500 은 자료 오류다. 응답은 모두 data_invalid 하나로 나가고(errorBody), 자세한 코드와 문장은 서버 로그와 확정 CLI 에만 보인다.
// 503 은 자료를 읽지 못한 것이다. 자료가 틀린 것과 달리 기다리면 풀릴 수 있어 따로 답한다.

export const ERRORS = {
  login_required: { status: 401, message: '로그인이 필요합니다.' },
  login_failed: { status: 401, message: '아이디 또는 비밀번호가 올바르지 않습니다.' },
  role_required: { status: 400, message: '계정의 역할이 지정되지 않았습니다.' },
  role_unknown: { status: 400, message: '계정의 역할이 올바르지 않습니다.' },
  dealer_id_required: { status: 400, message: '계정에 딜러 ID가 지정되지 않았습니다.' },
  dealer_unknown: { status: 403, message: '조회할 수 없는 딜러입니다. 딜러 ID를 확인해 주십시오.' },
  month_invalid: { status: 400, message: '정산 월은 2026-11 형식으로 입력해 주십시오.' },
  format_invalid: { status: 400, message: '지원하는 형식은 json과 csv입니다.' },
  month_confirmed: { status: 409, message: '확정된 월은 변경할 수 없습니다.' },
  month_empty: { status: 409, message: '정산 대상 처방이 없어 확정할 수 없습니다.' },
  settlement_changed: { status: 409, message: '확인하신 뒤에 정산 자료가 변경되었습니다. 변경된 금액을 확인한 뒤 다시 확정해 주십시오.' },
  forbidden: { status: 403, message: '이 계정으로 이용할 수 없는 기능입니다.' },
  origin_invalid: { status: 403, message: '다른 사이트에서 보낸 요청은 처리하지 않습니다.' },
  json_required: { status: 415, message: '요청 본문은 JSON 형식으로 보내 주십시오.' },
  body_too_large: { status: 413, message: '한 번에 보낼 수 있는 크기를 넘었습니다. 처방을 나누어 등록해 주십시오.' },
  body_invalid: { status: 400, message: '요청 내용이 올바르지 않습니다. 화면을 새로 고친 뒤 다시 시도해 주십시오.' },
  items_invalid: { status: 400, message: '처방은 한 번에 한 건 이상 오백 건 이하로 등록해 주십시오.' },
  dealer_invalid: { status: 400, message: '딜러를 목록에서 선택해 주십시오.' },
  pharma_invalid: { status: 400, message: '제약사를 목록에서 선택해 주십시오.' },
  hospital_invalid: { status: 400, message: '거래처 이름을 백 자 이내로 입력해 주십시오.' },
  amount_invalid: { status: 400, message: '처방 금액은 천억 원을 넘지 않는 원 단위 정수로 입력해 주십시오.' },
  minimum_invalid: { status: 400, message: '최소 정산 금액은 천억 원을 넘지 않는 원 단위 정수로 입력해 주십시오.' },
  verified_invalid: { status: 400, message: '확인 여부를 선택해 주십시오.' },
  // 율이 없거나 거꾸로인 짝이다. 처방 담당도 보는 문장이라 까닭을 말하지 않는다
  pair_invalid: { status: 400, message: '선택한 딜러와 제약사로는 처방을 저장할 수 없습니다. 딜러와 제약사를 확인해 주십시오.' },
  line_out_of_range: { status: 400, message: '같은 딜러와 제약사의 해당 월 처방 금액 합계가 처리 가능한 범위를 벗어납니다. 금액을 확인해 주십시오.' },
  month_future: { status: 400, message: '아직 시작하지 않은 월에는 처방을 등록할 수 없습니다.' },
  month_too_early: { status: 400, message: '처방을 등록하기에 너무 이른 월입니다. 연도를 확인해 주십시오.' },
  prescription_unknown: { status: 404, message: '처방을 찾을 수 없습니다. 목록을 새로 불러와 주십시오.' },
  prescription_changed: { status: 409, message: '다른 사용자가 먼저 수정한 처방입니다. 최신 내용을 확인한 뒤 다시 시도해 주십시오.' },
  prescription_duplicate: { status: 409, message: '이미 등록된 처방입니다. 목록에서 확인해 주십시오.' },
  dealer_rate_missing: { status: 500, message: '딜러 수수료율이 누락된 처방이 있어 정산을 생성하지 못했습니다. 정산 담당자에게 문의해 주십시오.' },
  rate_inverted: { status: 500, message: '딜러 수수료율이 제약사 수수료율보다 높은 계약이 있어 정산을 생성하지 못했습니다. 정산 담당자에게 문의해 주십시오.' },
  amount_out_of_range: { status: 500, message: '처리 가능한 범위를 벗어난 금액이 있어 정산을 생성하지 못했습니다. 정산 담당자에게 문의해 주십시오.' },
  data_invalid: { status: 500, message: '정산 자료에 오류가 있어 정산을 생성하지 못했습니다. 정산 담당자에게 문의해 주십시오.' },
  data_unavailable: { status: 503, message: '정산 자료를 불러오지 못했습니다. 잠시 후 다시 시도해 주십시오.' },
} as const;

export type ErrorCode = keyof typeof ERRORS;

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  /** 운영자 로그로만 남기는 문맥(ID 등). 응답·화면에는 싣지 않는다 */
  readonly detail: string | undefined;

  constructor(code: ErrorCode, detail?: string) {
    super(ERRORS[code].message);
    this.name = 'AppError';
    this.code = code;
    this.status = ERRORS[code].status;
    this.detail = detail;
  }
}

/** 응답에 싣는 오류 몸통 — 정해진 문장 그대로. 자료 오류는 원인을 밝히지 않는다(계약 사정이 모든 역할에게 비친다) */
export const errorBody = (cause: ErrorCode) => {
  const code = ERRORS[cause].status === 500 ? 'data_invalid' : cause;
  return { error: { code, message: ERRORS[code].message } };
};
