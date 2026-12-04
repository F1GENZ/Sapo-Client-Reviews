-- CreateTable
CREATE TABLE "ai_highlights" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop_id" TEXT NOT NULL,
    "store_domain" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "input_hash" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "pros" JSONB NOT NULL,
    "cons" JSONB NOT NULL,
    "review_count" INTEGER NOT NULL DEFAULT 0,
    "model" TEXT NOT NULL,
    "attempted_at" TIMESTAMP(3) NOT NULL,
    "generated_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_highlights_shop_id_product_id_key" ON "ai_highlights"("shop_id", "product_id");

-- CreateIndex
CREATE INDEX "ai_highlights_shop_id_generated_at_idx" ON "ai_highlights"("shop_id", "generated_at");
