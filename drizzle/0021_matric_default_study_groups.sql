-- StackLyra Edu: Seed default Pakistan Matric (BISE) study groups for existing 9th & 10th classes
-- Backfills `Biology Science`, `Computer Science`, and `Arts` on any Matric class
-- (9th / 10th / Pre-9th / Grade IX-X / SSC / Matric) that currently has no study groups,
-- without modifying classes that already have custom study groups configured.

INSERT INTO public.study_groups (tenant_id, class_id, name)
SELECT c.tenant_id, c.id, g.name
FROM public.classes c
CROSS JOIN (
  VALUES
    ('Biology Science'),
    ('Computer Science'),
    ('Arts')
) AS g(name)
WHERE (
  c.name ~* '^\s*(pre[-\s]*)?((class|grade|std|standard)\s*)?(9|10|9th|10th|ix|x)($|[^a-z0-9])'
  OR c.name ~* '(^|[^a-z0-9])(9th|10th|matric|matriculation|ssc)($|[^a-z0-9])'
  OR c.name ~* '(^|[^a-z0-9])(class|grade|std|standard)\s*(9|10|ix|x)($|[^a-z0-9])'
)
AND NOT EXISTS (
  SELECT 1
  FROM public.study_groups sg
  WHERE sg.tenant_id = c.tenant_id
    AND sg.class_id = c.id
)
ON CONFLICT DO NOTHING;
