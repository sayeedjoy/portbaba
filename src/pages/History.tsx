import { Empty, PageHeader, Panel } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { cn, formatClock, formatDate, pluralise } from "@/lib/utils";
import * as api from "@/services/tauri";
import { useData } from "@/stores/dataStore";
import { useUi } from "@/stores/uiStore";

/** §37 / FR-022 — the local activity log. Nothing leaves the machine. */
export function History() {
  const history = useData((s) => s.history);
  const reloadHistory = useData((s) => s.reloadHistory);
  const toast = useUi((s) => s.toast);

  async function clear() {
    try {
      await api.clearHistory();
      await reloadHistory();
    } catch (error) {
      toast("danger", error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-6">
      <PageHeader
        title="History"
        description={
          history.length
            ? `${pluralise(history.length, "action")}, stored on this machine only`
            : "Every termination is recorded here, on this machine only"
        }
      >
        {history.length > 0 && (
          <Button size="sm" onClick={() => void clear()}>
            Clear history
          </Button>
        )}
      </PageHeader>

      {history.length === 0 ? (
        <Panel className="px-4 py-14 text-center">
          <Empty title="Nothing has been terminated yet." />
        </Panel>
      ) : (
        <Panel>
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-hairline text-[12px] font-medium text-ink-muted">
                <th scope="col" className="h-9 w-32 pl-4 font-medium">
                  Time
                </th>
                <th scope="col" className="h-9 w-20 pr-4 font-medium">
                  Port
                </th>
                <th scope="col" className="h-9 pr-4 font-medium">
                  Process
                </th>
                <th scope="col" className="h-9 w-28 pr-4 font-medium">
                  Action
                </th>
                <th scope="col" className="h-9 w-40 pr-4 font-medium">
                  Result
                </th>
              </tr>
            </thead>
            <tbody>
              {history.map((entry) => {
                const failed =
                  entry.result === "Failed" ||
                  entry.result === "Permission denied" ||
                  entry.result === "Blocked";
                return (
                  <tr
                    key={entry.id}
                    className="border-b border-hairline last:border-b-0"
                    title={entry.message}
                  >
                    <td className="py-2.5 pl-4 text-[12.5px] text-ink-soft">
                      <span className="font-mono text-ink">{formatClock(entry.timestamp)}</span>
                      <span className="ml-2 text-[12px] text-ink-muted">
                        {formatDate(entry.timestamp)}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 font-mono font-medium">
                      {entry.port ?? <span className="text-ink-muted">—</span>}
                    </td>
                    <td className="max-w-0 truncate py-2.5 pr-4">
                      {entry.processName}
                      <span className="ml-2 text-[12px] text-ink-muted">
                        PID <span className="font-mono">{entry.pid}</span>
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 text-ink-soft">{entry.action}</td>
                    <td className="py-2.5 pr-4">
                      <span className="inline-flex items-center gap-1.5 text-ink-soft">
                        <span
                          aria-hidden
                          className={cn(
                            "size-1.5 shrink-0 rounded-full",
                            failed ? "bg-[var(--danger)]" : "bg-[var(--free)]",
                          )}
                        />
                        {entry.result}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      )}
    </div>
  );
}
