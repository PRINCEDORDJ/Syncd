import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hasWorkspaceEditAccess, json, requireUser } from "@/lib/media-auth.server";
import { getDraftMediaSnapshot } from "@/lib/media.server";
import { MAX_VIDEOS } from "@/lib/video-media";

export const Route = createFileRoute("/api/media/attach")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await requireUser(request);
        if ("response" in auth) return auth.response;

        let body: { workspace_id?: unknown; draft_id?: unknown; asset_ids?: unknown };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return json({ error: "Invalid JSON body." }, 400);
        }
        const workspaceId = typeof body.workspace_id === "string" ? body.workspace_id : "";
        const draftId = typeof body.draft_id === "string" ? body.draft_id : "";
        if (!workspaceId || !draftId)
          return json({ error: "workspace_id and draft_id required." }, 400);
        if (!(await hasWorkspaceEditAccess(auth.userId, workspaceId))) {
          return json({ error: "You do not have edit access to this workspace." }, 403);
        }
        const ids = Array.isArray(body.asset_ids)
          ? body.asset_ids.filter((v): v is string => typeof v === "string" && v.length > 0)
          : [];
        if (ids.length === 0) {
          return json({ error: "asset_ids is required." }, 400);
        }
        if (ids.length > MAX_VIDEOS) {
          return json({ error: "Only one video can be attached to a post." }, 400);
        }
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
            { error: "This post has a legacy video. Remove it before attaching a new video." },
            409,
          );
        }
        const hasOtherVideo = snapshot.activeVideoIds.some((id) => !ids.includes(id));
        if (hasOtherVideo) {
          return json(
            { error: "Only one video can be attached to a post. Remove the existing video first." },
            409,
          );
        }
        const { error } = await supabaseAdmin.rpc("attach_media_to_draft", {
          p_workspace_id: workspaceId,
          p_draft_id: draftId,
          p_asset_ids: ids,
          p_actor: auth.userId,
        });
        if (error) {
          console.error("[media/attach] failed", error);
          return json({ error: "Could not attach the video to this draft." }, 400);
        }
        return json({ ok: true });
      },
    },
  },
});
