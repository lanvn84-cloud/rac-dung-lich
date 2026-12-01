CREATE TABLE companies (id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0, write_id TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE members (id TEXT PRIMARY KEY, company_id TEXT NOT NULL REFERENCES companies(id), email TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('admin','dispatch','office','crew','resident')), household_id TEXT, salt TEXT NOT NULL, password_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, UNIQUE(company_id,email));
--> statement-breakpoint
CREATE TABLE invites (id TEXT PRIMARY KEY, company_id TEXT NOT NULL REFERENCES companies(id), email TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, household_id TEXT, token_hash TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL, created_by TEXT NOT NULL, used_at TEXT);
--> statement-breakpoint
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id), expires_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE login_attempts (bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE records (company_id TEXT NOT NULL REFERENCES companies(id), kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL CHECK (json_valid(data)), PRIMARY KEY(company_id,kind,id));
--> statement-breakpoint
CREATE INDEX members_company_role ON members (company_id,role,active);
--> statement-breakpoint
CREATE INDEX invites_company ON invites (company_id,expires_at);
--> statement-breakpoint
CREATE INDEX sessions_expiry ON sessions (expires_at);
