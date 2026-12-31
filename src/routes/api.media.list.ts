import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hasWorkspaceAccess, json, requireUser } from "@/lib/media-auth.server";
import { getDraftLegacyVideos, listWorkspaceVideos, parseLegacyVideos } from "@/lib/media.server";
import type { LegacyVideo } from "@/lib/video-media";

export const Route = createFileRoute("/api/media/list")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const auth = await requireUser(request);
        if ("response" in auth) return auth.response;

        const url = new URL(request.url);
        const workspaceId = url.searchParams.get("workspace_id") ?? "";
        const draftId = url.searchParams.get("draft_id") || null;
        if (!workspaceId) return json({ error: "workspace_id is required." }, 400);
        if (!(await hasWorkspaceAccess(auth.userId, workspaceId))) {
          return json({ error: "You do not have access to this workspace." }, 403);
        }

        const videos = await listWorkspaceVideos(workspaceId, draftId);
        let legacyVideos: LegacyVideo[] = [];
        const legacyByDraft: Record<string, LegacyVideo[]> = {};

        if (draftId) {
          legacyVideos = await getDraftLegacyVideos(draftId);
        } else {
          const { data: drafts } = await supabaseAdmin
            .from("drafts")
            .select("id, videos")
            .eq("workspace_id", workspaceId);
          for (const d of (drafts ?? []) as { id: string; videos: unknown }[]) {
            const parsed = parseLegacyVideos(d.videos);
            if (parsed.length) legacyByDraft[d.id] = parsed;
          }
        }

        return json({ videos, legacyVideos, legacyByDraft });
      },
    },
  },
});
