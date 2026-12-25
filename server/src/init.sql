CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION available_connection_name(base_name TEXT)
RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE
  candidate TEXT := base_name;
  suffix INTEGER := 1;
BEGIN
  WHILE EXISTS (SELECT FROM connections WHERE name = candidate) LOOP
    suffix := suffix + 1;
    candidate := base_name || ' (' || suffix || ')';
  END LOOP;
  RETURN candidate;
END;
$$;

CREATE OR REPLACE FUNCTION available_connection_slug(connection_name TEXT, connection_id UUID, uuid_pattern TEXT)
RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE
  base_slug TEXT := coalesce(nullif(trim(both '-' from
    regexp_replace(lower(connection_name COLLATE "C"), '[^a-z0-9_]+', '-', 'g')
  ), ''), 'connection');
  candidate TEXT := base_slug;
  suffix INTEGER := 1;
BEGIN
  WHILE (candidate ~ uuid_pattern AND candidate <> connection_id::text)
     OR EXISTS (SELECT FROM connections WHERE id <> connection_id AND url_path = candidate) LOOP
    suffix := suffix + 1;
    candidate := base_slug || '-' || suffix;
  END LOOP;
  RETURN candidate;
END;
$$;
