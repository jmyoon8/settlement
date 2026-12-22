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
