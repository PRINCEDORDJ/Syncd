import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getRequestHeader } from "@tanstack/react-start/server";
import { recordPublishedPost } from "@/lib/linkedin-stats.server";
import { publishToLinkedIn, type PublishVideo } from "@/lib/linkedin-publish.server";
import { hasWorkspaceEditAccess } from "@/lib/media-auth.server";
import { getMediaAsset, parseLegacyVideos } from "@/lib/media.server";
import { isLinkedInPublishableVideoMime, LINKEDIN_NON_MP4_MESSAGE } from "@/lib/video-media";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function authenticate(): Promise<{ userId: string } | { error: Response }> {
  const authHeader = getRequestHeader("authorization") ?? getRequestHeader("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return { error: jsonResponse({ error: "Not authenticated." }, 401) };
  }
  const accessToken = authHeader.slice(7);
  const { data, error } = await supabaseAdmin.auth.getUser(accessToken);
  if (error || !data.user) {
    return { error: jsonResponse({ error: "Not authenticated." }, 401) };
  }
  return { userId: data.user.id };
}

export const Route = createFileRoute("/api/linkedin/publish")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await authenticate();
        if ("error" in auth) return auth.error;

        let body: {
          content?: unknown;
          images?: unknown;
          connection_id?: unknown;
          draft_id?: unknown;
          workspace_id?: unknown;
          video_ids?: unknown;
        };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return jsonResponse({ error: "Invalid JSON body." }, 400);
        }
        const content = body.content;
        if (typeof content !== "string" || content.trim().length === 0) {
          return jsonResponse({ error: "Post content is required." }, 400);
        }
        if (content.length > 3000) {
          return jsonResponse({ error: "Post exceeds LinkedIn's 3,000 character limit." }, 400);
        }

        // Validate images (data URLs)
        const rawImages = Array.isArray(body.images) ? body.images : [];
        const images = rawImages
          .filter((v): v is string => typeof v === "string" && v.startsWith("data:image/"))
          .slice(0, 9);

        const draftId = typeof body.draft_id === "string" && body.draft_id ? body.draft_id : null;
        const videoIds = Array.isArray(body.video_ids)
          ? body.video_ids.filter((v): v is string => typeof v === "string" && v.length > 0)
          : [];
        if (videoIds.length > 1) {
          return jsonResponse({ error: "Only one video can be published per post." }, 400);
        }
        if (videoIds.length > 0 && images.length > 0) {
          return jsonResponse({ error: "LinkedIn posts cannot combine a video with images." }, 400);
        }

        let video: PublishVideo | null = null;
        if (videoIds.length === 1) {
          const workspaceId = typeof body.workspace_id === "string" ? body.workspace_id : "";
          if (!workspaceId) return jsonResponse({ error: "workspace_id is required." }, 400);
          if (!(await hasWorkspaceEditAccess(auth.userId, workspaceId))) {
            return jsonResponse({ error: "You do not have edit access to this workspace." }, 403);
          }
          const asset = await getMediaAsset(videoIds[0]);
          if (
            !asset ||
            asset.status !== "ready" ||
            asset.workspace_id !== workspaceId ||
            !asset.storage_key
          ) {
            return jsonResponse({ error: "Video not found or not ready." }, 404);
          }
          if (draftId && asset.draft_id !== draftId) {
            return jsonResponse({ error: "Video is not attached to this draft." }, 400);
          }
          video = {
            id: asset.id,
            storageKey: asset.storage_key,
            size: Number(asset.size_bytes ?? asset.declared_size),
            mime: asset.verified_mime ?? asset.declared_mime,
            name: asset.original_name,
          };
          if (!isLinkedInPublishableVideoMime(video.mime)) {
            return jsonResponse({ error: LINKEDIN_NON_MP4_MESSAGE }, 400);
          }
        }

        if (draftId) {
          const { data: draft } = await supabaseAdmin
            .from("drafts")
            .select("workspace_id, images, attachments, videos")
            .eq("id", draftId)
            .maybeSingle();
          if (!draft) {
            return jsonResponse({ error: "Draft not found." }, 404);
          }
          if (video) {
            const workspaceId = typeof body.workspace_id === "string" ? body.workspace_id : "";
            if (draft.workspace_id !== workspaceId) {
              return jsonResponse({ error: "Draft not found in this workspace." }, 404);
            }
          }
          if (parseLegacyVideos(draft.videos).length > 0) {
            return jsonResponse(
              {
                error:
                  "This post contains a legacy video that can’t be published. Remove it and upload the video as a new file first.",
              },
              400,
            );
          }
          if (video) {
            const draftImages = Array.isArray(draft.images) ? draft.images : [];
            const draftAttachments = Array.isArray(draft.attachments) ? draft.attachments : [];
            if (draftImages.length > 0 || draftAttachments.length > 0) {
              return jsonResponse(
                {
                  error: "LinkedIn video posts cannot also include images or attached files.",
                },
                400,
              );
            }
          }
        }

        // Load connection — supports multi-account via optional connection_id
        const connectionId = typeof body.connection_id === "string" ? body.connection_id : null;
        let connQuery = supabaseAdmin
          .from("linkedin_connections")
          .select("id, access_token, expires_at, linkedin_member_urn")
          .eq("user_id", auth.userId);

        if (connectionId) {
          connQuery = connQuery.eq("id", connectionId);
        } else {
          // Default to first active connection
          connQuery = connQuery.order("created_at", { ascending: false }).limit(1);
        }

        const { data: connRows, error: connErr } = await connQuery;
        const conn = connRows?.[0] ?? null;

        if (connErr || !conn) {
          return jsonResponse({ error: "Connect LinkedIn in Settings before publishing." }, 400);
        }
        if (new Date(conn.expires_at).getTime() < Date.now()) {
          return jsonResponse(
            {
              error: "Your LinkedIn connection has expired. Please reconnect in Settings.",
              code: "LINKEDIN_TOKEN_EXPIRED",
            },
            400,
          );
        }

        if (video) {
          const result = await publishToLinkedIn(auth.userId, content, [], connectionId, video);
          if (!result.ok) {
            return jsonResponse(
              { error: result.error, ...(result.code ? { code: result.code } : {}) },
              result.status,
            );
          }
          if (draftId && result.postId) {
            try {
              await recordPublishedPost({
                draftId,
                userId: auth.userId,
                connectionId: conn.id,
                postId: result.postId,
              });
            } catch (e) {
              console.error("[linkedin/publish] video post stat recording failed", e);
            }
          }
          return jsonResponse({ success: true, postId: result.postId });
        }

        // If images are present, register & upload each, then attach
        const mediaAssets: { status: "READY"; media: string }[] = [];
        for (const dataUrl of images) {
          try {
            const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.*)$/.exec(dataUrl);
            if (!match) continue;
            const mime = match[1];
            const bytes = Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0));

            // 1. Register upload
            const regResp = await fetch(
              "https://api.linkedin.com/v2/assets?action=registerUpload",
              {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${conn.access_token}`,
                  "Content-Type": "application/json",
                  "X-Restli-Protocol-Version": "2.0.0",
                },
                body: JSON.stringify({
                  registerUploadRequest: {
                    recipes: ["urn:li:digitalmediaRecipe:feedshare-image"],
                    owner: conn.linkedin_member_urn,
                    serviceRelationships: [
                      {
                        relationshipType: "OWNER",
                        identifier: "urn:li:userGeneratedContent",
                      },
                    ],
                  },
                }),
              },
            );
            if (!regResp.ok) {
              const t = await regResp.text().catch(() => "");
              console.error("[linkedin/publish] register failed", regResp.status, t);
              return jsonResponse({ error: "Failed to register image with LinkedIn." }, 502);
            }
            const reg = (await regResp.json()) as {
              value: {
                asset: string;
                uploadMechanism: {
                  "com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest": {
                    uploadUrl: string;
                  };
                };
              };
            };
            const uploadUrl =
              reg.value.uploadMechanism[
                "com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest"
              ].uploadUrl;
            const asset = reg.value.asset;

            // 2. Upload binary
            const upResp = await fetch(uploadUrl, {
              method: "POST",
              headers: {
                Authorization: `Bearer ${conn.access_token}`,
                "Content-Type": mime,
              },
              body: bytes,
            });
            if (!upResp.ok) {
              const t = await upResp.text().catch(() => "");
              console.error("[linkedin/publish] image upload failed", upResp.status, t);
              return jsonResponse({ error: "Failed to upload image to LinkedIn." }, 502);
            }
            mediaAssets.push({ status: "READY", media: asset });
          } catch (e) {
            console.error("[linkedin/publish] image processing error", e);
            return jsonResponse({ error: "Image processing failed." }, 500);
          }
        }

        const shareMediaCategory =
          mediaAssets.length === 0 ? "NONE" : mediaAssets.length === 1 ? "IMAGE" : "IMAGE";

        const shareContent: Record<string, unknown> = {
          shareCommentary: { text: content },
          shareMediaCategory,
        };
        if (mediaAssets.length > 0) {
          shareContent.media = mediaAssets;
        }

        // Publish via UGC Posts API
        const ugcResp = await fetch("https://api.linkedin.com/v2/ugcPosts", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${conn.access_token}`,
            "Content-Type": "application/json",
            "X-Restli-Protocol-Version": "2.0.0",
          },
          body: JSON.stringify({
            author: conn.linkedin_member_urn,
            lifecycleState: "PUBLISHED",
            specificContent: {
              "com.linkedin.ugc.ShareContent": shareContent,
            },
            visibility: { "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC" },
          }),
        });

        if (!ugcResp.ok) {
          const txt = await ugcResp.text().catch(() => "");
          console.error("[linkedin/publish] failed", ugcResp.status, txt);
          if (ugcResp.status === 401) {
            return jsonResponse(
              {
                error: "LinkedIn rejected your token. Please reconnect in Settings.",
                code: "LINKEDIN_TOKEN_EXPIRED",
              },
              401,
            );
          }
          return jsonResponse({ error: "LinkedIn rejected the post.", details: txt }, 502);
        }

        const postId = ugcResp.headers.get("x-restli-id") ?? "";

        // Persist the published post URN on the draft (when the caller knows
        // it) and seed its stats row for engagement tracking.
        if (draftId && postId) {
          try {
            await recordPublishedPost({
              draftId,
              userId: auth.userId,
              connectionId: conn.id,
              postId,
            });
          } catch (e) {
            // Stats persistence is best-effort; never fail the publish for it.
            console.error("[linkedin/publish] post stat recording failed", e);
          }
        }

        return jsonResponse({ success: true, postId });
      },
    },
  },
});
