import { createFileRoute } from "@tanstack/react-router";
import { hasWorkspaceAccess, json, requireUser } from "@/lib/media-auth.server";
import { getMediaAsset, signedPreviewForAsset } from "@/lib/media.server";

export const Route = createFileRoute("/api/media/preview")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const auth = await requireUser(request);
        if ("response" in auth) return auth.response;

        const id = new URL(request.url).searchParams.get("id") ?? "";
        if (!id) return json({ error: "id is required." }, 400);
        const asset = await getMediaAsset(id);
        if (!asset || asset.status !== "ready") return json({ error: "Video not found." }, 404);
        if (!(await hasWorkspaceAccess(auth.userId, asset.workspace_id))) {
          return json({ error: "You do not have access to this video." }, 403);
        }
        const preview = await signedPreviewForAsset(asset);
        if (!preview) return json({ error: "Could not create a preview URL." }, 503);
        return json(preview);
      },
    },
  },
});
