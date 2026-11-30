-- New enum values must be committed before anything (constraints below) can use them.
ALTER TYPE "EmploymentStatus" ADD VALUE IF NOT EXISTS 'SUSPENDED' BEFORE 'RESIGNED';
ALTER TYPE "EmploymentStatus" ADD VALUE IF NOT EXISTS 'ARCHIVED';
ALTER TYPE "InvitationKind" ADD VALUE IF NOT EXISTS 'EMPLOYEE';
