-- ============================================================================
-- R2-backed video media, upload reservations, and transactional quota updates
-- ============================================================================

-- Preserve legacy videos that live inline / on Supabase and record their
-- storage provider. The original payload is kept verbatim for existing readers.
UPDATE public.drafts d
SET videos = (
  SELECT COALESCE(
    jsonb_agg(
      CASE
        WHEN jsonb_typeof(v) = 'object' AND NOT (v ? 'storage_provider')
          THEN v || jsonb_build_object('storage_provider', 'supabase')
        ELSE v
      END
      ORDER BY ord
    ),
    '[]'::jsonb
  )
  FROM jsonb_array_elements(d.videos) WITH ORDINALITY AS t(v, ord)
)
WHERE jsonb_typeof(d.videos) = 'array'
  AND jsonb_array_length(d.videos) > 0;

CREATE TABLE public.media_assets (
  id                  UUID PRIMARY KEY,
  workspace_id        UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  draft_id            UUID REFERENCES public.drafts(id) ON DELETE SET NULL,
  created_by          UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  kind                TEXT NOT NULL DEFAULT 'video' CHECK (kind = 'video'),
  provider            TEXT NOT NULL CHECK (provider IN ('r2', 'supabase')),
  storage_key         TEXT,
  bucket              TEXT,
  original_name       TEXT NOT NULL,
  declared_mime       TEXT NOT NULL,
  verified_mime       TEXT,
  declared_size       BIGINT NOT NULL CHECK (declared_size > 0),
  size_bytes          BIGINT,
  status              TEXT NOT NULL CHECK (
                        status IN ('uploading', 'ready', 'delete_pending', 'deleted', 'failed')
                      ),
  bytes_counted       BOOLEAN NOT NULL DEFAULT false,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_at         TIMESTAMPTZ,
  deleted_at          TIMESTAMPTZ,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (provider <> 'r2' OR storage_key IS NOT NULL)
);

CREATE INDEX media_assets_workspace_idx
  ON public.media_assets (workspace_id, status, created_at DESC);
CREATE INDEX media_assets_draft_idx
  ON public.media_assets (draft_id)
  WHERE draft_id IS NOT NULL;

CREATE TABLE public.media_upload_sessions (
  id                  UUID PRIMARY KEY,
  asset_id            UUID NOT NULL REFERENCES public.media_assets(id) ON DELETE CASCADE,
  workspace_id        UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_by          UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  storage_key         TEXT NOT NULL,
  upload_type         TEXT NOT NULL CHECK (upload_type IN ('single', 'multipart')),
  r2_upload_id        TEXT,
  part_size           BIGINT,
  total_parts         INTEGER,
  reserved_bytes      BIGINT NOT NULL CHECK (reserved_bytes > 0),
  status              TEXT NOT NULL CHECK (
                        status IN ('active', 'completing', 'completed', 'aborted', 'expired')
                      ),
  expires_at          TIMESTAMPTZ NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at        TIMESTAMPTZ
);

CREATE INDEX media_upload_sessions_workspace_active_idx
  ON public.media_upload_sessions (workspace_id, status, expires_at);
CREATE INDEX media_upload_sessions_asset_idx
  ON public.media_upload_sessions (asset_id);

ALTER TABLE public.media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_upload_sessions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.media_assets FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.media_upload_sessions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.media_assets TO service_role;
GRANT ALL ON public.media_upload_sessions TO service_role;

-- ============================================================================
-- Storage quota: one lock covers inline draft media and R2 video reservations
-- ============================================================================

CREATE OR REPLACE FUNCTION public.workspace_storage_limit(p_plan public.plan_tier)
RETURNS BIGINT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_plan
    WHEN 'trial'  THEN 209715200::bigint
    WHEN 'studio' THEN 5368709120::bigint
    WHEN 'teams'  THEN 21474836480::bigint
    ELSE 209715200::bigint
  END;
$$;

REVOKE ALL ON FUNCTION public.workspace_storage_limit(public.plan_tier) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workspace_storage_limit(public.plan_tier) TO service_role;

