-- ════════════════════════════════════════════════════════════════════════════════
-- ShikkhaDesk 0010 — student fee ledger integrity (FR-061–069, BR-008–BR-012)
--
-- • Money is BIGINT paisa. Every amount has a sign CHECK.
-- • Financial rows are never deleted (BR-011): no DELETE grant + triggers that refuse it.
-- • Cached totals (invoice_items.paid/discount, invoices.subtotal/discount/paid/status)
--   are written ONLY by triggers (pg_trigger_depth guard), from append-only allocations
--   and approved concessions — the app cannot "fix" a balance by hand.
-- • A confirmed payment stops counting only through a payment_reversals row plus
--   negative allocations; a deferred check proves the books balance at COMMIT.
-- This is the institution→student ledger. It has no relation to SaaS billing
-- (subscriptions / saas_invoices), which the app role can only read.
-- ════════════════════════════════════════════════════════════════════════════════

-- ── Isolation for every new table ──────────────────────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'fee_types', 'fee_structures', 'fee_structure_items', 'invoices', 'invoice_items',
    'concessions', 'payments', 'payment_allocations', 'receipts', 'payment_reversals'
  ] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION app_forbid_tenant_change()', t || '_tenant_immutable', t);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I FOR ALL USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id())', t);
  END LOOP;
END $$;

-- ── BR-011: financial records are never deleted or truncated ───────────────────
CREATE FUNCTION app_financial_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'financial records cannot be deleted (%); use a void or reversal', TG_TABLE_NAME
    USING ERRCODE = '42501', CONSTRAINT = 'financial_no_delete';
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['fee_types', 'invoices', 'invoice_items', 'concessions', 'payments', 'payment_allocations', 'receipts', 'payment_reversals'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION app_financial_no_delete()', t || '_no_delete', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION app_financial_no_delete()', t || '_no_truncate', t);
  END LOOP;
END $$;

CREATE TRIGGER payment_allocations_append_only BEFORE UPDATE ON payment_allocations FOR EACH ROW EXECUTE FUNCTION app_append_only();
CREATE TRIGGER receipts_append_only BEFORE UPDATE ON receipts FOR EACH ROW EXECUTE FUNCTION app_append_only();
CREATE TRIGGER payment_reversals_append_only BEFORE UPDATE ON payment_reversals FOR EACH ROW EXECUTE FUNCTION app_append_only();

-- ── Value constraints ──────────────────────────────────────────────────────────
ALTER TABLE fee_types ADD CONSTRAINT fee_types_code_format CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$');
ALTER TABLE fee_structure_items ADD CONSTRAINT fee_structure_items_amount_positive CHECK (amount_minor > 0);
ALTER TABLE invoice_items
  ADD CONSTRAINT invoice_items_amount_positive CHECK (amount_minor > 0),
  ADD CONSTRAINT invoice_items_discount_range CHECK (discount_minor >= 0 AND discount_minor <= amount_minor),
  ADD CONSTRAINT invoice_items_paid_range CHECK (paid_minor >= 0 AND paid_minor <= amount_minor - discount_minor);
ALTER TABLE invoices
  ADD CONSTRAINT invoices_totals_range CHECK (subtotal_minor >= 0 AND discount_minor >= 0 AND paid_minor >= 0
                                              AND discount_minor <= subtotal_minor AND paid_minor <= subtotal_minor - discount_minor),
  ADD CONSTRAINT invoices_due_after_issue CHECK (due_date >= issue_date),
  ADD CONSTRAINT invoices_void_fields CHECK ((status = 'VOID') = (voided_at IS NOT NULL)
                                             AND (status <> 'VOID' OR (void_reason IS NOT NULL AND length(btrim(void_reason)) >= 10)));
ALTER TABLE concessions
  ADD CONSTRAINT concessions_amount_positive CHECK (amount_minor > 0),
  ADD CONSTRAINT concessions_reason_required CHECK (length(btrim(reason)) >= 10),
  ADD CONSTRAINT concessions_decision_fields CHECK ((status = 'PENDING') = (decided_at IS NULL) AND (status = 'PENDING') = (decided_by_id IS NULL));
