import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hasWorkspaceEditAccess, json, requireUser } from "@/lib/media-auth.server";
import {
  deleteAssetFully,
  getMediaAsset,
  signedPreviewForAsset,
  toPublicVideo,
  verifyR2Video,
} from "@/lib/media.server";
import { completeMultipartUpload, deleteObject } from "@/lib/r2.server";
import { sniffVideoMime } from "@/lib/video-sniff.server";

type SessionRow = {
  id: string;
  asset_id: string;
  workspace_id: string;
  storage_key: string;
  upload_type: "single" | "multipart";
  r2_upload_id: string | null;
  part_size: number | null;
  total_parts: number | null;
  status: string;
};

async function loadSession(id: string): Promise<SessionRow | null> {
  const { data, error } = await supabaseAdmin
    .from("media_upload_sessions")
    .select(
      "id, asset_id, workspace_id, storage_key, upload_type, r2_upload_id, part_size, total_parts, status",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return (data as SessionRow | null) ?? null;
}

export const Route = createFileRoute("/api/media/complete")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await requireUser(request);
        if ("response" in auth) return auth.response;

        let body: { sessionId?: unknown; parts?: unknown };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return json({ error: "Invalid JSON body." }, 400);
        }
        const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
        if (!sessionId) return json({ error: "sessionId is required." }, 400);

        const session = await loadSession(sessionId);
        if (!session) return json({ error: "Upload session not found." }, 404);
        if (!(await hasWorkspaceEditAccess(auth.userId, session.workspace_id))) {
          return json({ error: "You do not have edit access to this workspace." }, 403);
        }

        const asset = await getMediaAsset(session.asset_id);
        if (!asset) return json({ error: "Video asset not found." }, 404);

        if (session.status === "completed" && asset.status === "ready") {
          const preview = await signedPreviewForAsset(asset);
          return json({ video: toPublicVideo(asset, preview) });
        }
        if (session.status !== "active") {
          return json({ error: "This upload session is no longer active." }, 409);
        }

        // Claim the session so two completion requests cannot race.
        const { data: claimed, error: claimErr } = await supabaseAdmin
          .from("media_upload_sessions")
          .update({ status: "completing" })
          .eq("id", session.id)
          .eq("status", "active")
          .select("id")
          .maybeSingle();
        if (claimErr) return json({ error: "Could not verify the upload." }, 500);
        if (!claimed) return json({ error: "This upload is already being verified." }, 409);

        try {
          if (session.upload_type === "multipart") {
            if (!session.r2_upload_id || !session.total_parts) {
              throw new Error("Multipart upload metadata is missing.");
            }
            const rawParts = Array.isArray(body.parts) ? body.parts : [];
            const parts = rawParts
              .map((p) => {
                const item = p as { partNumber?: unknown; etag?: unknown };
                return {
                  partNumber: Number(item.partNumber),
                  etag: typeof item.etag === "string" ? item.etag : "",
                };
              })
              .filter(
                (p) =>
                  Number.isInteger(p.partNumber) &&
                  p.partNumber >= 1 &&
                  p.partNumber <= session.total_parts! &&
                  p.etag.length > 0,
              )
              .sort((a, b) => a.partNumber - b.partNumber);
            const unique = new Set(parts.map((p) => p.partNumber));
            if (parts.length !== session.total_parts || unique.size !== session.total_parts) {
              throw new Error("Not all video parts were uploaded.");
            }
            await completeMultipartUpload(session.storage_key, session.r2_upload_id, parts);
          }

          const verified = await verifyR2Video(
            session.storage_key,
            asset.declared_size,
            sniffVideoMime,
          );
          if (!verified.ok) {
            await deleteObject(session.storage_key).catch(() => undefined);
            await deleteAssetFully(asset.id).catch(() => undefined);
            return json({ error: verified.reason }, 400);
          }

          const { data: committed, error: commitErr } = await supabaseAdmin.rpc(
            "commit_media_upload",
            {
              p_session_id: session.id,
              p_workspace_id: session.workspace_id,
              p_actual_size: verified.size,
              p_verified_mime: verified.mime,
            },
          );
          if (commitErr) {
            await deleteObject(session.storage_key).catch(() => undefined);
            await deleteAssetFully(asset.id).catch(() => undefined);
            console.error("[media/complete] commit failed", commitErr);
            return json({ error: "Could not finalize storage usage for this video." }, 409);
          }

          const committedResult = committed as { size_bytes?: number; mime?: string } | null;
          const updated = {
            ...asset,
            size_bytes: Number(committedResult?.size_bytes ?? verified.size),
            verified_mime: String(committedResult?.mime ?? verified.mime),
            status: "ready",
          };
          const preview = await signedPreviewForAsset(updated);
          return json({ video: toPublicVideo(updated, preview) });
        } catch (e) {
          await supabaseAdmin
            .from("media_upload_sessions")
            .update({ status: "active" })
            .eq("id", session.id)
            .eq("status", "completing");
          console.error("[media/complete] failed", e);
          return json({ error: (e as Error).message || "Video verification failed." }, 400);
        }
      },
    },
  },
});
