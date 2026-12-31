import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hasWorkspaceEditAccess, json, requireUser } from "@/lib/media-auth.server";
import { deleteAssetFully, getMediaAsset } from "@/lib/media.server";

export const Route = createFileRoute("/api/media/abort")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await requireUser(request);
        if ("response" in auth) return auth.response;

        let body: { sessionId?: unknown };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return json({ error: "Invalid JSON body." }, 400);
        }
        const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
        if (!sessionId) return json({ error: "sessionId is required." }, 400);

        const { data: session, error } = await supabaseAdmin
          .from("media_upload_sessions")
          .select("id, asset_id, workspace_id, status")
          .eq("id", sessionId)
          .maybeSingle();
        if (error) return json({ error: "Could not load upload session." }, 500);
        if (!session) return json({ error: "Upload session not found." }, 404);
        if (!(await hasWorkspaceEditAccess(auth.userId, session.workspace_id))) {
          return json({ error: "You do not have edit access to this workspace." }, 403);
        }

        const asset = await getMediaAsset(session.asset_id);
        if (!asset) return json({ ok: true });
        if (asset.status === "ready") {
          return json({ error: "This upload is already complete." }, 409);
        }

        const result = await deleteAssetFully(asset.id);
        if (!result.ok) {
          console.error("[media/abort] cleanup incomplete", result.error);
          return json({ ok: true, pendingCleanup: true });
        }
        return json({ ok: true });
      },
    },
  },
});
