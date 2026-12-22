-- 정산 자료가 이미 있는 DB에도 체험 계정을 등록한다.
CREATE TABLE demo_accounts (
  id text PRIMARY KEY,
  name text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner', 'accountant', 'viewer', 'prescriber', 'dealer')),
  dealer_id text UNIQUE,
  CHECK ((role = 'dealer') = (dealer_id IS NOT NULL))
);

INSERT INTO demo_accounts (id, name, role, dealer_id) VALUES
  ('owner', '대표', 'owner', NULL),
  ('accountant', '정산 담당', 'accountant', NULL),
  ('viewer', '보기 전용', 'viewer', NULL),
  ('prescriber', '처방 담당', 'prescriber', NULL),
  ('dealer1', '딜러 1', 'dealer', 'd-01'),
  ('dealer2', '딜러 2', 'dealer', 'd-02'),
  ('dealer3', '딜러 3', 'dealer', 'd-03'),
  ('dealer4', '딜러 4', 'dealer', 'd-04'),
  ('dealer5', '딜러 5', 'dealer', 'd-05'),
  ('dealer6', '딜러 6', 'dealer', 'd-06'),
  ('dealer7', '딜러 7', 'dealer', 'd-07'),
  ('dealer8', '딜러 8', 'dealer', 'd-08'),
  ('dealer9', '딜러 9', 'dealer', 'd-09'),
  ('dealer10', '딜러 10', 'dealer', 'd-10');

ALTER TABLE logins ADD CONSTRAINT logins_demo_account_fk
  FOREIGN KEY (account_id) REFERENCES demo_accounts(id);
