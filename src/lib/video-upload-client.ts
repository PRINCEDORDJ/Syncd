import type { LegacyVideo, VideoAsset } from "@/lib/video-media";

async function apiJson<T>(url: string, token: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });
  const data = (await resp.json().catch(() => ({}))) as T & { error?: string };
  if (!resp.ok) throw new Error(data.error || `Request failed (${resp.status}).`);
  return data;
}

type UploadInit =
  | {
      asset: { id: string; name: string; size: number; mime: string };
      sessionId: string;
      uploadType: "single";
      url: string;
      expiresAt: string;
    }
  | {
      asset: { id: string; name: string; size: number; mime: string };
      sessionId: string;
      uploadType: "multipart";
      partSize: number;
      totalParts: number;
      parts: { partNumber: number; url: string }[];
      expiresAt: string;
    };

function putWithProgress(
  url: string,
  body: Blob,
  contentType: string,
  onProgress: (loaded: number) => void,
  signal: AbortSignal,
): Promise<{ etag: string | null }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      fn();
    };
    const onAbort = () => {
      xhr.abort();
      finish(() => reject(new DOMException("Upload cancelled.", "AbortError")));
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
    xhr.open("PUT", url, true);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        finish(() => resolve({ etag: xhr.getResponseHeader("ETag") }));
      } else {
        finish(() =>
          reject(new Error(`R2 upload failed (${xhr.status}). Check the bucket CORS policy.`)),
        );
      }
    };
    xhr.onerror = () => {
      finish(() =>
        reject(
          new Error(
            "Network error while uploading to R2. Check that R2_ACCOUNT_ID is the 32-character Cloudflare account ID, the bucket exists, and its CORS policy allows this origin's PUT requests.",
          ),
        ),
      );
    };
    xhr.onabort = () => {
      finish(() => reject(new DOMException("Upload cancelled.", "AbortError")));
    };
    xhr.send(body);
  });
}

async function abortSession(token: string, sessionId: string): Promise<void> {
  try {
    await fetch("/api/media/abort", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ sessionId }),
    });
  } catch {
    // The scheduled cleanup will release this reservation if the request failed.
  }
}

export async function uploadVideo(input: {
  token: string;
  workspaceId: string;
  draftId: string | null;
  file: File;
  mime: string;
  signal: AbortSignal;
  onProgress: (fraction: number) => void;
  onVerifying: () => void;
}): Promise<VideoAsset> {
  const { token, workspaceId, draftId, file, mime, signal } = input;
  const init = await apiJson<UploadInit>("/api/media/upload", token, {
    method: "POST",
    body: JSON.stringify({
      workspace_id: workspaceId,
      draft_id: draftId,
      name: file.name,
      size: file.size,
      mime,
    }),
    signal,
  });

  try {
    if (init.uploadType === "single") {
      await putWithProgress(
        init.url,
        file,
        mime,
        (loaded) => input.onProgress(file.size ? loaded / file.size : 0),
        signal,
      );
    } else {
      const partsResult: { partNumber: number; etag: string }[] = [];
      let completedBytes = 0;
      for (const part of init.parts) {
        if (signal.aborted) throw new DOMException("Upload cancelled.", "AbortError");
        const start = (part.partNumber - 1) * init.partSize;
        const end = Math.min(file.size, start + init.partSize);
        const blob = file.slice(start, end);
        const { etag } = await putWithProgress(
          part.url,
          blob,
          "application/octet-stream",
          (loaded) => {
            const done = completedBytes + loaded;
            input.onProgress(file.size ? Math.min(1, done / file.size) : 0);
          },
          signal,
        );
        if (!etag) throw new Error("R2 did not return an ETag for a video part.");
        completedBytes += end - start;
        partsResult.push({ partNumber: part.partNumber, etag });
      }
      input.onVerifying();
      const res = await apiJson<{ video: VideoAsset }>("/api/media/complete", token, {
        method: "POST",
        body: JSON.stringify({ sessionId: init.sessionId, parts: partsResult }),
        signal,
      });
      return res.video;
    }

    input.onVerifying();
    const res = await apiJson<{ video: VideoAsset }>("/api/media/complete", token, {
      method: "POST",
      body: JSON.stringify({ sessionId: init.sessionId }),
      signal,
    });
    return res.video;
  } catch (e) {
    await abortSession(token, init.sessionId);
    throw e;
  }
}

export async function listVideos(
  token: string,
  workspaceId: string,
  draftId?: string | null,
): Promise<{
  videos: VideoAsset[];
  legacyVideos: LegacyVideo[];
  legacyByDraft: Record<string, LegacyVideo[]>;
}> {
  const params = new URLSearchParams({ workspace_id: workspaceId });
  if (draftId) params.set("draft_id", draftId);
  const data = await apiJson<{
    videos: VideoAsset[];
    legacyVideos: LegacyVideo[];
    legacyByDraft?: Record<string, LegacyVideo[]>;
  }>(`/api/media/list?${params.toString()}`, token, { method: "GET" });
  return {
    videos: data.videos ?? [],
    legacyVideos: data.legacyVideos ?? [],
    legacyByDraft: data.legacyByDraft ?? {},
  };
}

export async function attachVideos(
  token: string,
  workspaceId: string,
  draftId: string,
  assetIds: string[],
): Promise<void> {
  await apiJson("/api/media/attach", token, {
    method: "POST",
    body: JSON.stringify({ workspace_id: workspaceId, draft_id: draftId, asset_ids: assetIds }),
  });
}

export async function deleteVideoOnServer(token: string, assetId: string): Promise<void> {
  await apiJson("/api/media/delete", token, {
    method: "POST",
    body: JSON.stringify({ asset_id: assetId }),
  });
}

export async function deleteLegacyVideoOnServer(
  token: string,
  workspaceId: string,
  draftId: string,
  url: string,
): Promise<void> {
  await apiJson("/api/media/delete-legacy", token, {
    method: "POST",
    body: JSON.stringify({ workspace_id: workspaceId, draft_id: draftId, url }),
  });
}

export async function deleteDraftOnServer(token: string, draftId: string): Promise<void> {
  await apiJson("/api/drafts/delete", token, {
    method: "POST",
    body: JSON.stringify({ draft_id: draftId }),
  });
}

export async function refreshVideoPreview(
  token: string,
  assetId: string,
): Promise<{ url: string; expiresAt: string }> {
  return apiJson(`/api/media/preview?id=${encodeURIComponent(assetId)}`, token, { method: "GET" });
}