ALTER TABLE payments
  ADD CONSTRAINT payments_amount_positive CHECK (amount_minor > 0),
  ADD CONSTRAINT payments_currency CHECK (currency = 'BDT'),
  ADD CONSTRAINT payments_gateway_fields CHECK ((method = 'ONLINE_GATEWAY') = (provider IS NOT NULL)),
  ADD CONSTRAINT payments_reference_required CHECK (method IN ('CASH', 'ONLINE_GATEWAY') OR reference IS NOT NULL),
  ADD CONSTRAINT payments_recorder CHECK (method = 'ONLINE_GATEWAY' OR recorded_by_id IS NOT NULL),
  ADD CONSTRAINT payments_confirmed_at CHECK ((status IN ('CONFIRMED', 'REVERSED')) = (confirmed_at IS NOT NULL));
ALTER TABLE payment_allocations
  ADD CONSTRAINT payment_allocations_sign CHECK (amount_minor <> 0 AND ((amount_minor > 0) = (reversal_id IS NULL)));
ALTER TABLE payment_reversals
  ADD CONSTRAINT payment_reversals_amount_positive CHECK (amount_minor > 0),
  ADD CONSTRAINT payment_reversals_reason_required CHECK (length(btrim(reason)) >= 10),
  ADD CONSTRAINT payment_reversals_refund_ref CHECK (type = 'REVERSAL' OR refund_reference IS NOT NULL);
ALTER TABLE receipts ADD CONSTRAINT receipts_code_format CHECK (verification_code ~ '^[A-Z0-9]{10,16}$');

-- BR-009: a bulk run can never bill the same student twice for the same structure+period.
CREATE UNIQUE INDEX invoices_billing_key_unique ON invoices (tenant_id, student_id, billing_key) WHERE billing_key IS NOT NULL;
-- A gateway transaction is credited at most once.
CREATE UNIQUE INDEX payments_provider_txn_unique ON payments (tenant_id, provider, provider_txn_id) WHERE provider_txn_id IS NOT NULL;
CREATE INDEX payment_allocations_reversal_idx ON payment_allocations (tenant_id, reversal_id) WHERE reversal_id IS NOT NULL;
CREATE INDEX concessions_item_idx ON concessions (tenant_id, invoice_item_id);

-- ── Fee structures: academic year/class/campus must belong to one institution ──
CREATE FUNCTION app_fee_structure_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE yr uuid; cls uuid; cmp uuid;
BEGIN
  SELECT institution_id INTO yr FROM academic_years WHERE id = NEW.academic_year_id;
  SELECT institution_id INTO cls FROM classes WHERE id = NEW.class_id;
  IF yr IS DISTINCT FROM NEW.institution_id OR cls IS DISTINCT FROM NEW.institution_id THEN
    RAISE EXCEPTION 'academic year and class must belong to the institution' USING ERRCODE = '23514', CONSTRAINT = 'fee_structure_scope';
  END IF;
  IF NEW.campus_id IS NOT NULL THEN
    SELECT institution_id INTO cmp FROM campuses WHERE id = NEW.campus_id;
    IF cmp IS DISTINCT FROM NEW.institution_id THEN
      RAISE EXCEPTION 'campus must belong to the institution' USING ERRCODE = '23514', CONSTRAINT = 'fee_structure_scope';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fee_structures_guard BEFORE INSERT OR UPDATE ON fee_structures FOR EACH ROW EXECUTE FUNCTION app_fee_structure_guard();

CREATE FUNCTION app_fee_structure_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a uuid; b uuid;
BEGIN
  SELECT institution_id INTO a FROM fee_structures WHERE id = NEW.fee_structure_id;
  SELECT institution_id INTO b FROM fee_types WHERE id = NEW.fee_type_id;
  IF a IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'fee type belongs to another institution' USING ERRCODE = '23514', CONSTRAINT = 'fee_structure_scope';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fee_structure_items_guard BEFORE INSERT OR UPDATE ON fee_structure_items FOR EACH ROW EXECUTE FUNCTION app_fee_structure_item_guard();

