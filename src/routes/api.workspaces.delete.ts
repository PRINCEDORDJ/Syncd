import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { json, requireUser } from "@/lib/media-auth.server";
import { deleteAssetsByIds } from "@/lib/media.server";

export const Route = createFileRoute("/api/workspaces/delete")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await requireUser(request);
        if ("response" in auth) return auth.response;

        let body: { workspace_id?: unknown };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return json({ error: "Invalid JSON body." }, 400);
        }
        const workspaceId = typeof body.workspace_id === "string" ? body.workspace_id : "";
        if (!workspaceId) return json({ error: "workspace_id is required." }, 400);

        const { data: workspace, error: wsErr } = await supabaseAdmin
          .from("workspaces")
          .select("id, owner_id")
          .eq("id", workspaceId)
          .maybeSingle();
        if (wsErr) return json({ error: "Could not load workspace." }, 500);
        if (!workspace) return json({ ok: true });
        if (workspace.owner_id !== auth.userId) {
          return json({ error: "Only the workspace owner can delete it." }, 403);
        }

        // Remove R2 objects BEFORE the workspace cascade drops media_assets
        // rows, otherwise storage bytes could never be verified/finalized.
        const { data: assets, error: assetErr } = await supabaseAdmin
          .from("media_assets")
          .select("id")
          .eq("workspace_id", workspaceId)
          .neq("status", "deleted");
        if (assetErr) return json({ error: "Could not load workspace videos." }, 500);

        const cleanup = await deleteAssetsByIds(
          ((assets ?? []) as { id: string }[]).map((a) => a.id),
        );
        if (cleanup.failed.length > 0) {
          console.error("[workspaces/delete] media cleanup failed", cleanup.failed);
          return json(
            {
              error:
                "Some workspace videos could not be removed from storage. Please retry before deleting the workspace.",
              pendingCleanup: cleanup.failed.length,
            },
            502,
          );
        }

        const { error: delErr } = await supabaseAdmin
          .from("workspaces")
          .delete()
          .eq("id", workspaceId);
        if (delErr) return json({ error: delErr.message }, 500);

        return json({ ok: true, deletedVideos: cleanup.deleted });
      },
    },
  },
});
