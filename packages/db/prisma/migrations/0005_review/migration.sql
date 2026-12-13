-- AlterTable
ALTER TABLE "asset_versions" ADD COLUMN     "note" TEXT;

-- AlterTable
ALTER TABLE "review_comments" ADD COLUMN     "drawing" JSONB;

-- AlterTable
ALTER TABLE "review_rounds" ADD COLUMN     "note" TEXT;

-- CreateTable
CREATE TABLE "delivery_packs" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "version_ids" UUID[],
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "download_count" INTEGER NOT NULL DEFAULT 0,
    "last_download_at" TIMESTAMP(3),
    "created_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_packs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "delivery_packs_token_hash_key" ON "delivery_packs"("token_hash");

-- CreateIndex
CREATE INDEX "delivery_packs_job_id_idx" ON "delivery_packs"("job_id");

-- CreateIndex
CREATE INDEX "review_rounds_asset_version_id_kind_idx" ON "review_rounds"("asset_version_id", "kind");

