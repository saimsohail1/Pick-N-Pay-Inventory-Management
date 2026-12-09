-- Safe for deploy: convert discard snapshot column from Postgres OID LOB to TEXT.
-- Hibernate @Lob previously mapped this as oid; app now expects TEXT JSON.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'kitchen_order_discard_logs'
      AND column_name = 'order_snapshot_json'
      AND data_type = 'oid'
  ) THEN
    ALTER TABLE kitchen_order_discard_logs
      ALTER COLUMN order_snapshot_json TYPE TEXT
      USING CASE
        WHEN order_snapshot_json IS NULL THEN NULL
        ELSE convert_from(lo_get(order_snapshot_json), 'UTF8')
      END;
  END IF;
END $$;
