import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hasWorkspaceEditAccess, json, requireUser } from "@/lib/media-auth.server";
import { deleteAssetFully, getMediaAsset } from "@/lib/media.server";

export const Route = createFileRoute("/api/media/delete")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await requireUser(request);
        if ("response" in auth) return auth.response;

        let body: { asset_id?: unknown };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return json({ error: "Invalid JSON body." }, 400);
        }
        const assetId = typeof body.asset_id === "string" ? body.asset_id : "";
        if (!assetId) return json({ error: "asset_id is required." }, 400);

        const asset = await getMediaAsset(assetId);
        if (!asset) return json({ error: "Video not found." }, 404);
        if (!(await hasWorkspaceEditAccess(auth.userId, asset.workspace_id))) {
          return json({ error: "You do not have edit access to this workspace." }, 403);
        }

        if (asset.draft_id) {
          const { data: draft } = await supabaseAdmin
            .from("drafts")
            .select("schedule_status")
            .eq("id", asset.draft_id)
            .maybeSingle();
          if (draft?.schedule_status === "publishing") {
            return json({ error: "This video is currently being published." }, 409);
          }
        }

        const result = await deleteAssetFully(asset.id);
        if (!result.ok) {
          console.error("[media/delete] R2 deletion failed", result.error);
          return json(
            { error: "Could not remove the video from storage. It will be retried automatically." },
            502,
          );
        }
        return json({ ok: true, freedBytes: result.freed });
      },
    },
  },
});
