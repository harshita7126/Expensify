-- Migration: Add monthly_allocations table, RLS policies, updated_at trigger, and atomic RPCs
-- Safe, additive migration: preserves all existing expenses, budgets, and auth records.

CREATE TABLE IF NOT EXISTS monthly_allocations (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  month VARCHAR(7) NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'), -- Local calendar YYYY-MM (01-12)
  base_amount DECIMAL(12,2) NOT NULL DEFAULT 0 CHECK (base_amount >= 0),
  carried_forward_amount DECIMAL(12,2) NOT NULL DEFAULT 0 CHECK (carried_forward_amount >= 0),
  carry_forward_source_month VARCHAR(7) CHECK (carry_forward_source_month IS NULL OR carry_forward_source_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  overall_limit DECIMAL(12,2) CHECK (overall_limit IS NULL OR overall_limit >= 0),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
  UNIQUE(user_id, month)
);

-- Enable Row Level Security
ALTER TABLE monthly_allocations ENABLE ROW LEVEL SECURITY;

-- Table permissions: authenticated only, no anon/public access
REVOKE ALL ON TABLE public.monthly_allocations FROM PUBLIC;
REVOKE ALL ON TABLE public.monthly_allocations FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.monthly_allocations
TO authenticated;

-- Policies for monthly_allocations
DROP POLICY IF EXISTS "Users can view own monthly allocations" ON monthly_allocations;
CREATE POLICY "Users can view own monthly allocations"
  ON monthly_allocations FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own monthly allocations" ON monthly_allocations;
CREATE POLICY "Users can insert own monthly allocations"
  ON monthly_allocations FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own monthly allocations" ON monthly_allocations;
CREATE POLICY "Users can update own monthly allocations"
  ON monthly_allocations FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own monthly allocations" ON monthly_allocations;
CREATE POLICY "Users can delete own monthly allocations"
  ON monthly_allocations FOR DELETE
  USING (auth.uid() = user_id);

-- Automatically maintain updated_at on every UPDATE
CREATE OR REPLACE FUNCTION public.set_monthly_allocations_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := TIMEZONE('utc'::text, NOW());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_monthly_allocations_updated_at ON monthly_allocations;
CREATE TRIGGER trg_monthly_allocations_updated_at
  BEFORE UPDATE ON monthly_allocations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_monthly_allocations_updated_at();

-- Atomic monthly rollover RPC:
-- Serializes concurrent requests for (user_id, target_month) using pg_advisory_xact_lock,
-- snapshots carried-forward balance once, and never carries forward a negative balance.
CREATE OR REPLACE FUNCTION public.perform_monthly_rollover(
  p_target_month VARCHAR(7),
  p_base_amount DECIMAL(12,2) DEFAULT 0,
  p_overall_limit DECIMAL(12,2) DEFAULT NULL,
  p_carry_forward BOOLEAN DEFAULT FALSE
)
RETURNS monthly_allocations
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_existing monthly_allocations;
  v_prev_alloc monthly_allocations;
  v_prev_expenses DECIMAL(12,2) := 0;
  v_prev_remaining DECIMAL(12,2) := 0;
  v_carry_amount DECIMAL(12,2) := 0;
  v_source_month VARCHAR(7) := NULL;
  v_result monthly_allocations;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_target_month IS NULL OR p_target_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'Invalid target month. Expected YYYY-MM with month 01-12.';
  END IF;

  IF COALESCE(p_base_amount, 0) < 0 THEN
    RAISE EXCEPTION 'Base amount cannot be negative.';
  END IF;

  IF p_overall_limit IS NOT NULL AND p_overall_limit < 0 THEN
    RAISE EXCEPTION 'Overall spending limit cannot be negative.';
  END IF;

  -- Transaction-scoped advisory lock prevents race conditions even when no row exists yet
  PERFORM pg_advisory_xact_lock(hashtext(v_user_id::text), hashtext(p_target_month));

  SELECT * INTO v_existing
  FROM monthly_allocations
  WHERE user_id = v_user_id AND month = p_target_month;

  IF FOUND THEN
    RAISE EXCEPTION 'Monthly allocation for % already exists.', p_target_month;
  END IF;

  IF p_carry_forward THEN
    SELECT * INTO v_prev_alloc
    FROM monthly_allocations
    WHERE user_id = v_user_id AND month < p_target_month
    ORDER BY month DESC
    LIMIT 1;

    IF FOUND THEN
      SELECT COALESCE(SUM(amount), 0) INTO v_prev_expenses
      FROM expenses
      WHERE user_id = v_user_id
        AND TO_CHAR(date, 'YYYY-MM') = v_prev_alloc.month;

      v_prev_remaining := (v_prev_alloc.base_amount + v_prev_alloc.carried_forward_amount) - v_prev_expenses;
      v_carry_amount := GREATEST(v_prev_remaining, 0);
      v_source_month := v_prev_alloc.month;
    END IF;
  END IF;

  INSERT INTO monthly_allocations (
    user_id,
    month,
    base_amount,
    carried_forward_amount,
    carry_forward_source_month,
    overall_limit
  )
  VALUES (
    v_user_id,
    p_target_month,
    COALESCE(p_base_amount, 0),
    v_carry_amount,
    v_source_month,
    p_overall_limit
  )
  RETURNING * INTO v_result;

  RETURN v_result;
END;
$$;

-- Atomic adjustment RPC:
-- Adds funds to base_amount (or sets base_amount) and/or updates overall_limit
-- without touching or duplicating carried_forward_amount.
CREATE OR REPLACE FUNCTION public.adjust_monthly_allocation(
  p_month VARCHAR(7),
  p_add_amount DECIMAL(12,2) DEFAULT NULL,
  p_set_base_amount DECIMAL(12,2) DEFAULT NULL,
  p_overall_limit DECIMAL(12,2) DEFAULT NULL,
  p_update_overall_limit BOOLEAN DEFAULT FALSE
)
RETURNS monthly_allocations
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_result monthly_allocations;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_month IS NULL OR p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'Invalid month. Expected YYYY-MM with month 01-12.';
  END IF;

  IF p_add_amount IS NOT NULL AND p_set_base_amount IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot specify both p_add_amount and p_set_base_amount.';
  END IF;

  IF p_add_amount IS NOT NULL AND p_add_amount < 0 THEN
    RAISE EXCEPTION 'Added amount cannot be negative.';
  END IF;

  IF p_set_base_amount IS NOT NULL AND p_set_base_amount < 0 THEN
    RAISE EXCEPTION 'Base amount cannot be negative.';
  END IF;

  IF p_update_overall_limit AND p_overall_limit IS NOT NULL AND p_overall_limit < 0 THEN
    RAISE EXCEPTION 'Overall spending limit cannot be negative.';
  END IF;

  -- Serialize concurrent adjustments/rollovers for the same user and month
  PERFORM pg_advisory_xact_lock(hashtext(v_user_id::text), hashtext(p_month));

  INSERT INTO monthly_allocations (
    user_id,
    month,
    base_amount,
    carried_forward_amount,
    overall_limit
  )
  VALUES (
    v_user_id,
    p_month,
    COALESCE(p_set_base_amount, COALESCE(p_add_amount, 0)),
    0,
    CASE WHEN p_update_overall_limit THEN p_overall_limit ELSE NULL END
  )
  ON CONFLICT (user_id, month) DO UPDATE SET
    base_amount = CASE
      WHEN p_set_base_amount IS NOT NULL THEN p_set_base_amount
      WHEN p_add_amount IS NOT NULL THEN monthly_allocations.base_amount + p_add_amount
      ELSE monthly_allocations.base_amount
    END,
    overall_limit = CASE
      WHEN p_update_overall_limit THEN p_overall_limit
      ELSE monthly_allocations.overall_limit
    END,
    updated_at = TIMEZONE('utc'::text, NOW())
  RETURNING * INTO v_result;

  RETURN v_result;
END;
$$;

-- Restrict RPC execution strictly to authenticated users
REVOKE ALL ON FUNCTION public.perform_monthly_rollover(VARCHAR, DECIMAL, DECIMAL, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.perform_monthly_rollover(VARCHAR, DECIMAL, DECIMAL, BOOLEAN) FROM anon;
GRANT EXECUTE ON FUNCTION public.perform_monthly_rollover(VARCHAR, DECIMAL, DECIMAL, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.adjust_monthly_allocation(VARCHAR, DECIMAL, DECIMAL, DECIMAL, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.adjust_monthly_allocation(VARCHAR, DECIMAL, DECIMAL, DECIMAL, BOOLEAN) FROM anon;
GRANT EXECUTE ON FUNCTION public.adjust_monthly_allocation(VARCHAR, DECIMAL, DECIMAL, DECIMAL, BOOLEAN) TO authenticated;

-- Refresh PostgREST schema cache so new RPCs are immediately discoverable
NOTIFY pgrst, 'reload schema';
