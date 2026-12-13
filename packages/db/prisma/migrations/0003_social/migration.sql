-- AlterTable
ALTER TABLE "channel_accounts" ADD COLUMN     "checked_at" TIMESTAMP(3),
ADD COLUMN     "created_by" UUID,
ADD COLUMN     "handle" TEXT,
ADD COLUMN     "last_error" TEXT,
ADD COLUMN     "meta" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'active';

-- AlterTable
ALTER TABLE "publications" ADD COLUMN     "last_error" TEXT,
ADD COLUMN     "metrics_at" TIMESTAMP(3),
ADD COLUMN     "post_id" UUID,
ALTER COLUMN "job_id" DROP NOT NULL,
ALTER COLUMN "asset_version_id" DROP NOT NULL,
ALTER COLUMN "sha256" DROP NOT NULL;

-- CreateTable
CREATE TABLE "social_posts" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "job_id" UUID,
    "name" TEXT NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "yt_title" TEXT,
    "first_comment" TEXT,
    "media" JSONB NOT NULL DEFAULT '[]',
    "ai_generated" BOOLEAN NOT NULL DEFAULT false,
    "needs_client_approval" BOOLEAN NOT NULL DEFAULT true,
    "campaign" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "scheduled_at" TIMESTAMP(3),
    "approved_at" TIMESTAMP(3),
    "approved_by" UUID,
    "approved_hash" TEXT,
    "client_approved_by" UUID,
    "client_approved_at" TIMESTAMP(3),
    "last_comment" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "social_posts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "social_posts_org_id_scheduled_at_idx" ON "social_posts"("org_id", "scheduled_at");

-- CreateIndex
CREATE INDEX "social_posts_org_id_status_idx" ON "social_posts"("org_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "channel_accounts_org_id_provider_external_id_key" ON "channel_accounts"("org_id", "provider", "external_id");

-- AddForeignKey
ALTER TABLE "publications" ADD CONSTRAINT "publications_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "social_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publications" ADD CONSTRAINT "publications_channel_account_id_fkey" FOREIGN KEY ("channel_account_id") REFERENCES "channel_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "metric_snapshots" ADD CONSTRAINT "metric_snapshots_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "publications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

