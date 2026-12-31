import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hasWorkspaceEditAccess, json, requireUser } from "@/lib/media-auth.server";
import { deleteAssetFully, markDeletePending } from "@/lib/media.server";

export const Route = createFileRoute("/api/drafts/delete")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await requireUser(request);
        if ("response" in auth) return auth.response;

        let body: { draft_id?: unknown };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return json({ error: "Invalid JSON body." }, 400);
        }
        const draftId = typeof body.draft_id === "string" ? body.draft_id : "";
        if (!draftId) return json({ error: "draft_id is required." }, 400);

        const { data: draft, error: draftErr } = await supabaseAdmin
          .from("drafts")
          .select("id, workspace_id, schedule_status, user_id")
          .eq("id", draftId)
          .maybeSingle();
        if (draftErr) return json({ error: "Could not load draft." }, 500);
        if (!draft) return json({ ok: true });
        if (!(await hasWorkspaceEditAccess(auth.userId, draft.workspace_id))) {
          return json({ error: "You do not have edit access to this workspace." }, 403);
        }
        if (draft.schedule_status === "publishing") {
          return json({ error: "This post is currently being published." }, 409);
        }

        const { data: assets } = await supabaseAdmin
          .from("media_assets")
          .select("id")
          .eq("draft_id", draftId)
          .neq("status", "deleted");
        const assetIds = ((assets ?? []) as { id: string }[]).map((a) => a.id);

        // Detach/queue first so a browser with an in-flight upload cannot attach
        // anything back to the draft while it is being deleted.
        for (const id of assetIds) {
          await markDeletePending(id);
        }

        const { error: delErr } = await supabaseAdmin.from("drafts").delete().eq("id", draftId);
        if (delErr) return json({ error: delErr.message }, 500);

        let pendingCleanup = 0;
        for (const id of assetIds) {
          const res = await deleteAssetFully(id);
          if (!res.ok) pendingCleanup++;
        }

        return json({ ok: true, pendingCleanup });
      },
    },
  },
});
