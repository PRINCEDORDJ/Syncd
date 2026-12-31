import {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  useMemo,
  useCallback,
  type ReactNode,
} from "react";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { createUniqueChannel } from "@/lib/realtime";
import { normalizeLinkedInPostUrn } from "@/lib/linkedin-post-urn";
import type { Json } from "@/integrations/supabase/types";
import type { Workspace } from "@/lib/workspace-access";
import {
  MAX_IMAGES,
  MAX_ATTACHMENTS,
  dataUrlByteSize,
  validateImageBatch,
  validateAttachmentBatch,
  type AttachmentItem,
} from "@/lib/image-validation";
import {
  parseDualStream,
  applyCanvasResult,
  EDIT_FAILURE_MESSAGE,
  type EditOp,
} from "@/lib/ai-reply-format";
import {
  DEFAULT_ATTACHMENT_PROMPT,
  MAX_MESSAGE_ATTACHMENTS,
  inferAttachmentKind,
  toChatMessageAttachments,
  validateMessageAttachmentBatch,
  type ChatMessageAttachment,
  type MessageAttachment,
} from "@/lib/attachments";
import { prepareMessageAttachment } from "@/lib/attachment-preview";
import {
  isLinkedInPublishableVideoMime,
  LINKEDIN_NON_MP4_MESSAGE,
  MAX_VIDEOS,
  validateVideoFile,
  type LegacyVideo,
  type VideoAsset,
  type VideoUploadTask,
} from "@/lib/video-media";
import {
  attachVideos,
  deleteLegacyVideoOnServer,
  deleteVideoOnServer,
  listVideos,
  refreshVideoPreview as refreshVideoPreviewRequest,
  uploadVideo,
} from "@/lib/video-upload-client";
import { PLAN_LIMITS, type PlanTier } from "@/lib/plans";

const ACTIVE_WORKSPACE_KEY = "syncd:active-workspace";
const AI_MODE_KEY = "syncd:ai-mode";

export const TONES = ["Authoritative & Warm", "Conversational", "Expert", "Storytelling"] as const;
export type Tone = (typeof TONES)[number];

/** Canonical tone values (what is stored on drafts and validated by the API)
 *  paired with plain-English display names users actually understand. */
export const TONE_LABELS: Record<Tone, string> = {
  "Authoritative & Warm": "Confident & Warm",
  Conversational: "Conversational",
  Expert: "Expert",
  Storytelling: "Storytelling",
};

export const TONE_HINTS: Record<Tone, string> = {
  "Authoritative & Warm": "Warm and capable, human",
  Conversational: "Casual, like a friend",
  Expert: "Direct, takes a stance",
  Storytelling: "Narrative-driven",
};

export type AiMode = "assistant" | "post-generator";

export type ChatRole = "user" | "assistant" | "system";
export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  /** Files attached to this chat message (chat attachments, not canvas media). */
  attachments?: ChatMessageAttachment[];
  /** If true, this message is a canvas update summary, not a conversational reply */
  isCanvasUpdate?: boolean;
  /** If true, this turn changed the canvas (rendered as a "Canvas updated" chip) */
  canvasEdited?: boolean;
  /**
   * Canvas text captured just before this assistant turn ran (Post mode only).
   * Used by "Try again" and "Edit message" to restore the canvas before
   * regenerating. In-memory only — after a reload it is not available.
   */
  canvasBefore?: string;
}

/** An active (non-expired) LinkedIn connection available for publishing. */
export interface LinkedInConnectionInfo {
  id: string;
  linkedin_name: string | null;
  linkedin_picture_url: string | null;
  linkedin_member_urn: string;
  expires_at: string;
}

export interface WorkspaceState {
  // Workspace
  activeWorkspaceId: string | null;
  // Draft
  draftId: string | null;
  draft: string;
  title: string;
  titleEdited: boolean;
  tone: Tone;
  aiMode: AiMode;
  images: string[];
  attachments: AttachmentItem[];
  /** Ready R2-backed videos attached to the current post (max 1). */
  videos: VideoAsset[];
  /** Legacy inline/Supabase videos on the current draft (read/remove only). */
  legacyVideos: LegacyVideo[];
  /** Active or failed browser video upload tasks for the current draft. */
  videoUploads: VideoUploadTask[];
  /** Files attached to the next chat message (independent of canvas media). */
  pendingAttachments: MessageAttachment[];
  /** True while pending chat attachments are being read into memory. */
  attachmentsPreparing: boolean;
  /** Validation/read errors for chat attachments (shown in the composer). */
  attachmentError: string | null;
  saving: boolean;
  /** Conversation thread id — shared with chat_messages / drafts.thread_id */
  threadId: string;
  // Generation
  generating: boolean;
  error: string | null;
  success: string | null;
  // Chat
  messages: ChatMessage[];
  /** Id of the user message currently being edited, if any. */
  editingMessageId: string | null;
  // Publish
  publishing: boolean;
  isPublished: boolean;
  linkedinConnected: boolean | null;
  /** Active LinkedIn connections for the signed-in user (oldest first). */
  linkedinConnections: LinkedInConnectionInfo[];
  /** Currently selected connection for publish/schedule. Null = most recent. */
  linkedinConnectionId: string | null;
  // Counts
  charCount: number;
  wordCount: number;
  overLimit: boolean;
}

export interface WorkspaceActions {
  setActiveWorkspace: (ws: Workspace) => void;
  setDraft: (d: string) => void;
  setTitle: (t: string) => void;
  setTitleEdited: (v: boolean) => void;
  setTone: (t: Tone) => void;
  setAiMode: (m: AiMode) => void;
  setImages: React.Dispatch<React.SetStateAction<string[]>>;
  setAttachments: React.Dispatch<React.SetStateAction<AttachmentItem[]>>;
  setError: (e: string | null) => void;
  setSuccess: (s: string | null) => void;
  handleFiles: (files: FileList | null) => Promise<void>;
  removeImage: (idx: number) => void;
  handleAttachFiles: (files: FileList | null) => Promise<void>;
  removeAttachment: (idx: number) => void;
  handleVideoFiles: (files: FileList | null) => Promise<void>;
  retryVideoUpload: (localId: string) => Promise<void>;
  cancelVideoUpload: (localId: string) => void;
  removeVideo: (assetId: string) => Promise<void>;
  removeLegacyVideo: (url: string) => Promise<void>;
  refreshVideoPreview: (assetId: string) => Promise<void>;
  /** Attach files to the AI chat message (separate from canvas media). */
  handleMessageFiles: (files: FileList | null) => Promise<void>;
  removePendingAttachment: (id: string) => void;
  clearPendingAttachments: () => void;
  /** Loads the persisted bytes for an attachment on demand (lazy, per click). */
  getAttachmentDataUrl: (messageId: string, attachmentId: string) => Promise<string | null>;
  saveDraft: (asPublished?: boolean) => Promise<string | null>;
  /** Send a message: first turn = generate, subsequent = refine */
  sendMessage: (userInput: string) => Promise<void>;
  /**
   * Load a user message back into the composer for editing. The transcript is
   * only truncated (locally + in the database) when the edited message is sent.
   * Returns the message text, or null when it cannot be edited.
   */
  editMessage: (messageId: string) => Promise<string | null>;
  /** Exit edit mode without changing the conversation. */
  cancelEditMessage: () => void;
  /**
   * Re-run the assistant turn for a message: removes that reply and everything
   * after it, then streams a fresh response to the same user message.
   */
  retryMessage: (messageId: string) => Promise<void>;
  /** Abort an in-flight generation/stream */
  abortGeneration: () => void;
  /**
   * Start a fresh conversation. When a draft is open the new thread attaches to
   * it on the next turn (many chats per draft); with no draft this is a new
   * draft session.
   */
  newChat: () => void;
  /**
   * Open a chat thread (from the history list) and restore its transcript.
   * Standalone threads reset the canvas; threads linked to a draft load it.
   */
  openThread: (thread: { thread_id: string; draft_id: string | null }) => Promise<void>;
  publish: () => Promise<void>;
  setLinkedinConnectionId: (id: string | null) => void;
  loadDraft: (row: {
    id: string;
    content: string;
    title: string;
    tone: string;
    images: string[];
    attachments: AttachmentItem[];
    raw_input: string;
    thread_id?: string | null;
    published?: boolean;
  }) => void;
  newDraft: () => void;
}

