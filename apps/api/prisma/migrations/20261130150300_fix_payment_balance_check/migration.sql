-- PL/pgSQL resolves NEW.<field> per row type: branch with IF so the payments table never
-- evaluates NEW.payment_id (and the allocation/reversal tables never evaluate NEW.id as the payment).
CREATE OR REPLACE FUNCTION app_payment_balance_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid uuid; p record; total bigint; n_alloc int; n_rev int;
BEGIN
  IF TG_TABLE_NAME = 'payments' THEN
    pid := NEW.id;
  ELSE
    pid := NEW.payment_id;
  END IF;
  SELECT status, amount_minor INTO p FROM payments WHERE id = pid;
  SELECT COALESCE(sum(amount_minor), 0), count(*) INTO total, n_alloc FROM payment_allocations WHERE payment_id = pid;
  SELECT count(*) INTO n_rev FROM payment_reversals WHERE payment_id = pid;
  IF p.status IN ('PENDING', 'FAILED') AND n_alloc <> 0 THEN
    RAISE EXCEPTION 'an unconfirmed payment cannot carry allocations' USING ERRCODE = '23514', CONSTRAINT = 'payment_balance';
  ELSIF p.status = 'CONFIRMED' AND (n_rev <> 0 OR total < 0 OR total > p.amount_minor) THEN
    RAISE EXCEPTION 'confirmed payment allocations are out of balance' USING ERRCODE = '23514', CONSTRAINT = 'payment_balance';
  ELSIF p.status = 'REVERSED' AND (n_rev <> 1 OR total <> 0) THEN
    RAISE EXCEPTION 'a reversed payment must net to zero' USING ERRCODE = '23514', CONSTRAINT = 'payment_balance';
  END IF;
  RETURN NULL;
END $$;
