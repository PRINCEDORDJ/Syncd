import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  getWorkspacePlan,
  hasWorkspaceEditAccess,
  json,
  requireUser,
} from "@/lib/media-auth.server";
import { deleteAssetFully, getDraftMediaSnapshot } from "@/lib/media.server";
import { PLAN_LIMITS } from "@/lib/plans";
import {
  abortMultipartUpload,
  createMultipartUpload,
  makeVideoStorageKey,
  presignMultipartPart,
  presignSinglePut,
  r2BucketName,
  UPLOAD_URL_TTL_SECONDS,
} from "@/lib/r2.server";
import { isAllowedVideoMime, VIDEO_MULTIPART_THRESHOLD, VIDEO_PART_SIZE } from "@/lib/video-media";

export const Route = createFileRoute("/api/media/upload")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await requireUser(request);
        if ("response" in auth) return auth.response;

        let body: {
          workspace_id?: unknown;
          draft_id?: unknown;
          name?: unknown;
          size?: unknown;
          mime?: unknown;
        };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return json({ error: "Invalid JSON body." }, 400);
        }

        const workspaceId = typeof body.workspace_id === "string" ? body.workspace_id : "";
        if (!workspaceId) return json({ error: "workspace_id is required." }, 400);
        if (!(await hasWorkspaceEditAccess(auth.userId, workspaceId))) {
          return json({ error: "You do not have edit access to this workspace." }, 403);
        }

        const name = typeof body.name === "string" ? body.name.trim().slice(0, 255) : "";
        const mime = typeof body.mime === "string" ? body.mime.trim().toLowerCase() : "";
        const size = typeof body.size === "number" ? body.size : Number.NaN;
        if (!name || !isAllowedVideoMime(mime)) {
          return json({ error: "Unsupported video format." }, 400);
        }
        if (!Number.isSafeInteger(size) || size <= 0) {
          return json({ error: "Video size is invalid." }, 400);
        }
        const plan = await getWorkspacePlan(workspaceId);
        const maxBytes = PLAN_LIMITS[plan].maxFileSizeBytes;
        if (size > maxBytes) {
          return json({ error: "Video exceeds your plan's per-file size limit." }, 400);
        }

        const draftId = typeof body.draft_id === "string" && body.draft_id ? body.draft_id : null;
        if (draftId) {
          const snapshot = await getDraftMediaSnapshot(draftId);
          if (!snapshot || snapshot.workspaceId !== workspaceId) {
            return json({ error: "Draft not found in this workspace." }, 404);
          }
          if (snapshot.publishing) {
            return json({ error: "This post is currently being published." }, 409);
          }
          if (snapshot.hasImages || snapshot.hasAttachments) {
            return json(
              { error: "Videos can’t be combined with images or files. Remove them first." },
              409,
            );
          }
          if (snapshot.hasLegacyVideos) {
            return json(
              {
                error: "This post has a legacy video. Remove it before uploading a new video.",
              },
              409,
            );
          }
          if (snapshot.hasActiveVideo) {
            return json(
              {
                error: "Only one video can be attached to a post. Remove the existing video first.",
              },
              409,
            );
          }
        }

        const assetId = crypto.randomUUID();
        const sessionId = crypto.randomUUID();
        const storageKey = makeVideoStorageKey(workspaceId, assetId);
        const uploadType = size > VIDEO_MULTIPART_THRESHOLD ? "multipart" : "single";
        const totalParts = uploadType === "multipart" ? Math.ceil(size / VIDEO_PART_SIZE) : 1;
        const expiresAt = new Date(
          Date.now() + (UPLOAD_URL_TTL_SECONDS + 300) * 1000,
        ).toISOString();

        let bucketName: string;
        try {
          bucketName = r2BucketName();
        } catch (e) {
          console.error("[media/upload] R2 configuration invalid", e);
          return json(
            {
              error: e instanceof Error ? e.message : "R2 storage is not configured.",
            },
            500,
          );
        }

        const { error: reserveErr } = await supabaseAdmin.rpc("reserve_media_upload", {
          p_asset_id: assetId,
          p_session_id: sessionId,
          p_workspace_id: workspaceId,
          p_draft_id: draftId,
          p_created_by: auth.userId,
          p_storage_key: storageKey,
          p_bucket: bucketName,
          p_original_name: name,
          p_declared_mime: mime,
          p_declared_size: size,
          p_upload_type: uploadType,
          p_part_size: uploadType === "multipart" ? VIDEO_PART_SIZE : null,
          p_total_parts: uploadType === "multipart" ? totalParts : null,
          p_expires_at: expiresAt,
        });
        if (reserveErr) {
          if (reserveErr.message?.includes("storage_quota_exceeded")) {
            return json(
              {
                error:
                  "Not enough storage space for this video. Other uploads in progress count toward your quota.",
                code: "STORAGE_QUOTA_EXCEEDED",
              },
              409,
            );
          }
          console.error("[media/upload] reservation failed", reserveErr);
          return json({ error: "Could not reserve storage for this video." }, 500);
        }

        let uploadId: string | undefined;
        try {
          if (uploadType === "multipart") {
            uploadId = await createMultipartUpload(storageKey, mime);
            const { error: updErr } = await supabaseAdmin
              .from("media_upload_sessions")
              .update({ r2_upload_id: uploadId })
              .eq("id", sessionId);
            if (updErr) throw updErr;

            const parts: { partNumber: number; url: string }[] = [];
            for (let n = 1; n <= totalParts; n++) {
              parts.push({
                partNumber: n,
                url: await presignMultipartPart(storageKey, uploadId, n),
              });
            }
            return json({
              asset: { id: assetId, name, size, mime },
              sessionId,
              uploadType,
              partSize: VIDEO_PART_SIZE,
              totalParts,
              parts,
              expiresAt,
            });
          }

          const url = await presignSinglePut(storageKey, mime);
          return json({
            asset: { id: assetId, name, size, mime },
            sessionId,
            uploadType,
            url,
            expiresAt,
          });
        } catch (e) {
          console.error("[media/upload] signing failed", e);
          if (uploadId) {
            await abortMultipartUpload(storageKey, uploadId).catch(() => undefined);
          }
          await deleteAssetFully(assetId).catch(() => undefined);
          return json({ error: "Could not prepare the video upload." }, 502);
        }
      },
    },
  },
});
