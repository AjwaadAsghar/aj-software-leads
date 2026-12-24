"use client";

import { useState } from "react";
import { CalendarCheck, MessageSquareReply, ThumbsDown } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/overlays";
import { Checkbox, Label, Textarea } from "@/components/ui/primitives";
import { api } from "@/lib/client-api";
import { STATUS_LABEL, type LeadStatus } from "@/lib/constants";
import type { Lead } from "@/lib/lead-types";
import { cn } from "@/lib/utils";

/** Reasons a lead said no. Saved on the lead's timeline so patterns show up later. */
export const LOST_REASONS = ["Price", "Bad timing", "Already has an LMS", "Too small for it", "Wants monthly pricing", "No reason given", "Other"] as const;

type Outcome = "replied" | "demo_booked" | "lost";

const OUTCOME: Record<Outcome, { label: string; done: string; placeholder: string }> = {
  replied: { label: "They replied", done: "Marked as replied. Follow ups stopped.", placeholder: "What did they say? (optional)" },
  demo_booked: { label: "Demo booked", done: "Demo booked. Follow ups stopped.", placeholder: "When is the demo? (optional)" },
  lost: { label: "Not interested", done: "Marked as not interested. Follow ups stopped.", placeholder: "Anything else they said? (optional)" },
};

/** Statuses that come before a reply, where the reply buttons make sense. */
export const AWAITING_REPLY: LeadStatus[] = ["new", "contacted"];

/**
 * Log a lead's answer in one or two clicks: sets the status, which stops every
 * scheduled follow up (database trigger), and saves what they said to the timeline.
 */
export function ReplyActions({
  leadId,
  leadName,
  status,
  onDone,
  compact,
  className,
}: {
  leadId: string;
  leadName: string;
  status: LeadStatus;
  onDone?: (lead: Lead | null) => void;
  compact?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState<Outcome | null>(null);
  const [text, setText] = useState("");
  const [reason, setReason] = useState<string>("");
  const [dnc, setDnc] = useState(false);
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setOpen(null);
    setText("");
    setReason("");
    setDnc(false);
  };

  const save = async (outcome: Outcome) => {
    if (outcome === "lost" && !reason) {
      toast.error("Pick a reason first");
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ lead: Lead }>(`/api/leads/${leadId}`, {
        method: "PATCH",
        body: { status: outcome, ...(outcome === "lost" && dnc ? { do_not_contact: true, dnc_reason: `Not interested: ${reason}` } : {}) },
      });
      const note =
        outcome === "lost"
          ? `Not interested: ${reason}${text.trim() ? `. ${text.trim()}` : ""}`
          : text.trim()
            ? `${OUTCOME[outcome].label}: ${text.trim()}`
            : "";
      if (note) await api(`/api/leads/${leadId}/activities`, { body: { kind: "note", text: note } });
      toast.success(`${leadName}: ${OUTCOME[outcome].done}`);
      reset();
      onDone?.(r.lead);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!AWAITING_REPLY.includes(status)) {
    return compact ? null : <span className={cn("text-[11px] text-muted-foreground", className)}>{STATUS_LABEL[status]}</span>;
  }

  const trigger = (outcome: Outcome, icon: React.ReactNode, tone: string) => (
    <Popover open={open === outcome} onOpenChange={(o) => (o ? setOpen(outcome) : reset())}>
      <PopoverTrigger asChild>
        <Button
          size="xs"
          variant="outline"
          className={cn(tone, compact && "h-6 px-1.5 text-[11px]")}
          title={OUTCOME[outcome].label}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {icon}
          {OUTCOME[outcome].label}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-3" align="end" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
        <div className="grid gap-2.5">
          <div className="text-[13px] font-medium">
            {OUTCOME[outcome].label}: {leadName}
          </div>
          {outcome === "lost" && (
            <div className="grid gap-1.5">
              <Label>Why?</Label>
              <div className="flex flex-wrap gap-1.5">
                {LOST_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setReason(r)}
                    className={cn(
                      "cursor-pointer rounded-full border px-2.5 py-1 text-[11px] transition-colors",
                      reason === r ? "border-primary bg-primary/15 text-foreground" : "text-muted-foreground hover:bg-accent",
                    )}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
          )}
          <Textarea
            autoFocus={outcome !== "lost"}
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={OUTCOME[outcome].placeholder}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save(outcome);
            }}
          />
          {outcome === "lost" && (
            <label className="flex cursor-pointer items-center gap-2 text-[12px] text-muted-foreground">
              <Checkbox checked={dnc} onCheckedChange={(v) => setDnc(v === true)} />
              Never contact them again
            </label>
          )}
          <div className="flex justify-end gap-2">
            <Button size="xs" variant="ghost" onClick={reset} disabled={busy}>
              Cancel
            </Button>
            <Button size="xs" onClick={() => save(outcome)} disabled={busy}>
              Save
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );

  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {trigger("replied", <MessageSquareReply className="size-3.5" />, "text-amber-400")}
      {trigger("demo_booked", <CalendarCheck className="size-3.5" />, "text-fuchsia-400")}
      {trigger("lost", <ThumbsDown className="size-3.5" />, "text-muted-foreground")}
    </div>
  );
}
