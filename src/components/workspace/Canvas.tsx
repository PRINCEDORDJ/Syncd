import { useRef, useMemo, useState, type DragEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useWorkspace, TONES, TONE_LABELS, type Tone } from "@/lib/workspace-context";
import { useAuth } from "@/lib/auth";
import { useWorkspaceCanEdit } from "@/lib/workspace-permissions";
import {
  X,
  ChevronLeft,
  ChevronRight,
  FileText,
  Sheet,
  Presentation,
  File as FileIcon,
  ImagePlus,
  Paperclip,
  CalendarClock,
  Trash2,
  BarChart2,
  Video,
  RotateCcw,
} from "lucide-react";
import { formatBytes, MAX_IMAGES, MAX_ATTACHMENTS } from "@/lib/image-validation";
import type { AttachmentItem } from "@/lib/image-validation";
import {
  formatVideoBytes,
  isAllowedVideoName,
  isLinkedInPublishableVideoMime,
  LINKEDIN_NON_MP4_MESSAGE,
  VIDEO_FILE_ACCEPT,
} from "@/lib/video-media";
import { deleteDraftOnServer } from "@/lib/video-upload-client";
import { supabase } from "@/integrations/supabase/client";
import { SchedulePicker } from "@/components/SchedulePicker";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useCredits } from "@/hooks/useCredits";
import { PLAN_LIMITS } from "@/lib/plans";

function attachmentIcon(name: string, type: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return FileText;
  if (lower.endsWith(".csv") || lower.endsWith(".xls") || lower.endsWith(".xlsx")) return Sheet;
  if (lower.endsWith(".ppt") || lower.endsWith(".pptx")) return Presentation;
  if (lower.endsWith(".doc") || lower.endsWith(".docx") || lower.endsWith(".txt")) return FileText;
  if (type.startsWith("text/")) return FileText;
  return FileIcon;
}

