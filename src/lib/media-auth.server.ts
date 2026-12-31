import { supabaseAdmin } from "@/integrations/supabase/client.server";

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export async function requireUser(
  request: Request,
): Promise<{ userId: string } | { response: Response }> {
  const header = request.headers.get("authorization") ?? request.headers.get("Authorization");
  if (!header?.startsWith("Bearer ")) {
    return { response: json({ error: "Not authenticated." }, 401) };
  }
  const token = header.slice(7).trim();
  if (!token) return { response: json({ error: "Not authenticated." }, 401) };
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user) return { response: json({ error: "Not authenticated." }, 401) };
  return { userId: data.user.id };
}

export async function hasWorkspaceAccess(userId: string, workspaceId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin.rpc("has_workspace_access", {
    _user_id: userId,
    _workspace_id: workspaceId,
  });
  return !error && Boolean(data);
}

export async function hasWorkspaceEditAccess(
  userId: string,
  workspaceId: string,
): Promise<boolean> {
  const { data, error } = await supabaseAdmin.rpc("has_workspace_edit_access", {
    _user_id: userId,
    _workspace_id: workspaceId,
  });
  return !error && Boolean(data);
}

export async function getWorkspacePlan(workspaceId: string): Promise<"trial" | "studio" | "teams"> {
  const { data, error } = await supabaseAdmin.rpc("get_workspace_plan", {
    p_workspace_id: workspaceId,
  });
  if (error) throw error;
  if (data === "studio" || data === "teams" || data === "trial") return data;
  return "trial";
}