CREATE OR REPLACE FUNCTION public.sync_draft_storage()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_delta bigint := 0;
  v_ws uuid;
  v_uid uuid;
  v_plan public.plan_tier;
  v_limit bigint;
  v_used bigint;
  v_reserved bigint;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_delta := COALESCE(NEW.media_bytes, 0);
    v_ws := NEW.workspace_id;
    v_uid := NEW.user_id;
  ELSIF TG_OP = 'UPDATE' THEN
    v_delta := COALESCE(NEW.media_bytes, 0) - COALESCE(OLD.media_bytes, 0);
    v_ws := NEW.workspace_id;
    v_uid := NEW.user_id;
  ELSIF TG_OP = 'DELETE' THEN
    v_delta := -COALESCE(OLD.media_bytes, 0);
    v_ws := OLD.workspace_id;
    v_uid := OLD.user_id;
  END IF;

  IF v_ws IS NULL OR v_delta = 0 THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.workspaces WHERE id = v_ws) THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;

  INSERT INTO public.user_storage (workspace_id, bytes_used, updated_at)
    VALUES (v_ws, 0, now())
    ON CONFLICT (workspace_id) DO NOTHING;

  SELECT bytes_used INTO v_used
  FROM public.user_storage
  WHERE workspace_id = v_ws
  FOR UPDATE;

  IF v_delta > 0 AND (v_uid IS NULL OR NOT public.has_role(v_uid, 'admin')) THEN
    v_plan := public.get_workspace_plan(v_ws);
    v_limit := public.workspace_storage_limit(v_plan);
    SELECT COALESCE(SUM(reserved_bytes), 0) INTO v_reserved
    FROM public.media_upload_sessions
    WHERE workspace_id = v_ws
      AND status IN ('active', 'completing');

    IF (COALESCE(v_used, 0) + COALESCE(v_reserved, 0) + v_delta) > v_limit THEN
      RAISE EXCEPTION 'storage_quota_exceeded' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  UPDATE public.user_storage
  SET bytes_used = GREATEST(0, COALESCE(bytes_used, 0) + v_delta),
      updated_at = now()
  WHERE workspace_id = v_ws;

  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;

-- Trigger bindings from the previous migration remain attached to this
-- function by name. Recreate them defensively.
DROP TRIGGER IF EXISTS drafts_storage_sync_ins ON public.drafts;
DROP TRIGGER IF EXISTS drafts_storage_sync_upd ON public.drafts;
DROP TRIGGER IF EXISTS drafts_storage_sync_del ON public.drafts;

CREATE TRIGGER drafts_storage_sync_ins
  AFTER INSERT ON public.drafts
  FOR EACH ROW EXECUTE FUNCTION public.sync_draft_storage();

CREATE TRIGGER drafts_storage_sync_upd
  AFTER UPDATE OF media_bytes ON public.drafts
  FOR EACH ROW EXECUTE FUNCTION public.sync_draft_storage();

CREATE TRIGGER drafts_storage_sync_del
  AFTER DELETE ON public.drafts
  FOR EACH ROW EXECUTE FUNCTION public.sync_draft_storage();

