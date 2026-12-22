ALTER TABLE demo_accounts ADD COLUMN salt text, ADD COLUMN password_hash bytea;

UPDATE demo_accounts AS a
SET salt = v.salt, password_hash = decode(v.digest, 'hex')
FROM (VALUES
  ('owner', '744c08b60b0fab1ad659b61c26a19a37', 'a859a1b19482c99b9f46a645524e250f845ecc5ce72da18e4e42cf62d7947303'),
  ('accountant', '954e459a6a0162aae7f717a22d6ec3ac', '5c56b0fdd7a1657c800f9aad65997f938d7b0bf57c154379f8ede171a985d826'),
  ('viewer', '665f1ea159476063bf13c5fafcd0858a', '84c28ccce1cfec1b720fba835e391b30c440f0780caba9c1854f39e989d591f2'),
  ('prescriber', '754b199f25ee9c4be3e8e949edba0a4d', 'ffa6891d79c953833b2a549c9bb0a1d429ccc9ced46b21c10c9e8374f264fbfa'),
  ('dealer1', '6927004099787e590d25f791b12d0bea', '24d416a547f8dada7620c6c3918cdfa505458cb55c6e499b7e31ac0a12197291'),
  ('dealer2', 'c688c03d6b6d70173dbc59b35eba420f', 'c12dd7141387fd26340397b77a4fc19c2c628440940557ec4d867ee4ca498d23'),
  ('dealer3', '07591e4e2c1726ea2311cca67fe229ca', '915824b098ba232df4fe07f3f55c4973ac7b009502025ddce3f5f15642b6c692'),
  ('dealer4', 'd49d2fa265962971b8ddbf8b6ad0c116', 'a419a0c99f70b9995ff9b19ed7341c07b36542e017061e93806b27ddbafc631b'),
  ('dealer5', '11b003dd5857436a10d4cc3d8c73721a', '27dd008c2d3e24ce53c132aca280c85e183ac822262d2b6c39f2ba68d8de5c47'),
  ('dealer6', '2647b0bb55eca031701a9ebb1290c949', '61688f83efc9d38f8055b31c569c77c27bd5df80f314fd315b2618a508ee8364'),
  ('dealer7', '6608476fea56fddd897913bf2313b322', '7d1e8501150dc07ce02656e7f6d15161729ada7c26c3d26a61ef2034b30d607f'),
  ('dealer8', 'ad30997a81ab4210ad57d91dc27b5b89', 'cfdc809a75aff3e0612a76c2c6097ed753921a8059dc1a94ffce518a78fda9b0'),
  ('dealer9', 'a6c0bc7c9cce98a2dfd80fe7ab79bac0', '62d84b00d6674a080f02be6599e825d614c179f405a76db9a8257b9d05c089cd'),
  ('dealer10', '9e23cdf371098cc40a3df144a5e3a814', '64c1282dd34b1be7706f2993397986402978528c912c0e5ac98576d96c59dee0')
) AS v(id, salt, digest)
WHERE a.id = v.id;

ALTER TABLE demo_accounts ALTER COLUMN salt SET NOT NULL, ALTER COLUMN password_hash SET NOT NULL;
