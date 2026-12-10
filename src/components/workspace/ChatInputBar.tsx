import { useEffect, useRef } from "react";
import { useWorkspace } from "@/lib/workspace-context";
import { useAuth } from "@/lib/auth";
import { useWorkspaceCanEdit } from "@/lib/workspace-permissions";
import { supabase } from "@/integrations/supabase/client";
import { blobToBase64, formatElapsed, useVoiceRecorder } from "@/lib/use-voice-recorder";
import {
  ImagePlus,
  Paperclip,
  ArrowUp,
  Square,
  MessageSquareText,
  PenLine,
  Mic,
  Loader2,
  FileText,
  X,
  Pencil,
} from "lucide-react";
import { formatBytes } from "@/lib/image-validation";
import { MAX_MESSAGE_ATTACHMENTS, MAX_MESSAGE_IMAGES } from "@/lib/attachments";
import { useIsGenerationBlocked } from "@/components/CreditBanner";
import { WritingRulesPill } from "@/components/workspace/WritingRulesPill";

interface ChatInputBarProps {
  /** Compact = pinned mobile bottom bar; full = inline desktop sidechat */
  variant?: "compact" | "full";
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  /** Optional external ref to the textarea (e.g. focus it from outside). */
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  /** Called after "Cancel" on the edit indicator — owners restore their input. */
  onCancelEdit?: () => void;
}

