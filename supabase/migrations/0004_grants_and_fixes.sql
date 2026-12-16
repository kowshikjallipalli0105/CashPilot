-- ============================================================================
-- Migration 0004: Explicit Schema, Table, Sequence & Function Grants
-- Ensures the `authenticated` role has table/function privileges so RLS
-- policies evaluate cleanly instead of returning 42501 permission denied.
-- Also backfills profiles for any auth users created before triggers ran.
-- ============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO authenticated;

-- Backfill profiles for any existing auth.users rows missing a profile
INSERT INTO public.profiles (id, full_name, email, phone)
SELECT
  u.id,
  COALESCE(NULLIF(trim(u.raw_user_meta_data ->> 'full_name'), ''), split_part(COALESCE(u.email, ''), '@', 1), 'Family Member'),
  COALESCE(u.email, ''),
  u.phone
FROM auth.users u
LEFT JOIN public.profiles p ON p.id = u.id
WHERE p.id IS NULL
ON CONFLICT (id) DO NOTHING;

