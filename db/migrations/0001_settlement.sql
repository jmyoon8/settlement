-- 정산의 원천 자료와 확정 사본. 금액은 원 단위 bigint, 수수료율은 bp integer 다. numeric 과 float 는 쓰지 않는다.
-- 계산과 자세한 검사는 src/domain/settle.ts 가 한다. 여기서는 잘못된 값이 애초에 들어오지 못하게 한 번 더 막는다.

-- 자료가 바뀔 때마다 새 값이 되는 한 줄. 하는 일이 둘이다.
-- 1. 읽는 쪽은 값이 그대로면 앞에 읽은 자료를 다시 쓴다.
-- 2. 쓰는 쪽은 모두 이 줄을 먼저 잠근다. 그래서 확정과 처방 변경이 겹쳐도 하나씩 차례로 일어난다.
CREATE TABLE data_version (
  single boolean PRIMARY KEY DEFAULT true CHECK (single),
  version uuid NOT NULL DEFAULT gen_random_uuid()
);
INSERT INTO data_version DEFAULT VALUES;

CREATE TABLE pharmas (
  id text PRIMARY KEY CHECK (id <> ''),
  -- 확정 사본은 제약사를 이름으로만 나눈다. 이름이 같으면 두 제약사가 하나로 읽힌다
  name text NOT NULL UNIQUE,
  received_rate_bp integer NOT NULL CHECK (received_rate_bp BETWEEN 0 AND 10000),
  -- 상한은 자바스크립트가 정확히 세는 가장 큰 정수
  monthly_threshold bigint NOT NULL CHECK (monthly_threshold BETWEEN 0 AND 9007199254740991)
);

CREATE TABLE dealers (
  id text PRIMARY KEY CHECK (id <> ''),
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('employee', 'contractor'))
);

CREATE TABLE dealer_rates (
  dealer_id text NOT NULL REFERENCES dealers (id),
  pharma_id text NOT NULL REFERENCES pharmas (id),
  rate_bp integer NOT NULL CHECK (rate_bp BETWEEN 0 AND 10000),
  PRIMARY KEY (dealer_id, pharma_id)
);

CREATE TABLE prescriptions (
  id text PRIMARY KEY CHECK (id <> ''),
  month text NOT NULL CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  dealer_id text NOT NULL REFERENCES dealers (id),
  pharma_id text NOT NULL REFERENCES pharmas (id),
  -- 자바스크립트의 trim() 이 지우는 빈칸을 모두 적었다
  hospital text NOT NULL CHECK (btrim(hospital, E' \t\n\u000B\f\r\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF') <> ''),
  amount bigint NOT NULL CHECK (amount BETWEEN 0 AND 100000000000),
  verified boolean NOT NULL
);
CREATE INDEX prescriptions_month ON prescriptions (month);

-- 확정한 달. 줄을 먼저 넣고 이 머리를 넣으면 그 달이 잠긴다
CREATE TABLE confirmed_settlements (
  month text PRIMARY KEY CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  confirmed_at timestamptz NOT NULL
);

-- 확정한 때의 이름, 율, 금액. 나중에 딜러나 제약사가 바뀌거나 빠져도 그대로여야 해서 외래키를 걸지 않는다.
-- 비울 수 있는 네 칸은 나중에 생긴 칸이다. 예전 사본에는 없을 수 있다
CREATE TABLE confirmed_rows (
  month text NOT NULL REFERENCES confirmed_settlements (month) DEFERRABLE INITIALLY DEFERRED,
  position integer NOT NULL CHECK (position >= 0),
  dealer_id text NOT NULL,
  dealer_name text NOT NULL,
  pharma_name text NOT NULL,
  hospitals text[] CHECK (array_position(hospitals, NULL) IS NULL),
  prescription_amount bigint NOT NULL CHECK (prescription_amount BETWEEN 0 AND 100000000000),
  threshold_met boolean,
  received_rate_bp integer CHECK (received_rate_bp BETWEEN 0 AND 10000),
  received bigint NOT NULL CHECK (received BETWEEN 0 AND 100000000000),
  dealer_rate_bp integer CHECK (dealer_rate_bp BETWEEN 0 AND 10000),
  payout bigint NOT NULL CHECK (payout BETWEEN 0 AND 100000000000),
  company_margin bigint NOT NULL CHECK (company_margin BETWEEN 0 AND 100000000000),
  PRIMARY KEY (month, position),
  UNIQUE (month, dealer_id, pharma_name),
  CHECK (received - payout = company_margin),
  CHECK (threshold_met OR (received = 0 AND payout = 0))
);

