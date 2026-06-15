-- Run once as the postgres superuser on the primary:
--   psql -h <db1> -U postgres -f deploy/db/sql/app-role.sql
-- Then set the app password in psql with \password shiftpay_app, so the
-- password never appears in this file or in shell history.

CREATE ROLE shiftpay_app LOGIN;
CREATE DATABASE shiftpay OWNER postgres;

REVOKE ALL ON DATABASE shiftpay FROM PUBLIC;
GRANT CONNECT ON DATABASE shiftpay TO shiftpay_app;

\c shiftpay

REVOKE ALL ON SCHEMA public FROM PUBLIC
GRANT USAGE ON SCHEMA public TO shiftpay_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO shiftpay_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO shiftpay_app;