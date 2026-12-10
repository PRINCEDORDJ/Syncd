import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";

/**
 * Quiet status pill for the composer: whether the user has standing writing
 * instructions, linking to the settings section that edits them. Renders
 * nothing until the profile is known so the label never flashes the wrong state.
 */
export function WritingRulesPill() {
  const { user } = useAuth();
  const userId = user?.id;
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    if (!userId) {
      setEnabled(null);
      return;
    }
    let cancelled = false;
    const load = async () => {
      const { data } = await supabase
        .from("profiles")
        .select("writing_instructions")
        .eq("user_id", userId)
        .maybeSingle();
      if (cancelled) return;
      setEnabled(!!(data?.writing_instructions ?? "").trim());
    };
    void load();
    // Pick up edits saved in another tab/page without a full reload.
    window.addEventListener("focus", load);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", load);
    };
  }, [userId]);

  if (enabled === null) return null;

  return (
    <div className="flex justify-end">
      <Link
        to="/settings"
        hash="writing-instructions"
        title={
          enabled
            ? "Your writing rules are applied to every draft"
            : "Tell Syncd how to write your posts"
        }
        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-subtle px-2 py-0.5 text-[10px] font-mono text-muted-foreground transition-colors hover:text-ink"
      >
        <span
          className={`size-1.5 rounded-full ${
            enabled ? "bg-accent-cyan" : "bg-muted-foreground/40"
          }`}
        />
        {enabled ? "Writing rules: On" : "Add writing rules"}
      </Link>
    </div>
  );
}