-- 쓰기 전에 자료의 판을 바꾸면서 잠근다. 다른 쓰기나 확정이 끝날 때까지 여기서 기다린다
CREATE FUNCTION touch_data() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE data_version SET version = gen_random_uuid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'data_version 의 줄이 없습니다.';
  END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION reject_confirmed_month() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- 넣을 때는 OLD 가, 지울 때는 NEW 가 비어 있다. 기다리는 사이에 확정됐을 수 있어 잠근 뒤에 본다
  IF EXISTS (SELECT FROM confirmed_settlements WHERE month IN (OLD.month, NEW.month)) THEN
    RAISE EXCEPTION '확정한 달의 처방은 바꿀 수 없습니다.' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

CREATE FUNCTION reject_truncate_after_confirm() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT FROM confirmed_settlements) THEN
    RAISE EXCEPTION '확정한 달의 처방은 바꿀 수 없습니다.' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION reject_confirmed_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '확정 사본은 바꿀 수 없습니다.' USING ERRCODE = 'restrict_violation';
END $$;

CREATE FUNCTION reject_row_after_confirm() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT FROM confirmed_settlements WHERE month = NEW.month) THEN
    RAISE EXCEPTION '확정 사본은 바꿀 수 없습니다.' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION reject_empty_confirm() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM confirmed_rows WHERE month = NEW.month) THEN
    RAISE EXCEPTION '줄이 없는 달은 확정할 수 없습니다.' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;

-- 같은 때의 트리거는 이름 차례로 돈다. 잠그는 것이 먼저다
CREATE TRIGGER a_touch BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON pharmas FOR EACH STATEMENT EXECUTE FUNCTION touch_data();
CREATE TRIGGER a_touch BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON dealers FOR EACH STATEMENT EXECUTE FUNCTION touch_data();
CREATE TRIGGER a_touch BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON dealer_rates FOR EACH STATEMENT EXECUTE FUNCTION touch_data();
CREATE TRIGGER a_touch BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON prescriptions FOR EACH STATEMENT EXECUTE FUNCTION touch_data();
CREATE TRIGGER a_touch BEFORE INSERT ON confirmed_settlements FOR EACH STATEMENT EXECUTE FUNCTION touch_data();
CREATE TRIGGER a_touch BEFORE INSERT ON confirmed_rows FOR EACH STATEMENT EXECUTE FUNCTION touch_data();

CREATE TRIGGER b_freeze BEFORE INSERT OR UPDATE OR DELETE ON prescriptions FOR EACH ROW EXECUTE FUNCTION reject_confirmed_month();
CREATE TRIGGER b_freeze_truncate BEFORE TRUNCATE ON prescriptions FOR EACH STATEMENT EXECUTE FUNCTION reject_truncate_after_confirm();

CREATE TRIGGER b_freeze BEFORE UPDATE OR DELETE OR TRUNCATE ON confirmed_settlements FOR EACH STATEMENT EXECUTE FUNCTION reject_confirmed_change();
CREATE TRIGGER b_freeze BEFORE UPDATE OR DELETE OR TRUNCATE ON confirmed_rows FOR EACH STATEMENT EXECUTE FUNCTION reject_confirmed_change();
CREATE TRIGGER b_no_late_row BEFORE INSERT ON confirmed_rows FOR EACH ROW EXECUTE FUNCTION reject_row_after_confirm();
CREATE TRIGGER b_no_empty BEFORE INSERT ON confirmed_settlements FOR EACH ROW EXECUTE FUNCTION reject_empty_confirm();