-- ── Invoices ───────────────────────────────────────────────────────────────────
CREATE FUNCTION app_invoice_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st record; yr uuid; enr record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.subtotal_minor <> 0 OR NEW.discount_minor <> 0 OR NEW.paid_minor <> 0 OR NEW.status <> 'ISSUED' THEN
      RAISE EXCEPTION 'invoice totals are derived from its items' USING ERRCODE = '42501';
    END IF;
    SELECT institution_id INTO st FROM students WHERE id = NEW.student_id;
    SELECT institution_id INTO yr FROM academic_years WHERE id = NEW.academic_year_id;
    IF st.institution_id IS DISTINCT FROM NEW.institution_id OR yr IS DISTINCT FROM NEW.institution_id THEN
      RAISE EXCEPTION 'student and academic year must belong to the invoice institution' USING ERRCODE = '23514', CONSTRAINT = 'invoice_scope';
    END IF;
    IF NEW.enrollment_id IS NOT NULL THEN
      SELECT student_id, academic_year_id INTO enr FROM enrollments WHERE id = NEW.enrollment_id;
      IF enr.student_id IS DISTINCT FROM NEW.student_id OR enr.academic_year_id IS DISTINCT FROM NEW.academic_year_id THEN
        RAISE EXCEPTION 'enrollment does not match the invoice' USING ERRCODE = '23514', CONSTRAINT = 'invoice_scope';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
  IF (NEW.institution_id, NEW.academic_year_id, NEW.student_id, NEW.enrollment_id, NEW.number, NEW.billing_key, NEW.issue_date, NEW.created_by_id, NEW.created_at)
     IS DISTINCT FROM (OLD.institution_id, OLD.academic_year_id, OLD.student_id, OLD.enrollment_id, OLD.number, OLD.billing_key, OLD.issue_date, OLD.created_by_id, OLD.created_at) THEN
    RAISE EXCEPTION 'invoice identity is immutable' USING ERRCODE = '42501', CONSTRAINT = 'invoice_immutable';
  END IF;
  IF pg_trigger_depth() < 2 AND (NEW.subtotal_minor, NEW.discount_minor, NEW.paid_minor) IS DISTINCT FROM (OLD.subtotal_minor, OLD.discount_minor, OLD.paid_minor) THEN
    RAISE EXCEPTION 'invoice totals are maintained by the ledger' USING ERRCODE = '42501', CONSTRAINT = 'invoice_immutable';
  END IF;
  IF OLD.status = 'VOID' THEN
    RAISE EXCEPTION 'a void invoice is closed' USING ERRCODE = '42501', CONSTRAINT = 'invoice_void_closed';
  END IF;
  IF NEW.status = 'VOID' THEN
    IF NEW.paid_minor <> 0 THEN
      RAISE EXCEPTION 'an invoice with payments cannot be voided; reverse the payments first' USING ERRCODE = '23514', CONSTRAINT = 'invoice_void_paid';
    END IF;
    IF NEW.voided_by_id IS NULL THEN RAISE EXCEPTION 'voided_by is required' USING ERRCODE = '23514'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.due_date IS DISTINCT FROM OLD.due_date AND OLD.paid_minor > 0 AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'due date of a paid invoice cannot change' USING ERRCODE = '42501', CONSTRAINT = 'invoice_immutable';
  END IF;
  -- Status always follows the balance.
  NEW.status := CASE
    WHEN NEW.subtotal_minor > 0 AND NEW.paid_minor = NEW.subtotal_minor - NEW.discount_minor THEN 'PAID'
    WHEN NEW.subtotal_minor > 0 AND NEW.discount_minor = NEW.subtotal_minor THEN 'PAID'
    WHEN NEW.paid_minor > 0 THEN 'PARTIALLY_PAID'
    ELSE 'ISSUED' END::"InvoiceStatus";
  RETURN NEW;
