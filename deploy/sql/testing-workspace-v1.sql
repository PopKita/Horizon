-- 2026-12-30 v1. Apply before releasing the case workspace. No seed data.
CREATE TABLE IF NOT EXISTS testing_workspaces (
  id text PRIMARY KEY,
  revision integer NOT NULL CHECK (revision > 0),
  document json NOT NULL,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
