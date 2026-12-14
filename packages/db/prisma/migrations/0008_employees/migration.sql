-- AlterTable
ALTER TABLE "users" ADD COLUMN     "address" TEXT,
ADD COLUMN     "department" TEXT,
ADD COLUMN     "designation" TEXT,
ADD COLUMN     "emergency_contact" TEXT,
ADD COLUMN     "employee_code" TEXT,
ADD COLUMN     "employment_type" TEXT,
ADD COLUMN     "hr_notes" TEXT,
ADD COLUMN     "joined_on" DATE,
ADD COLUMN     "monthly_salary" DECIMAL(14,2),
ADD COLUMN     "nid" TEXT;

