-- Preserve the actual previous template, even if staff customized it.
-- Invitations already issued have their own signed or pending snapshot.
CREATE TABLE private.guardian_template_before_20261219 AS
  SELECT terms, version, now() AS archived_at FROM private.guardian_policy WHERE singleton;
ALTER TABLE private.guardian_template_before_20261219 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.guardian_template_before_20261219 FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  wording CONSTANT text := $terms$כהורה או כאפוטרופוס, אני מאשר/ת את השתתפות הקטין בפלטפורמה ומתחייב/ת להשגיח עליו באופן סביר בהתאם לגילו, לבגרותו ולאופי המטלות. אני מתחייב/ת להדריך את הקטין בנוגע לכללי הבטיחות והשימוש בפלטפורמה. אין באישור שלי כדי לגרוע מאחריות החברה, מציע המטלה או כל גורם אחר לפי דין.$terms$;
BEGIN
  UPDATE private.guardian_policy SET terms=wording, version=version+1
    WHERE singleton AND terms IS DISTINCT FROM wording;
END $$;
