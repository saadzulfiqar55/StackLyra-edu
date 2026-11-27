-- StackLyra Edu v0.5.2: Posted ledger is append-only.
--
-- journal_lines: never updated or deleted.
-- journal_entries: only the reversal bookkeeping columns may change
--   (is_reversed false -> true, reversed_by_entry_id), plus FK "ON DELETE SET NULL"
--   on posted_by_user_id / campus_id when a user or campus is removed.
-- Corrections must be posted as reversal entries.
--
-- Escape hatch for whole-tenant purges only:
--   SELECT set_config('app.allow_ledger_purge', 'on', true);  -- transaction-local

CREATE OR REPLACE FUNCTION ledger_purge_allowed() RETURNS boolean AS $$
  SELECT COALESCE(current_setting('app.allow_ledger_purge', true), '') = 'on';
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION forbid_journal_line_mutation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND ledger_purge_allowed() THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Ledger is append-only: % on journal_lines is not allowed (post a reversal instead).', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_journal_lines_immutable ON journal_lines;
CREATE TRIGGER trg_journal_lines_immutable
  BEFORE UPDATE OR DELETE ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION forbid_journal_line_mutation();

CREATE OR REPLACE FUNCTION guard_journal_entry_mutation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF ledger_purge_allowed() THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Ledger is append-only: deleting journal entry % is not allowed.', OLD.voucher_no
      USING ERRCODE = 'restrict_violation';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.voucher_no IS DISTINCT FROM OLD.voucher_no
     OR NEW.entry_date IS DISTINCT FROM OLD.entry_date
     OR NEW.fiscal_period_key IS DISTINCT FROM OLD.fiscal_period_key
     OR NEW.description IS DISTINCT FROM OLD.description
     OR NEW.source_type IS DISTINCT FROM OLD.source_type
     OR NEW.source_id IS DISTINCT FROM OLD.source_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR (NEW.campus_id IS DISTINCT FROM OLD.campus_id AND NEW.campus_id IS NOT NULL)
     OR (NEW.posted_by_user_id IS DISTINCT FROM OLD.posted_by_user_id AND NEW.posted_by_user_id IS NOT NULL)
     OR (OLD.is_reversed AND NOT NEW.is_reversed)
     OR (OLD.reversed_by_entry_id IS NOT NULL
         AND NEW.reversed_by_entry_id IS DISTINCT FROM OLD.reversed_by_entry_id)
  THEN
    RAISE EXCEPTION 'Ledger is append-only: journal entry % can only be marked reversed.', OLD.voucher_no
      USING ERRCODE = 'restrict_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_journal_entries_guarded ON journal_entries;
CREATE TRIGGER trg_journal_entries_guarded
  BEFORE UPDATE OR DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION guard_journal_entry_mutation();

-- The deferred balance check must not fire for lines removed by an authorised purge.
CREATE OR REPLACE FUNCTION assert_balanced_journal_entry() RETURNS trigger AS $$
DECLARE
  v_entry_id uuid := COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);
  v_debit bigint;
  v_credit bigint;
BEGIN
  IF TG_OP = 'DELETE' AND ledger_purge_allowed() THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(SUM(debit_minor), 0), COALESCE(SUM(credit_minor), 0)
    INTO v_debit, v_credit
    FROM journal_lines
   WHERE journal_entry_id = v_entry_id;

  IF v_debit <> v_credit OR v_debit = 0 THEN
    RAISE EXCEPTION 'Unbalanced journal entry %: debits=% credits=%', v_entry_id, v_debit, v_credit;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
