


-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "target_invoice_id" UUID;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenant_id_target_invoice_id_fkey" FOREIGN KEY ("tenant_id", "target_invoice_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- target_invoice_id is part of the immutable payment details and must belong to the payer.
CREATE OR REPLACE FUNCTION app_payment_target_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.target_invoice_id IS DISTINCT FROM OLD.target_invoice_id THEN
    RAISE EXCEPTION 'payment details are immutable' USING ERRCODE = '42501', CONSTRAINT = 'payment_immutable';
  END IF;
  IF NEW.target_invoice_id IS NOT NULL AND (SELECT student_id FROM invoices WHERE id = NEW.target_invoice_id) IS DISTINCT FROM NEW.student_id THEN
    RAISE EXCEPTION 'invoice belongs to another student' USING ERRCODE = '23514', CONSTRAINT = 'payment_scope';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payments_target_guard BEFORE INSERT OR UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION app_payment_target_guard();
