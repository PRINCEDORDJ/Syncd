import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, useRef, useMemo, useCallback } from "react";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { createUniqueChannel } from "@/lib/realtime";
import { SidebarShell } from "@/components/workspace/SidebarShell";
import {
  Trash2,
  Clock,
  FileText,
  File,
  ThumbsUp,
  MessageCircle,
  Repeat2,
  BarChart2,
  ArrowRight,
  Video,
  X,
} from "lucide-react";
import { useWorkspace } from "@/lib/workspace-context";
import {
  formatVideoBytes,
  isLinkedInPublishableVideoMime,
  LINKEDIN_NON_MP4_MESSAGE,
  type LegacyVideo,
  type VideoAsset,
} from "@/lib/video-media";
import {
  deleteDraftOnServer,
  deleteLegacyVideoOnServer,
  deleteVideoOnServer,
  listVideos,
} from "@/lib/video-upload-client";
import {
  formatBytes,
  dataUrlByteSize,
  validateImageBatch,
  validateAttachmentBatch,
  MAX_IMAGES,
  MAX_ATTACHMENTS,
} from "@/lib/image-validation";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useCredits } from "@/hooks/useCredits";
import { PLAN_LIMITS } from "@/lib/plans";
import { useWorkspaceCanEdit } from "@/lib/workspace-permissions";
import { useWorkspaceGate } from "@/lib/workspace-gate";

type DraftAttachment = {
  name: string;
  size: number;
  type: string;
  dataUrl?: string;
};

function attachmentIcon(name: string, type: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return FileText;
  return File;
}
// Note: Keeping simpler for now and focusing on navigation

export const Route = createFileRoute("/drafts")({
  head: () => ({
    meta: [
      { title: "Saved posts — Syncd" },
      { name: "description", content: "Your drafts and published LinkedIn posts." },
    ],
  }),
  component: DraftsGate,
});

type DraftRow = {
  id: string;
  title: string;
  content: string;
  tone: string;
  char_count: number;
  published: boolean;
  updated_at: string;
  images: string[];
  attachments: DraftAttachment[];
  scheduled_at: string | null;
  schedule_status: string | null;
  thread_id?: string | null;
  linkedin_post_urn?: string | null;
};

type PostStats = {
  reactions: number;
  comments: number;
  shares: number;
  reposts: number;
};

function EngagementBadges({ stats }: { stats: PostStats }) {
  const items = [
    { icon: ThumbsUp, value: stats.reactions, label: "Reactions" },
    { icon: MessageCircle, value: stats.comments, label: "Comments" },
    { icon: Repeat2, value: stats.shares + stats.reposts, label: "Shares" },
  ].filter((i) => i.value > 0);
  if (!items.length) return null;
  return (
    <>
      {items.map(({ icon: Icon, value, label }) => (
        <span key={label} title={label} className="inline-flex items-center gap-1 tabular-nums">
          <Icon className="size-3" />
          {value}
        </span>
      ))}
    </>
  );
}

import { DraftsSkeleton, DraftItemSkeleton } from "@/components/skeletons/DraftsSkeleton";

function DraftsGate() {
  const ready = useWorkspaceGate("/drafts");

  if (!ready) {
    return <DraftsSkeleton />;
  }

  return <DraftsList />;
}

