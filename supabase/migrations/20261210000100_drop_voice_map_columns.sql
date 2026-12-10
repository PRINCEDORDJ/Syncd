-- ============================================================================
-- Remove the voice map feature.
-- Writing instructions (profiles.writing_instructions) replace the structured
-- voice map + legacy free-form voice notes, so both columns are dropped.
-- DESTRUCTIVE: any stored voice profiles / voice notes are permanently lost.
-- ============================================================================

ALTER TABLE public.profiles
  DROP COLUMN IF EXISTS voice_profile,
  DROP COLUMN IF EXISTS voice_notes;
