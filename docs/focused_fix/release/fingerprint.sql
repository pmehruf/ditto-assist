-- Read-only "fingerprint" of the whole database: row count + content hash of every table in the public schema,
-- plus one overall line. Run it in the Neon SQL Editor on PRODUCTION and on the BACKUP branch (pick the branch in
-- the editor's branch selector). The backup is a faithful copy only if the "== ALL TABLES ==" lines are identical.
-- It only reads (SELECT); it changes nothing. Takes a few seconds.
-- Used on 21 Nov 2026 for pre-focused-fix-20261121-2355: both gave 136105 rows, hash 395af417d4a25596436cfd098a3ec109.
-- Note: production keeps changing (advisor searches, AI usage logs), so compare the two runs within a minute or two,
-- right after creating the backup branch.
WITH t AS (
  SELECT c.relname AS tbl
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
), f AS (
  SELECT tbl,
    (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', tbl), false, true, '')))[1]::text::bigint AS row_count,
    (xpath('/row/h/text()', query_to_xml(format('select md5(coalesce(string_agg(md5(x::text), '','' order by md5(x::text)), '''')) as h from public.%I x', tbl), false, true, '')))[1]::text AS content_hash
  FROM t
)
SELECT tbl, row_count, content_hash FROM f
UNION ALL
SELECT '== ALL TABLES ==', sum(row_count), md5(string_agg(tbl || ':' || row_count || ':' || content_hash, '|' ORDER BY tbl)) FROM f
ORDER BY 1;
