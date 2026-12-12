-- Keep the existing staff subject: historical records and assignments reference it.
ALTER TABLE staff_members ADD COLUMN IF NOT EXISTS local_user_id text UNIQUE REFERENCES "user"(id) ON DELETE SET NULL;
ALTER TABLE staff_members ADD COLUMN IF NOT EXISTS permissions text[];
UPDATE staff_members
 SET permissions=CASE WHEN role IN ('operations','supply','finance','support') THEN ARRAY['business']::text[] ELSE '{}'::text[] END
 WHERE permissions IS NULL;
ALTER TABLE staff_members ALTER COLUMN permissions SET DEFAULT '{}';
ALTER TABLE staff_members ALTER COLUMN permissions SET NOT NULL;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='staff_members'::regclass AND conname='staff_members_native_role_check') THEN
  ALTER TABLE staff_members DROP CONSTRAINT IF EXISTS staff_members_role_check;
  ALTER TABLE staff_members ADD CONSTRAINT staff_members_native_role_check
   CHECK (role IN ('pending','employee','platform_admin','operations','supply','finance','support'));
  ALTER TABLE staff_members ADD CONSTRAINT staff_members_permissions_check
   CHECK (permissions <@ ARRAY['business','finance','technical']::text[]);
 END IF;
END $$;