END $$;
CREATE TRIGGER invoices_guard BEFORE INSERT OR UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION app_invoice_guard();

CREATE FUNCTION app_invoice_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE inv record; ft uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.discount_minor <> 0 OR NEW.paid_minor <> 0 THEN
      RAISE EXCEPTION 'item discount and paid amounts are maintained by the ledger' USING ERRCODE = '42501';
    END IF;
    SELECT status, paid_minor, institution_id INTO inv FROM invoices WHERE id = NEW.invoice_id;
    IF inv.status <> 'ISSUED' OR inv.paid_minor <> 0 THEN
      RAISE EXCEPTION 'items cannot be added to an invoice that is paid or void' USING ERRCODE = '42501', CONSTRAINT = 'invoice_immutable';
    END IF;
    SELECT institution_id INTO ft FROM fee_types WHERE id = NEW.fee_type_id;
    IF ft IS DISTINCT FROM inv.institution_id THEN
      RAISE EXCEPTION 'fee type belongs to another institution' USING ERRCODE = '23514', CONSTRAINT = 'invoice_scope';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.invoice_id, NEW.fee_type_id, NEW.amount_minor, NEW.description, NEW.created_at) IS DISTINCT FROM (OLD.invoice_id, OLD.fee_type_id, OLD.amount_minor, OLD.description, OLD.created_at) THEN
    RAISE EXCEPTION 'invoice items are immutable' USING ERRCODE = '42501', CONSTRAINT = 'invoice_immutable';
  END IF;
  IF pg_trigger_depth() < 2 AND (NEW.discount_minor, NEW.paid_minor) IS DISTINCT FROM (OLD.discount_minor, OLD.paid_minor) THEN
    RAISE EXCEPTION 'item balances are maintained by the ledger' USING ERRCODE = '42501', CONSTRAINT = 'invoice_immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invoice_items_guard BEFORE INSERT OR UPDATE ON invoice_items FOR EACH ROW EXECUTE FUNCTION app_invoice_item_guard();

-- Roll item changes up into the invoice (runs at depth ≥ 2 for the invoice update).
CREATE FUNCTION app_invoice_item_rollup() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE invoices SET subtotal_minor = subtotal_minor + NEW.amount_minor WHERE id = NEW.invoice_id;
  ELSIF (NEW.discount_minor, NEW.paid_minor) IS DISTINCT FROM (OLD.discount_minor, OLD.paid_minor) THEN
    UPDATE invoices
       SET discount_minor = discount_minor + (NEW.discount_minor - OLD.discount_minor),
           paid_minor     = paid_minor + (NEW.paid_minor - OLD.paid_minor)
     WHERE id = NEW.invoice_id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER invoice_items_rollup AFTER INSERT OR UPDATE ON invoice_items FOR EACH ROW EXECUTE FUNCTION app_invoice_item_rollup();

