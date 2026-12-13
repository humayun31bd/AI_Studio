-- Admin-editable integration keys (encrypted)
CREATE TABLE "integration_settings" (
    "key" TEXT NOT NULL,
    "value_enc" TEXT NOT NULL,
    "updated_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "integration_settings_pkey" PRIMARY KEY ("key")
);
