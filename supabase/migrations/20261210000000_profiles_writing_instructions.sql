-- ============================================================================
-- Writing instructions — user-stated memory for how Syncd writes their posts.
-- A single free-text field applied to every draft Syncd generates for the user.
-- Unlike voice mapping (voice_profile / voice_notes, Studio & Teams only), this
-- works on every plan, including Free. Empty string means the feature is off.
-- Ownership stays with the existing profiles RLS (owner-only SELECT/UPDATE).
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS writing_instructions TEXT NOT NULL DEFAULT ''
  CONSTRAINT profiles_writing_instructions_len
  CHECK (char_length(writing_instructions) <= 1500);

COMMENT ON COLUMN public.profiles.writing_instructions IS
  'User-stated writing rules (tone, audience, preferences) applied to every post generation. Empty disables the feature.';
