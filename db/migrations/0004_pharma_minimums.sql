-- 제약사별 최소 정산 금액. 한 거래처의 한 달 처방 합계가 이보다 적으면 그 처방은 정산하지 않는다(src/domain/settle.ts).
-- 그 달까지 시작한 것 가운데 가장 늦은 것을 쓴다. 0원은 최소 금액을 없앤다는 뜻이다. 줄이 없는 제약사는 최소 금액이 없다
CREATE TABLE pharma_minimums (
  pharma_id text NOT NULL REFERENCES pharmas (id),
  from_month text NOT NULL CHECK (from_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  amount bigint NOT NULL CHECK (amount BETWEEN 0 AND 100000000000),
  PRIMARY KEY (pharma_id, from_month)
);
CREATE TRIGGER a_touch BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON pharma_minimums FOR EACH STATEMENT EXECUTE FUNCTION touch_data();

-- 확정한 때 제외한 것도 사본에 남긴다. 예전 사본과 최소 금액이 없던 달의 사본에는 비어 있다
ALTER TABLE confirmed_rows
  ADD COLUMN excluded_amount bigint CHECK (excluded_amount BETWEEN 0 AND 100000000000),
  ADD COLUMN minimum_amount bigint CHECK (minimum_amount BETWEEN 1 AND 100000000000),
  ADD COLUMN excluded_hospitals text[] CHECK (array_position(excluded_hospitals, NULL) IS NULL),
  ADD CHECK ((minimum_amount IS NULL) = (excluded_hospitals IS NULL)),
  ADD CHECK (excluded_hospitals IS NULL OR excluded_amount IS NOT NULL);
