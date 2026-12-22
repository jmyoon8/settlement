-- 로그인 하나가 한 줄. 줄이 있어야 살아 있는 로그인이다. 로그아웃하거나 훔친 토큰으로 보이면 지운다.
-- 정산 자료가 아니라서 data_version 의 트리거를 달지 않는다. 달면 로그인할 때마다 정산을 다시 읽는다
CREATE TABLE logins (
  id uuid PRIMARY KEY,
  account_id text NOT NULL CHECK (account_id <> ''),
  -- 마지막으로 준 리프레시 토큰이 끝나는 때. 지난 줄은 누가 로그인할 때 지운다
  expires_at timestamptz NOT NULL
);
CREATE INDEX logins_expires_at ON logins (expires_at);

-- 리프레시 토큰은 해시만 둔다. 아직 안 쓴 것은 로그인마다 하나다
CREATE TABLE refresh_tokens (
  hash bytea PRIMARY KEY CHECK (octet_length(hash) = 32),
  login_id uuid NOT NULL REFERENCES logins (id) ON DELETE CASCADE,
  used_at timestamptz
);
CREATE UNIQUE INDEX refresh_tokens_current ON refresh_tokens (login_id) WHERE used_at IS NULL;
CREATE INDEX refresh_tokens_login ON refresh_tokens (login_id);
