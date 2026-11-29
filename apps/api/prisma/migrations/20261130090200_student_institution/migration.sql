
-- AlterTable
ALTER TABLE "students" ADD COLUMN     "institution_id" UUID NOT NULL;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_tenant_id_institution_id_fkey" FOREIGN KEY ("tenant_id", "institution_id") REFERENCES "institutions"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

