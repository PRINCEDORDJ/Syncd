import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hasWorkspaceEditAccess, json, requireUser } from "@/lib/media-auth.server";
import { removeLegacyVideoFromDraft } from "@/lib/media.server";

export const Route = createFileRoute("/api/media/delete-legacy")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await requireUser(request);
        if ("response" in auth) return auth.response;

        let body: { workspace_id?: unknown; draft_id?: unknown; url?: unknown };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return json({ error: "Invalid JSON body." }, 400);
        }
        const workspaceId = typeof body.workspace_id === "string" ? body.workspace_id : "";
        const draftId = typeof body.draft_id === "string" ? body.draft_id : "";
        const url = typeof body.url === "string" ? body.url : "";
        if (!workspaceId || !draftId || !url) {
          return json({ error: "workspace_id, draft_id and url are required." }, 400);
        }
        if (!(await hasWorkspaceEditAccess(auth.userId, workspaceId))) {
          return json({ error: "You do not have edit access to this workspace." }, 403);
        }

        const { data: draft, error: draftErr } = await supabaseAdmin
          .from("drafts")
          .select("id, workspace_id, schedule_status")
          .eq("id", draftId)
          .maybeSingle();
        if (draftErr) return json({ error: "Could not load draft." }, 500);
        if (!draft || draft.workspace_id !== workspaceId) {
          return json({ error: "Draft not found in this workspace." }, 404);
        }
        if (draft.schedule_status === "publishing") {
          return json({ error: "This post is currently being published." }, 409);
        }

        try {
          const removed = await removeLegacyVideoFromDraft(draftId, url);
          if (removed === 0) return json({ error: "Legacy video not found." }, 404);
          return json({ ok: true, removed });
        } catch (e) {
          console.error("[media/delete-legacy] failed", e);
          return json({ error: "Could not remove the legacy video." }, 500);
        }
      },
    },
  },
});
