import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { json, requireUser } from "@/lib/media-auth.server";
import { deleteAssetsByIds } from "@/lib/media.server";

export const Route = createFileRoute("/api/account/delete")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await requireUser(request);
        if ("response" in auth) return auth.response;

        const { data: draftRows, error: draftErr } = await supabaseAdmin
          .from("drafts")
          .select("id")
          .eq("user_id", auth.userId);
        if (draftErr) return json({ error: "Could not load your drafts." }, 500);
        const draftIds = ((draftRows ?? []) as { id: string }[]).map((d) => d.id);

        const assetIdSet = new Set<string>();
        const { data: createdAssets, error: createdErr } = await supabaseAdmin
          .from("media_assets")
          .select("id")
          .eq("created_by", auth.userId)
          .neq("status", "deleted");
        if (createdErr) return json({ error: "Could not load your videos." }, 500);
        for (const a of (createdAssets ?? []) as { id: string }[]) assetIdSet.add(a.id);

        if (draftIds.length > 0) {
          const { data: draftAssets, error: draftAssetErr } = await supabaseAdmin
            .from("media_assets")
            .select("id")
            .in("draft_id", draftIds)
            .neq("status", "deleted");
          if (draftAssetErr) return json({ error: "Could not load your videos." }, 500);
          for (const a of (draftAssets ?? []) as { id: string }[]) assetIdSet.add(a.id);
        }

        const cleanup = await deleteAssetsByIds(Array.from(assetIdSet));
        if (cleanup.failed.length > 0) {
          console.error("[account/delete] media cleanup failed", cleanup.failed);
          return json(
            {
              error:
                "Some of your videos could not be removed from storage. Please retry before deleting your data.",
              pendingCleanup: cleanup.failed.length,
            },
            502,
          );
        }

        // Best-effort cleanup of user-owned rows; auth user removal requires admin —
        // we sign out and the data stays orphaned-but-protected by RLS.
        const { error: draftsDelErr } = await supabaseAdmin
          .from("drafts")
          .delete()
          .eq("user_id", auth.userId);
        if (draftsDelErr) return json({ error: draftsDelErr.message }, 500);

        const { error: connDelErr } = await supabaseAdmin
          .from("linkedin_connections")
          .delete()
          .eq("user_id", auth.userId);
        if (connDelErr) return json({ error: connDelErr.message }, 500);

        const { error: profileDelErr } = await supabaseAdmin
          .from("profiles")
          .delete()
          .eq("user_id", auth.userId);
        if (profileDelErr) return json({ error: profileDelErr.message }, 500);

        return json({ ok: true, deletedVideos: cleanup.deleted });
      },
    },
  },
});
