-- Sync must not let one tenant write another tenant's rows.
--
-- sync_changes is one shared log for the whole database, and push() applied a
-- peer's change by table + primary key alone. On a server hosting several
-- restaurants (ALLOW_PUBLIC_SIGNUP) any enrolled device holding the single
-- SYNC_API_KEY could therefore upsert or delete rows of every other
-- restaurant. Credential scrubbing (20261213230000) protected secret columns,
-- not tenancy.
--
-- sync_tenant_of() answers "which restaurant owns this row?" from the row
-- itself, walking the real foreign keys: a direct restaurantId, a branchId
-- (branches.restaurantId), or a chain of single-column foreign keys up to a
-- table that has one. It returns NULL when no path exists, and the caller
-- treats NULL as "not provably mine" — fail closed.
CREATE OR REPLACE FUNCTION sync_tenant_of(t text, r jsonb, depth int DEFAULT 0)
RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE
  v     text;
  v_row jsonb;
  rec   record;
BEGIN
  IF r IS NULL OR depth > 6 THEN
    RETURN NULL;
  END IF;

  -- The restaurant table is its own tenant.
  IF t = 'restaurants' THEN
    RETURN NULLIF(r ->> 'id', '');
  END IF;

  -- A denormalized restaurant column is authoritative.
  IF EXISTS (
    SELECT 1 FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
     WHERE c.relname = t AND a.attname = 'restaurantId'
       AND a.attnum > 0 AND NOT a.attisdropped
  ) THEN
    RETURN NULLIF(r ->> 'restaurantId', '');
  END IF;

  -- Otherwise a branch column resolves through branches.
  IF EXISTS (
    SELECT 1 FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
     WHERE c.relname = t AND a.attname = 'branchId'
       AND a.attnum > 0 AND NOT a.attisdropped
  ) THEN
    SELECT b."restaurantId" INTO v
      FROM branches b
     WHERE b.id = NULLIF(r ->> 'branchId', '');
    IF v IS NOT NULL THEN
      RETURN v;
    END IF;
  END IF;

  -- Otherwise follow each single-column foreign key, one level down.
  -- conkey/confkey are PAIRED positionally: conkey[1] is the column here,
  -- confkey[1] the column it points at. Matching both against conkey (as a
  -- first draft did) maps to whatever column happens to share the attnum in
  -- the referenced table — order_items.orderId resolved to orders.branchId
  -- and the answer came back as an order id instead of a restaurant.
  FOR rec IN
    SELECT a.attname  AS col,
           rc.relname AS reftbl,
           ra.attname AS refcol
      FROM pg_constraint k
      JOIN pg_class c   ON c.oid = k.conrelid
      JOIN pg_class rc  ON rc.oid = k.confrelid
      JOIN pg_attribute a  ON a.attrelid = c.oid  AND a.attnum = k.conkey[1]
      JOIN pg_attribute ra ON ra.attrelid = rc.oid AND ra.attnum = k.confkey[1]
     WHERE k.contype = 'f'
       AND c.relname = t
       AND array_length(k.conkey, 1) = 1
       AND c.relnamespace = 'public'::regnamespace
  LOOP
    IF rec.refcol IS NULL OR rec.col IS NULL THEN
      CONTINUE;
    END IF;
    -- Fetch the REAL referenced row, not a synthetic {key: value} stub: the
    -- next level needs its own columns (orders.branchId) to answer. Passing
    -- only the key made every two-hop path return NULL.
    v_row := NULL;
    EXECUTE format(
      'SELECT to_jsonb(x) FROM %I x WHERE x.%I = $1 LIMIT 1',
      rec.reftbl,
      rec.refcol
    ) INTO v_row USING (r ->> rec.col);
    IF v_row IS NULL THEN
      CONTINUE;
    END IF;
    v := sync_tenant_of(rec.reftbl, v_row, depth + 1);
    IF v IS NOT NULL THEN
      RETURN v;
    END IF;
  END LOOP;

  RETURN NULL;
END $$;