-- ── Concessions (FR-063): request → decision by a different person ──────────────
CREATE FUNCTION app_concession_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE inv_status "InvoiceStatus";
BEGIN
  SELECT i.status INTO inv_status FROM invoice_items it JOIN invoices i ON i.id = it.invoice_id WHERE it.id = NEW.invoice_item_id;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'PENDING' THEN RAISE EXCEPTION 'concessions start as pending' USING ERRCODE = '42501'; END IF;
    IF app_current_user_id() IS NOT NULL AND NEW.requested_by_id IS DISTINCT FROM app_current_user_id() THEN
      RAISE EXCEPTION 'requested_by must be the current user' USING ERRCODE = '42501';
    END IF;
    IF inv_status = 'VOID' THEN RAISE EXCEPTION 'invoice is void' USING ERRCODE = '42501', CONSTRAINT = 'invoice_void_closed'; END IF;
    RETURN NEW;
  END IF;
  IF (NEW.invoice_item_id, NEW.type, NEW.amount_minor, NEW.reason, NEW.requested_by_id, NEW.requested_at)
     IS DISTINCT FROM (OLD.invoice_item_id, OLD.type, OLD.amount_minor, OLD.reason, OLD.requested_by_id, OLD.requested_at) THEN
    RAISE EXCEPTION 'concession request is immutable' USING ERRCODE = '42501';
  END IF;
  IF OLD.status <> 'PENDING' THEN
    RAISE EXCEPTION 'concession has already been decided' USING ERRCODE = '42501', CONSTRAINT = 'concession_decided';
  END IF;
  IF NEW.status <> 'PENDING' THEN
    IF NEW.decided_by_id = NEW.requested_by_id THEN
      RAISE EXCEPTION 'a concession must be decided by someone other than the requester' USING ERRCODE = '42501', CONSTRAINT = 'concession_sod';
    END IF;
    IF app_current_user_id() IS NOT NULL AND NEW.decided_by_id IS DISTINCT FROM app_current_user_id() THEN
      RAISE EXCEPTION 'decided_by must be the current user' USING ERRCODE = '42501';
    END IF;
    IF NEW.status = 'APPROVED' AND inv_status = 'VOID' THEN
      RAISE EXCEPTION 'invoice is void' USING ERRCODE = '42501', CONSTRAINT = 'invoice_void_closed';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER concessions_guard BEFORE INSERT OR UPDATE ON concessions FOR EACH ROW EXECUTE FUNCTION app_concession_guard();

CREATE FUNCTION app_concession_apply() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'APPROVED' AND OLD.status = 'PENDING' THEN
    -- invoice_items_discount_range / _paid_range reject a concession larger than what is still due.
    UPDATE invoice_items SET discount_minor = discount_minor + NEW.amount_minor WHERE id = NEW.invoice_item_id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER concessions_apply AFTER UPDATE ON concessions FOR EACH ROW EXECUTE FUNCTION app_concession_apply();

-- ── Payments ───────────────────────────────────────────────────────────────────
CREATE FUNCTION app_payment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT institution_id INTO st FROM students WHERE id = NEW.student_id;
    IF st IS DISTINCT FROM NEW.institution_id THEN
      RAISE EXCEPTION 'student belongs to another institution' USING ERRCODE = '23514', CONSTRAINT = 'payment_scope';
    END IF;
    IF NEW.status NOT IN ('PENDING', 'CONFIRMED') THEN RAISE EXCEPTION 'invalid initial payment status' USING ERRCODE = '42501'; END IF;
    -- BR-009: a gateway payment is confirmed only by the server-side verification path, never at creation.
    IF NEW.method = 'ONLINE_GATEWAY' AND NEW.status <> 'PENDING' THEN
      RAISE EXCEPTION 'gateway payments start pending' USING ERRCODE = '42501', CONSTRAINT = 'payment_transition';
    END IF;
    IF NEW.recorded_by_id IS NOT NULL AND app_current_user_id() IS NOT NULL AND NEW.recorded_by_id <> app_current_user_id() THEN
      RAISE EXCEPTION 'recorded_by must be the current user' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.institution_id, NEW.student_id, NEW.number, NEW.method, NEW.amount_minor, NEW.currency, NEW.received_on, NEW.reference,
      NEW.provider, NEW.idempotency_key, NEW.request_hash, NEW.recorded_by_id, NEW.created_at)
     IS DISTINCT FROM (OLD.institution_id, OLD.student_id, OLD.number, OLD.method, OLD.amount_minor, OLD.currency, OLD.received_on, OLD.reference,
      OLD.provider, OLD.idempotency_key, OLD.request_hash, OLD.recorded_by_id, OLD.created_at) THEN
    RAISE EXCEPTION 'payment details are immutable' USING ERRCODE = '42501', CONSTRAINT = 'payment_immutable';
  END IF;
  IF OLD.provider_txn_id IS NOT NULL AND NEW.provider_txn_id IS DISTINCT FROM OLD.provider_txn_id THEN
    RAISE EXCEPTION 'provider transaction id is immutable' USING ERRCODE = '42501', CONSTRAINT = 'payment_immutable';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'PENDING' AND NEW.status IN ('CONFIRMED', 'FAILED')) OR
       (OLD.status = 'CONFIRMED' AND NEW.status = 'REVERSED')) THEN
    RAISE EXCEPTION 'payment cannot move from % to %', OLD.status, NEW.status USING ERRCODE = '42501', CONSTRAINT = 'payment_transition';
  END IF;
  IF NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at THEN
    RAISE EXCEPTION 'payment details are immutable' USING ERRCODE = '42501', CONSTRAINT = 'payment_immutable';
  END IF;
  IF NEW.status = 'REVERSED' AND NOT EXISTS (SELECT 1 FROM payment_reversals r WHERE r.payment_id = NEW.id) THEN
    RAISE EXCEPTION 'a payment is reversed only through a reversal record' USING ERRCODE = '42501', CONSTRAINT = 'payment_transition';
  END IF;
  IF NEW.method = 'ONLINE_GATEWAY' AND NEW.status = 'CONFIRMED' AND NEW.provider_txn_id IS NULL THEN
    RAISE EXCEPTION 'a confirmed gateway payment needs the provider transaction id' USING ERRCODE = '23514', CONSTRAINT = 'payment_transition';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payments_guard BEFORE INSERT OR UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION app_payment_guard();

