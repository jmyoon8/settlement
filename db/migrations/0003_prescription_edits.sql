-- 처방을 화면에서 넣고 고치기 위한 칸.
-- version 은 고칠 때마다 1씩 오른다. 두 사람이 같은 처방을 고치면 늦은 쪽의 판이 맞지 않아 거절된다.
-- request_id 는 넣기 요청마다 화면이 붙인 번호다. 답이 끊겨 다시 보내도 같은 처방이 두 번 들어가지 않는다. 예시 자료에는 없다
ALTER TABLE prescriptions
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  ADD COLUMN request_id uuid UNIQUE;

-- 앱을 거치지 않고 고쳐도 판이 오르게 여기서 올린다
CREATE FUNCTION bump_prescription_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.version := OLD.version + 1;
  RETURN NEW;
END $$;
CREATE TRIGGER c_version BEFORE UPDATE ON prescriptions FOR EACH ROW EXECUTE FUNCTION bump_prescription_version();
