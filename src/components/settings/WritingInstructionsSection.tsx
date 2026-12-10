import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Skeleton } from "@/components/ui/skeleton";
import { Section } from "./ui-primitives";

const MAX_LENGTH = 1500;

const textareaCls =
  "w-full px-3 py-2.5 rounded-md border border-border bg-card text-[14px] leading-relaxed focus:outline-none focus:ring-2 focus:ring-ink/20 focus:border-ink resize-none";

const PLACEHOLDER = `e.g. Write in first person. Short paragraphs, one idea per line.
Warm but direct, no corporate buzzwords. No emojis or hashtags.
I'm a product manager writing for other PMs. End with a question.`;

/**
 * One free-text box of standing rules, applied to every draft Syncd writes for
 * this user. Stored on the user's own profile row (`profiles.writing_instructions`)
 * so it works on every plan and follows the person, not the workspace.
 */
export function WritingInstructionsSection({ user }: { user: User }) {
  const [value, setValue] = useState("");
  const [baseline, setBaseline] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("writing_instructions")
        .eq("user_id", user.id)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        console.error("[settings] could not load writing instructions", error);
      }
      const stored = data?.writing_instructions ?? "";
      setValue(stored);
      setBaseline(stored);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const trimmed = value.trim();
  const tooLong = value.length > MAX_LENGTH;
  const unchanged = trimmed === baseline;
  const canSave = !loading && !saving && !tooLong && !unchanged;

  async function save() {
    if (!canSave) return;
    setSaving(true);
    const { error } = await supabase
      .from("profiles")
      .upsert({ user_id: user.id, writing_instructions: trimmed }, { onConflict: "user_id" });
    setSaving(false);
    if (error) {
      console.error("[settings] could not save writing instructions", error);
      toast.error("Couldn't save your writing instructions. Your text is still here.");
      return;
    }
    setValue(trimmed);
    setBaseline(trimmed);
    toast.success("Writing instructions saved.");
  }

  return (
    <Section
      id="writing-instructions"
      title="How should Syncd write your posts?"
      subtitle="These instructions are applied to every draft. Think of it as memory for your writing style."
    >
      {loading ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-44 w-full rounded-md" />
          <div className="flex items-center justify-between">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-9 w-20 rounded-md" />
          </div>
        </div>
      ) : (
        <>
          <textarea
            id="writing-instructions-input"
            aria-label="Writing instructions"
            aria-describedby="writing-instructions-count"
            aria-invalid={tooLong}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={PLACEHOLDER}
            rows={8}
            className={textareaCls}
          />
          <div className="flex items-center justify-between gap-3">
            <span
              id="writing-instructions-count"
              className={`text-[12px] tabular-nums ${
                tooLong ? "text-destructive" : "text-muted-foreground"
              }`}
              role="status"
            >
              {value.length} / {MAX_LENGTH}
              {tooLong && " — shorten to save"}
            </span>
            <button
              type="button"
              onClick={() => void save()}
              disabled={!canSave}
              className="h-9 px-4 rounded-md bg-ink text-surface text-[13px] font-medium hover:bg-ink/90 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </>
      )}
    </Section>
  );
}
