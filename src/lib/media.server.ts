import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  abortMultipartUpload,
  deleteObject,
  headObject,
  presignPreview,
  PREVIEW_URL_TTL_SECONDS,
} from "@/lib/r2.server";
import { isAllowedVideoMime, type LegacyVideo, type VideoAsset } from "@/lib/video-media";
import { readObjectPrefix } from "@/lib/r2.server";
import type { Json } from "@/integrations/supabase/types";

type MediaAssetRow = {
  id: string;
  workspace_id: string;
  draft_id: string | null;
  created_by: string | null;
  storage_key: string | null;
  bucket: string | null;
  original_name: string;
  declared_mime: string;
  verified_mime: string | null;
  declared_size: number;
  size_bytes: number | null;
  status: string;
  bytes_counted: boolean;
  created_at: string;
};

type UploadSessionRow = {
  id: string;
  asset_id: string;
  workspace_id: string;
  storage_key: string;
  upload_type: "single" | "multipart";
  r2_upload_id: string | null;
  part_size: number | null;
  total_parts: number | null;
  reserved_bytes: number;
  status: string;
  expires_at: string;
};

export function toPublicVideo(
  row: MediaAssetRow,
  preview?: { url: string; expiresAt: string } | null,
): VideoAsset {
  return {
    id: row.id,
    draftId: row.draft_id,
    name: row.original_name,
    size: Number(row.size_bytes ?? row.declared_size),
    mime: row.verified_mime ?? row.declared_mime,
    status: row.status === "delete_pending" ? "delete_pending" : "ready",
    createdAt: row.created_at,
    ...(preview ? { previewUrl: preview.url, previewExpiresAt: preview.expiresAt } : {}),
  };
}

export async function signedPreviewForAsset(
  row: Pick<MediaAssetRow, "storage_key">,
): Promise<{ url: string; expiresAt: string } | null> {
  if (!row.storage_key) return null;
  try {
    const url = await presignPreview(row.storage_key);
    return { url, expiresAt: new Date(Date.now() + PREVIEW_URL_TTL_SECONDS * 1000).toISOString() };
  } catch (e) {
    console.error("[media] preview signing failed", e);
    return null;
  }
}

