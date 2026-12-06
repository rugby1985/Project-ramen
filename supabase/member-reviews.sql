-- RAMEN GUIDE: enable member-only review submissions.
-- Non-destructive: keeps existing review rows and moderation policies intact.
ALTER TABLE public.ramen_reviews
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS ramen_reviews_user_id_idx
  ON public.ramen_reviews(user_id);

DO $$
BEGIN
  -- Authenticated members may insert reviews only for their own account.
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'ramen_reviews'
      AND policyname = 'ramen_reviews_member_insert'
  ) THEN
    CREATE POLICY ramen_reviews_member_insert
      ON public.ramen_reviews
      AS PERMISSIVE
      FOR INSERT
      TO authenticated
      WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);
  END IF;

  -- Restrictive guard also blocks anonymous inserts allowed by older policies.
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'ramen_reviews'
      AND policyname = 'ramen_reviews_require_member'
  ) THEN
    CREATE POLICY ramen_reviews_require_member
      ON public.ramen_reviews
      AS RESTRICTIVE
      FOR INSERT
      TO public
      WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);
  END IF;
END
$$;