export function ChatInputBar({
  variant = "full",
  value,
  onChange,
  onSend,
  textareaRef,
  onCancelEdit,
}: ChatInputBarProps) {
  const {
    generating,
    pendingAttachments,
    attachmentsPreparing,
    attachmentError,
    handleMessageFiles,
    removePendingAttachment,
    messages,
    aiMode,
    setAiMode,
    abortGeneration,
    activeWorkspaceId,
    editingMessageId,
    cancelEditMessage,
  } = useWorkspace();
  const { user } = useAuth();
  const canEdit = useWorkspaceCanEdit(activeWorkspaceId, user?.id);
  const isBlocked = useIsGenerationBlocked();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const innerRef = useRef<HTMLTextAreaElement | null>(null);

  const setRefs = (el: HTMLTextAreaElement | null) => {
    innerRef.current = el;
    if (textareaRef) textareaRef.current = el;
  };

  // Voice notes: record with the mic, transcribe via /api/transcribe (Gemini),
  // then drop the transcript into the input for review before sending.
  const insertTranscript = (text: string) => {
    onChange(value.trim() ? `${value.trimEnd()} ${text}` : text);
    requestAnimationFrame(() => innerRef.current?.focus());
  };

  const transcribeRecording = async (blob: Blob): Promise<string> => {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) throw new Error("Please sign in to use voice input.");
    const base64 = await blobToBase64(blob);
    const mimeType = blob.type.split(";")[0] || "audio/webm";
    const resp = await fetch("/api/transcribe", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ audio: base64, mimeType }),
    });
    const payload = (await resp.json().catch(() => null)) as {
      text?: string;
      error?: string;
    } | null;
    if (!resp.ok) {
      throw new Error(payload?.error ?? "Transcription failed. Try again in a moment.");
    }
    return payload?.text ?? "";
  };

  const recorder = useVoiceRecorder({
    transcribe: transcribeRecording,
    onTranscribed: insertTranscript,
  });

  // Viewers can chat with the assistant (personal history) but not edit the canvas.
  useEffect(() => {
    if (!canEdit && aiMode !== "assistant") setAiMode("assistant");
  }, [canEdit, aiMode, setAiMode]);

  const isFirstTurn = messages.length === 0;
  const placeholder = editingMessageId
    ? "Edit your message — sending replaces that turn and everything after it…"
    : recorder.status === "recording"
      ? `Listening… ${formatElapsed(recorder.elapsed)} — tap the mic to stop`
      : aiMode === "assistant"
        ? "Ask anything about writing, strategy, or LinkedIn…"
        : isFirstTurn
          ? "Dump a thought, a voice note transcript, or three messy bullets…"
          : "Refine the draft — make it punchier, cut paragraph 2…";

  // Auto-grow the textarea so typed text is never hidden behind a height cap;
  // only past the max does it scroll instead.
  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value, recorder.status]);

  const canSend =
    !generating &&
    !isBlocked &&
    !attachmentsPreparing &&
    (value.trim().length > 0 || pendingAttachments.length > 0);

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      // Don't send mid-recording — finish the voice note first.
      if (recorder.status !== "idle") {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      if (canSend) onSend();
    }
  }

  const imageCount = pendingAttachments.filter((a) => a.kind === "image").length;

  return (
    <div
      className={`flex flex-col gap-0 border border-border rounded-xl bg-card transition-shadow focus-within:shadow-[0_0_0_1px_var(--color-accent-cyan)] ${
        variant === "compact" ? "mx-3 mb-3" : ""
      }`}
    >
      {/* Hidden file inputs — chat attachments only; canvas media uses its own pickers */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleMessageFiles(e.target.files);
          if (fileInputRef.current) fileInputRef.current.value = "";
        }}
      />
      <input
        ref={attachInputRef}
        type="file"
        accept=".pdf,.doc,.docx,.csv,.txt,.xls,.xlsx,.pptx"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleMessageFiles(e.target.files);
          if (attachInputRef.current) attachInputRef.current.value = "";
        }}
      />

      {/* Editing indicator — the turn is replaced only when this is sent */}
      {editingMessageId && (
        <div className="flex items-center justify-between gap-2 px-3.5 pt-2 text-[10px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Pencil className="size-3 text-accent-cyan" />
            Editing message
          </span>
          <button
            type="button"
            onClick={() => {
              cancelEditMessage();
              onCancelEdit?.();
            }}
            className="rounded px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-subtle hover:text-ink"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Pending chat attachments */}
      {pendingAttachments.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-3 pt-2.5">
          {pendingAttachments.map((a) => (
            <div
              key={a.id}
              className="flex items-center gap-1.5 rounded-lg border border-border bg-subtle px-1.5 py-1"
            >
              {a.kind === "image" ? (
                <img
                  src={a.thumbnail ?? a.dataUrl}
                  alt=""
                  className="size-6 rounded object-cover"
                />
              ) : (
                <FileText className="size-3.5 shrink-0 text-muted-foreground" />
              )}
              <span className="max-w-[130px] truncate text-[10px] text-ink" title={a.name}>
                {a.name}
              </span>
              <span className="text-[9px] tabular-nums text-muted-foreground">
                {formatBytes(a.size)}
              </span>
              <button
                type="button"
                onClick={() => removePendingAttachment(a.id)}
                aria-label={`Remove ${a.name}`}
                title="Remove attachment"
                className="ml-0.5 inline-flex size-4 items-center justify-center rounded text-muted-foreground hover:bg-border/60 hover:text-ink transition-colors"
              >
                <X className="size-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {attachmentsPreparing && (
        <span
          className="flex items-center gap-1 px-3.5 pt-2 text-[10px] text-muted-foreground"
          role="status"
        >
          <Loader2 className="size-3 animate-spin" />
          Preparing attachments…
        </span>
      )}

      {attachmentError && (
        <p className="px-3.5 pt-2 text-[10px] leading-relaxed text-destructive" role="status">
          {attachmentError}
        </p>
      )}

      {/* Standing writing rules — links to the settings section that edits them */}
      <div className="px-3.5 pt-2 pb-0.5">
        <WritingRulesPill />
      </div>

      {/* Textarea */}
      <textarea
        ref={setRefs}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        rows={variant === "compact" ? 2 : 3}
        className="resize-none overflow-y-auto bg-transparent text-[13px] text-ink leading-relaxed px-3.5 pt-3 pb-1 focus:outline-none placeholder:text-muted-foreground/50 min-h-[64px]"
        aria-label="Message Syncd"
      />

      {/* Voice error (recording / transcription failures) */}
      {recorder.error && (
        <p className="px-3.5 pb-1 text-[10px] leading-relaxed text-destructive" role="status">
          {recorder.error}
        </p>
      )}

      {/* Toolbar */}
      <div className="flex items-center justify-between px-2.5 pb-2.5 pt-1">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={!canEdit || imageCount >= MAX_MESSAGE_IMAGES || attachmentsPreparing}
            title={canEdit ? "Add image" : "Viewers have read-only access"}
            aria-label="Add image"
            className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-muted-foreground hover:text-ink hover:bg-subtle transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ImagePlus className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => attachInputRef.current?.click()}
            disabled={
              !canEdit ||
              pendingAttachments.length >= MAX_MESSAGE_ATTACHMENTS ||
              attachmentsPreparing
            }
            title={canEdit ? "Attach file" : "Viewers have read-only access"}
            aria-label="Attach file"
            className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-muted-foreground hover:text-ink hover:bg-subtle transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Paperclip className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (recorder.status === "recording") recorder.stop();
              else if (recorder.status === "idle") void recorder.start();
            }}
            disabled={generating || isBlocked || recorder.status === "transcribing"}
            title={
              recorder.status === "recording"
                ? "Stop recording and transcribe"
                : "Record a voice note"
            }
            aria-label={recorder.status === "recording" ? "Stop recording" : "Record voice note"}
            className={`h-7 w-7 inline-flex items-center justify-center rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              recorder.status === "recording"
                ? "bg-destructive/10 text-destructive"
                : "text-muted-foreground hover:text-ink hover:bg-subtle"
            }`}
          >
            {recorder.status === "transcribing" ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Mic className="size-3.5" />
            )}
          </button>
          {recorder.status === "recording" && (
            <span className="text-[10px] font-mono text-destructive animate-pulse tabular-nums">
              {formatElapsed(recorder.elapsed)}
            </span>
          )}
        </div>

        {/* Mode toggle */}
        <div className="flex items-center bg-subtle rounded-lg p-0.5 border border-border/50">
          <button
            type="button"
            onClick={() => setAiMode("assistant")}
            className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-medium transition-colors ${
              aiMode === "assistant"
                ? "bg-ink text-surface shadow-sm"
                : "text-muted-foreground hover:text-ink"
            }`}
            title="Assistant — chat without updating canvas"
          >
            <MessageSquareText className="size-2.5" />
            Ask
          </button>
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => setAiMode("post-generator")}
            className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-medium transition-colors ${
              aiMode === "post-generator"
                ? "bg-ink text-surface shadow-sm"
                : "text-muted-foreground hover:text-ink"
            } ${!canEdit ? "opacity-40 cursor-not-allowed hover:text-muted-foreground" : ""}`}
            title={
              canEdit
                ? "Post Generator — generate and refine posts on canvas"
                : "Viewers have read-only access"
            }
          >
            <PenLine className="size-2.5" />
            Post
          </button>
        </div>

        <button
          type="button"
          onClick={generating ? abortGeneration : onSend}
          disabled={!canSend && !generating}
          aria-label={generating ? "Stop generation" : "Send message"}
          className={`h-7 w-7 inline-flex items-center justify-center rounded-lg transition-colors ${
            generating
              ? "bg-accent-cyan/20 text-accent-cyan"
              : canSend
                ? "bg-ink text-surface hover:bg-ink/90"
                : "bg-subtle text-muted-foreground cursor-not-allowed"
          }`}
        >
          {generating ? (
            <Square className="size-3 fill-current" />
          ) : (
            <ArrowUp className="size-3.5" />
          )}
        </button>
      </div>
    </div>
  );
}