-- ── Allocations: the only writer of paid balances ───────────────────────────────
CREATE FUNCTION app_allocation_apply() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p record; inv record; rv record; total bigint; item_alloc bigint;
BEGIN
  SELECT student_id, status, amount_minor INTO p FROM payments WHERE id = NEW.payment_id;
  SELECT student_id, status INTO inv FROM invoices WHERE id = NEW.invoice_id;
  IF p.student_id IS DISTINCT FROM inv.student_id THEN
    RAISE EXCEPTION 'payment and invoice belong to different students' USING ERRCODE = '23514', CONSTRAINT = 'allocation_scope';
  END IF;
  IF NEW.amount_minor > 0 THEN
    IF p.status <> 'CONFIRMED' THEN
      RAISE EXCEPTION 'only confirmed payments can be allocated' USING ERRCODE = '42501', CONSTRAINT = 'allocation_payment_state';
    END IF;
    IF inv.status = 'VOID' THEN
      RAISE EXCEPTION 'invoice is void' USING ERRCODE = '42501', CONSTRAINT = 'invoice_void_closed';
    END IF;
  ELSE
    SELECT payment_id INTO rv FROM payment_reversals WHERE id = NEW.reversal_id;
    IF rv.payment_id IS DISTINCT FROM NEW.payment_id THEN
      RAISE EXCEPTION 'reversal belongs to another payment' USING ERRCODE = '23514', CONSTRAINT = 'allocation_scope';
    END IF;
    SELECT COALESCE(sum(amount_minor), 0) INTO item_alloc FROM payment_allocations
     WHERE payment_id = NEW.payment_id AND invoice_item_id = NEW.invoice_item_id;
    IF item_alloc < 0 THEN
      RAISE EXCEPTION 'cannot reverse more than was allocated' USING ERRCODE = '23514', CONSTRAINT = 'allocation_overflow';
    END IF;
  END IF;
  SELECT COALESCE(sum(amount_minor), 0) INTO total FROM payment_allocations WHERE payment_id = NEW.payment_id;
  IF total > p.amount_minor THEN
    RAISE EXCEPTION 'allocations exceed the payment amount' USING ERRCODE = '23514', CONSTRAINT = 'allocation_overflow';
  END IF;
  -- invoice_items_paid_range rejects over-allocation of an item.
  UPDATE invoice_items SET paid_minor = paid_minor + NEW.amount_minor WHERE id = NEW.invoice_item_id;
  RETURN NULL;
END $$;
CREATE TRIGGER payment_allocations_apply AFTER INSERT ON payment_allocations FOR EACH ROW EXECUTE FUNCTION app_allocation_apply();

