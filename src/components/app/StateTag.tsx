import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { PortState } from "@/types/system";

/**
 * FR-013 — the five states. The dot carries the colour and the word carries
 * the meaning, so a table of forty listening servers reads as calm rather than
 * forty orange labels, and nothing depends on colour alone.
 */
const STATES: Record<PortState, { label: string; tone: string; dot: string }> = {
  available: { label: "Free", tone: "text-[var(--free)]", dot: "bg-[var(--free)]" },
  listening: { label: "Listening", tone: "text-ink-soft", dot: "bg-[var(--occupied)]" },
  established: { label: "Established", tone: "text-ink-soft", dot: "bg-ink-muted" },
  occupied: { label: "In use", tone: "text-ink-soft", dot: "bg-[var(--occupied)]" },
  unknown: { label: "No owner", tone: "text-ink-muted", dot: "border border-ink-muted" },
};

export function StateTag({ state, className }: { state: PortState; className?: string }) {
  const { label, tone, dot } = STATES[state];
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 text-[12.5px] whitespace-nowrap", tone, className)}
    >
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", dot)} />
      {label}
    </span>
  );
}

/** FR-008 — a system process is flagged wherever it appears. */
export function ProtectedTag({ className }: { className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn(
            "inline-flex h-[18px] cursor-default items-center rounded-full bg-[var(--protected-wash)] px-2 text-[11px] font-medium text-[var(--protected)]",
            className,
          )}
        >
          System
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-64 text-[12.5px]">
        The operating system depends on this process. Port Baba will not
        terminate it unless you turn off protection in Settings → Safety.
      </TooltipContent>
    </Tooltip>
  );
}
