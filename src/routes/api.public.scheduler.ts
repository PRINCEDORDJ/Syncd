import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/lib/supabase-admin.server";
import { publishToLinkedIn, type PublishVideo } from "@/lib/linkedin-publish.server";
import { cleanupAbandonedMedia, parseLegacyVideos } from "@/lib/media.server";
import { isLinkedInPublishableVideoMime, LINKEDIN_NON_MP4_MESSAGE } from "@/lib/video-media";
import { recordPublishedPost, refreshLinkedInPostStats } from "@/lib/linkedin-stats.server";

export const Route = createFileRoute("/api/public/scheduler")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Simple shared-secret check (uses Supabase anon key from apikey header)
        const providedKey = request.headers.get("apikey") ?? "";
        const { getSupabasePublishableKey } = await import("@/lib/supabase-env.server");
        let expected = "";
        try {
          expected = getSupabasePublishableKey();
        } catch {
          expected = "";
        }
        if (!expected || providedKey !== expected) {
          return new Response("Unauthorized", { status: 401 });
        }

        // Cleanup any expired LinkedIn connections (triggers Realtime DELETE events)
        await supabaseAdmin.rpc("expire_linkedin_connections");

        // Abort abandoned R2 uploads, release stale reservations, and retry
        // pending object deletions. Best-effort and bounded per tick.
        const mediaCleanup = await cleanupAbandonedMedia();

        // Best-effort refresh of engagement stats for recently published posts.
        // Bounded (≤5 API calls/tick) and never blocks publishing below.
        const stats = await refreshLinkedInPostStats();

        const nowIso = new Date().toISOString();
        const { data: due, error } = await supabaseAdmin
          .from("drafts")
          .select(
            "id, user_id, content, images, attachments, videos, linkedin_connection_id, workspace_id",
          )
          .in("schedule_status", ["scheduled", "pending"])
          .lte("scheduled_at", nowIso)
          .limit(20);

        if (error) {
          return Response.json({ error: error.message }, { status: 500 });
        }
        if (!due?.length) {
          return Response.json({
            processed: 0,
            expiredCleaned: true,
            statsRefreshed: stats.refreshed,
            mediaCleanup,
          });
        }

        let ok = 0;
        let failed = 0;
        for (const d of due) {
          // claim the row
          const { data: claimed } = await supabaseAdmin
            .from("drafts")
            .update({ schedule_status: "publishing" })
            .eq("id", d.id)
            .in("schedule_status", ["scheduled", "pending"])
            .select("id")
            .maybeSingle();
          if (!claimed) continue;

          try {
            const imgs = Array.isArray(d.images) ? (d.images as string[]) : [];
            const attachments = Array.isArray(d.attachments) ? d.attachments : [];
            if (parseLegacyVideos(d.videos).length > 0) {
              throw new Error(
                "This scheduled post contains a legacy video that can’t be published. Remove it and upload the video as a new file first.",
              );
            }
            const connId =
              typeof d.linkedin_connection_id === "string" && d.linkedin_connection_id
                ? d.linkedin_connection_id
                : null;

            const { data: videoRow } = await supabaseAdmin
              .from("media_assets")
              .select(
                "id, storage_key, size_bytes, declared_size, verified_mime, declared_mime, original_name",
              )
              .eq("draft_id", d.id)
              .eq("workspace_id", d.workspace_id)
              .eq("status", "ready")
              .maybeSingle();
            const video: PublishVideo | null =
              videoRow && videoRow.storage_key
                ? {
                    id: videoRow.id,
                    storageKey: videoRow.storage_key,
                    size: Number(videoRow.size_bytes ?? videoRow.declared_size),
                    mime: videoRow.verified_mime ?? videoRow.declared_mime,
                    name: videoRow.original_name,
                  }
                : null;
            if (video && (imgs.length > 0 || attachments.length > 0)) {
              throw new Error(
                "Scheduled video posts cannot also contain images or attached files.",
              );
            }
            if (video && !isLinkedInPublishableVideoMime(video.mime)) {
              throw new Error(LINKEDIN_NON_MP4_MESSAGE);
            }

            const result = await publishToLinkedIn(d.user_id, d.content, imgs, connId, video);
            if (result.ok) {
              ok++;
              // Persist the returned post id (normalized to a full URN) and
              // seed its stats row so engagement tracking starts on the next
              // scheduler tick.
              await supabaseAdmin
                .from("drafts")
                .update({
                  published: true,
                  schedule_status: "published",
                  schedule_error: null,
                })
                .eq("id", d.id);
              if (result.postId) {
                await recordPublishedPost({
                  draftId: d.id,
                  userId: d.user_id,
                  connectionId: connId,
                  postId: result.postId,
                });
              }
            } else {
              failed++;
              await supabaseAdmin
                .from("drafts")
                .update({
                  schedule_status: "failed",
                  schedule_error: result.error.slice(0, 500),
                })
                .eq("id", d.id);
            }
          } catch (e) {
            failed++;
            await supabaseAdmin
              .from("drafts")
              .update({
                schedule_status: "failed",
                schedule_error: (e as Error).message.slice(0, 500),
              })
              .eq("id", d.id);
          }
        }

        return Response.json({
          processed: due.length,
          published: ok,
          failed,
          statsRefreshed: stats.refreshed,
          mediaCleanup,
        });
      },
    },
  },
});
