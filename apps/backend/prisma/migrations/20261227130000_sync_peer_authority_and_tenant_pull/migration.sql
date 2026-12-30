-- Two sync-peer holes closed: tenant filtering on pull, and peer-writable
-- account authority.
--
-- 1) sync_changes had no tenant, so pull() could only answer "every change on
--    this server". A peer holding the shared SYNC_API_KEY therefore received
--    other restaurants' orders, payments and customers on a shared install.
--    The tenant is resolved once at capture time (the trigger still has OLD on
--    a delete, which a read-time lookup could not recover) and filtered on the
--    way out. NULL keeps its meaning: "no tenant path" — the global tables
--    (permissions, gateway_webhook_events) plus any log row captured before
--    this migration that cannot be resolved any more.
ALTER TABLE "sync_changes" ADD COLUMN IF NOT EXISTS "tenant" TEXT;

-- Backfill what is still resolvable. A DELETE row carries no row of its own,
-- and a row removed by a cascade loses its parent branch before the child
-- trigger fires — so fall back to the most recent tenant recorded for the same
-- (table, primary key). Only rows with no history at all (the global tables)
-- stay NULL, which is what the "global" branch of the pull filter is for.
UPDATE "sync_changes" c
   SET "tenant" = COALESCE(
         sync_tenant_of(c."tbl", c."row"),
         (SELECT p."tenant" FROM "sync_changes" p
           WHERE p."tbl" = c."tbl" AND p."pkKey" = c."pkKey" AND p."tenant" IS NOT NULL
           ORDER BY p."seq" DESC LIMIT 1))
 WHERE c."tenant" IS NULL;

CREATE INDEX IF NOT EXISTS "sync_changes_tenant_seq_idx"
  ON "sync_changes" ("tenant", "seq");

-- Capture writes the tenant in the same statement as the row.
CREATE OR REPLACE FUNCTION sync_log_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  origin text := coalesce(current_setting('app.sync_origin', true), '');
  en boolean;
  rec jsonb;
  pkv jsonb := '{}';
  c text;
  ts timestamptz;
  ten text;
BEGIN
  IF origin = '__skip' THEN RETURN NULL; END IF;
  SELECT enabled INTO en FROM sync_state WHERE id = 1;
  IF NOT coalesce(en, false) THEN RETURN NULL; END IF;
  IF TG_OP = 'DELETE' THEN rec := to_jsonb(OLD); ELSE rec := to_jsonb(NEW); END IF;
  rec := sync_clean_row(TG_TABLE_NAME, rec);
  FOREACH c IN ARRAY TG_ARGV LOOP
    pkv := pkv || jsonb_build_object(c, rec -> c);
  END LOOP;
  ts := coalesce(nullif(current_setting('app.sync_ts', true), '')::timestamptz, clock_timestamp());
  -- Resolve the tenant from the row itself. A DELETE (especially one reached
  -- through a cascade, where the parent branch is already gone) has no path
  -- left, so reuse the tenant this row was last logged under. Without that,
  -- such a change would read as "global" and be pulled by every peer.
  ten := sync_tenant_of(TG_TABLE_NAME, rec);
  IF ten IS NULL THEN
    SELECT sc.tenant INTO ten FROM sync_changes sc
     WHERE sc.tbl = TG_TABLE_NAME AND sc."pkKey" = pkv::text AND sc.tenant IS NOT NULL
     ORDER BY sc.seq DESC LIMIT 1;
  END IF;
  INSERT INTO sync_changes (tbl, pk, "pkKey", op, row, ts, origin, tenant)
  VALUES (TG_TABLE_NAME, sync_clean_row(TG_TABLE_NAME, pkv), pkv::text,
          CASE WHEN TG_OP = 'DELETE' THEN 'D' ELSE 'U' END,
          CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE rec END,
          ts, CASE WHEN origin = '' THEN 'local' ELSE origin END,
          ten);
  RETURN NULL;
END $$;

-- sync_seed writes the first copy of every row on a fresh install; it must
-- stamp the tenant too, or every seeded row would read as "global".
CREATE OR REPLACE FUNCTION sync_seed() RETURNS void
LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.oid, c.relname,
           (SELECT string_agg(format('%L, t.%I', a.attname, a.attname), ',' ORDER BY a.attnum)
              FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum = ANY (k.conkey)) AS pkexpr
      FROM pg_class c JOIN pg_constraint k ON k.conrelid = c.oid AND k.contype = 'p'
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND sync_is_synced_table(c.relname)
  LOOP
    EXECUTE format(
      'INSERT INTO sync_changes (tbl, pk, "pkKey", op, row, ts, origin, tenant)
         SELECT %L, jsonb_build_object(%s), jsonb_build_object(%s)::text, ''U'', to_jsonb(t), ''epoch'', ''seed'', sync_tenant_of(%L, to_jsonb(t)) FROM %I t',
      r.relname, r.pkexpr, r.pkexpr, r.relname, r.relname);
  END LOOP;
  UPDATE sync_state SET seeded = true WHERE id = 1;
END $$;

-- 2) Account authority is not peer-writable. A device holding the shared key
--    could push its own users row with the OWNER roleId (and the upsert below
--    rewrote every column) or set isActive=false on the owner to lock them out.
--    The server now keeps roleId / isActive / restaurantId of an EXISTING user
--    row, and refuses peer changes to the tables that define what a role may do.
--    A new account still syncs (so a device adopts them) and arrives with the
--    unusable password hash from sync_prepare_row, so it cannot log in until an
--    owner sets a password on that install.
--
--    Enforced in SyncService.holdPeerAuthority (backend/src/sync/sync.service.ts)
--    because the rule needs the stored row and a readable conflict reason.
