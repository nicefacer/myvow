-- Sermon storage keys move to the church-scoped layout.
--
-- Storage moved from Contabo Object Storage to Azure Blob Storage, and the key
-- layout moved with it:
--   before  sermons/{churchId}/{sermonId}/{file}
--   after   churches/{churchId}/sermons/{sermonId}/{file}
-- The Azure Functions pipeline reads the church and sermon from the new shape,
-- and a church prefix first lets access and lifecycle rules be scoped per
-- church. src/lib/storage/blob.ts also maps an old key to the new one when it
-- is used, so a row this statement does not reach still resolves.
--
-- Only rows whose key names the row's own church and sermon are rewritten. A
-- key that names another church is left as it is: blob.ts refuses to use a key
-- that does not belong to the sermon, and rewriting it here would hide the
-- inconsistency rather than surface it.
--
-- Data only; no schema change. Idempotent: a rewritten key no longer matches.
-- Object bytes are not moved by SQL. No sermon object was ever written to
-- Contabo (the repository never had credentials for it); if one had been, it
-- would need copying to the new key before this deploy (docs/sermon-ingestion.md).

UPDATE "sermons"
SET "storageKey" = regexp_replace(
      "storageKey",
      '^sermons/([0-9a-f-]{36})/([0-9a-f-]{36})/([^/]+)$',
      'churches/\1/sermons/\2/\3'
    ),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "storageKey" ~ '^sermons/[0-9a-f-]{36}/[0-9a-f-]{36}/[^/]+$'
  AND split_part("storageKey", '/', 2) = "churchId"::text
  AND split_part("storageKey", '/', 3) = "id"::text;
