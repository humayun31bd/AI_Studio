-- AlterTable
ALTER TABLE "render_jobs" ADD COLUMN     "created_by" UUID,
ADD COLUMN     "job_id" UUID,
ALTER COLUMN "asset_version_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "script_versions" ADD COLUMN     "note" TEXT;

-- AlterTable
ALTER TABLE "scripts" ADD COLUMN     "created_by" UUID;

-- CreateIndex
CREATE INDEX "render_jobs_org_id_job_id_created_at_idx" ON "render_jobs"("org_id", "job_id", "created_at");

