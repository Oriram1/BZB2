-- Performers and publishers both start at 14. Registration and the public
-- privacy policy read these values. In either role, anyone under 18 still needs
-- an approved guardian (private.guardian_required, private.participation_allowed).
UPDATE private.role_age_limits SET min_age = 14 WHERE role IN ('bee', 'tasker');
