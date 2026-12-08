import { createFileRoute } from "@tanstack/react-router";
import { GoogleGenAI } from "@google/genai";
import { getRequestHeader } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/lib/supabase-admin.server";
import {
  MAX_IMAGES,
  MAX_IMAGE_BYTES,
  MAX_TOTAL_BYTES,
  dataUrlByteSize,
} from "@/lib/image-validation";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function threadTitleFromMessage(text: string): string {
  const clean = text.trim().replace(/\s+/g, " ");
  const truncated = clean.slice(0, 80);
  return (clean.length > 80 ? `${truncated}…` : truncated) || "New chat";
}

function jsonResponse(body: Record<string, unknown>, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function refundCredit(
  userId: string,
  creditType: "subscription" | "topup" | "auto",
  workspaceId?: string,
) {
  const { error } = await supabaseAdmin.rpc("refund_credit", {
    _user_id: userId,
    _reason: "image_generation_failed",
    _credit_type: creditType,
    _workspace_id: workspaceId,
  });
  if (error) console.error("[generate-image] refund_credit failed", error);
}

export const Route = createFileRoute("/api/generate-image")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authHeader = getRequestHeader("authorization") ?? getRequestHeader("Authorization");
        if (!authHeader?.startsWith("Bearer ")) {
          return jsonResponse({ error: "Not authenticated." }, 401);
        }
        const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(
          authHeader.slice(7),
        );
        if (userErr || !userData.user) return jsonResponse({ error: "Not authenticated." }, 401);
        const userId = userData.user.id;

        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return jsonResponse({ error: "Invalid JSON body." }, 400);
        }
        const payload = (body ?? {}) as {
          input?: unknown;
          workspaceId?: unknown;
          draftId?: unknown;
          threadId?: unknown;
          userMessageId?: unknown;
          assistantMessageId?: unknown;
          regenerate?: unknown;
          existingImageCount?: unknown;
          existingImageBytes?: unknown;
        };
        const input = typeof payload.input === "string" ? payload.input.trim() : "";
        if (!input) return jsonResponse({ error: "Describe the image you want to generate." }, 400);
        if (input.length > 1500) {
          return jsonResponse({ error: "Image prompts must be 1,500 characters or fewer." }, 400);
        }
        if (
          !Number.isInteger(payload.existingImageCount) ||
          (payload.existingImageCount as number) < 0 ||
          (payload.existingImageCount as number) >= MAX_IMAGES ||
          !Number.isInteger(payload.existingImageBytes) ||
          (payload.existingImageBytes as number) < 0 ||
          (payload.existingImageBytes as number) > MAX_TOTAL_BYTES
        ) {
          return jsonResponse({ error: "The canvas image limit has been reached." }, 400);
        }
        if (
          typeof payload.threadId !== "string" ||
          !UUID_RE.test(payload.threadId) ||
          typeof payload.assistantMessageId !== "string" ||
          !UUID_RE.test(payload.assistantMessageId) ||
          (payload.userMessageId !== undefined &&
            (typeof payload.userMessageId !== "string" || !UUID_RE.test(payload.userMessageId)))
        ) {
          return jsonResponse({ error: "Invalid conversation identifiers." }, 400);
        }

        let workspaceId = typeof payload.workspaceId === "string" ? payload.workspaceId : undefined;
        if (!workspaceId) {
          const { data: ownedWorkspace } = await supabaseAdmin
            .from("workspaces")
            .select("id")
            .eq("owner_id", userId)
            .order("created_at", { ascending: true })
            .limit(1)
            .maybeSingle();
          workspaceId = ownedWorkspace?.id;
        }
        if (!workspaceId) {
          return jsonResponse(
            { error: "No workspace found for your account. Create one to start generating." },
            409,
          );
        }

        let draftId: string | null = null;
        if (typeof payload.draftId === "string" && UUID_RE.test(payload.draftId)) {
          const { data: draft } = await supabaseAdmin
            .from("drafts")
            .select("id")
            .eq("id", payload.draftId)
            .eq("user_id", userId)
            .maybeSingle();
          if (draft) draftId = draft.id;
        }

        const { data: creditData, error: creditError } = await supabaseAdmin.rpc("consume_credit", {
          _user_id: userId,
          _workspace_id: workspaceId,
        });
        if (creditError) {
          console.error("[generate-image] consume_credit failed", creditError);
          return jsonResponse({ error: "Could not verify your credit balance." }, 500);
        }
        const credit = creditData as { success?: boolean; reason?: string; source?: string } | null;
        if (!credit?.success) {
          const error =
            credit?.reason === "daily_limit_reached"
              ? "You've hit today's generation cap. Come back tomorrow or upgrade to Studio."
              : credit?.reason === "not_a_member"
                ? "You don't have access to this workspace anymore."
                : credit?.reason === "no_workspace"
                  ? "No workspace found for your account. Create one to start generating."
                  : "You're out of credits. Upgrade or buy a top-up pack to keep generating.";
          const status =
            credit?.reason === "not_a_member" ? 403 : credit?.reason === "no_workspace" ? 409 : 402;
          return jsonResponse({ error, code: "NO_CREDITS" }, status);
        }
        const creditSource =
          credit.source === "topup"
            ? "topup"
            : credit.source === "subscription"
              ? "subscription"
              : "auto";

        const apiKey = process.env.IMAGEN_API_KEY;
        if (!apiKey) {
          await refundCredit(userId, creditSource, workspaceId);
          return jsonResponse({ error: "Image generation is not configured on the server." }, 503);
        }

        try {
          const client = new GoogleGenAI({ apiKey });
          const response = await client.models.generateContent({
            model: process.env.IMAGEN_MODEL?.trim() || "gemini-nano-banana-2.1",
            contents: input,
            config: { responseModalities: ["TEXT", "IMAGE"] },
          });
          const imagePart = response.candidates
            ?.flatMap((candidate) => candidate.content?.parts ?? [])
            .find((part) => Boolean(part.inlineData?.data));
          const imageBytes = imagePart?.inlineData?.data;
          if (!imageBytes) {
            throw new Error("The image request was blocked or the provider returned no image.");
          }
          const mimeType = imagePart.inlineData?.mimeType || "image/png";
          if (!/^image\/(png|jpeg|webp)$/.test(mimeType)) {
            throw new Error("The provider returned an unsupported image format.");
          }
          const imageDataUrl = `data:${mimeType};base64,${imageBytes}`;
          const imageBytesCount = dataUrlByteSize(imageDataUrl);
          if (
            imageBytesCount <= 0 ||
            imageBytesCount > MAX_IMAGE_BYTES ||
            (payload.existingImageBytes as number) + imageBytesCount > MAX_TOTAL_BYTES
          ) {
            throw new Error("The generated image exceeds the canvas image size limit.");
          }

          const now = new Date().toISOString();
          const { data: existingThread } = await supabaseAdmin
            .from("chat_threads")
            .select("draft_id, title")
            .eq("thread_id", payload.threadId)
            .maybeSingle();
          const threadDraftId = existingThread?.draft_id ?? draftId;
          if (existingThread) {
            const patch: {
              last_message_preview: string;
              last_message_at: string;
              title?: string;
              draft_id?: string | null;
            } = {
              last_message_preview: input.slice(0, 120),
              last_message_at: now,
            };
            if (existingThread.title === "New chat") patch.title = threadTitleFromMessage(input);
            if (draftId && !existingThread.draft_id) patch.draft_id = draftId;
            await supabaseAdmin
              .from("chat_threads")
              .update(patch)
              .eq("thread_id", payload.threadId);
          } else {
            await supabaseAdmin.from("chat_threads").insert({
              thread_id: payload.threadId,
              user_id: userId,
              workspace_id: workspaceId,
              draft_id: draftId,
              title: threadTitleFromMessage(input),
              last_message_preview: input.slice(0, 120),
              last_message_at: now,
            });
          }
          if (payload.regenerate !== true && payload.userMessageId) {
            const { error: userMessageError } = await supabaseAdmin.from("chat_messages").insert({
              id: payload.userMessageId,
              user_id: userId,
              workspace_id: workspaceId,
              thread_id: payload.threadId,
              draft_id: threadDraftId,
              role: "user",
              content: input,
              is_canvas_update: false,
              canvas_edited: false,
            });
            if (userMessageError) {
              console.error("[generate-image] user message persist failed", userMessageError);
            }
          }
          const assistantContent = "Generated and added an image to your canvas.";
          const { error: assistantMessageError } = await supabaseAdmin
            .from("chat_messages")
            .insert({
              id: payload.assistantMessageId,
              user_id: userId,
              workspace_id: workspaceId,
              thread_id: payload.threadId,
              draft_id: threadDraftId,
              role: "assistant",
              content: assistantContent,
              is_canvas_update: false,
              canvas_edited: true,
            });
          if (assistantMessageError)
            console.error(
              "[generate-image] assistant message persist failed",
              assistantMessageError,
            );
          return jsonResponse({ imageDataUrl, assistantContent }, 200);
        } catch (error) {
          console.error("[generate-image] provider request failed", error);
          await refundCredit(userId, creditSource, workspaceId);
          const message =
            error instanceof Error && error.message.includes("safety filters")
              ? error.message
              : error instanceof Error && error.message.includes("size limit")
                ? error.message
                : "Image generation failed. Your credit has been refunded; please try again.";
          return jsonResponse({ error: message }, 502);
        }
      },
    },
  },
});