export async function getMediaAsset(id: string): Promise<MediaAssetRow | null> {
  const { data, error } = await supabaseAdmin
    .from("media_assets")
    .select(
      "id, workspace_id, draft_id, created_by, storage_key, bucket, original_name, declared_mime, verified_mime, declared_size, size_bytes, status, bytes_counted, created_at",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return (data as MediaAssetRow | null) ?? null;
}

export async function listWorkspaceVideos(
  workspaceId: string,
  draftId?: string | null,
  withPreviews = true,
): Promise<VideoAsset[]> {
  let query = supabaseAdmin
    .from("media_assets")
    .select(
      "id, workspace_id, draft_id, created_by, storage_key, bucket, original_name, declared_mime, verified_mime, declared_size, size_bytes, status, bytes_counted, created_at",
    )
    .eq("workspace_id", workspaceId)
    .eq("kind", "video")
    .eq("status", "ready")
    .order("created_at", { ascending: false });
  if (draftId) query = query.eq("draft_id", draftId);
  const { data, error } = await query;
  if (error) throw error;
  const rows = (data ?? []) as MediaAssetRow[];
  const result: VideoAsset[] = [];
  for (const row of rows) {
    const preview = withPreviews ? await signedPreviewForAsset(row) : null;
    result.push(toPublicVideo(row, preview));
  }
  return result;
}

export async function getDraftLegacyVideos(draftId: string): Promise<LegacyVideo[]> {
  const { data, error } = await supabaseAdmin
    .from("drafts")
    .select("videos")
    .eq("id", draftId)
    .maybeSingle();
  if (error || !data) return [];
  return parseLegacyVideos(data.videos);
}

function legacyVideoUrlOf(item: unknown): string {
  if (typeof item === "string") {
    return /^(https?:|data:video\/)/i.test(item) ? item : "";
  }
  if (!item || typeof item !== "object") return "";
  const v = item as Record<string, unknown>;
  const url =
    (typeof v.url === "string" && v.url) ||
    (typeof v.src === "string" && v.src) ||
    (typeof v.dataUrl === "string" && v.dataUrl) ||
    (typeof v.videoUrl === "string" && v.videoUrl) ||
    "";
  return url && /^(https?:|data:video\/|blob:)/i.test(url) ? url : "";
}

export function parseLegacyVideos(raw: unknown): LegacyVideo[] {
  if (!Array.isArray(raw)) return [];
  const out: LegacyVideo[] = [];
  for (const item of raw) {
    const url = legacyVideoUrlOf(item);
    if (!url) continue;
    if (typeof item === "string") {
      out.push({ url, name: "Video", provider: "supabase" });
      continue;
    }
    const v = item as Record<string, unknown>;
    const name =
      (typeof v.name === "string" && v.name) ||
      (typeof v.filename === "string" && v.filename) ||
      "Video";
    out.push({ url, name, provider: "supabase" });
  }
  return out;
}

export type DraftMediaSnapshot = {
  id: string;
  workspaceId: string;
  publishing: boolean;
  hasImages: boolean;
  hasAttachments: boolean;
  hasLegacyVideos: boolean;
  hasActiveVideo: boolean;
  activeVideoIds: string[];
};

/**
 * Server-side snapshot of a draft's media, used to enforce video exclusivity
 * (one video, never combined with images / attachments / legacy videos) and
 * to refuse media changes while a scheduled publish is in flight.
 */
export async function getDraftMediaSnapshot(draftId: string): Promise<DraftMediaSnapshot | null> {
  const { data: draft, error } = await supabaseAdmin
    .from("drafts")
    .select("id, workspace_id, images, attachments, videos, schedule_status")
    .eq("id", draftId)
    .maybeSingle();
  if (error) throw error;
  if (!draft) return null;

  const { data: assets, error: assetErr } = await supabaseAdmin
    .from("media_assets")
    .select("id")
    .eq("draft_id", draftId)
    .eq("kind", "video")
    .in("status", ["uploading", "ready"]);
  if (assetErr) throw assetErr;
  const activeVideoIds = ((assets ?? []) as { id: string }[]).map((a) => a.id);

  return {
    id: draft.id,
    workspaceId: draft.workspace_id,
    publishing: draft.schedule_status === "publishing",
    hasImages: Array.isArray(draft.images) && draft.images.length > 0,
    hasAttachments: Array.isArray(draft.attachments) && draft.attachments.length > 0,
    hasLegacyVideos: parseLegacyVideos(draft.videos).length > 0,
    hasActiveVideo: activeVideoIds.length > 0,
    activeVideoIds,
  };
}

/**
 * Clears one matching legacy video from drafts.videos without disturbing any
 * other legacy payload entries. Returns the number of matching entries removed.
 */
export async function removeLegacyVideoFromDraft(draftId: string, url: string): Promise<number> {
  const { data: draft, error } = await supabaseAdmin
    .from("drafts")
    .select("id, videos")
    .eq("id", draftId)
    .maybeSingle();
  if (error) throw error;
  if (!draft || !Array.isArray(draft.videos)) return 0;

  const existing = draft.videos as unknown[];
  let removed = 0;
  const kept = existing.filter((item) => {
    if (legacyVideoUrlOf(item) === url) {
      removed++;
      return false;
    }
    return true;
  });
  if (removed === 0) return 0;

  const { error: updErr } = await supabaseAdmin
    .from("drafts")
    .update({ videos: kept as Json })
    .eq("id", draftId);
  if (updErr) throw updErr;
  return removed;
}

export async function markDeletePending(assetId: string): Promise<{
  asset_id: string;
  workspace_id?: string;
  storage_key?: string | null;
  status: string;
} | null> {
  const { data, error } = await supabaseAdmin.rpc("mark_media_delete_pending", {
    p_asset_id: assetId,
  });
  if (error) throw error;
  return (data ?? null) as {
    asset_id: string;
    workspace_id?: string;
    storage_key?: string | null;
    status: string;
  } | null;
}

/**
 * Remove every R2 object/multipart upload for an asset, then release its
 * counted bytes. Quota is never freed while an object may still exist.
 */
export async function deleteAssetFully(assetId: string): Promise<{
  ok: boolean;
  freed: number;
  error?: string;
}> {
  const pending = await markDeletePending(assetId);
  if (!pending || pending.status === "deleted") return { ok: true, freed: 0 };
  const key = pending.storage_key;
  if (!key) {
    const { data: fin, error } = await supabaseAdmin.rpc("finalize_media_deletion", {
      p_asset_id: assetId,
    });
    if (error) return { ok: false, freed: 0, error: error.message };
    return { ok: true, freed: Number((fin as { freed?: number } | null)?.freed ?? 0) };
  }

  const { data: sessions, error: sessErr } = await supabaseAdmin
    .from("media_upload_sessions")
    .select("storage_key, upload_type, r2_upload_id, status")
    .eq("asset_id", assetId);
  if (sessErr) return { ok: false, freed: 0, error: sessErr.message };

  try {
    for (const s of (sessions ?? []) as Pick<
      UploadSessionRow,
      "storage_key" | "upload_type" | "r2_upload_id" | "status"
    >[]) {
      if (s.upload_type === "multipart" && s.r2_upload_id) {
        await abortMultipartUpload(s.storage_key, s.r2_upload_id);
      }
    }
    await deleteObject(key);
  } catch (e) {
    return { ok: false, freed: 0, error: (e as Error).message };
  }

  const { data: fin, error: finErr } = await supabaseAdmin.rpc("finalize_media_deletion", {
    p_asset_id: assetId,
  });
  if (finErr) return { ok: false, freed: 0, error: finErr.message };
  return { ok: true, freed: Number((fin as { freed?: number } | null)?.freed ?? 0) };
}

/**
 * Removes every asset's R2 object/multipart upload and releases counted bytes.
 * All assets are marked delete_pending first so in-flight browser uploads can
 * no longer attach them while cleanup runs.
 */
export async function deleteAssetsByIds(assetIds: string[]): Promise<{
  deleted: number;
  failed: { id: string; error?: string }[];
}> {
  const unique = Array.from(new Set(assetIds.filter(Boolean)));
  let deleted = 0;
  const failed: { id: string; error?: string }[] = [];
  for (const id of unique) {
    try {
      await markDeletePending(id);
    } catch (e) {
      failed.push({ id, error: (e as Error).message });
    }
  }
  for (const id of unique) {
    if (failed.some((f) => f.id === id)) continue;
    try {
      const res = await deleteAssetFully(id);
      if (res.ok) deleted++;
      else failed.push({ id, error: res.error });
    } catch (e) {
      failed.push({ id, error: (e as Error).message });
    }
  }
  return { deleted, failed };
}

export async function verifyR2Video(
  key: string,
  expectedSize: number,
  sniff: (prefix: Uint8Array) => string | null,
): Promise<{ ok: true; size: number; mime: string } | { ok: false; reason: string }> {
  const head = await headObject(key);
  if (!head) return { ok: false, reason: "Uploaded object was not found in R2." };
  if (head.size !== expectedSize) {
    return { ok: false, reason: "Uploaded file size does not match the declared size." };
  }
  const prefix = await readObjectPrefix(key, 512);
  const detected = sniff(prefix);
  if (!detected || !isAllowedVideoMime(detected)) {
    return { ok: false, reason: "File contents are not a recognized video format." };
  }
  return { ok: true, size: head.size, mime: detected };
}

export async function cleanupAbandonedMedia(): Promise<{
  expiredSessions: number;
  deletedAssets: number;
  failed: number;
}> {
  const nowIso = new Date().toISOString();
  let expiredSessions = 0;
  let deletedAssets = 0;
  let failed = 0;

  try {
    const { data: expired } = await supabaseAdmin
      .from("media_upload_sessions")
      .select("id, asset_id")
      .in("status", ["active", "completing"])
      .lt("expires_at", nowIso)
      .limit(15);
    for (const s of (expired ?? []) as { id: string; asset_id: string }[]) {
      const res = await deleteAssetFully(s.asset_id);
      if (res.ok) expiredSessions++;
      else failed++;
    }

    const { data: pending } = await supabaseAdmin
      .from("media_assets")
      .select("id")
      .eq("status", "delete_pending")
      .limit(15);
    for (const a of (pending ?? []) as { id: string }[]) {
      const res = await deleteAssetFully(a.id);
      if (res.ok) deletedAssets++;
      else failed++;
    }

    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: unattached } = await supabaseAdmin
      .from("media_assets")
      .select("id")
      .eq("status", "ready")
      .is("draft_id", null)
      .lt("created_at", cutoff)
      .limit(10);
    for (const a of (unattached ?? []) as { id: string }[]) {
      const res = await deleteAssetFully(a.id);
      if (res.ok) deletedAssets++;
      else failed++;
    }
  } catch (e) {
    console.error("[media] cleanup failed", e);
    failed++;
  }

  return { expiredSessions, deletedAssets, failed };
}
