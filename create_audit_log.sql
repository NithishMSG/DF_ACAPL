-- The ACTIVITY LOG: who added, changed or deleted what (and who logged in).
-- The app makes this table by itself the first time it is needed. Run this file ONCE in MySQL Workbench only if the app's
-- MySQL user has no permission to create tables (then Entry shows a message that points here).
-- Select your database first (the one in .env DB_NAME), then run all of it.
CREATE TABLE IF NOT EXISTS audit_log (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  at         DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),  -- when (the clock of the MySQL server)
  user_id    VARCHAR(64)     NOT NULL,                               -- the login ID
  user_name  VARCHAR(120)    NULL,                                   -- the name shown in the app
  action     VARCHAR(20)     NOT NULL,                               -- add | update | delete | login | login_failed | logout
  year_label VARCHAR(20)     NULL,                                   -- financial year of the project, e.g. 2025-26
  table_name VARCHAR(80)      NULL,
  aca_ref    VARCHAR(200)    NULL,                                   -- the project (ACA Ref No / Job_Code_No)
  changes    LONGTEXT        NULL,                                   -- JSON: add = the values, update = old and new of each changed field, delete = the whole old row
  ip         VARCHAR(64)     NULL,                                   -- the computer the person used
  INDEX idx_at (at), INDEX idx_user (user_id), INDEX idx_ref (aca_ref)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Useful questions to run in Workbench:
--   SELECT at, user_id, action, aca_ref, changes FROM audit_log ORDER BY id DESC LIMIT 50;
--   SELECT * FROM audit_log WHERE aca_ref = 'ACAPL/78/14-15' ORDER BY id;       -- the history of one project
--   SELECT * FROM audit_log WHERE user_id = 'nithish' AND at >= CURDATE() - INTERVAL 7 DAY;
