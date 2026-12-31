import { supabaseAdmin } from "@/lib/supabase-admin.server";
import { getObjectRange } from "@/lib/r2.server";
import { isLinkedInPublishableVideoMime, LINKEDIN_NON_MP4_MESSAGE } from "@/lib/video-media";

export type PublishResult =
  { ok: true; postId: string } | { ok: false; status: number; error: string; code?: string };

export type PublishVideo = {
  id: string;
  storageKey: string;
  size: number;
  mime: string;
  name: string;
};

const LINKEDIN_VERSION = process.env.LINKEDIN_API_VERSION?.trim() || "202611";

function linkedInHeaders(accessToken: string, json = true): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    ...(json ? { "Content-Type": "application/json" } : {}),
    "X-Restli-Protocol-Version": "2.0.0",
    "LinkedIn-Version": LINKEDIN_VERSION,
  };
}

type InitializeVideoResponse = {
  value: {
    video: string;
    uploadToken?: string;
    uploadInstructions: { uploadUrl: string; firstByte: number; lastByte: number }[];
  };
};

/**
 * Upload a video through LinkedIn's current Videos API, streaming each byte
 * range straight from R2 to LinkedIn. No full-file buffer is ever created.
 */
async function uploadVideoToLinkedIn(
  accessToken: string,
  ownerUrn: string,
  video: PublishVideo,
): Promise<{ ok: true; urn: string } | { ok: false; error: string; status: number }> {
  if (!video.storageKey) return { ok: false, error: "Video storage key is missing.", status: 400 };
  if (video.size > 500 * 1024 * 1024) {
    return { ok: false, error: "LinkedIn accepts videos up to 500 MB.", status: 400 };
  }
  if (!video.mime.startsWith("video/")) {
    return { ok: false, error: "LinkedIn only accepts video files here.", status: 400 };
  }
  if (!isLinkedInPublishableVideoMime(video.mime)) {
    return { ok: false, error: LINKEDIN_NON_MP4_MESSAGE, status: 400 };
  }

  const initResp = await fetch("https://api.linkedin.com/rest/videos?action=initializeUpload", {
    method: "POST",
    headers: linkedInHeaders(accessToken),
    body: JSON.stringify({
      initializeUploadRequest: {
        owner: ownerUrn,
        fileSizeBytes: video.size,
        uploadCaptions: false,
        uploadThumbnail: false,
      },
    }),
  });
  if (!initResp.ok) {
    const text = await initResp.text().catch(() => "");
    console.error("[linkedin/video] initialize failed", initResp.status, text.slice(0, 500));
    return {
      ok: false,
      status: initResp.status === 401 ? 401 : 502,
      error:
        initResp.status === 401
          ? "LinkedIn rejected your token. Please reconnect in Settings."
          : "LinkedIn could not initialize the video upload.",
    };
  }
  const init = (await initResp.json()) as InitializeVideoResponse;
  const instructions = init.value?.uploadInstructions ?? [];
  if (!init.value?.video || instructions.length === 0) {
    return { ok: false, error: "LinkedIn returned no video upload instructions.", status: 502 };
  }

  const partIds: string[] = [];
  for (const part of instructions) {
    const length = part.lastByte - part.firstByte + 1;
    if (!Number.isFinite(length) || length <= 0) {
      return { ok: false, error: "LinkedIn returned an invalid video byte range.", status: 502 };
    }
    let rangeResp: Response;
    try {
      rangeResp = await getObjectRange(video.storageKey, part.firstByte, part.lastByte);
    } catch (e) {
      console.error("[linkedin/video] R2 range read failed", e);
      return { ok: false, error: "Could not read the stored video.", status: 502 };
    }
    if (part.firstByte > 0 && rangeResp.status === 200) {
      await rangeResp.body?.cancel().catch(() => undefined);
      return { ok: false, error: "R2 did not honor the video byte range.", status: 502 };
    }
    const rangeLength = rangeResp.headers.get("content-length");
    if (rangeLength !== null && Number(rangeLength) !== length) {
      await rangeResp.body?.cancel().catch(() => undefined);
      return {
        ok: false,
        error: "Stored video size does not match LinkedIn's range.",
        status: 502,
      };
    }
    if (!rangeResp.body) {
      return { ok: false, error: "Stored video range was empty.", status: 502 };
    }

    let upResp: Response;
    try {
      upResp = await fetch(part.uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Length": String(length),
        },
        body: rangeResp.body,
      });
    } catch (e) {
      console.error("[linkedin/video] part upload failed", e);
      return { ok: false, error: "Video upload to LinkedIn was interrupted.", status: 502 };
    }
    if (!upResp.ok) {
      const text = await upResp.text().catch(() => "");
      console.error("[linkedin/video] part upload rejected", upResp.status, text.slice(0, 300));
      return { ok: false, error: "LinkedIn rejected a video part.", status: 502 };
    }
    const etag = upResp.headers.get("etag");
    if (!etag) {
      return { ok: false, error: "LinkedIn did not return a video part id.", status: 502 };
    }
    partIds.push(etag.replace(/^"+|"+$/g, ""));
  }

  const finalizeResp = await fetch("https://api.linkedin.com/rest/videos?action=finalizeUpload", {
    method: "POST",
    headers: linkedInHeaders(accessToken),
    body: JSON.stringify({
      finalizeUploadRequest: {
        video: init.value.video,
        uploadToken: init.value.uploadToken ?? "",
        uploadedPartIds: partIds,
      },
    }),
  });
  if (!finalizeResp.ok) {
    const text = await finalizeResp.text().catch(() => "");
    console.error("[linkedin/video] finalize failed", finalizeResp.status, text.slice(0, 500));
    return { ok: false, error: "LinkedIn could not finalize the video upload.", status: 502 };
  }
  return { ok: true, urn: init.value.video };
}

