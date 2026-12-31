export const MAX_VIDEOS = 1;
export const VIDEO_PART_SIZE = 8 * 1024 * 1024; // 8 MiB (R2 requires >= 5 MiB except last part)
export const VIDEO_MULTIPART_THRESHOLD = 8 * 1024 * 1024;

// All video containers are accepted for storage and preview. Any other
// `video/*` MIME type reported by the browser is accepted as well.
export const ALLOWED_VIDEO_TYPES = [
  "video/mp4",
  "video/x-m4v",
  "video/quicktime",
  "video/webm",
  "video/x-matroska",
  "video/x-msvideo",
  "video/x-ms-wmv",
  "video/x-ms-asf",
  "video/x-flv",
  "video/x-f4v",
  "video/mpeg",
  "video/mp2t",
  "video/3gpp",
  "video/3gpp2",
  "video/ogg",
  "video/mxf",
  "video/x-pn-realvideo",
  "video/x-amv",
  "video/x-ivf",
  "video/divx",
  "video/x-yuv4mpeg",
  "application/vnd.rn-realmedia",
  "application/vnd.rn-realmedia-vbr",
] as const;
export type AllowedVideoMime = string;

const VIDEO_MIME_BY_EXTENSION: Record<string, AllowedVideoMime> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".f4p": "video/mp4",
  ".mov": "video/quicktime",
  ".qt": "video/quicktime",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".mk3d": "video/x-matroska",
  ".avi": "video/x-msvideo",
  ".divx": "video/divx",
  ".xvid": "video/x-msvideo",
  ".wmv": "video/x-ms-wmv",
  ".asf": "video/x-ms-asf",
  ".flv": "video/x-flv",
  ".f4v": "video/x-f4v",
  ".mpg": "video/mpeg",
  ".mpeg": "video/mpeg",
  ".mpe": "video/mpeg",
  ".m1v": "video/mpeg",
  ".m2v": "video/mpeg",
  ".mpv": "video/mpeg",
  ".dvd": "video/mpeg",
  ".vob": "video/mpeg",
  ".ts": "video/mp2t",
  ".mts": "video/mp2t",
  ".m2ts": "video/mp2t",
  ".m2p": "video/mp2t",
  ".3gp": "video/3gpp",
  ".3gpp": "video/3gpp",
  ".3g2": "video/3gpp2",
  ".3gpp2": "video/3gpp2",
  ".ogv": "video/ogg",
  ".ogm": "video/ogg",
  ".mxf": "video/mxf",
  ".rm": "application/vnd.rn-realmedia",
  ".rmvb": "application/vnd.rn-realmedia-vbr",
  ".amv": "video/x-amv",
  ".ivf": "video/x-ivf",
  ".y4m": "video/x-yuv4mpeg",
  ".m4s": "video/mp4",
};

export const ALLOWED_VIDEO_EXTENSIONS = Object.keys(VIDEO_MIME_BY_EXTENSION) as string[];

export const VIDEO_FILE_ACCEPT = ["video/*", ...ALLOWED_VIDEO_EXTENSIONS].join(",");

export function normalizeVideoMime(value: string): string {
  return value.split(";")[0].trim().toLowerCase();
}

/** True for any video MIME type, including standard browser-reported variants. */
export function isAllowedVideoMime(value: string): value is AllowedVideoMime {
  const mime = normalizeVideoMime(value);
  if (!mime) return false;
  if (mime.startsWith("video/") && mime.length > "video/".length) return true;
  return (ALLOWED_VIDEO_TYPES as readonly string[]).includes(mime);
}

export function isAllowedVideoName(name: string): boolean {
  const lower = name.toLowerCase();
  return ALLOWED_VIDEO_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function inferVideoMimeFromName(name: string): AllowedVideoMime | null {
  const lower = name.toLowerCase();
  for (const [ext, mime] of Object.entries(VIDEO_MIME_BY_EXTENSION)) {
    if (lower.endsWith(ext)) return mime;
  }
  return null;
}

/** LinkedIn's current Videos API accepts MP4 files only. */
export const LINKEDIN_VIDEO_MIME = "video/mp4";
export const LINKEDIN_NON_MP4_MESSAGE =
  "LinkedIn only accepts MP4 videos. This video is stored and previewable, but convert or re-upload it as MP4 to publish or schedule it.";

export function isLinkedInPublishableVideoMime(mime: string | null | undefined): boolean {
  return normalizeVideoMime(mime ?? "") === LINKEDIN_VIDEO_MIME;
}

export type VideoValidation =
  { ok: true; file: File; mime: AllowedVideoMime } | { ok: false; reason: string };

export function validateVideoFile(file: File, maxBytes: number): VideoValidation {
  const declaredMime = normalizeVideoMime(file.type);
  const hasVideoMime = isAllowedVideoMime(declaredMime);
  if (!isAllowedVideoName(file.name) && !hasVideoMime) {
    return { ok: false, reason: `"${file.name}" is not a supported video format.` };
  }
  const mime = hasVideoMime ? declaredMime : inferVideoMimeFromName(file.name);
  if (!mime) {
    return { ok: false, reason: `"${file.name}" uses an unsupported video format.` };
  }
  if (file.size <= 0) return { ok: false, reason: `"${file.name}" is empty.` };
  if (file.size > maxBytes) {
    return {
      ok: false,
      reason: `"${file.name}" is ${formatVideoBytes(file.size)} — max is ${formatVideoBytes(maxBytes)}.`,
    };
  }
  return { ok: true, file, mime };
}

export function formatVideoBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export type VideoAsset = {
  id: string;
  draftId: string | null;
  name: string;
  size: number;
  mime: string;
  status: "uploading" | "ready" | "delete_pending";
  createdAt: string;
  previewUrl?: string;
  previewExpiresAt?: string;
};

export type LegacyVideo = {
  url: string;
  name: string;
  provider: "supabase";
};

export type VideoUploadStatus = "uploading" | "verifying" | "failed";

export type VideoUploadTask = {
  localId: string;
  file: File;
  name: string;
  size: number;
  mime: string;
  progress: number;
  status: VideoUploadStatus;
  error?: string;
};