export function Canvas() {
  const {
    draft,
    setDraft,
    title,
    setTitle,
    setTitleEdited,
    titleEdited,
    tone,
    setTone,
    images,
    removeImage,
    handleFiles,
    attachments,
    removeAttachment,
    handleAttachFiles,
    videos,
    legacyVideos,
    videoUploads,
    handleVideoFiles,
    retryVideoUpload,
    cancelVideoUpload,
    removeVideo,
    removeLegacyVideo,
    refreshVideoPreview,
    saving,
    generating,
    error,
    setError,
    setSuccess,
    success,
    charCount,
    wordCount,
    overLimit,
    linkedinConnected,
    linkedinConnections,
    linkedinConnectionId,
    setLinkedinConnectionId,
    publishing,
    isPublished,
    publish,
    draftId,
    activeWorkspaceId,
    newDraft,
  } = useWorkspace();

  const { user } = useAuth();
  const canEdit = useWorkspaceCanEdit(activeWorkspaceId, user?.id);

  const [showScheduler, setShowScheduler] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const credits = useCredits();
  const allowsScheduling = credits.isAdmin || PLAN_LIMITS[credits.plan]?.scheduling;
  const hasCanvasVideo = videos.length > 0 || legacyVideos.length > 0;
  const hasPendingVideoUpload = videoUploads.length > 0;
  const hasNonMp4Video = videos.some(
    (v) => v.status === "ready" && !isLinkedInPublishableVideoMime(v.mime),
  );
  const [previewErrors, setPreviewErrors] = useState<Record<string, string>>({});
  const [dragActive, setDragActive] = useState(false);
  const dragDepthRef = useRef(0);

  async function handleConfirmDelete() {
    if (!draftId) return;
    const id = draftId;
    setConfirmDeleteOpen(false);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        setError("Session expired — please sign in again.");
        return;
      }
      await deleteDraftOnServer(token, id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the draft.");
      return;
    }
    newDraft();
    setSuccess("Draft deleted successfully.");
  }

  async function handleSchedule(iso: string) {
    if (!draftId) return;
    if (hasPendingVideoUpload) {
      setError("Wait for the video upload to finish or cancel it before scheduling.");
      return;
    }
    if (legacyVideos.length > 0) {
      setError(
        "This post contains a legacy video that can’t be scheduled. Remove it and upload the video as a new file first.",
      );
      return;
    }
    if (hasNonMp4Video) {
      setError(LINKEDIN_NON_MP4_MESSAGE);
      return;
    }
    if (!allowsScheduling) {
      setError("Post scheduling requires the Studio or Teams plan. Upgrade in Settings → Billing.");
      setShowScheduler(false);
      return;
    }
    setScheduling(true);
    const { error: err } = await supabase
      .from("drafts")
      .update({
        scheduled_at: iso,
        schedule_status: "scheduled",
        // Remember which LinkedIn account should publish this post (Teams
        // multi-account). Null keeps the legacy default (most recent).
        linkedin_connection_id: linkedinConnectionId,
      })
      .eq("id", draftId);
    if (err) setError(err.message);
    else setSuccess("Post scheduled successfully.");
    setScheduling(false);
    setShowScheduler(false);
  }

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const [carouselIndex, setCarouselIndex] = useState(0);

  // Keep carousel index valid
  useMemo(() => {
    if (carouselIndex >= images.length) setCarouselIndex(Math.max(0, images.length - 1));
  }, [images.length, carouselIndex]);

  const videoTooltip = hasPendingVideoUpload
    ? "Video upload in progress"
    : hasCanvasVideo
      ? "Only one video per post"
      : images.length > 0 || attachments.length > 0
        ? "Remove images and files to add a video"
        : "Upload video";

  function handleDragEnter(e: DragEvent<HTMLDivElement>) {
    if (!canEdit || !e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setDragActive(true);
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    if (!canEdit || !e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragActive(false);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setDragActive(false);
    if (!canEdit) return;
    const files = e.dataTransfer.files;
    if (!files?.length) return;
    const list = Array.from(files);
    const hasVideo = list.some((f) => f.type.startsWith("video/") || isAllowedVideoName(f.name));
    if (hasVideo) {
      if (list.length !== 1) {
        setError("Only one video can be uploaded per post.");
        return;
      }
      void handleVideoFiles(files);
    } else if (list.every((f) => f.type.startsWith("image/"))) {
      void handleFiles(files);
    } else {
      setError("Drop a single video to upload it to this post.");
    }
  }

  return (
    <div
      className="relative flex flex-col h-full min-h-0"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {dragActive && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-lg border-2 border-dashed border-accent-cyan bg-surface/85 backdrop-blur-[1px]">
          <div className="flex flex-col items-center gap-2 text-center px-6">
            <Video className="size-7 text-accent-cyan" />
            <p className="text-[14px] font-medium text-ink">Drop video to upload</p>
            <p className="text-[12px] text-muted-foreground">
              Max one video per post · Uploads directly to private storage
            </p>
          </div>
        </div>
      )}
      {/* Canvas toolbar: title + tone pills & media upload buttons (mobile header replaces this) */}
      <div className="hidden lg:flex lg:items-center lg:justify-between gap-3 px-5 py-3 border-b border-border shrink-0">
        {/* Title */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <p className="text-[10px] font-mono font-semibold text-muted-foreground uppercase tracking-[0.12em] shrink-0">
            Canvas
          </p>
          <span className="text-muted-foreground/40 shrink-0">/</span>
          <input
            type="text"
            value={title}
            readOnly={!canEdit}
            onChange={(e) => {
              setTitle(e.target.value);
              setTitleEdited(true);
            }}
            placeholder="Untitled draft"
            className="text-[13px] font-medium text-ink bg-transparent border-0 focus:outline-none focus:ring-0 px-1 -mx-1 rounded hover:bg-card focus:bg-card transition-colors min-w-0 flex-1 max-w-[280px] disabled:cursor-default"
            aria-label="Draft title"
          />
          {saving && (
            <span className="text-[10px] font-mono text-muted-foreground shrink-0">Saving…</span>
          )}
        </div>

        {/* Right side: Media Uploads + Tone pills */}
        <div className="flex items-center gap-3 overflow-x-auto no-scrollbar shrink-0">
          {/* Media upload triggers */}
          <div className="flex items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleFiles(e.target.files);
                if (fileInputRef.current) fileInputRef.current.value = "";
              }}
            />
            <input
              ref={attachInputRef}
              type="file"
              accept=".pdf,.doc,.docx,.csv,.txt,.xls,.xlsx,.ppt,.pptx"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleAttachFiles(e.target.files);
                if (attachInputRef.current) attachInputRef.current.value = "";
              }}
            />
            <input
              ref={videoInputRef}
              type="file"
              accept={VIDEO_FILE_ACCEPT}
              className="hidden"
              onChange={(e) => {
                void handleVideoFiles(e.target.files);
                if (videoInputRef.current) videoInputRef.current.value = "";
              }}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={
                !canEdit || images.length >= MAX_IMAGES || hasCanvasVideo || hasPendingVideoUpload
              }
              title={
                hasCanvasVideo || hasPendingVideoUpload
                  ? "Remove the video to add images"
                  : images.length >= MAX_IMAGES
                    ? "Image limit reached"
                    : "Upload images"
              }
              aria-label="Upload images"
              className="h-6 px-2 inline-flex items-center gap-1.5 rounded text-[11px] font-medium border border-border bg-card text-ink hover:bg-subtle transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ImagePlus className="size-3 text-muted-foreground" />
              <span>Image</span>
              {images.length > 0 && (
                <span className="size-3.5 rounded-full bg-accent-cyan/20 text-accent-cyan text-[9px] font-mono flex items-center justify-center font-bold">
                  {images.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => attachInputRef.current?.click()}
              disabled={
                !canEdit ||
                attachments.length >= MAX_ATTACHMENTS ||
                hasCanvasVideo ||
                hasPendingVideoUpload
              }
              title={
                hasCanvasVideo || hasPendingVideoUpload
                  ? "Remove the video to attach files"
                  : attachments.length >= MAX_ATTACHMENTS
                    ? "Attachment limit reached"
                    : "Attach file"
              }
              aria-label="Attach file"
              className="h-6 px-2 inline-flex items-center gap-1.5 rounded text-[11px] font-medium border border-border bg-card text-ink hover:bg-subtle transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Paperclip className="size-3 text-muted-foreground" />
              <span>File</span>
              {attachments.length > 0 && (
                <span className="size-3.5 rounded-full bg-accent-cyan/20 text-accent-cyan text-[9px] font-mono flex items-center justify-center font-bold">
                  {attachments.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => videoInputRef.current?.click()}
              disabled={
                !canEdit ||
                hasCanvasVideo ||
                hasPendingVideoUpload ||
                images.length > 0 ||
                attachments.length > 0
              }
              title={videoTooltip}
              aria-label="Upload video"
              className="h-6 px-2 inline-flex items-center gap-1.5 rounded text-[11px] font-medium border border-border bg-card text-ink hover:bg-subtle transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Video className="size-3 text-muted-foreground" />
              <span>Video</span>
            </button>
          </div>

          <div className="h-4 w-px bg-border shrink-0" aria-hidden />

          {/* Tone pills */}
          <div className="flex items-center gap-1.5 shrink-0">
            {draftId && canEdit && (
              <button
                type="button"
                onClick={() => setShowScheduler(!showScheduler)}
                className="h-6 px-2 rounded text-[11px] font-medium border border-border bg-card text-ink hover:bg-subtle transition-colors"
              >
                <CalendarClock className="size-3" />
              </button>
            )}
            {draftId && canEdit && (
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(true)}
                title="Delete draft"
                aria-label="Delete draft"
                className="h-6 px-2 rounded text-[11px] font-medium border border-destructive/20 bg-card text-destructive hover:bg-destructive/5 transition-colors"
              >
                <Trash2 className="size-3" />
              </button>
            )}
            <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-[0.12em] shrink-0 ml-2">
              Tone
            </span>
            {TONES.map((t) => (
              <button
                key={t}
                type="button"
                disabled={!canEdit}
                title={t}
                onClick={() => setTone(t)}
                className={`h-6 px-2 rounded text-[11px] font-medium border transition-colors shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                  tone === t
                    ? "bg-ink text-surface border-ink"
                    : "bg-card text-ink border-border hover:bg-subtle"
                }`}
              >
                {TONE_LABELS[t]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main editable area */}
      <div className="flex-1 overflow-y-auto px-5 py-6 flex flex-col gap-0">
        {/* Word / char counter */}
        <div className="flex items-center gap-4 text-[11px] font-mono text-muted-foreground tabular-nums mb-4 shrink-0">
          <span>{wordCount} words</span>
          <span className={overLimit ? "text-destructive font-semibold" : ""}>
            {charCount} / 3000
          </span>
          {saving && <span className="text-muted-foreground animate-pulse">Saving…</span>}
          {draftId && isPublished && (
            <Link
              to="/analytics"
              search={{ postId: draftId }}
              className="ml-auto inline-flex items-center gap-1 text-[11px] text-accent-cyan hover:underline font-sans font-medium"
            >
              <BarChart2 className="size-3" />
              View Analytics →
            </Link>
          )}
        </div>

        {/* Empty state prompt when canvas is blank */}
        {!draftId && !draft && !generating && (
          <div className="flex flex-col items-center justify-center py-10 gap-3 ">
            <p className="text-[15px] text-muted-foreground/60 text-center max-w-md leading-relaxed">
              Dump a thought, a voice note transcript, or three messy bullets…
            </p>
            <p className="text-[12px] text-muted-foreground/40 text-center">
              Start typing below, or use the AI chat to generate a post.
            </p>
          </div>
        )}

        <textarea
          value={draft}
          readOnly={!canEdit}
          onChange={(e) => {
            setDraft(e.target.value);
            setSuccess(null);
          }}
          placeholder={
            !canEdit
              ? "Viewers have read-only access to this draft."
              : generating
                ? "Generating…"
                : "Your post will appear here. Edit freely — it's yours."
          }
          className={`w-full resize-none bg-transparent text-ink text-[15px] leading-[1.7] focus:outline-none placeholder:text-muted-foreground/40 flex-1 min-h-[40vh] ${
            generating ? "animate-pulse" : ""
          } ${!canEdit ? "cursor-default" : ""}`}
        />

        {/* Streaming cursor when generating */}
        {generating && (
          <span className="inline-block w-0.5 h-[1.1em] bg-accent-cyan animate-cursor-blink align-text-bottom ml-0.5 rounded-full" />
        )}

        {/* Image carousel */}
        {images.length > 0 && (
          <div className="mt-5 relative group/carousel">
            <div
              ref={carouselRef}
              className="flex overflow-x-auto snap-x snap-mandatory rounded-lg border border-border bg-subtle/40 no-scrollbar"
              onScroll={(e) => {
                const el = e.currentTarget;
                const idx = Math.round(el.scrollLeft / el.clientWidth);
                if (idx !== carouselIndex) setCarouselIndex(idx);
              }}
            >
              {images.map((src, i) => (
                <div
                  key={i}
                  className="relative w-full shrink-0 snap-center flex items-center justify-center bg-ink/5"
                >
                  <img
                    src={src}
                    alt={`Attachment ${i + 1}`}
                    className="w-full h-auto max-h-[400px] object-contain"
                  />
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => removeImage(i)}
                      className="absolute top-2 right-2 size-7 rounded-full bg-ink/80 text-surface hover:bg-ink flex items-center justify-center transition-colors"
                      aria-label="Remove image"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous image"
                  onClick={() => {
                    const el = carouselRef.current;
                    if (!el) return;
                    el.scrollTo({
                      left: Math.max(0, (carouselIndex - 1) * el.clientWidth),
                      behavior: "smooth",
                    });
                  }}
                  className="absolute left-2 top-1/2 -translate-y-1/2 size-8 rounded-full bg-ink/70 text-surface hover:bg-ink flex items-center justify-center opacity-0 group-hover/carousel:opacity-100 transition-opacity"
                >
                  <ChevronLeft className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next image"
                  onClick={() => {
                    const el = carouselRef.current;
                    if (!el) return;
                    el.scrollTo({
                      left: Math.min(
                        (images.length - 1) * el.clientWidth,
                        (carouselIndex + 1) * el.clientWidth,
                      ),
                      behavior: "smooth",
                    });
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 size-8 rounded-full bg-ink/70 text-surface hover:bg-ink flex items-center justify-center opacity-0 group-hover/carousel:opacity-100 transition-opacity"
                >
                  <ChevronRight className="size-4" />
                </button>
                <div className="absolute bottom-2 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-ink/70 text-surface text-[11px] font-mono tabular-nums">
                  {carouselIndex + 1} / {images.length}
                </div>
              </>
            )}
          </div>
        )}

        {/* File attachments */}
        {attachments.length > 0 && (
          <div className="mt-3 flex flex-col gap-1.5">
            {attachments.map((a, i) => {
              const Icon = attachmentIcon(a.name, a.type);
              return (
                <div
                  key={`${a.name}-${i}`}
                  className="group/attach flex items-center gap-2.5 px-3 py-2 rounded-md border border-border bg-muted/40 hover:bg-muted transition-colors"
                >
                  <Icon className="size-4 text-muted-foreground shrink-0" />
                  <span className="text-[13px] text-ink truncate flex-1 min-w-0" title={a.name}>
                    {a.name}
                  </span>
                  <span className="text-[11px] font-mono text-muted-foreground tabular-nums shrink-0">
                    {formatBytes(a.size)}
                  </span>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => removeAttachment(i)}
                      className="p-1 text-muted-foreground hover:text-destructive transition-colors opacity-0 group-hover/attach:opacity-100 shrink-0"
                      aria-label={`Remove ${a.name}`}
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Video upload tasks (direct browser → R2) */}
        {videoUploads.length > 0 && (
          <div className="mt-4 flex flex-col gap-2">
            {videoUploads.map((task) => {
              const pct = Math.round(Math.max(0, Math.min(1, task.progress)) * 100);
              const isFailed = task.status === "failed";
              const isVerifying = task.status === "verifying";
              return (
                <div
                  key={task.localId}
                  className={`rounded-lg border px-3 py-2.5 ${
                    isFailed
                      ? "border-destructive/30 bg-destructive/5"
                      : "border-border bg-muted/40"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Video className="size-4 text-muted-foreground shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className="text-[13px] font-medium text-ink truncate"
                          title={task.name}
                        >
                          {task.name}
                        </span>
                        <span className="text-[11px] font-mono text-muted-foreground tabular-nums shrink-0">
                          {formatVideoBytes(task.size)}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 rounded-full bg-border overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-[width] duration-200 ${
                            isFailed
                              ? "bg-destructive"
                              : isVerifying
                                ? "bg-accent-cyan animate-pulse"
                                : "bg-ink"
                          }`}
                          style={{ width: `${isFailed ? 100 : pct}%` }}
                        />
                      </div>
                      <div className="mt-1 text-[11px] text-muted-foreground">
                        {isFailed
                          ? task.error || "Upload failed."
                          : isVerifying
                            ? "Verifying upload…"
                            : `Uploading… ${pct}%`}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {isFailed && (
                        <button
                          type="button"
                          onClick={() => void retryVideoUpload(task.localId)}
                          disabled={!canEdit}
                          title="Retry upload"
                          aria-label="Retry video upload"
                          className="h-7 px-2 inline-flex items-center gap-1 rounded text-[11px] font-medium border border-border bg-card text-ink hover:bg-subtle transition-colors disabled:opacity-40"
                        >
                          <RotateCcw className="size-3" />
                          <span>Retry</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => cancelVideoUpload(task.localId)}
                        title={isFailed ? "Dismiss" : "Cancel upload"}
                        aria-label={isFailed ? "Dismiss failed upload" : "Cancel video upload"}
                        className="p-1.5 text-muted-foreground hover:text-destructive transition-colors"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* R2-backed video preview */}
        {videos.length > 0 && (
          <div className="mt-5 flex flex-col gap-2">
            {videos.map((v) => (
              <div
                key={v.id}
                className="relative rounded-lg border border-border bg-ink/5 overflow-hidden group/video"
              >
                {v.previewUrl && !previewErrors[v.id] ? (
                  <video
                    key={v.previewUrl}
                    src={v.previewUrl}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full max-h-[400px] bg-black object-contain"
                    onError={() => {
                      const expiresAt = v.previewExpiresAt
                        ? new Date(v.previewExpiresAt).getTime()
                        : 0;
                      if (!Number.isFinite(expiresAt) || expiresAt - Date.now() < 60_000) {
                        void refreshVideoPreview(v.id);
                      } else {
                        setPreviewErrors((prev) => ({
                          ...prev,
                          [v.id]: "Preview isn’t available in this browser for this video format.",
                        }));
                      }
                    }}
                  />
                ) : (
                  <div className="h-40 flex items-center justify-center px-4 text-center text-[12px] text-muted-foreground">
                    {previewErrors[v.id] ?? "Loading video preview…"}
                  </div>
                )}
                <div className="flex items-center gap-2 px-3 py-2 border-t border-border bg-card">
                  <Video className="size-3.5 text-muted-foreground shrink-0" />
                  <span className="text-[12px] text-ink truncate flex-1 min-w-0" title={v.name}>
                    {v.name}
                  </span>
                  <span className="text-[11px] font-mono text-muted-foreground tabular-nums shrink-0">
                    {formatVideoBytes(v.size)}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-subtle border border-border text-[9px] font-mono uppercase tracking-[0.1em] text-muted-foreground shrink-0">
                    Private R2
                  </span>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => void removeVideo(v.id)}
                      title="Remove video"
                      aria-label="Remove video"
                      className="p-1 text-muted-foreground hover:text-destructive transition-colors shrink-0"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            {hasNonMp4Video && (
              <p className="text-[11px] text-muted-foreground">{LINKEDIN_NON_MP4_MESSAGE}</p>
            )}
          </div>
        )}

        {/* Legacy inline / Supabase videos (readable and removable, not publishable) */}
        {legacyVideos.length > 0 && (
          <div className="mt-5 flex flex-col gap-2">
            {legacyVideos.map((v, i) => (
              <div
                key={`${v.url.slice(0, 64)}-${i}`}
                className="relative rounded-lg border border-border bg-ink/5 overflow-hidden"
              >
                <video
                  src={v.url}
                  controls
                  playsInline
                  preload="metadata"
                  className="w-full max-h-[400px] bg-black object-contain"
                />
                <div className="flex items-center gap-2 px-3 py-2 border-t border-border bg-card">
                  <Video className="size-3.5 text-muted-foreground shrink-0" />
                  <span className="text-[12px] text-ink truncate flex-1 min-w-0" title={v.name}>
                    {v.name}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-subtle border border-border text-[9px] font-mono uppercase tracking-[0.1em] text-muted-foreground shrink-0">
                    Legacy · Supabase
                  </span>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => void removeLegacyVideo(v.url)}
                      title="Remove legacy video"
                      aria-label="Remove legacy video"
                      className="p-1 text-muted-foreground hover:text-destructive transition-colors shrink-0"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            <p className="text-[11px] text-muted-foreground">
              Legacy videos can be viewed and removed, but publishing requires uploading the video
              again as a new file.
            </p>
          </div>
        )}

        {/* Error / success banners */}
        {error && (
          <div className="mt-4 px-3 py-2.5 rounded-md bg-destructive/5 border border-destructive/20 text-[13px] text-destructive">
            {error}
          </div>
        )}
        {success && (
          <div className="mt-4 px-3 py-2.5 rounded-md bg-subtle border border-border text-[13px] text-ink flex items-center gap-2">
            <span className="size-1.5 rounded-full bg-ink" />
            {success}
          </div>
        )}
      </div>

      {showScheduler && draftId && (
        <div className="px-5 py-4 border-t border-border bg-card">
          {!allowsScheduling ? (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3.5 rounded-md border border-border bg-subtle text-[13px]">
              <div>
                <div className="font-medium text-ink">Post scheduling is a Studio feature</div>
                <div className="text-muted-foreground text-[12px] mt-0.5">
                  Upgrade your plan to schedule drafts directly to LinkedIn.
                </div>
              </div>
              <Link
                to="/pricing"
                className="h-8 px-3 rounded-md bg-ink text-surface text-[12px] font-medium inline-flex items-center justify-center hover:bg-ink/90 shrink-0"
              >
                Upgrade to Studio
              </Link>
            </div>
          ) : (
            <SchedulePicker submitting={scheduling} onSchedule={handleSchedule} />
          )}
        </div>
      )}

      {/* Action bar */}
      <div className="shrink-0 px-5 py-3 border-t border-border flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[11px] font-mono text-muted-foreground">
          <span className="px-2 py-0.5 rounded bg-subtle border border-border uppercase tracking-[0.1em]">
            {tone.split(" ")[0]}
          </span>
          {overLimit && <span className="text-destructive font-semibold">Over LinkedIn limit</span>}
          {!canEdit && (
            <span className="px-2 py-0.5 rounded bg-subtle border border-border uppercase tracking-[0.1em] text-muted-foreground">
              Read-only
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {draftId && isPublished && (
            <Link
              to="/analytics"
              search={{ postId: draftId }}
              className="h-8 px-3 rounded-md text-[13px] font-medium text-accent-cyan border border-accent-cyan/30 bg-accent-cyan/10 hover:bg-accent-cyan/20 transition-colors inline-flex items-center gap-1.5"
              title="View post analytics"
            >
              <BarChart2 className="size-4" />
              <span className="hidden sm:inline">Analytics</span>
            </Link>
          )}
          {draftId && canEdit && (
            <button
              type="button"
              onClick={() => setShowScheduler(!showScheduler)}
              className="h-8 px-3 rounded-md text-[13px] font-medium text-ink border border-border hover:bg-subtle transition-colors"
            >
              <CalendarClock className="size-4" />
            </button>
          )}
          {draftId && canEdit && (
            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              title="Delete draft"
              aria-label="Delete draft"
              className="h-8 px-3 rounded-md text-[13px] font-medium text-destructive border border-destructive/20 hover:bg-destructive/5 transition-colors"
            >
              <Trash2 className="size-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => navigator.clipboard?.writeText(draft)}
            disabled={!draft}
            className="h-8 px-3 rounded-md text-[13px] font-medium text-ink border border-border hover:bg-subtle transition-colors disabled:opacity-50"
          >
            Copy
          </button>
          {canEdit &&
            (linkedinConnected ? (
              <>
                {linkedinConnections.length > 1 && (
                  <select
                    aria-label="Publish to LinkedIn account"
                    value={linkedinConnectionId ?? ""}
                    onChange={(e) => setLinkedinConnectionId(e.target.value || null)}
                    className="h-8 max-w-[11rem] px-2 rounded-md text-[13px] font-medium text-ink border border-border bg-card hover:bg-subtle transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    {linkedinConnections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.linkedin_name ?? "LinkedIn member"}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => void publish()}
                  disabled={
                    !draft.trim() ||
                    overLimit ||
                    publishing ||
                    hasPendingVideoUpload ||
                    legacyVideos.length > 0 ||
                    hasNonMp4Video
                  }
                  title={
                    hasPendingVideoUpload
                      ? "Wait for the video upload to finish"
                      : legacyVideos.length > 0
                        ? "Remove the legacy video before publishing"
                        : hasNonMp4Video
                          ? LINKEDIN_NON_MP4_MESSAGE
                          : undefined
                  }
                  className="h-8 px-4 rounded-md text-[13px] font-medium bg-ink text-surface hover:bg-ink/90 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5"
                >
                  {publishing ? "Publishing…" : "Publish"}
                  <span aria-hidden className="text-surface/60">
                    ↗
                  </span>
                </button>
              </>
            ) : (
              <Link
                to="/settings"
                search={{
                  linkedin_connected: undefined,
                  linkedin_error: undefined,
                  billing: undefined,
                }}
                className="h-8 px-4 rounded-md text-[13px] font-medium bg-ink text-surface hover:bg-ink/90 inline-flex items-center gap-1.5"
              >
                Connect LinkedIn
                <span aria-hidden className="text-surface/60">
                  →
                </span>
              </Link>
            ))}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title="Delete post?"
        description="This will permanently delete this draft from your workspace. This action cannot be undone."
        onConfirm={handleConfirmDelete}
        confirmText="Delete post"
        variant="destructive"
      />
    </div>
  );
}