async function publishVideoPost(
  accessToken: string,
  ownerUrn: string,
  content: string,
  videoUrn: string,
  title: string,
): Promise<{ ok: true; postId: string } | { ok: false; error: string; status: number }> {
  const resp = await fetch("https://api.linkedin.com/rest/posts", {
    method: "POST",
    headers: linkedInHeaders(accessToken),
    body: JSON.stringify({
      author: ownerUrn,
      commentary: content,
      visibility: "PUBLIC",
      distribution: {
        feedDistribution: "MAIN_FEED",
        targetEntities: [],
        thirdPartyDistributionChannels: [],
      },
      content: {
        media: {
          id: videoUrn,
          ...(title.trim() ? { title: title.trim().slice(0, 200) } : {}),
        },
      },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    }),
  });
  if (!resp.ok) {
    const txt = await resp.text().catch(() => "");
    console.error("[linkedin/publish] video post failed", resp.status, txt.slice(0, 500));
    if (resp.status === 401) {
      return {
        ok: false,
        status: 401,
        error: "LinkedIn rejected your token. Please reconnect in Settings.",
      };
    }
    return { ok: false, status: 502, error: "LinkedIn rejected the video post." };
  }
  return { ok: true, postId: resp.headers.get("x-restli-id") ?? "" };
}

export async function publishToLinkedIn(
  userId: string,
  content: string,
  images: string[] = [],
  connectionId: string | null = null,
  video: PublishVideo | null = null,
): Promise<PublishResult> {
  if (!content.trim()) return { ok: false, status: 400, error: "Empty content." };
  if (content.length > 3000)
    return { ok: false, status: 400, error: "Exceeds LinkedIn 3,000 char limit." };

  const safeImages = video
    ? []
    : images.filter((v) => typeof v === "string" && v.startsWith("data:image/")).slice(0, 9);
  if (video && images.length > 0) {
    return {
      ok: false,
      status: 400,
      error: "LinkedIn posts cannot combine a video with images.",
    };
  }

  let connQuery = supabaseAdmin
    .from("linkedin_connections")
    .select("id, access_token, expires_at, linkedin_member_urn")
    .eq("user_id", userId);

  if (connectionId) {
    connQuery = connQuery.eq("id", connectionId);
  } else {
    connQuery = connQuery.order("created_at", { ascending: false }).limit(1);
  }

  const { data: connRows, error: connErr } = await connQuery;
  const conn = connRows?.[0] ?? null;
  if (connErr || !conn) return { ok: false, status: 400, error: "LinkedIn not connected." };
  if (new Date(conn.expires_at).getTime() < Date.now()) {
    return {
      ok: false,
      status: 400,
      error: "LinkedIn connection expired.",
      code: "LINKEDIN_TOKEN_EXPIRED",
    };
  }

  if (video) {
    const uploaded = await uploadVideoToLinkedIn(
      conn.access_token,
      conn.linkedin_member_urn,
      video,
    );
    if (!uploaded.ok) {
      return {
        ok: false,
        status: uploaded.status,
        error: uploaded.error,
        ...(uploaded.status === 401 ? { code: "LINKEDIN_TOKEN_EXPIRED" } : {}),
      };
    }
    const posted = await publishVideoPost(
      conn.access_token,
      conn.linkedin_member_urn,
      content,
      uploaded.urn,
      video.name.replace(/\.[a-z0-9]+$/i, ""),
    );
    if (!posted.ok) {
      return {
        ok: false,
        status: posted.status,
        error: posted.error,
        ...(posted.status === 401 ? { code: "LINKEDIN_TOKEN_EXPIRED" } : {}),
      };
    }
    return { ok: true, postId: posted.postId };
  }

  const mediaAssets: { status: "READY"; media: string }[] = [];
  for (const dataUrl of safeImages) {
    const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.*)$/.exec(dataUrl);
    if (!match) continue;
    const mime = match[1];
    const bytes = Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0));
    const regResp = await fetch("https://api.linkedin.com/v2/assets?action=registerUpload", {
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
            { relationshipType: "OWNER", identifier: "urn:li:userGeneratedContent" },
          ],
        },
      }),
    });
    if (!regResp.ok) return { ok: false, status: 502, error: "Image register failed." };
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
      reg.value.uploadMechanism["com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest"]
        .uploadUrl;
    const upResp = await fetch(uploadUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${conn.access_token}`, "Content-Type": mime },
      body: bytes,
    });
    if (!upResp.ok) return { ok: false, status: 502, error: "Image upload failed." };
    mediaAssets.push({ status: "READY", media: reg.value.asset });
  }

  const shareContent: Record<string, unknown> = {
    shareCommentary: { text: content },
    shareMediaCategory: mediaAssets.length ? "IMAGE" : "NONE",
  };
  if (mediaAssets.length) shareContent.media = mediaAssets;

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
      specificContent: { "com.linkedin.ugc.ShareContent": shareContent },
      visibility: { "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC" },
    }),
  });
  if (!ugcResp.ok) {
    const txt = await ugcResp.text().catch(() => "");
    return {
      ok: false,
      status: ugcResp.status === 401 ? 401 : 502,
      error: ugcResp.status === 401 ? "LinkedIn token rejected." : `LinkedIn error: ${txt}`,
      ...(ugcResp.status === 401 ? { code: "LINKEDIN_TOKEN_EXPIRED" } : {}),
    };
  }
  const postId = ugcResp.headers.get("x-restli-id") ?? "";
  return { ok: true, postId };
}
