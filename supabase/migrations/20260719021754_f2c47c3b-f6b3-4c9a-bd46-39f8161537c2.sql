
CREATE OR REPLACE FUNCTION public.tg_organizations_ensure_slug()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE base text; candidate text; n int := 0;
BEGIN
  IF NEW.slug IS NULL OR length(trim(NEW.slug)) = 0 THEN
    base := lower(regexp_replace(coalesce(NEW.name,''), '[^a-zA-Z0-9]+', '-', 'g'));
    base := trim(both '-' from base);
    IF length(base) = 0 THEN base := 'org'; END IF;
    candidate := base;
    WHILE EXISTS (SELECT 1 FROM public.organizations WHERE slug = candidate AND id <> NEW.id) LOOP
      n := n + 1;
      candidate := base || '-' || n::text;
    END LOOP;
    NEW.slug := candidate;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS organizations_ensure_slug ON public.organizations;
CREATE TRIGGER organizations_ensure_slug
BEFORE INSERT OR UPDATE OF slug, name ON public.organizations
FOR EACH ROW EXECUTE FUNCTION public.tg_organizations_ensure_slug();

CREATE UNIQUE INDEX IF NOT EXISTS organizations_slug_key ON public.organizations (slug);