-- ============================================================================
-- Server-only media RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.reserve_media_upload(
  p_asset_id uuid,
  p_session_id uuid,
  p_workspace_id uuid,
  p_draft_id uuid,
  p_created_by uuid,
  p_storage_key text,
  p_bucket text,
  p_original_name text,
  p_declared_mime text,
  p_declared_size bigint,
  p_upload_type text,
  p_part_size bigint,
  p_total_parts integer,
  p_expires_at timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_used bigint;
  v_reserved bigint;
  v_plan public.plan_tier;
  v_limit bigint;
BEGIN
  IF NOT public.has_workspace_edit_access(p_workspace_id, p_created_by) THEN
    RAISE EXCEPTION 'workspace_access_denied';
  END IF;

  IF p_draft_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.drafts
    WHERE id = p_draft_id AND workspace_id = p_workspace_id
  ) THEN
    RAISE EXCEPTION 'draft_workspace_mismatch';
  END IF;

  INSERT INTO public.user_storage (workspace_id, bytes_used, updated_at)
    VALUES (p_workspace_id, 0, now())
    ON CONFLICT (workspace_id) DO NOTHING;

  SELECT bytes_used INTO v_used
  FROM public.user_storage
  WHERE workspace_id = p_workspace_id
  FOR UPDATE;

  IF NOT public.has_role(p_created_by, 'admin') THEN
    v_plan := public.get_workspace_plan(p_workspace_id);
    v_limit := public.workspace_storage_limit(v_plan);
    SELECT COALESCE(SUM(reserved_bytes), 0) INTO v_reserved
    FROM public.media_upload_sessions
    WHERE workspace_id = p_workspace_id
      AND status IN ('active', 'completing');

    IF (COALESCE(v_used, 0) + COALESCE(v_reserved, 0) + p_declared_size) > v_limit THEN
      RAISE EXCEPTION 'storage_quota_exceeded';
    END IF;
  END IF;

  INSERT INTO public.media_assets (
    id, workspace_id, draft_id, created_by, kind, provider,
    storage_key, bucket, original_name, declared_mime, declared_size, status
  ) VALUES (
    p_asset_id, p_workspace_id, p_draft_id, p_created_by, 'video', 'r2',
    p_storage_key, p_bucket, p_original_name, p_declared_mime, p_declared_size, 'uploading'
  );

  INSERT INTO public.media_upload_sessions (
    id, asset_id, workspace_id, created_by, storage_key, upload_type,
    part_size, total_parts, reserved_bytes, status, expires_at
  ) VALUES (
    p_session_id, p_asset_id, p_workspace_id, p_created_by, p_storage_key,
    p_upload_type, p_part_size, p_total_parts, p_declared_size, 'active', p_expires_at
  );

  RETURN jsonb_build_object('asset_id', p_asset_id, 'session_id', p_session_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.commit_media_upload(
  p_session_id uuid,
  p_workspace_id uuid,
  p_actual_size bigint,
  p_verified_mime text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s public.media_upload_sessions%ROWTYPE;
  a public.media_assets%ROWTYPE;
BEGIN
  INSERT INTO public.user_storage (workspace_id, bytes_used, updated_at)
    VALUES (p_workspace_id, 0, now())
    ON CONFLICT (workspace_id) DO NOTHING;

  PERFORM 1 FROM public.user_storage
  WHERE workspace_id = p_workspace_id
  FOR UPDATE;

  SELECT * INTO s
  FROM public.media_upload_sessions
  WHERE id = p_session_id AND workspace_id = p_workspace_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'upload_session_not_found'; END IF;

  SELECT * INTO a FROM public.media_assets WHERE id = s.asset_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'media_asset_not_found'; END IF;

  IF s.status = 'completed' AND a.status = 'ready' THEN
    RETURN jsonb_build_object('asset_id', a.id, 'size_bytes', a.size_bytes, 'mime', a.verified_mime);
  END IF;

  IF s.status NOT IN ('active', 'completing') OR a.status <> 'uploading' THEN
    RAISE EXCEPTION 'upload_session_not_active';
  END IF;

  IF p_actual_size <= 0 OR p_actual_size > s.reserved_bytes OR p_actual_size > a.declared_size THEN
    RAISE EXCEPTION 'upload_size_mismatch';
  END IF;

  UPDATE public.user_storage
  SET bytes_used = COALESCE(bytes_used, 0) + p_actual_size,
      updated_at = now()
  WHERE workspace_id = p_workspace_id;

  UPDATE public.media_assets
  SET size_bytes = p_actual_size,
      verified_mime = p_verified_mime,
      status = 'ready',
      bytes_counted = true,
      verified_at = now(),
      updated_at = now()
  WHERE id = a.id;

  UPDATE public.media_upload_sessions
  SET status = 'completed',
      completed_at = now()
  WHERE id = s.id;

  RETURN jsonb_build_object('asset_id', a.id, 'size_bytes', p_actual_size, 'mime', p_verified_mime);
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_media_delete_pending(p_asset_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  a public.media_assets%ROWTYPE;
BEGIN
  SELECT * INTO a FROM public.media_assets WHERE id = p_asset_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF a.status = 'deleted' THEN
    RETURN jsonb_build_object('asset_id', a.id, 'status', a.status);
  END IF;

  UPDATE public.media_assets
  SET status = 'delete_pending',
      draft_id = NULL,
      updated_at = now()
  WHERE id = a.id;

  UPDATE public.media_upload_sessions
  SET status = 'aborted'
  WHERE asset_id = a.id
    AND status IN ('active', 'completing');

  RETURN jsonb_build_object(
    'asset_id', a.id,
    'workspace_id', a.workspace_id,
    'storage_key', a.storage_key,
    'status', 'delete_pending'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.finalize_media_deletion(p_asset_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  a public.media_assets%ROWTYPE;
  v_freed bigint := 0;
BEGIN
  SELECT * INTO a FROM public.media_assets WHERE id = p_asset_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('freed', 0); END IF;

  IF a.status = 'deleted' THEN
    RETURN jsonb_build_object('freed', 0);
  END IF;

  IF a.status <> 'delete_pending' THEN
    RAISE EXCEPTION 'media_asset_not_delete_pending';
  END IF;

  IF a.bytes_counted THEN
    INSERT INTO public.user_storage (workspace_id, bytes_used, updated_at)
      VALUES (a.workspace_id, 0, now())
      ON CONFLICT (workspace_id) DO NOTHING;

    PERFORM 1 FROM public.user_storage
    WHERE workspace_id = a.workspace_id
    FOR UPDATE;

    v_freed := COALESCE(a.size_bytes, 0);
    UPDATE public.user_storage
    SET bytes_used = GREATEST(0, COALESCE(bytes_used, 0) - v_freed),
        updated_at = now()
    WHERE workspace_id = a.workspace_id;
  END IF;

  UPDATE public.media_assets
  SET status = 'deleted',
      bytes_counted = false,
      draft_id = NULL,
      deleted_at = now(),
      updated_at = now()
  WHERE id = a.id;

  UPDATE public.media_upload_sessions
  SET status = 'aborted'
  WHERE asset_id = a.id
    AND status IN ('active', 'completing');

  RETURN jsonb_build_object('freed', v_freed);
END;
$$;

CREATE OR REPLACE FUNCTION public.attach_media_to_draft(
  p_workspace_id uuid,
  p_draft_id uuid,
  p_asset_ids uuid[],
  p_actor uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_workspace_edit_access(p_workspace_id, p_actor) THEN
    RAISE EXCEPTION 'workspace_access_denied';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.drafts
    WHERE id = p_draft_id AND workspace_id = p_workspace_id
  ) THEN
    RAISE EXCEPTION 'draft_workspace_mismatch';
  END IF;

  IF EXISTS (
    SELECT 1 FROM unnest(COALESCE(p_asset_ids, ARRAY[]::uuid[])) AS wanted(id)
    WHERE NOT EXISTS (
      SELECT 1 FROM public.media_assets a
      WHERE a.id = wanted.id
        AND a.workspace_id = p_workspace_id
        AND a.status = 'ready'
    )
  ) THEN
    RAISE EXCEPTION 'media_asset_unavailable';
  END IF;

  -- One video per post. Detach other videos previously linked to this draft.
  UPDATE public.media_assets
  SET draft_id = NULL, updated_at = now()
  WHERE workspace_id = p_workspace_id
    AND draft_id = p_draft_id
    AND status = 'ready'
    AND NOT (id = ANY(COALESCE(p_asset_ids, ARRAY[]::uuid[])));

  IF COALESCE(array_length(p_asset_ids, 1), 0) > 0 THEN
    UPDATE public.media_assets
    SET draft_id = p_draft_id, updated_at = now()
    WHERE workspace_id = p_workspace_id
      AND id = ANY(p_asset_ids)
      AND status = 'ready';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_media_upload(uuid, uuid, uuid, uuid, uuid, text, text, text, text, bigint, text, bigint, integer, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.commit_media_upload(uuid, uuid, bigint, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_media_delete_pending(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finalize_media_deletion(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.attach_media_to_draft(uuid, uuid, uuid[], uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.reserve_media_upload(uuid, uuid, uuid, uuid, uuid, text, text, text, text, bigint, text, bigint, integer, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.commit_media_upload(uuid, uuid, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_media_delete_pending(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_media_deletion(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.attach_media_to_draft(uuid, uuid, uuid[], uuid) TO service_role;