-- ── Reversals (FR-067): full reversal of a confirmed payment, once ──────────────
CREATE FUNCTION app_reversal_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p record;
BEGIN
  SELECT status, amount_minor INTO p FROM payments WHERE id = NEW.payment_id;
  IF p.status <> 'CONFIRMED' THEN
    RAISE EXCEPTION 'only a confirmed payment can be reversed' USING ERRCODE = '42501', CONSTRAINT = 'payment_transition';
  END IF;
  IF NEW.amount_minor <> p.amount_minor THEN
    RAISE EXCEPTION 'reversal amount must equal the payment amount' USING ERRCODE = '23514', CONSTRAINT = 'reversal_amount';
  END IF;
  IF app_current_user_id() IS NOT NULL AND NEW.reversed_by_id IS DISTINCT FROM app_current_user_id() THEN
    RAISE EXCEPTION 'reversed_by must be the current user' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_reversals_guard BEFORE INSERT ON payment_reversals FOR EACH ROW EXECUTE FUNCTION app_reversal_guard();

CREATE FUNCTION app_receipt_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT status FROM payments WHERE id = NEW.payment_id) <> 'CONFIRMED' THEN
    RAISE EXCEPTION 'receipts are issued only for confirmed payments' USING ERRCODE = '42501', CONSTRAINT = 'allocation_payment_state';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER receipts_guard BEFORE INSERT ON receipts FOR EACH ROW EXECUTE FUNCTION app_receipt_guard();

-- ── Commit-time reconciliation: the books must balance ─────────────────────────
CREATE FUNCTION app_payment_balance_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid uuid; p record; total bigint; n_rev int;
BEGIN
  pid := CASE WHEN TG_TABLE_NAME = 'payments' THEN NEW.id ELSE NEW.payment_id END;
  SELECT status, amount_minor INTO p FROM payments WHERE id = pid;
  SELECT COALESCE(sum(amount_minor), 0) INTO total FROM payment_allocations WHERE payment_id = pid;
  SELECT count(*) INTO n_rev FROM payment_reversals WHERE payment_id = pid;
  IF p.status IN ('PENDING', 'FAILED') AND (total <> 0 OR EXISTS (SELECT 1 FROM payment_allocations WHERE payment_id = pid)) THEN
    RAISE EXCEPTION 'an unconfirmed payment cannot carry allocations' USING ERRCODE = '23514', CONSTRAINT = 'payment_balance';
  ELSIF p.status = 'CONFIRMED' AND (n_rev <> 0 OR total < 0 OR total > p.amount_minor) THEN
    RAISE EXCEPTION 'confirmed payment allocations are out of balance' USING ERRCODE = '23514', CONSTRAINT = 'payment_balance';
  ELSIF p.status = 'REVERSED' AND (n_rev <> 1 OR total <> 0) THEN
    RAISE EXCEPTION 'a reversed payment must net to zero' USING ERRCODE = '23514', CONSTRAINT = 'payment_balance';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER payments_balance AFTER INSERT OR UPDATE ON payments DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app_payment_balance_check();
CREATE CONSTRAINT TRIGGER payment_allocations_balance AFTER INSERT ON payment_allocations DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app_payment_balance_check();
CREATE CONSTRAINT TRIGGER payment_reversals_balance AFTER INSERT ON payment_reversals DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app_payment_balance_check();

-- ── Grants ─────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shikkhadesk_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON fee_structures, fee_structure_items TO shikkhadesk_app;
    GRANT SELECT, INSERT, UPDATE ON fee_types, invoices, invoice_items, concessions, payments TO shikkhadesk_app;   -- no DELETE (BR-011)
    GRANT SELECT, INSERT ON payment_allocations, receipts, payment_reversals TO shikkhadesk_app;                  -- append-only
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shikkhadesk_control') THEN
    -- Public receipt verification and gateway webhooks resolve the tenant from a receipt code / merchant ref.
    GRANT SELECT ON receipts, payments TO shikkhadesk_control;
    GRANT SELECT (id, tenant_id, student_no, full_name) ON students TO shikkhadesk_control;
  END IF;
END $$;
