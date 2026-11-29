import { Star } from "lucide-react";

import { ProcessIcon } from "@/components/app/ProcessIcon";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { FavoritePort, PortInfo } from "@/types/system";

interface PortBerthProps {
  favorite: FavoritePort;
  holder?: PortInfo;
  onFree: (port: number) => void;
  onInspect: (pid: number) => void;
  onRemove?: (id: string) => void;
  justFreed: boolean;
}

/**
 * FR-012 + FR-013 — a favourite port as an occupancy berth: the number, and
 * whether anything is sitting in it. Every berth is the same quiet card; the
 * status dot and the Kill button are what change when something moves in.
 */
export function PortBerth({
  favorite,
  holder,
  onFree,
  onInspect,
  onRemove,
  justFreed,
}: PortBerthProps) {
  const occupied = Boolean(holder);

  return (
    <div
      className={cn(
        "group relative flex flex-col justify-between rounded-lg border border-hairline bg-panel p-3.5",
        justFreed && "animate-freed",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p
            className={cn(
              "font-mono text-[20px] leading-none font-semibold tracking-[-0.02em]",
              !occupied && "text-ink-muted",
            )}
          >
            {favorite.port}
          </p>
          <p className="mt-1.5 truncate text-[12.5px] text-ink-muted">{favorite.label}</p>
        </div>

        {onRemove && (
          <button
            type="button"
            onClick={() => onRemove(favorite.id)}
            aria-label={`Remove port ${favorite.port} from favourites`}
            className="rounded p-1 text-ink-muted opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-ink"
          >
            <Star aria-hidden className="h-3.5 w-3.5 fill-current" />
          </button>
        )}
      </div>

      <div className="mt-3 min-h-[28px]">
        {holder ? (
          <div className="flex items-center gap-1.5">
            <ProcessIcon entry={holder} className="ml-1" />
            <button
              type="button"
              onClick={() => onInspect(holder.pid)}
              className="min-w-0 flex-1 truncate rounded-sm px-1 py-0.5 text-left text-[12.5px] text-ink-soft hover:text-ink"
              title={`${holder.processName} — PID ${holder.pid}`}
            >
              {holder.processName}
            </button>
            <Button
              size="xs"
              variant="destructive-outline"
              onClick={() => onFree(favorite.port)}
              aria-label={`Kill ${holder.processName} on port ${favorite.port}`}
              className="h-6 shrink-0 px-2 text-[12px]"
            >
              Kill
            </Button>
          </div>
        ) : (
          <p className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
            <span aria-hidden className="size-1.5 rounded-full bg-[var(--free)]" />
            Free
          </p>
        )}
      </div>
    </div>
  );
}
