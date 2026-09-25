-- Ministry plan: a church's own crisis contact, shown to its members on the
-- crisis screen. Routes the member to the church's care line; it never tells
-- the church which member is in crisis. Spurious pgvector DROP INDEX stripped.


-- CreateTable
CREATE TABLE "church_crisis_contacts" (
    "id" UUID NOT NULL,
    "churchId" UUID NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(40),
    "url" VARCHAR(300),
    "detail" VARCHAR(200),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "church_crisis_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "church_crisis_contacts_churchId_active_idx" ON "church_crisis_contacts"("churchId", "active");

-- AddForeignKey
ALTER TABLE "church_crisis_contacts" ADD CONSTRAINT "church_crisis_contacts_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "churches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

