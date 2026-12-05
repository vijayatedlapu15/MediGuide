-- Add missing DELETE RLS policy on profiles and performance indexes on user-scoped tables
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'own profile delete'
  ) THEN
    CREATE POLICY "own profile delete"
      ON public.profiles
      FOR DELETE
      TO authenticated
      USING (auth.uid() = id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS chat_sessions_user_updated_idx
  ON public.chat_sessions (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS appointments_user_scheduled_idx
  ON public.appointments (user_id, scheduled_for ASC);

CREATE INDEX IF NOT EXISTS lab_results_user_created_idx
  ON public.lab_results (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS medication_lookups_user_created_idx
  ON public.medication_lookups (user_id, created_at DESC);