type WorkspaceCtx = WorkspaceState & WorkspaceActions;

export const WorkspaceContext = createContext<WorkspaceCtx | null>(null);

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return ctx;
}

function deriveTitle(content: string): string {
  const cleaned = content
    .replace(/[#*_`>~]+/g, " ")
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "Untitled draft";
  const firstSentence = cleaned.split(/(?<=[.!?])\s+/)[0] ?? cleaned;
  let t = firstSentence.trim();
  const MAX = 60;
  if (t.length > MAX) {
    const slice = t.slice(0, MAX);
    const lastSpace = slice.lastIndexOf(" ");
    t = (lastSpace > 30 ? slice.slice(0, lastSpace) : slice).trim() + "…";
  }
  t = t.replace(/[.,;:!?\-–—]+$/g, "").trim();
  return t || "Untitled draft";
}

function makeId() {
  return Math.random().toString(36).slice(2);
}

/**
 * Chat messages use UUIDs so the client knows the primary key of the row the
 * server is about to insert. That lets "Edit message" / "Try again" delete the
 * exact rows (the database-generated id is not returned to the client).
 */
function makeChatId(): string {
  try {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  } catch {
    // fall through
  }
  // RFC 4122 v4 from Math.random — only reached when crypto is unavailable
  // (the id must stay a UUID or the row can never be deleted by id).
  const bytes = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** True for ids that can exist in chat_messages (persisted rows). */
function isChatUuid(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

function newThreadId(): string {
  try {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  } catch {
    // fall through
  }
  return `thr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Reads an SSE stream and accumulates the full text, calling onChunk for each delta. */
async function consumeSseStream(resp: Response, onChunk: (chunk: string) => void): Promise<void> {
  if (!resp.body) throw new Error("Empty response body.");
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let done = false;
  while (!done) {
    const { done: sd, value } = await reader.read();
    if (sd) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) !== -1) {
      let line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (line.startsWith(":") || line.trim() === "") continue;
      if (!line.startsWith("data: ")) continue;
      const payloadStr = line.slice(6).trim();
      if (payloadStr === "[DONE]") {
        done = true;
        break;
      }
      try {
        const parsed = JSON.parse(payloadStr);
        if (typeof parsed.error === "string") throw new Error(parsed.error);
        const content: string | undefined = parsed.choices?.[0]?.delta?.content;
        if (content) onChunk(content);
      } catch {
        buf = line + "\n" + buf;
        break;
      }
    }
  }
}

function readStoredWorkspaceId(): string | null {
  try {
    const raw = localStorage.getItem(ACTIVE_WORKSPACE_KEY);
    if (!raw) return null;
    const ws = JSON.parse(raw) as Workspace;
    return ws.id ?? null;
  } catch {
    return null;
  }
}

function persistActiveWorkspace(ws: Workspace) {
  try {
    localStorage.setItem(ACTIVE_WORKSPACE_KEY, JSON.stringify(ws));
  } catch {
    // storage unavailable — non-fatal
  }
}

function readStoredAiMode(): AiMode {
  try {
    const v = localStorage.getItem(AI_MODE_KEY);
    if (v === "assistant" || v === "post-generator") return v;
  } catch {
    // storage unavailable — non-fatal
  }
  return "post-generator";
}

function persistAiMode(mode: AiMode) {
  try {
    localStorage.setItem(AI_MODE_KEY, mode);
  } catch {
    // storage unavailable — non-fatal
  }
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id;

  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(() =>
    readStoredWorkspaceId(),
  );
  const [draftId, setDraftId] = useState<string | null>(null);
  const [threadId, setThreadId] = useState<string>(() => newThreadId());
  const [draft, setDraft] = useState("");
  const [title, setTitle] = useState("Untitled draft");
  const [titleEdited, setTitleEdited] = useState(false);
  const [tone, setTone] = useState<Tone>("Authoritative & Warm");
  const [aiMode, setAiModeState] = useState<AiMode>(() => readStoredAiMode());
  const [images, setImages] = useState<string[]>([]);
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [videos, setVideos] = useState<VideoAsset[]>([]);
  const [legacyVideos, setLegacyVideos] = useState<LegacyVideo[]>([]);
  const [videoUploads, setVideoUploads] = useState<VideoUploadTask[]>([]);
  const [pendingAttachments, setPendingAttachments] = useState<MessageAttachment[]>([]);
  const [attachmentsPreparing, setAttachmentsPreparing] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [isPublished, setIsPublished] = useState(false);
  const [linkedinConnected, setLinkedinConnected] = useState<boolean | null>(null);
  const [linkedinConnections, setLinkedinConnections] = useState<LinkedInConnectionInfo[]>([]);
  const [linkedinConnectionId, setLinkedinConnectionId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  // Latest committed canvas text — used to validate targeted edit ops at stream
  // completion even if the closure value is stale.
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  // Monotonic token so a slow chat-history fetch never overwrites newer state.
  const loadSeqRef = useRef(0);
  // Composer attachments as they were before "Edit message" replaced them, so
  // cancelling the edit restores the user's own pending files.
  const pendingAttachmentsBeforeEditRef = useRef<MessageAttachment[]>([]);
  const draftIdRef = useRef<string | null>(draftId);
  useEffect(() => {
    draftIdRef.current = draftId;
  }, [draftId]);
  const videosRef = useRef<VideoAsset[]>([]);
  useEffect(() => {
    videosRef.current = videos;
  }, [videos]);
  const legacyVideosRef = useRef<LegacyVideo[]>([]);
  useEffect(() => {
    legacyVideosRef.current = legacyVideos;
  }, [legacyVideos]);
  const videoUploadsRef = useRef<VideoUploadTask[]>([]);
  useEffect(() => {
    videoUploadsRef.current = videoUploads;
  }, [videoUploads]);
  const videoUploadControllersRef = useRef<Map<string, AbortController>>(new Map());
  // Bumped whenever the current draft/workspace changes or an upload is reset.
  // Uploads and preview loads compare this to avoid applying stale results.
  const mediaSeqRef = useRef(0);

  const cancelAllVideoUploads = useCallback(() => {
    mediaSeqRef.current += 1;
    for (const controller of videoUploadControllersRef.current.values()) {
      try {
        controller.abort();
      } catch {
        // ignore
      }
    }
    videoUploadControllersRef.current.clear();
    setVideoUploads([]);
  }, []);

  const resetVideoState = useCallback(() => {
    cancelAllVideoUploads();
    setVideos([]);
    setLegacyVideos([]);
  }, [cancelAllVideoUploads]);

  // Reset all workspace state on account switch / sign-out so a previous
  // user's in-progress draft is never carried into another session
  // (important now that the provider lives above all routes).
  useEffect(() => {
    loadSeqRef.current += 1;
    resetVideoState();
    setDraftId(null);
    draftIdRef.current = null;
    setThreadId(newThreadId());
    setDraft("");
    setTitle("Untitled draft");
    setTitleEdited(false);
    setTone("Authoritative & Warm");
    setImages([]);
    setAttachments([]);
    setPendingAttachments([]);
    setMessages([]);
    setEditingMessageId(null);
    setError(null);
    setSuccess(null);
    setIsPublished(false);
  }, [userId, resetVideoState]);

  // Ensure active workspace is resolved and valid for current user.
  // Source of truth order: localStorage (fast cache) → profiles.active_workspace_id
  // (server-persisted, follows the user across devices) → owned workspace →
  // first active membership. Everything is validated against workspace access.
  useEffect(() => {
    if (!user) {
      setActiveWorkspaceId(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      // 1. Validate the cached choice
      if (activeWorkspaceId) {
        const { data: hasAccess } = await supabase.rpc("has_workspace_access", {
          _user_id: user.id,
          _workspace_id: activeWorkspaceId,
        });
        if (hasAccess) return;
      }

      // 2. Server-persisted active workspace
      const { data: profile } = await supabase
        .from("profiles")
        .select("active_workspace_id")
        .eq("user_id", user.id)
        .maybeSingle();
      if (cancelled) return;
      const serverWsId = profile?.active_workspace_id;
      if (serverWsId) {
        const { data: hasAccess } = await supabase.rpc("has_workspace_access", {
          _user_id: user.id,
          _workspace_id: serverWsId,
        });
        if (hasAccess) {
          const { data: ws } = await supabase
            .from("workspaces")
            .select("id, name, owner_id, created_at, updated_at")
            .eq("id", serverWsId)
            .maybeSingle();
          if (ws) {
            setActiveWorkspaceId(ws.id);
            persistActiveWorkspace(ws as Workspace);
            return;
          }
        }
      }

      // 3. Fall back to the owned workspace, then first active membership
      const { data: owned } = await supabase
        .from("workspaces")
        .select("id, name, owner_id, created_at, updated_at")
        .eq("owner_id", user.id)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();

      let ws = owned as Workspace | undefined;
      if (!ws) {
        const { data: memberRows } = await supabase
          .from("workspace_members")
          .select("workspace:workspaces(id, name, owner_id, created_at, updated_at)")
          .eq("user_id", user.id)
          .eq("status", "active")
          .order("created_at", { ascending: true })
          .limit(1);
        ws = memberRows?.[0]?.workspace as unknown as Workspace | undefined;
      }

      if (cancelled) return;
      if (ws) {
        setActiveWorkspaceId(ws.id);
        persistActiveWorkspace(ws);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // ── LinkedIn connection check ───────────────────────────────────────────────
  // Loads ALL active connections (Teams users may have up to 10) and keeps the
  // selected publish account in sync with the live list.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const check = async () => {
      const { data } = await supabase
        .from("linkedin_connections")
        .select("id, linkedin_name, linkedin_picture_url, linkedin_member_urn, expires_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: true });
      if (cancelled) return;
      const now = Date.now();
      const active = (data ?? []).filter(
        (c) => new Date(c.expires_at).getTime() > now,
      ) as LinkedInConnectionInfo[];
      setLinkedinConnections(active);
      setLinkedinConnected(active.length > 0);
      // Keep selection valid: default to the most recently connected account
      setLinkedinConnectionId((prev) => {
        if (prev && active.some((c) => c.id === prev)) return prev;
        return active.length ? active[active.length - 1].id : null;
      });
    };
    void check();
    const channel = createUniqueChannel(`linkedin-ws-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "linkedin_connections",
          filter: `user_id=eq.${user.id}`,
        },
        () => void check(),
      )
      .subscribe();
    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [user]);

  // ── Auto-save ───────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!user || !draft.trim() || generating) return;
    const t = setTimeout(() => {
      void saveDraft(false);
    }, 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, title, images, attachments, user, generating]);

  // ── Auto-derive title ───────────────────────────────────────────────────────
  useEffect(() => {
    if (generating || titleEdited || !draft.trim()) return;
    const suggested = deriveTitle(draft);
    if (suggested && suggested !== title) setTitle(suggested);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generating, draft, titleEdited]);

  // ── Counts ──────────────────────────────────────────────────────────────────
  const charCount = draft.length;
  const overLimit = charCount > 3000;
  const wordCount = useMemo(() => draft.trim().split(/\s+/).filter(Boolean).length, [draft]);

  // ── File helpers ────────────────────────────────────────────────────────────
  const handleFiles = useCallback(
    async (files: FileList | null) => {
      if (!files?.length) return;
      if (
        videosRef.current.length > 0 ||
        legacyVideosRef.current.length > 0 ||
        videoUploadsRef.current.length > 0
      ) {
        setError(
          "Images and videos can’t be combined in one post. Remove or finish the video first.",
        );
        return;
      }
      const existingBytes = images.reduce((s, src) => s + dataUrlByteSize(src), 0);
      const { accepted, errors } = validateImageBatch(
        Array.from(files),
        images.length,
        existingBytes,
      );
      if (errors.length) setError(errors.join(" "));
      else setError(null);
      if (!accepted.length) return;
      const dataUrls = await Promise.all(
        accepted.map(
          (f) =>
            new Promise<string>((res, rej) => {
              const r = new FileReader();
              r.onload = () => res(String(r.result));
              r.onerror = () => rej(r.error);
              r.readAsDataURL(f);
            }),
        ),
      );
      setImages((prev) => [...prev, ...dataUrls].slice(0, MAX_IMAGES));
    },
    [images],
  );

  const removeImage = useCallback((idx: number) => {
    setImages((prev) => prev.filter((_, i) => i !== idx));
  }, []);

  const handleAttachFiles = useCallback(
    async (files: FileList | null) => {
      if (!files?.length) return;
      if (
        videosRef.current.length > 0 ||
        legacyVideosRef.current.length > 0 ||
        videoUploadsRef.current.length > 0
      ) {
        setError(
          "Files and videos can’t be combined in one post. Remove or finish the video first.",
        );
        return;
      }
      const { accepted, errors } = validateAttachmentBatch(Array.from(files), attachments.length);
      if (errors.length) setError(errors.join(" "));
      else setError(null);
      if (!accepted.length) return;
      const items = await Promise.all(
        accepted.map(
          (f) =>
            new Promise<AttachmentItem>((res, rej) => {
              const r = new FileReader();
              r.onload = () =>
                res({
                  name: f.name,
                  size: f.size,
                  type: f.type || "application/octet-stream",
                  dataUrl: String(r.result),
                });
              r.onerror = () => rej(r.error);
              r.readAsDataURL(f);
            }),
        ),
      );
      setAttachments((prev) => [...prev, ...items].slice(0, MAX_ATTACHMENTS));
    },
    [attachments.length],
  );

  const removeAttachment = useCallback((idx: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== idx));
  }, []);

  // ── Canvas video uploads (direct browser → R2) ──────────────────────────────
  const runVideoUpload = useCallback(
    async (
      localId: string,
      file: File,
      mime: string,
      workspaceId: string,
      draftIdAtStart: string | null,
    ) => {
      const seq = mediaSeqRef.current;
      const controller = new AbortController();
      videoUploadControllersRef.current.set(localId, controller);
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (!token) throw new Error("Please sign in to upload videos.");
        const asset = await uploadVideo({
          token,
          workspaceId,
          draftId: draftIdAtStart,
          file,
          mime,
          signal: controller.signal,
          onProgress: (fraction) => {
            if (seq !== mediaSeqRef.current) return;
            setVideoUploads((prev) =>
              prev.map((t) =>
                t.localId === localId
                  ? { ...t, progress: fraction, status: "uploading", error: undefined }
                  : t,
              ),
            );
          },
          onVerifying: () => {
            if (seq !== mediaSeqRef.current) return;
            setVideoUploads((prev) =>
              prev.map((t) =>
                t.localId === localId
                  ? { ...t, progress: 1, status: "verifying", error: undefined }
                  : t,
              ),
            );
          },
        });
        if (controller.signal.aborted || seq !== mediaSeqRef.current) return;

        const currentDraft = draftIdRef.current;
        const videoWithDraft: VideoAsset = {
          ...asset,
          draftId: asset.draftId ?? currentDraft,
        };
        setVideos((prev) =>
          [videoWithDraft, ...prev.filter((v) => v.id !== asset.id)].slice(0, MAX_VIDEOS),
        );
        setVideoUploads((prev) => prev.filter((t) => t.localId !== localId));
        setError(null);
        setSuccess("Video uploaded successfully.");

        if (currentDraft && asset.draftId !== currentDraft) {
          try {
            await attachVideos(token, workspaceId, currentDraft, [asset.id]);
            if (seq !== mediaSeqRef.current) return;
            setVideos((prev) =>
              prev.map((v) => (v.id === asset.id ? { ...v, draftId: currentDraft } : v)),
            );
          } catch (e) {
            console.error("attach uploaded video failed", e);
            if (seq === mediaSeqRef.current) {
              setError("Video uploaded, but it could not be attached to this draft.");
            }
          }
        }
      } catch (e) {
        if (controller.signal.aborted || (e as Error).name === "AbortError") {
          if (seq === mediaSeqRef.current) {
            setVideoUploads((prev) => prev.filter((t) => t.localId !== localId));
          }
          return;
        }
        if (seq !== mediaSeqRef.current) return;
        setVideoUploads((prev) =>
          prev.map((t) =>
            t.localId === localId
              ? {
                  ...t,
                  status: "failed",
                  error: e instanceof Error ? e.message : "Video upload failed.",
                }
              : t,
          ),
        );
      } finally {
        if (videoUploadControllersRef.current.get(localId) === controller) {
          videoUploadControllersRef.current.delete(localId);
        }
      }
    },
    [],
  );

  const handleVideoFiles = useCallback(
    async (files: FileList | null) => {
      if (!files?.length) return;
      setError(null);
      setSuccess(null);
      if (!activeWorkspaceId) {
        setError("Select a workspace before uploading a video.");
        return;
      }
      if (videoUploadsRef.current.length > 0) {
        setError("Wait for the current video upload to finish or cancel it first.");
        return;
      }
      if (videosRef.current.length >= MAX_VIDEOS || legacyVideosRef.current.length > 0) {
        setError("Only one video can be attached to a post. Remove the existing video first.");
        return;
      }
      if (images.length > 0 || attachments.length > 0) {
        setError("Videos can’t be combined with images or files. Remove them first.");
        return;
      }
      if (files.length > 1) {
        setError("Only one video can be uploaded per post.");
        return;
      }
      const file = files[0];
      let maxBytes: number = PLAN_LIMITS.trial.maxFileSizeBytes;
      try {
        const { data } = await supabase.rpc("get_workspace_plan", {
          p_workspace_id: activeWorkspaceId,
        });
        const tier = data as PlanTier | null;
        if (tier && PLAN_LIMITS[tier]) maxBytes = PLAN_LIMITS[tier].maxFileSizeBytes;
      } catch {
        // Fall back to the most conservative per-file limit.
      }
      const validation = validateVideoFile(file, maxBytes);
      if (!validation.ok) {
        setError(validation.reason);
        return;
      }
      const localId = makeId();
      const task: VideoUploadTask = {
        localId,
        file: validation.file,
        name: validation.file.name,
        size: validation.file.size,
        mime: validation.mime,
        progress: 0,
        status: "uploading",
      };
      setVideoUploads((prev) => [...prev, task]);
      void runVideoUpload(
        localId,
        validation.file,
        validation.mime,
        activeWorkspaceId,
        draftIdRef.current,
      );
    },
    [activeWorkspaceId, images.length, attachments.length, runVideoUpload],
  );

  const retryVideoUpload = useCallback(
    async (localId: string) => {
      const task = videoUploadsRef.current.find((t) => t.localId === localId);
      if (!task || task.status !== "failed" || !activeWorkspaceId) return;
      if (
        videosRef.current.length >= MAX_VIDEOS ||
        legacyVideosRef.current.length > 0 ||
        images.length > 0 ||
        attachments.length > 0
      ) {
        setError("Remove other media before retrying the video upload.");
        return;
      }
      setError(null);
      setSuccess(null);
      setVideoUploads((prev) =>
        prev.map((t) =>
          t.localId === localId ? { ...t, progress: 0, status: "uploading", error: undefined } : t,
        ),
      );
      void runVideoUpload(localId, task.file, task.mime, activeWorkspaceId, draftIdRef.current);
    },
    [activeWorkspaceId, images.length, attachments.length, runVideoUpload],
  );

  const cancelVideoUpload = useCallback((localId: string) => {
    const controller = videoUploadControllersRef.current.get(localId);
    if (controller) {
      videoUploadControllersRef.current.delete(localId);
      try {
        controller.abort();
      } catch {
        // ignore
      }
    }
    setVideoUploads((prev) => prev.filter((t) => t.localId !== localId));
    setError(null);
  }, []);

  const removeVideo = useCallback(async (assetId: string) => {
    setError(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        setError("Session expired — please sign in again.");
        return;
      }
      await deleteVideoOnServer(token, assetId);
      setVideos((prev) => prev.filter((v) => v.id !== assetId));
      setSuccess("Video removed.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove the video.");
    }
  }, []);

  const removeLegacyVideo = useCallback(
    async (url: string) => {
      setError(null);
      const draft = draftIdRef.current;
      if (!activeWorkspaceId || !draft) {
        setError("Save the draft before removing its legacy video.");
        return;
      }
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (!token) {
          setError("Session expired — please sign in again.");
          return;
        }
        await deleteLegacyVideoOnServer(token, activeWorkspaceId, draft, url);
        setLegacyVideos((prev) => prev.filter((v) => v.url !== url));
        setSuccess("Legacy video removed.");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not remove the legacy video.");
      }
    },
    [activeWorkspaceId],
  );

  const refreshVideoPreview = useCallback(async (assetId: string) => {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) return;
      const seq = mediaSeqRef.current;
      const res = await refreshVideoPreviewRequest(token, assetId);
      if (seq !== mediaSeqRef.current) return;
      setVideos((prev) =>
        prev.map((v) =>
          v.id === assetId ? { ...v, previewUrl: res.url, previewExpiresAt: res.expiresAt } : v,
        ),
      );
    } catch (e) {
      console.error("video preview refresh failed", e);
    }
  }, []);

  // Refresh short-lived video preview URLs before they expire.
  useEffect(() => {
    if (!videos.length) return;
    const now = Date.now();
    let earliest: number | null = null;
    let missing = false;
    for (const v of videos) {
      if (!v.previewExpiresAt) {
        missing = true;
        continue;
      }
      const exp = new Date(v.previewExpiresAt).getTime();
      if (!Number.isFinite(exp)) {
        missing = true;
        continue;
      }
      if (earliest === null || exp < earliest) earliest = exp;
    }
    let delay = 15_000;
    if (!missing && earliest !== null) {
      delay = Math.max(5000, earliest - now - 120_000);
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        const seq = mediaSeqRef.current;
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (!token || cancelled || seq !== mediaSeqRef.current) return;
        const nowMs = Date.now();
        const due = videos.filter((v) => {
          if (!v.previewExpiresAt) return true;
          const exp = new Date(v.previewExpiresAt).getTime();
          return !Number.isFinite(exp) || exp - nowMs < 120_000;
        });
        for (const v of due) {
          try {
            const res = await refreshVideoPreviewRequest(token, v.id);
            if (cancelled || seq !== mediaSeqRef.current) return;
            setVideos((prev) =>
              prev.map((x) =>
                x.id === v.id ? { ...x, previewUrl: res.url, previewExpiresAt: res.expiresAt } : x,
              ),
            );
          } catch (e) {
            console.error("video preview refresh failed", e);
          }
        }
      })();
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [videos]);

  // ── Chat message attachments (separate from canvas media) ───────────────────
  const handleMessageFiles = useCallback(
    async (files: FileList | null) => {
      if (!files?.length) return;
      const { accepted, errors } = validateMessageAttachmentBatch(
        Array.from(files),
        pendingAttachments,
      );
      if (errors.length) setAttachmentError(errors.join(" "));
      else setAttachmentError(null);
      if (!accepted.length) return;

      const seq = loadSeqRef.current;
      setAttachmentsPreparing(true);
      try {
        const items = await Promise.all(
          accepted.map(async (f): Promise<MessageAttachment> => {
            const prepared = await prepareMessageAttachment(f);
            return {
              id: makeId(),
              name: f.name,
              size: prepared.size,
              mimeType: prepared.mimeType,
              kind: inferAttachmentKind(f),
              dataUrl: prepared.dataUrl,
              ...(prepared.thumbnail ? { thumbnail: prepared.thumbnail } : {}),
            };
          }),
        );
        // Discard the result if the chat was reset while reading.
        if (seq !== loadSeqRef.current) return;
        setPendingAttachments((prev) => [...prev, ...items].slice(0, MAX_MESSAGE_ATTACHMENTS));
      } catch (e) {
        console.error("message attachment read failed", e);
        if (seq === loadSeqRef.current) {
          setAttachmentError("Could not read one of the attached files.");
        }
      } finally {
        if (seq === loadSeqRef.current) setAttachmentsPreparing(false);
      }
    },
    [pendingAttachments],
  );

  const removePendingAttachment = useCallback((id: string) => {
    setPendingAttachments((prev) => prev.filter((a) => a.id !== id));
    setAttachmentError(null);
  }, []);

  const clearPendingAttachments = useCallback(() => {
    setPendingAttachments([]);
  }, []);

  // An error only describes the current attachment batch; clear it whenever the
  // batch empties (send, reset, or removing the last file).
  useEffect(() => {
    if (pendingAttachments.length === 0) setAttachmentError(null);
  }, [pendingAttachments.length]);

  // ── Save draft ──────────────────────────────────────────────────────────────
  const saveDraft = useCallback(
    async (asPublished = false): Promise<string | null> => {
      if (!user || !draft.trim() || !activeWorkspaceId) return null;
      setSaving(true);
      try {
        const payload = {
          user_id: user.id,
          workspace_id: activeWorkspaceId!,
          content: draft,
          raw_input: messages.filter((m) => m.role === "user")[0]?.content ?? "",
          thread_id: threadId,
          tone,
          char_count: draft.length,
          title: title.trim() || "Untitled draft",
          images,
          attachments: attachments as unknown as Json,
          media_bytes:
            images.reduce((s, u) => s + dataUrlByteSize(u), 0) +
            attachments.reduce((s, a) => s + (a.size || dataUrlByteSize(a.dataUrl)), 0),
          ...(asPublished ? { published: true } : {}),
        };
        let savedId: string | null = null;
        if (draftId) {
          const { error: upErr } = await supabase
            .from("drafts")
            .update(payload)
            .eq("id", draftId)
            .eq("user_id", user.id);
          if (upErr) throw upErr;
          savedId = draftId;
        } else {
          const { data, error: insErr } = await supabase
            .from("drafts")
            .insert(payload)
            .select("id")
            .single();
          if (insErr) throw insErr;
          if (data?.id) {
            savedId = data.id;
            setDraftId(data.id);
            draftIdRef.current = data.id;
            // Attach this thread to the new draft (many chats per draft: the
            // thread keeps its identity, the draft row is just linked).
            void (async () => {
              try {
                const { error: linkErr } = await supabase
                  .from("chat_threads")
                  .update({ draft_id: data.id })
                  .eq("thread_id", threadId)
                  .is("draft_id", null);
                if (linkErr) console.error("chat thread link failed", linkErr);
              } catch (e) {
                console.error("chat thread link failed", e);
              }
            })();
          }
        }

        if (savedId) {
          const readyVideos = videosRef.current.filter((v) => v.status === "ready");
          const readyIds = readyVideos.map((v) => v.id);
          const needsAttach = readyVideos.some((v) => v.draftId !== savedId);
          if (readyIds.length > 0 && needsAttach) {
            try {
              const { data: sessionData } = await supabase.auth.getSession();
              const token = sessionData.session?.access_token;
              if (token && activeWorkspaceId) {
                await attachVideos(token, activeWorkspaceId, savedId, readyIds);
                setVideos((prev) =>
                  prev.map((v) => (readyIds.includes(v.id) ? { ...v, draftId: savedId } : v)),
                );
              }
            } catch (e) {
              console.error("attach draft video failed", e);
              setError("Could not attach the video to this draft.");
            }
          }
        }
        return savedId;
      } catch (e) {
        console.error("saveDraft failed", e);
        return null;
      } finally {
        setSaving(false);
      }
    },
    [user, draft, messages, tone, title, images, attachments, draftId, activeWorkspaceId, threadId],
  );

  /**
   * Deletes persisted chat rows for the given in-memory messages. Ids that are
   * not UUIDs (messages sent before client-side ids existed) are skipped.
   */
  const deleteChatMessages = useCallback(async (rows: ChatMessage[]) => {
    const ids = rows.map((m) => m.id).filter(isChatUuid);
    if (!ids.length) return;
    try {
      const { error } = await supabase.from("chat_messages").delete().in("id", ids);
      if (error) console.error("chat message delete failed", error);
    } catch (e) {
      console.error("chat message delete failed", e);
    }
  }, []);

  // ── Send message (generate / refine) ───────────────────────────────────────
  /**
   * Shared generation core for a normal send and "Try again". Callers truncate
   * the transcript and delete the removed rows first, so the server's
   * DB-rebuilt history matches what the user sees.
   *
   * Returns true when the turn completed successfully.
   */
  const runTurn = useCallback(
    async (opts: {
      input: string;
      attachments: MessageAttachment[];
      /** Conversation BEFORE this turn (never includes the new user message). */
      historyMessages: ChatMessage[];
      /** New user message to append, or null when regenerating an existing turn. */
      userMessage: ChatMessage | null;
      assistantMessageId: string;
      /** Canvas at the start of the turn (Post mode only). */
      canvasBefore: string;
      isFirstTurn: boolean;
      /** True when the user row is already persisted (only the reply is new). */
      regenerate?: boolean;
    }): Promise<boolean> => {
      const { input, attachments: pendingSnapshot, historyMessages } = opts;
      const trimmedInput = input.trim();
      if (!trimmedInput && pendingSnapshot.length === 0 && !opts.regenerate) return true;
      setError(null);
      setSuccess(null);

      // An attachment-only message still needs an instruction for the model.
      const turnInput = trimmedInput || DEFAULT_ATTACHMENT_PROMPT;
      const assistantMsgId = opts.assistantMessageId;
      const isPostMode = aiMode === "post-generator";
      const hasCanvas = opts.canvasBefore.trim().length > 0;
      // The live canvas travels as structured context; the model quotes exact
      // substrings from it for targeted edits (empty canvas → raw-material path).
      const canvasForTurn = isPostMode && hasCanvas ? opts.canvasBefore : null;

      // Pending history hydration must not clobber the turn we are about to add.
      loadSeqRef.current += 1;
      setMessages((prev) => {
        const base = opts.userMessage ? [...prev, opts.userMessage] : prev;
        return [
          ...base,
          {
            id: assistantMsgId,
            role: "assistant",
            content: "",
            isCanvasUpdate: false,
            // Snapshot only matters in Post mode; its presence also marks the
            // turn as canvas-mutating for edit/retry restoration.
            ...(isPostMode ? { canvasBefore: opts.canvasBefore } : {}),
          },
        ];
      });
      // Attachments now belong to this message; clear the composer immediately.
      if (opts.userMessage) setPendingAttachments([]);
      setGenerating(true);

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        setGenerating(false);
        setError("Please sign in to generate posts.");
        if (opts.userMessage) setPendingAttachments(pendingSnapshot);
        setMessages((prev) =>
          prev.filter((m) => m.id !== opts.userMessage?.id && m.id !== assistantMsgId),
        );
        return false;
      }

      const history = historyMessages
        .filter(
          (m) =>
            (m.role === "user" || m.role === "assistant") &&
            !m.isCanvasUpdate &&
            (m.content.trim() || m.attachments?.length),
        )
        .slice(-12)
        .map((m) => ({
          role: m.role as "user" | "assistant",
          content: m.content.trim() || DEFAULT_ATTACHMENT_PROMPT,
        }));

      try {
        if (isPostMode && opts.isFirstTurn && !hasCanvas && !opts.regenerate) {
          setDraft("");
          draftRef.current = "";
          setDraftId(null);
          setTitle("Untitled draft");
          setTitleEdited(false);
        }

        const resp = await fetch("/api/generate", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            input: turnInput,
            tone,
            attachments: pendingSnapshot.map((a) => ({
              name: a.name,
              size: a.size,
              mimeType: a.mimeType,
              dataUrl: a.dataUrl,
              ...(a.thumbnail ? { thumbnail: a.thumbnail } : {}),
            })),
            mode: aiMode,
            workspaceId: activeWorkspaceId ?? undefined,
            threadId,
            ...(draftId ? { draftId } : {}),
            history,
            ...(canvasForTurn ? { currentDraft: canvasForTurn } : {}),
            // Client-generated ids let the UI delete/edit this exact row later.
            ...(opts.userMessage ? { userMessageId: opts.userMessage.id } : {}),
            assistantMessageId: assistantMsgId,
            ...(opts.regenerate ? { regenerate: true } : {}),
          }),
          signal: controller.signal,
        });

        if (!resp.ok) {
          const errData = (await resp.json().catch(() => ({}))) as { error?: string };
          throw new Error(errData.error || `Generation failed (${resp.status})`);
        }

        let accumulated = "";
        await consumeSseStream(resp, (chunk) => {
          accumulated += chunk;
          const { thoughts, post, isKeepCurrent } = parseDualStream(accumulated);

          if (thoughts) {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantMsgId ? { ...m, content: thoughts } : m)),
            );
          }

          // Stream fresh generations token-by-token. Refine turns never mutate
          // the canvas mid-stream — targeted edits and rewrites apply atomically
          // once the full response has arrived.
          if (isPostMode && canvasForTurn === null && post !== null && !isKeepCurrent) {
            setDraft(post);
            draftRef.current = post;
            if (!titleEdited) {
              setTitle(deriveTitle(post));
            }
          }
        });

        const parsed = parseDualStream(accumulated);
        let assistantContent =
          parsed.thoughts.trim() ||
          (parsed.isKeepCurrent
            ? "I've reviewed your request."
            : `Applied: "${trimmedInput.slice(0, 80)}${trimmedInput.length > 80 ? "…" : ""}"`);
        let canvasEditedFlag = false;

        if (isPostMode) {
          const outcome = applyCanvasResult(draftRef.current, parsed);
          if (outcome.status === "failed") {
            assistantContent = assistantContent
              ? `${assistantContent}\n\n${outcome.message}`
              : outcome.message;
          } else if (outcome.status === "replace") {
            setDraft(outcome.text);
            draftRef.current = outcome.text;
            if (!titleEdited) {
              setTitle(deriveTitle(outcome.text));
            }
            canvasEditedFlag = !opts.isFirstTurn;
          }
        }

        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: assistantContent,
                  canvasEdited: canvasEditedFlag || undefined,
                }
              : m,
          ),
        );
        return true;
      } catch (e) {
        if ((e as Error).name === "AbortError") {
          setMessages((prev) =>
            prev.filter((m) => m.id !== opts.userMessage?.id && m.id !== assistantMsgId),
          );
          if (opts.userMessage) setPendingAttachments(pendingSnapshot);
          return false;
        }
        setError(e instanceof Error ? e.message : "Something went wrong.");
        setMessages((prev) =>
          prev.filter((m) => m.id !== opts.userMessage?.id && m.id !== assistantMsgId),
        );
        if (opts.userMessage) setPendingAttachments(pendingSnapshot);
        return false;
      } finally {
        setGenerating(false);
      }
    },
    [tone, titleEdited, aiMode, activeWorkspaceId, threadId, draftId],
  );

  const sendMessage = useCallback(
    async (userInput: string) => {
      const trimmedInput = userInput.trim();
      const pendingSnapshot = pendingAttachments;
      if ((!trimmedInput && pendingSnapshot.length === 0) || generating || attachmentsPreparing) {
        return;
      }

      let baseMessages = messages;
      let canvasBefore = draftRef.current;

      // "Edit message": drop the edited turn and everything after it, locally
      // and in the database, so the server rebuilds the truncated history.
      if (editingMessageId) {
        setEditingMessageId(null);
        pendingAttachmentsBeforeEditRef.current = [];
        const idx = messages.findIndex((m) => m.id === editingMessageId);
        if (idx >= 0) {
          const removed = messages.slice(idx);
          baseMessages = messages.slice(0, idx);
          // The assistant reply that followed this user message holds the
          // canvas snapshot from just before the turn.
          const following = removed[1];
          if (aiMode === "post-generator" && following?.canvasBefore !== undefined) {
            canvasBefore = following.canvasBefore;
            setDraft(canvasBefore);
            draftRef.current = canvasBefore;
          }
          loadSeqRef.current += 1;
          setMessages(baseMessages);
          await deleteChatMessages(removed);
        }
      }

      const attachmentMeta: ChatMessageAttachment[] = pendingSnapshot.map((a) => ({
        name: a.name,
        size: a.size,
        mimeType: a.mimeType,
        kind: a.kind,
        dataUrl: a.dataUrl,
        ...(a.thumbnail ? { preview: a.thumbnail } : {}),
      }));
      const userMsg: ChatMessage = {
        id: makeChatId(),
        role: "user",
        content: trimmedInput,
        ...(attachmentMeta.length ? { attachments: attachmentMeta } : {}),
      };

      await runTurn({
        input: userInput,
        attachments: pendingSnapshot,
        historyMessages: baseMessages,
        userMessage: userMsg,
        assistantMessageId: makeChatId(),
        canvasBefore,
        isFirstTurn: baseMessages.length === 0,
      });
    },
    [
      generating,
      attachmentsPreparing,
      pendingAttachments,
      messages,
      editingMessageId,
      aiMode,
      runTurn,
      deleteChatMessages,
    ],
  );

  // ── Try again ─────────────────────────────────────────────────────────────
  const retryMessage = useCallback(
    async (messageId: string) => {
      if (generating || attachmentsPreparing) return;
      const idx = messages.findIndex((m) => m.id === messageId);
      if (idx < 0) return;
      const target = messages[idx];
      if (target.role !== "assistant" || target.isCanvasUpdate) return;

      // Regeneration re-runs the turn for the closest preceding user message.
      let userIdx = idx - 1;
      while (userIdx >= 0 && messages[userIdx].role !== "user") userIdx -= 1;
      if (userIdx < 0) return;
      const userMsg = messages[userIdx];

      const removed = messages.slice(idx);
      const baseMessages = messages.slice(0, idx);

      let canvasBefore = draftRef.current;
      if (aiMode === "post-generator" && target.canvasBefore !== undefined) {
        canvasBefore = target.canvasBefore;
        setDraft(canvasBefore);
        draftRef.current = canvasBefore;
      }

      setEditingMessageId(null);
      setMessages(baseMessages);
      setError(null);
      setSuccess(null);
      await deleteChatMessages(removed);

      const ok = await runTurn({
        // Attachment-only turns keep their instruction in the persisted row, so
        // an empty body is expected here.
        input: userMsg.content.trim() ? userMsg.content : DEFAULT_ATTACHMENT_PROMPT,
        // The persisted user row (and its extracted text) is reused, so the
        // bytes are not uploaded again.
        attachments: [],
        historyMessages: baseMessages,
        userMessage: null,
        assistantMessageId: makeChatId(),
        canvasBefore,
        isFirstTurn: baseMessages.every((m) => m.role !== "assistant"),
        regenerate: true,
      });

      if (!ok) {
        // The old reply's row is already gone; restore it locally so "Try
        // again" stays reachable after a failure.
        setMessages((prev) => (prev.some((m) => m.id === target.id) ? prev : [...prev, target]));
      }
    },
    [generating, attachmentsPreparing, messages, aiMode, runTurn, deleteChatMessages],
  );

  // ── Abort an in-flight generation ──────────────────────────────────────────
  const abortGeneration = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  // ── Publish ─────────────────────────────────────────────────────────────────
  const publish = useCallback(async () => {
    if (overLimit || !draft.trim() || publishing) return;
    if (videoUploads.length > 0) {
      setError("Wait for the video upload to finish or cancel it before publishing.");
      return;
    }
    if (legacyVideos.length > 0) {
      setError(
        "This post contains a legacy video that can’t be published. Remove it and upload the video as a new file first.",
      );
      return;
    }
    if (videos.some((v) => v.status === "ready" && !isLinkedInPublishableVideoMime(v.mime))) {
      setError(LINKEDIN_NON_MP4_MESSAGE);
      return;
    }
    if (videos.length > 0 && images.length > 0) {
      setError("LinkedIn posts cannot combine a video with images.");
      return;
    }
    const videoIds = videos.filter((v) => v.status === "ready").map((v) => v.id);
    if (videoIds.length > 0 && !activeWorkspaceId) {
      setError("Select a workspace before publishing a video.");
      return;
    }
    setPublishing(true);
    setError(null);
    setSuccess(null);
    setIsPublished(false);
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) {
      setPublishing(false);
      setError("Session expired — please sign in again.");
      return;
    }
    if (
      draftId &&
      videoIds.length > 0 &&
      activeWorkspaceId &&
      videos.some((v) => v.status === "ready" && v.draftId !== draftId)
    ) {
      try {
        await attachVideos(token, activeWorkspaceId, draftId, videoIds);
        setVideos((prev) => prev.map((v) => (videoIds.includes(v.id) ? { ...v, draftId } : v)));
      } catch (e) {
        setPublishing(false);
        setError(e instanceof Error ? e.message : "Could not attach the video to this draft.");
        return;
      }
    }
    const resp = await fetch("/api/linkedin/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        content: draft,
        images: videoIds.length > 0 ? [] : images,
        video_ids: videoIds,
        ...(activeWorkspaceId ? { workspace_id: activeWorkspaceId } : {}),
        ...(linkedinConnectionId ? { connection_id: linkedinConnectionId } : {}),
        ...(draftId ? { draft_id: draftId } : {}),
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      success?: boolean;
      error?: string;
      code?: string;
      postId?: string;
    };
    setPublishing(false);
    if (resp.ok && data.success) {
      setIsPublished(true);
      setSuccess("Published to LinkedIn successfully.");
      if (user) {
        const savedId = await saveDraft(true);
        // When the publish created a brand-new draft (no draft_id existed at
        // publish time), attach the post URN + seed its stats row client-side.
        // Otherwise the server already did this via the draft_id in the body.
        const urn = normalizeLinkedInPostUrn(data.postId);
        if (savedId && urn) {
          try {
            const { error: urnErr } = await supabase
              .from("drafts")
              .update({
                linkedin_post_urn: urn,
                published_at: new Date().toISOString(),
              })
              .eq("id", savedId)
              .eq("user_id", user.id);
            if (!urnErr) {
              await supabase.from("linkedin_post_stats").upsert(
                {
                  draft_id: savedId,
                  user_id: user.id,
                  linkedin_connection_id: linkedinConnectionId,
                  linkedin_post_urn: urn,
                  refresh_after: new Date().toISOString(),
                },
                { onConflict: "draft_id" },
              );
            }
          } catch (e) {
            console.error("post stats seeding failed", e);
          }
        }
      }
    } else {
      if (data.code === "LINKEDIN_TOKEN_EXPIRED") setLinkedinConnected(false);
      setError(data.error ?? "Failed to publish.");
    }
  }, [
    overLimit,
    draft,
    publishing,
    images,
    videos,
    legacyVideos,
    videoUploads,
    activeWorkspaceId,
    user,
    saveDraft,
    linkedinConnectionId,
    draftId,
  ]);

  // ── Chat transcript helpers ────────────────────────────────────────────────
  const fetchThreadMessages = useCallback(async (threadUid: string, seq: number) => {
    try {
      const { data: rows, error: fetchErr } = await supabase
        .from("chat_messages")
        .select("id, role, content, is_canvas_update, canvas_edited, attachments")
        .eq("thread_id", threadUid)
        .order("created_at", { ascending: true })
        .limit(200);
      if (fetchErr) throw fetchErr;
      const restored: ChatMessage[] = (rows ?? []).map((r) => {
        const attachments = toChatMessageAttachments(r.attachments);
        // Attachment-only turns persist the default instruction as their text;
        // don't echo it back to the user as if they typed it.
        const content = attachments && r.content === DEFAULT_ATTACHMENT_PROMPT ? "" : r.content;
        return {
          id: r.id,
          role: r.role as ChatRole,
          content,
          attachments,
          canvasEdited:
            r.role === "assistant" && (r.canvas_edited || r.is_canvas_update) ? true : undefined,
        };
      });
      if (seq !== loadSeqRef.current) return;
      if (restored.length) {
        setEditingMessageId(null);
        setMessages(restored);
      }
    } catch (e) {
      console.error("chat history load failed", e);
    }
  }, []);

  /**
   * Fetches the persisted bytes for one attachment. Thread loads only select
   * lightweight metadata, so blobs are pulled only when the user opens or
   * downloads a file.
   */
  const getAttachmentDataUrl = useCallback(
    async (messageId: string, attachmentId: string): Promise<string | null> => {
      try {
        const { data, error } = await supabase
          .from("chat_messages")
          .select("attachment_data")
          .eq("id", messageId)
          .maybeSingle();
        if (error) throw error;
        const list = Array.isArray(data?.attachment_data) ? data.attachment_data : [];
        for (const entry of list) {
          if (!entry || typeof entry !== "object") continue;
          const { id, dataUrl } = entry as { id?: unknown; dataUrl?: unknown };
          if (id === attachmentId && typeof dataUrl === "string" && dataUrl) {
            return dataUrl;
          }
        }
        return null;
      } catch (e) {
        console.error("attachment content load failed", e);
        return null;
      }
    },
    [],
  );

  /**
   * Loads a user message back into the composer for editing. Nothing is
   * removed until the edited message is sent; attachments are restored so the
   * resend keeps the same files (persisted bytes are fetched on demand).
   */
  const editMessage = useCallback(
    async (messageId: string): Promise<string | null> => {
      if (generating || attachmentsPreparing) return null;
      const msg = messages.find((m) => m.id === messageId);
      if (!msg || msg.role !== "user") return null;

      // Remember the composer's own attachments so cancelling the edit puts
      // them back instead of keeping the message's restored files.
      pendingAttachmentsBeforeEditRef.current = pendingAttachments;
      setEditingMessageId(messageId);
      setAttachmentError(null);

      const existing = msg.attachments ?? [];
      if (existing.length === 0) {
        setPendingAttachments([]);
        return msg.content;
      }

      setAttachmentsPreparing(true);
      try {
        const restored = await Promise.all(
          existing.map(async (a): Promise<MessageAttachment | null> => {
            let dataUrl = a.dataUrl ?? null;
            if (!dataUrl && a.id) dataUrl = await getAttachmentDataUrl(msg.id, a.id);
            if (!dataUrl) return null;
            return {
              id: makeChatId(),
              name: a.name,
              size: a.size,
              mimeType: a.mimeType,
              kind: a.kind,
              dataUrl,
              ...(a.preview ? { thumbnail: a.preview } : {}),
            };
          }),
        );
        const usable = restored
          .filter((a): a is MessageAttachment => a !== null)
          .slice(0, MAX_MESSAGE_ATTACHMENTS);
        setPendingAttachments(usable);
        if (usable.length < existing.length) {
          setAttachmentError("Some attachments could not be restored — re-attach them if needed.");
        }
        return msg.content;
      } finally {
        setAttachmentsPreparing(false);
      }
    },
    [generating, attachmentsPreparing, messages, pendingAttachments, getAttachmentDataUrl],
  );

  const cancelEditMessage = useCallback(() => {
    setEditingMessageId(null);
    setPendingAttachments(pendingAttachmentsBeforeEditRef.current);
    pendingAttachmentsBeforeEditRef.current = [];
  }, []);

  const applyDraftRow = useCallback(
    (
      row: {
        id: string;
        content: string;
        title: string;
        tone: string;
        images: string[];
        attachments: AttachmentItem[];
        raw_input: string;
        thread_id?: string | null;
        published?: boolean;
      },
      seq: number,
    ) => {
      resetVideoState();
      const mediaSeq = mediaSeqRef.current;
      setDraftId(row.id);
      draftIdRef.current = row.id;
      setIsPublished(Boolean(row.published));
      setThreadId(row.thread_id ?? newThreadId());
      setDraft(row.content);
      draftRef.current = row.content;
      setTitle(row.title || "Untitled draft");
      setTitleEdited(true);
      setTone((TONES.includes(row.tone as Tone) ? row.tone : TONES[0]) as Tone);
      setImages(row.images ?? []);
      setAttachments(row.attachments ?? []);
      setPendingAttachments([]);
      setEditingMessageId(null);
      setError(null);
      setSuccess(null);
      // Load R2 video assets and legacy inline videos for this draft.
      if (activeWorkspaceId) {
        const workspaceId = activeWorkspaceId;
        void (async () => {
          try {
            const { data: sessionData } = await supabase.auth.getSession();
            const token = sessionData.session?.access_token;
            if (!token) return;
            const res = await listVideos(token, workspaceId, row.id);
            if (mediaSeq !== mediaSeqRef.current) return;
            setVideos(res.videos.filter((v) => v.status === "ready").slice(0, MAX_VIDEOS));
            setLegacyVideos(res.legacyVideos);
          } catch (e) {
            console.error("draft video load failed", e);
          }
        })();
      }
      // Immediate fallback (drafts whose thread is being resolved)…
      setMessages(
        row.raw_input
          ? [
              { id: makeId(), role: "user", content: row.raw_input },
              {
                id: makeId(),
                role: "system",
                content: "Loaded from saved draft.",
                isCanvasUpdate: true,
              },
            ]
          : [],
      );
      // …then restore the thread transcript. A draft can have several chats;
      // open the most recently active one, falling back to the legacy
      // drafts.thread_id column.
      void (async () => {
        let effective = row.thread_id ?? null;
        try {
          const { data: latest, error: threadErr } = await supabase
            .from("chat_threads")
            .select("thread_id")
            .eq("draft_id", row.id)
            .order("last_message_at", { ascending: false })
            .limit(1);
          if (threadErr) throw threadErr;
          if (latest?.[0]?.thread_id) effective = latest[0].thread_id;
        } catch (e) {
          console.error("chat thread lookup failed", e);
        }
        if (seq !== loadSeqRef.current) return;
        if (effective) {
          setThreadId(effective);
          await fetchThreadMessages(effective, seq);
        }
      })();
    },
    [fetchThreadMessages, resetVideoState, activeWorkspaceId],
  );

  // ── Load existing draft ─────────────────────────────────────────────────────
  const loadDraft = useCallback(
    (row: {
      id: string;
      content: string;
      title: string;
      tone: string;
      images: string[];
      attachments: AttachmentItem[];
      raw_input: string;
      thread_id?: string | null;
    }) => {
      applyDraftRow(row, ++loadSeqRef.current);
    },
    [applyDraftRow],
  );

  // ── Open a thread from the history list ─────────────────────────────────────
  const openThread = useCallback(
    async (thread: { thread_id: string; draft_id: string | null }) => {
      const seq = ++loadSeqRef.current;
      abortRef.current?.abort();
      resetVideoState();
      setError(null);
      setSuccess(null);
      if (thread.draft_id) {
        const { data: row, error: fetchErr } = await supabase
          .from("drafts")
          .select("id, content, title, tone, images, attachments, raw_input, thread_id, published")
          .eq("id", thread.draft_id)
          .maybeSingle();
        if (fetchErr) {
          console.error("thread draft load failed", fetchErr);
          return;
        }
        if (row) {
          applyDraftRow(
            {
              id: row.id,
              content: row.content,
              title: row.title,
              tone: row.tone,
              images: (row.images as string[] | null) ?? [],
              attachments: (row.attachments as unknown as AttachmentItem[] | null) ?? [],
              raw_input: (row.raw_input as string | null) ?? "",
              thread_id: (row as { thread_id?: string | null }).thread_id ?? null,
              published: Boolean(row.published),
            },
            seq,
          );
          return;
        }
        // Draft was deleted in the meantime — the thread cascade should have
        // removed it too; fall through and treat it as a standalone chat.
      }
      // Standalone chat: reset the canvas entirely.
      setDraftId(null);
      draftIdRef.current = null;
      setDraft("");
      draftRef.current = "";
      setTitle("Untitled draft");
      setTitleEdited(false);
      setTone("Authoritative & Warm");
      setImages([]);
      setAttachments([]);
      setPendingAttachments([]);
      setMessages([]);
      setEditingMessageId(null);
      setThreadId(thread.thread_id);
      await fetchThreadMessages(thread.thread_id, seq);
    },
    [applyDraftRow, fetchThreadMessages, resetVideoState],
  );

  // ── New draft ───────────────────────────────────────────────────────────────
  const newDraft = useCallback(() => {
    loadSeqRef.current += 1;
    abortRef.current?.abort();
    resetVideoState();
    setDraftId(null);
    draftIdRef.current = null;
    setThreadId(newThreadId());
    setDraft("");
    draftRef.current = "";
    setTitle("Untitled draft");
    setTitleEdited(false);
    setTone("Authoritative & Warm");
    setImages([]);
    setAttachments([]);
    setPendingAttachments([]);
    setMessages([]);
    setEditingMessageId(null);
    setError(null);
    setSuccess(null);
    setIsPublished(false);
  }, [resetVideoState]);

  // ── New chat ───────────────────────────────────────────────────────────────
  // Many chats per draft: with a draft open the conversation resets but the
  // canvas stays — the next turn's thread attaches to that draft server-side.
  // Without a draft this starts a fresh draft session.
  const newChat = useCallback(() => {
    if (!draftId) {
      newDraft();
      return;
    }
    loadSeqRef.current += 1;
    abortRef.current?.abort();
    setThreadId(newThreadId());
    setPendingAttachments([]);
    setMessages([]);
    setEditingMessageId(null);
    setError(null);
    setSuccess(null);
    setIsPublished(false);
  }, [draftId, newDraft]);

  // ── AI Mode ────────────────────────────────────────────────────────────────
  const setAiMode = useCallback((m: AiMode) => {
    setAiModeState(m);
    persistAiMode(m);
  }, []);

  // ── Workspace switching ─────────────────────────────────────────────────────
  const setActiveWorkspace = useCallback(
    (ws: Workspace) => {
      loadSeqRef.current += 1;
      setActiveWorkspaceId(ws.id);
      persistActiveWorkspace(ws);
      // Persist the choice server-side so it follows the user across devices.
      // Fire-and-forget — a failed write must not block the switch.
      void supabase.rpc("set_active_workspace", { p_workspace_id: ws.id }).then(({ error }) => {
        if (error) console.error("[workspace] set_active_workspace failed", error);
      });
      // Clear the canvas for the new workspace
      abortRef.current?.abort();
      resetVideoState();
      setDraftId(null);
      draftIdRef.current = null;
      setThreadId(newThreadId());
      setDraft("");
      draftRef.current = "";
      setTitle("Untitled draft");
      setTitleEdited(false);
      setTone("Authoritative & Warm");
      setImages([]);
      setAttachments([]);
      setPendingAttachments([]);
      setMessages([]);
      setEditingMessageId(null);
      setError(null);
      setSuccess(null);
      setIsPublished(false);
    },
    [resetVideoState],
  );

  // When active draft is deleted in the database, immediately clear canvas
  useEffect(() => {
    if (!draftId) return;
    const ch = createUniqueChannel(`canvas-draft-${draftId}`)
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "drafts",
          filter: `id=eq.${draftId}`,
        },
        () => {
          newDraft();
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [draftId, newDraft]);

  const ctx: WorkspaceCtx = {
    activeWorkspaceId,
    draftId,
    threadId,
    draft,
    title,
    titleEdited,
    tone,
    aiMode,
    images,
    attachments,
    videos,
    legacyVideos,
    videoUploads,
    pendingAttachments,
    attachmentsPreparing,
    attachmentError,
    saving,
    generating,
    error,
    success,
    messages,
    editingMessageId,
    publishing,
    isPublished,
    linkedinConnected,
    linkedinConnections,
    linkedinConnectionId,
    charCount,
    wordCount,
    overLimit,
    setActiveWorkspace,
    setDraft,
    setTitle,
    setTitleEdited,
    setTone,
    setAiMode,
    setImages,
    setAttachments,
    setError,
    setSuccess,
    handleFiles,
    removeImage,
    handleAttachFiles,
    removeAttachment,
    handleVideoFiles,
    retryVideoUpload,
    cancelVideoUpload,
    removeVideo,
    removeLegacyVideo,
    refreshVideoPreview,
    handleMessageFiles,
    removePendingAttachment,
    clearPendingAttachments,
    getAttachmentDataUrl,
    saveDraft,
    sendMessage,
    editMessage,
    cancelEditMessage,
    retryMessage,
    abortGeneration,
    publish,
    setLinkedinConnectionId,
    loadDraft,
    openThread,
    newChat,
    newDraft,
  };

  return <WorkspaceContext.Provider value={ctx}>{children}</WorkspaceContext.Provider>;
}