function DraftsList() {
  const { user } = useAuth();
  const credits = useCredits();
  const allowsScheduling = credits.isAdmin || PLAN_LIMITS[credits.plan]?.scheduling;
  const [rows, setRows] = useState<DraftRow[] | null>(null);
  const [filter, setFilter] = useState<"all" | "published" | "drafts">("all");
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<DraftRow | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishMsg, setPublishMsg] = useState<string | null>(null);
  const [showScheduler, setShowScheduler] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [modalImages, setModalImages] = useState<string[]>([]);
  const [modalAttachments, setModalAttachments] = useState<DraftAttachment[]>([]);
  const [modalTitle, setModalTitle] = useState("");
  const [modalContent, setModalContent] = useState("");
  const [editing, setEditing] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fileAttachInputRef = useRef<HTMLInputElement | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [videosByDraft, setVideosByDraft] = useState<Record<string, VideoAsset>>({});
  const [legacyByDraft, setLegacyByDraft] = useState<Record<string, LegacyVideo[]>>({});
  const { loadDraft, activeWorkspaceId, draftId, newDraft } = useWorkspace();
  const canEdit = useWorkspaceCanEdit(activeWorkspaceId, user?.id);
  const navigate = useNavigate();

  function openDraft(r: DraftRow) {
    loadDraft({
      id: r.id,
      content: r.content,
      title: r.title,
      tone: r.tone,
      images: r.images,
      attachments: r.attachments.map((a) => ({
        name: a.name,
        size: a.size,
        type: a.type,
        dataUrl: a.dataUrl || "",
      })),
      raw_input: "",
      thread_id: r.thread_id ?? null,
      published: r.published,
    });
    navigate({ to: "/app" });
  }

  const dirty = useMemo(() => {
    if (!selected) return false;
    if ((selected.title ?? "") !== modalTitle) return true;
    if ((selected.content ?? "") !== modalContent) return true;
    const a = selected.images ?? [];
    if (a.length !== modalImages.length) return true;
    for (let i = 0; i < a.length; i++) if (a[i] !== modalImages[i]) return true;

    const b = selected.attachments ?? [];
    if (b.length !== modalAttachments.length) return true;
    for (let i = 0; i < b.length; i++) {
      if (b[i].name !== modalAttachments[i].name) return true;
      if (b[i].size !== modalAttachments[i].size) return true;
      if (b[i].dataUrl !== modalAttachments[i].dataUrl) return true;
    }

    return false;
  }, [selected, modalImages, modalAttachments, modalTitle, modalContent]);

  const modalTotalBytes = useMemo(
    () => modalImages.reduce((s, src) => s + dataUrlByteSize(src), 0),
    [modalImages],
  );

  useEffect(() => {
    setModalImages(selected?.images ?? []);
    setModalAttachments(selected?.attachments ?? []);
    setModalTitle(selected?.title ?? "");
    setModalContent(selected?.content ?? "");
    setEditing(false);
    setModalError(null);
  }, [selected?.id]);

  function closeModal() {
    setSelected(null);
    setModalImages([]);
    setModalAttachments([]);
    setModalTitle("");
    setModalContent("");
    setEditing(false);
    setModalError(null);
    setPublishMsg(null);
  }

  async function handleModalFiles(files: FileList | null) {
    if (!files || !files.length) return;
    const existingBytes = modalImages.reduce((s, src) => s + dataUrlByteSize(src), 0);
    const { accepted, errors } = validateImageBatch(
      Array.from(files),
      modalImages.length,
      existingBytes,
    );
    setModalError(errors.length ? errors.join(" ") : null);
    if (!accepted.length) return;
    const dataUrls = await Promise.all(
      accepted.map(
        (f) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(f);
          }),
      ),
    );
    setModalImages((prev) => [...prev, ...dataUrls].slice(0, MAX_IMAGES));
  }

  function removeModalImage(idx: number) {
    setModalImages((prev) => prev.filter((_, i) => i !== idx));
    setModalError(null);
  }

  async function handleModalAttachments(files: FileList | null) {
    if (!files || !files.length) return;
    const { accepted, errors } = validateAttachmentBatch(
      Array.from(files),
      modalAttachments.length,
    );
    setModalError(errors.length ? errors.join(" ") : null);
    if (!accepted.length) return;
    const items = await Promise.all(
      accepted.map(
        (f) =>
          new Promise<DraftAttachment>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () =>
              resolve({
                name: f.name,
                size: f.size,
                type: f.type || "application/octet-stream",
                dataUrl: String(reader.result),
              });
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(f);
          }),
      ),
    );
    setModalAttachments((prev) => [...prev, ...items].slice(0, MAX_ATTACHMENTS));
  }

  function removeModalAttachment(idx: number) {
    setModalAttachments((prev) => prev.filter((_, i) => i !== idx));
    setModalError(null);
  }

  async function saveModalChanges() {
    if (!user || !selected || saving) return;
    setSaving(true);
    setModalError(null);
    try {
      const nextTitle = modalTitle.trim();
      const nextContent = modalContent;
      const nextCharCount = nextContent.length;
      const mediaBytes =
        modalImages.reduce((s, u) => s + dataUrlByteSize(u), 0) +
        modalAttachments.reduce((s, a) => s + (a.size || dataUrlByteSize(a.dataUrl || "")), 0);
      const { error: err } = await supabase
        .from("drafts")
        .update({
          title: nextTitle,
          content: nextContent,
          char_count: nextCharCount,
          images: modalImages,
          attachments: modalAttachments as unknown as Json,
          media_bytes: mediaBytes,
        })
        .eq("id", selected.id)
        .eq("user_id", user.id);
      if (err) {
        setModalError(err.message);
        return;
      }
      setRows((prev) =>
        prev
          ? prev.map((r) =>
              r.id === selected.id
                ? {
                    ...r,
                    title: nextTitle,
                    content: nextContent,
                    char_count: nextCharCount,
                    images: modalImages,
                    attachments: modalAttachments,
                  }
                : r,
            )
          : prev,
      );
      setSelected({
        ...selected,
        title: nextTitle,
        content: nextContent,
        char_count: nextCharCount,
        images: modalImages,
        attachments: modalAttachments,
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  const fetchRows = useCallback(async () => {
    if (!user || !activeWorkspaceId) {
      setRows([]);
      setVideosByDraft({});
      setLegacyByDraft({});
      return;
    }
    const { data, error: err } = await supabase
      .from("drafts")
      .select(
        "id, title, content, tone, char_count, published, updated_at, images, attachments, scheduled_at, schedule_status, thread_id, linkedin_post_urn",
      )
      .eq("workspace_id", activeWorkspaceId)
      .order("updated_at", { ascending: false });
    if (err) {
      setError(err.message);
      setRows([]);
    } else {
      setRows(
        (data ?? []).map((r) => ({
          ...r,
          images: Array.isArray(r.images) ? (r.images as string[]) : [],
          attachments: Array.isArray(r.attachments)
            ? (r.attachments as unknown as DraftAttachment[])
            : [],
          scheduled_at: (r as { scheduled_at?: string | null }).scheduled_at ?? null,
          schedule_status: (r as { schedule_status?: string | null }).schedule_status ?? null,
        })),
      );
    }
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) return;
      const res = await listVideos(token, activeWorkspaceId);
      const byDraft: Record<string, VideoAsset> = {};
      for (const v of res.videos) {
        if (v.draftId && !byDraft[v.draftId]) byDraft[v.draftId] = v;
      }
      setVideosByDraft(byDraft);
      setLegacyByDraft(res.legacyByDraft);
    } catch (e) {
      console.error("workspace video list failed", e);
    }
  }, [user, activeWorkspaceId]);

  useEffect(() => {
    void fetchRows();
  }, [fetchRows]);

  // Realtime subscription — keep the list in sync with DB changes.
  useEffect(() => {
    if (!activeWorkspaceId) return;
    const ch = createUniqueChannel(`drafts-page-${activeWorkspaceId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "drafts",
          filter: `workspace_id=eq.${activeWorkspaceId}`,
        },
        () => void fetchRows(),
      )
      .subscribe();
    return () => void supabase.removeChannel(ch);
  }, [activeWorkspaceId, fetchRows]);

  // Engagement stats for published posts (RLS-scoped; only rows with stats show).
  const [statsById, setStatsById] = useState<Record<string, PostStats>>({});
  useEffect(() => {
    const ids = (rows ?? []).filter((r) => r.published && r.linkedin_post_urn).map((r) => r.id);
    if (!ids.length) {
      setStatsById({});
      return;
    }
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("linkedin_post_stats")
        .select("draft_id, reactions, comments, shares, reposts")
        .in("draft_id", ids);
      if (cancelled) return;
      const map: Record<string, PostStats> = {};
      for (const s of data ?? []) {
        map[s.draft_id] = {
          reactions: s.reactions ?? 0,
          comments: s.comments ?? 0,
          shares: s.shares ?? 0,
          reposts: s.reposts ?? 0,
        };
      }
      setStatsById(map);
    })();
    return () => {
      cancelled = true;
    };
  }, [rows]);

  async function remove(id: string) {
    if (!user) return;
    setDeleteId(id);
  }

  async function handleConfirmDelete() {
    if (!user || !deleteId) return;
    const id = deleteId;
    setDeleteId(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Session expired — please sign in again.");
      await deleteDraftOnServer(token, id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the draft.");
      return;
    }
    setRows((prev) => (prev ? prev.filter((r) => r.id !== id) : prev));
    setVideosByDraft((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setLegacyByDraft((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    if (selected?.id === id) closeModal();
    // If this is the currently-open draft in the canvas, clear it.
    if (draftId === id) newDraft();
  }

  async function removeDraftVideo(draftIdToEdit: string, assetId: string) {
    setError(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Session expired — please sign in again.");
      await deleteVideoOnServer(token, assetId);
      setVideosByDraft((prev) => {
        if (prev[draftIdToEdit]?.id !== assetId) return prev;
        const next = { ...prev };
        delete next[draftIdToEdit];
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove the video.");
    }
  }

  async function removeDraftLegacyVideo(draftIdToEdit: string, url: string) {
    if (!activeWorkspaceId) return;
    setError(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Session expired — please sign in again.");
      await deleteLegacyVideoOnServer(token, activeWorkspaceId, draftIdToEdit, url);
      setLegacyByDraft((prev) => {
        const remaining = (prev[draftIdToEdit] ?? []).filter((v) => v.url !== url);
        const next = { ...prev };
        if (remaining.length) next[draftIdToEdit] = remaining;
        else delete next[draftIdToEdit];
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove the legacy video.");
    }
  }

  async function publishDraft(row: DraftRow) {
    if (!user || publishing) return;
    setPublishing(true);
    setPublishMsg(null);
    setError(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        setError("Session expired — please sign in again.");
        return;
      }
      const legacyVideos = legacyByDraft[row.id] ?? [];
      if (legacyVideos.length > 0) {
        setPublishMsg(
          "This post contains a legacy video that can’t be published. Remove it and upload the video as a new file first.",
        );
        return;
      }
      const video = videosByDraft[row.id] ?? null;
      if (video && !isLinkedInPublishableVideoMime(video.mime)) {
        setPublishMsg(LINKEDIN_NON_MP4_MESSAGE);
        return;
      }
      const imagesToSend = modalImages.length ? modalImages : (row.images ?? []);
      const contentToSend = modalContent || row.content;
      if (video && imagesToSend.length > 0) {
        setPublishMsg("LinkedIn posts cannot combine a video with images.");
        return;
      }
      const resp = await fetch("/api/linkedin/publish", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          content: contentToSend,
          images: video ? [] : imagesToSend,
          attachments: modalAttachments.length ? modalAttachments : row.attachments,
          video_ids: video ? [video.id] : [],
          workspace_id: activeWorkspaceId,
          draft_id: row.id,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
        code?: string;
      };
      if (!resp.ok || !data.success) {
        if (data.code === "LINKEDIN_TOKEN_EXPIRED") {
          setPublishMsg("LinkedIn connection expired. Please reconnect in Settings.");
        } else {
          setPublishMsg(data.error ?? "Failed to publish.");
        }
        return;
      }
      // Mark draft as published in DB and persist any pending image edits
      const attachmentsToSend = modalAttachments.length ? modalAttachments : row.attachments;
      const titleToSend = modalTitle || row.title;
      await supabase
        .from("drafts")
        .update({
          published: true,
          title: titleToSend,
          content: contentToSend,
          char_count: contentToSend.length,
          images: imagesToSend,
          attachments: attachmentsToSend as unknown as Json,
        })
        .eq("id", row.id)
        .eq("user_id", user.id);
      setRows((prev) =>
        prev
          ? prev.map((r) =>
              r.id === row.id
                ? {
                    ...r,
                    published: true,
                    title: titleToSend,
                    content: contentToSend,
                    char_count: contentToSend.length,
                    images: imagesToSend,
                    attachments: attachmentsToSend,
                  }
                : r,
            )
          : prev,
      );
      setSelected({
        ...row,
        published: true,
        title: titleToSend,
        content: contentToSend,
        char_count: contentToSend.length,
        images: imagesToSend,
        attachments: attachmentsToSend,
      });
      setPublishMsg("Published to LinkedIn successfully.");
    } finally {
      setPublishing(false);
    }
  }

  async function scheduleDraft(row: DraftRow, iso: string) {
    if (!user) return;
    if ((legacyByDraft[row.id] ?? []).length > 0) {
      setPublishMsg(
        "This post contains a legacy video that can’t be scheduled. Remove it and upload the video as a new file first.",
      );
      return;
    }
    const video = videosByDraft[row.id] ?? null;
    if (video && !isLinkedInPublishableVideoMime(video.mime)) {
      setPublishMsg(LINKEDIN_NON_MP4_MESSAGE);
      return;
    }
    if (video && modalImages.length > 0) {
      setPublishMsg("LinkedIn posts cannot combine a video with images.");
      return;
    }
    if (!allowsScheduling) {
      setPublishMsg(
        "Post scheduling requires the Studio or Teams plan. Upgrade in Settings → Billing.",
      );
      setShowScheduler(false);
      return;
    }
    setScheduling(true);
    setPublishMsg(null);
    try {
      const mediaBytes =
        modalImages.reduce((s, u) => s + dataUrlByteSize(u), 0) +
        modalAttachments.reduce((s, a) => s + (a.size || dataUrlByteSize(a.dataUrl || "")), 0);
      const { error: err } = await supabase
        .from("drafts")
        .update({
          scheduled_at: iso,
          schedule_status: "scheduled",
          title: modalTitle.trim() || row.title,
          content: modalContent,
          char_count: modalContent.length,
          images: modalImages,
          attachments: modalAttachments as unknown as never,
          media_bytes: mediaBytes,
        })
        .eq("id", row.id)
        .eq("user_id", user.id);
      if (err) {
        setPublishMsg(err.message);
        return;
      }
      setRows((prev) =>
        prev
          ? prev.map((r) =>
              r.id === row.id
                ? { ...r, scheduled_at: iso, schedule_status: "scheduled", media_bytes: mediaBytes }
                : r,
            )
          : prev,
      );
      setShowScheduler(false);
      closeModal();
    } finally {
      setScheduling(false);
    }
  }

  async function cancelSchedule(row: DraftRow) {
    if (!user) return;
    const { error: err } = await supabase
      .from("drafts")
      .update({ scheduled_at: null, schedule_status: "draft" })
      .eq("id", row.id)
      .eq("user_id", user.id);
    if (err) {
      setPublishMsg(err.message);
      return;
    }
    setRows((prev) =>
      prev
        ? prev.map((r) =>
            r.id === row.id ? { ...r, scheduled_at: null, schedule_status: "draft" } : r,
          )
        : prev,
    );
    if (selected?.id === row.id) {
      setSelected({ ...row, scheduled_at: null, schedule_status: "draft" });
    }
  }

  const filtered =
    rows?.filter((r) =>
      filter === "all" ? true : filter === "published" ? r.published : !r.published,
    ) ?? null;

  // Aggregate engagement across everything published via Syncd (this workspace's
  // list is already workspace-scoped; stats rows only exist for tracked posts).
  const aggregate = useMemo(() => {
    const publishedRows = (rows ?? []).filter((r) => r.published);
    let reactions = 0;
    let comments = 0;
    let shares = 0;
    let tracked = 0;
    for (const r of publishedRows) {
      const s = statsById[r.id];
      if (s) {
        tracked++;
        reactions += s.reactions;
        comments += s.comments;
        shares += s.shares + s.reposts;
      }
    }
    return { total: publishedRows.length, tracked, reactions, comments, shares };
  }, [rows, statsById]);

  return (
    <SidebarShell mobileTitle="Posts / Drafts">
      <div className="h-full min-h-0 w-full overflow-y-auto">
        <main className="w-full max-w-4xl mx-auto px-3 sm:px-6 py-6 sm:py-10">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-6 sm:mb-8">
            <div>
              <p className="text-[10px] sm:text-[11px] font-mono text-muted-foreground uppercase tracking-[0.15em] mb-2">
                Library
              </p>
              <h1 className="text-xl sm:text-2xl md:text-3xl tracking-[-0.02em] font-semibold leading-tight">
                Saved posts
              </h1>
            </div>
            <div className="flex items-center gap-1.5 -mx-3 px-3 overflow-x-auto sm:mx-0 sm:px-0 sm:overflow-visible">
              {(["all", "drafts", "published"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={`h-7 px-2.5 rounded text-[12px] font-medium border transition-colors capitalize shrink-0 ${
                    filter === f
                      ? "bg-ink text-surface border-ink"
                      : "bg-card text-ink border-border hover:bg-subtle"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="mb-4 px-3 py-2.5 rounded-md bg-destructive/5 border border-destructive/20 text-[13px] text-destructive">
              {error}
            </div>
          )}

          {aggregate.total > 0 && (
            <div className="mb-5 px-3 py-2.5 rounded-lg border border-border bg-card flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] font-mono text-muted-foreground">
              <span className="text-ink font-medium uppercase tracking-[0.1em] text-[10px]">
                Via Syncd
              </span>
              <span className="tabular-nums">{aggregate.total} published</span>
              {aggregate.tracked > 0 && (
                <>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <ThumbsUp className="size-3" />
                    {aggregate.reactions}
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <MessageCircle className="size-3" />
                    {aggregate.comments}
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Repeat2 className="size-3" />
                    {aggregate.shares}
                  </span>
                </>
              )}
              <Link
                to="/analytics"
                className="ml-auto inline-flex items-center gap-1 text-[11px] text-accent-cyan hover:underline font-sans font-medium"
              >
                View Analytics
                <ArrowRight className="size-3" />
              </Link>
            </div>
          )}

          {filtered === null ? (
            <ul className="space-y-3">
              <DraftItemSkeleton />
              <DraftItemSkeleton />
              <DraftItemSkeleton />
            </ul>
          ) : filtered.length === 0 ? (
            <div className="border border-dashed border-border rounded-xl p-10 text-center">
              <p className="text-[14px] text-muted-foreground mb-4">
                No posts yet. Generate your first draft in the workspace.
              </p>
              <Link
                to="/app"
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-ink text-surface text-[13px] font-medium hover:bg-ink/90"
              >
                Open workspace →
              </Link>
            </div>
          ) : (
            <ul className="space-y-3">
              {filtered.map((r) => {
                const draftVideo = videosByDraft[r.id];
                const draftLegacy = legacyByDraft[r.id] ?? [];
                return (
                  <li
                    key={r.id}
                    className="border border-border rounded-xl bg-card p-4 sm:p-5 hover:border-ink/30 transition-colors cursor-pointer"
                    onClick={() => openDraft(r)}
                  >
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <div className="min-w-0 flex-1">
                        <h2 className="font-medium text-ink text-[15px] truncate">
                          {r.title || "Untitled draft"}
                        </h2>
                        <div className="flex items-center gap-2 mt-1 text-[11px] font-mono text-muted-foreground flex-wrap">
                          {r.scheduled_at &&
                          (r.schedule_status === "scheduled" || r.schedule_status === "pending") ? (
                            <span className="px-1.5 py-0.5 rounded border bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400 inline-flex items-center gap-1">
                              <Clock className="size-3" />
                              Scheduled
                            </span>
                          ) : (
                            <span
                              className={`px-1.5 py-0.5 rounded border ${
                                r.published
                                  ? "bg-ink text-surface border-ink"
                                  : "bg-subtle border-border"
                              }`}
                            >
                              {r.published ? "Published" : "Draft"}
                            </span>
                          )}
                          {r.published && (
                            <Link
                              to="/analytics"
                              search={{ postId: r.id }}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded border border-accent-cyan/30 bg-accent-cyan/10 text-accent-cyan hover:bg-accent-cyan/20 transition-colors"
                              title="View analytics for this post"
                            >
                              <BarChart2 className="size-3" />
                              {statsById[r.id] ? (
                                <EngagementBadges stats={statsById[r.id]} />
                              ) : (
                                <span>Analytics</span>
                              )}
                            </Link>
                          )}
                          <span>{r.tone.split(" ")[0]}</span>
                          <span>·</span>
                          <span>{r.char_count} ch</span>
                          <span>·</span>
                          <span>
                            {r.scheduled_at && r.schedule_status === "pending"
                              ? new Date(r.scheduled_at).toLocaleString(undefined, {
                                  month: "short",
                                  day: "numeric",
                                  hour: "numeric",
                                  minute: "2-digit",
                                })
                              : new Date(r.updated_at).toLocaleDateString()}
                          </span>
                          {r.scheduled_at && r.schedule_status === "pending" && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void cancelSchedule(r);
                              }}
                              className="underline hover:text-ink"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {r.published && (
                          <Link
                            to="/analytics"
                            search={{ postId: r.id }}
                            onClick={(e) => e.stopPropagation()}
                            className="p-1.5 text-muted-foreground hover:text-accent-cyan transition-colors"
                            title="View post analytics"
                            aria-label="View post analytics"
                          >
                            <BarChart2 className="size-4" />
                          </Link>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              remove(r.id);
                            }}
                            className="p-1.5 text-muted-foreground hover:text-destructive transition-colors"
                            aria-label="Delete"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        )}
                      </div>
                    </div>
                    {draftVideo && (
                      <div
                        className="mb-3 rounded-lg border border-border bg-ink/5 overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {draftVideo.previewUrl ? (
                          <video
                            src={draftVideo.previewUrl}
                            controls
                            playsInline
                            preload="metadata"
                            className="w-full max-h-[240px] bg-black object-contain"
                          />
                        ) : (
                          <div className="h-24 flex items-center justify-center text-[11px] text-muted-foreground">
                            Video preview unavailable
                          </div>
                        )}
                        <div className="flex items-center gap-2 px-2.5 py-1.5 border-t border-border bg-card">
                          <Video className="size-3.5 text-muted-foreground shrink-0" />
                          <span className="text-[11px] text-ink truncate flex-1 min-w-0">
                            {draftVideo.name}
                          </span>
                          <span className="text-[10px] font-mono text-muted-foreground tabular-nums shrink-0">
                            {formatVideoBytes(draftVideo.size)}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-subtle border border-border text-[9px] font-mono uppercase tracking-[0.1em] text-muted-foreground shrink-0">
                            Private R2
                          </span>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => void removeDraftVideo(r.id, draftVideo.id)}
                              className="p-1 text-muted-foreground hover:text-destructive transition-colors shrink-0"
                              title="Remove video"
                              aria-label="Remove video"
                            >
                              <X className="size-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                    {draftLegacy.map((v, i) => (
                      <div
                        key={`${v.url.slice(0, 64)}-${i}`}
                        className="mb-3 rounded-lg border border-border bg-ink/5 overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <video
                          src={v.url}
                          controls
                          playsInline
                          preload="metadata"
                          className="w-full max-h-[240px] bg-black object-contain"
                        />
                        <div className="flex items-center gap-2 px-2.5 py-1.5 border-t border-border bg-card">
                          <Video className="size-3.5 text-muted-foreground shrink-0" />
                          <span className="text-[11px] text-ink truncate flex-1 min-w-0">
                            {v.name}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-subtle border border-border text-[9px] font-mono uppercase tracking-[0.1em] text-muted-foreground shrink-0">
                            Legacy · Supabase
                          </span>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => void removeDraftLegacyVideo(r.id, v.url)}
                              className="p-1 text-muted-foreground hover:text-destructive transition-colors shrink-0"
                              title="Remove legacy video"
                              aria-label="Remove legacy video"
                            >
                              <X className="size-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                    {r.images.length > 0 && (
                      <div
                        className={`mb-3 ${r.images.length === 1 ? "" : "flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1"}`}
                      >
                        {r.images.map((src, i) => (
                          <img
                            key={i}
                            src={src}
                            alt={`Thumb ${i + 1}`}
                            className={`rounded-lg border border-border object-cover shrink-0 ${
                              r.images.length === 1
                                ? "w-full aspect-video max-h-[240px]"
                                : "h-24 w-auto aspect-square sm:h-32"
                            }`}
                          />
                        ))}
                      </div>
                    )}
                    {r.attachments.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-1.5">
                        {r.attachments.map((a, i) => {
                          const Icon = attachmentIcon(a.name, a.type);
                          return (
                            <div
                              key={i}
                              className="inline-flex items-center gap-1.5 px-2 py-1 rounded border border-border bg-subtle text-[11px] font-mono text-ink max-w-[200px]"
                              title={a.name}
                            >
                              <Icon className="size-3 text-muted-foreground shrink-0" />
                              <span className="truncate">{a.name}</span>
                              <span className="text-muted-foreground tabular-nums shrink-0">
                                {formatBytes(a.size)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <p className="text-[14px] text-ink/80 leading-relaxed line-clamp-3 whitespace-pre-wrap">
                      {r.content}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </main>

        <ConfirmDialog
          open={deleteId !== null}
          onOpenChange={(o) => !o && setDeleteId(null)}
          title="Delete post?"
          description="This will permanently remove this draft from your library. This action cannot be undone."
          onConfirm={handleConfirmDelete}
          confirmText="Delete post"
          variant="destructive"
        />
      </div>
    </SidebarShell>
  );
}
