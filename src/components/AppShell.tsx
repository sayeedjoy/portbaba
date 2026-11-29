import { useEffect, useState, type ReactNode } from "react";
import {
  Clock,
  Gauge,
  Info,
  Moon,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  Star,
  Sun,
  Terminal,
} from "lucide-react";

import appIcon from "../../src-tauri/icons/128x128.png";
import { useResolvedTheme } from "@/hooks/useResolvedTheme";
import { cn, shortcutLabel } from "@/lib/utils";
import { useData } from "@/stores/dataStore";
import { useSettings } from "@/stores/settingsStore";
import { ROUTES, useUi, type Route } from "@/stores/uiStore";

const NAV: Record<Route, { label: string; icon: typeof Gauge }> = {
  dashboard: { label: "Dashboard", icon: Gauge },
  ports: { label: "Ports", icon: Network },
  processes: { label: "Processes", icon: Terminal },
  favorites: { label: "Favourites", icon: Star },
  history: { label: "History", icon: Clock },
  settings: { label: "Settings", icon: SettingsIcon },
};

const navButton =
  "flex h-8 w-full items-center gap-2.5 rounded-md text-left text-ink-soft transition-colors hover:bg-raised hover:text-ink";

const iconButton =
  "flex size-8 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-raised hover:text-ink";

/**
 * §32 — the app's frame: sections down the side, the page in the middle, and
 * a quiet status bar along the bottom that answers "is this current?" without
 * taking a line of the page for it.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const route = useUi((s) => s.route);
  const navigate = useUi((s) => s.navigate);
  const setPaletteOpen = useUi((s) => s.setPaletteOpen);
  const setAboutOpen = useUi((s) => s.setAboutOpen);
  const updateSettings = useSettings((s) => s.update);
  const resolvedTheme = useResolvedTheme();
  const collapsed = useUi((s) => s.sidebarCollapsed);
  const toggleSidebar = useUi((s) => s.toggleSidebar);
  const nextTheme = resolvedTheme === "dark" ? "light" : "dark";

  return (
    <div className="flex h-full flex-col">
      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="Sections"
          className={cn(
            "flex shrink-0 flex-col overflow-hidden border-r border-hairline bg-ground transition-[width] duration-200 ease-out",
            collapsed ? "w-[56px]" : "w-[212px]",
          )}
        >
          <div
            className={cn("flex h-14 items-center gap-2.5", collapsed ? "justify-center" : "px-4")}
          >
            <img src={appIcon} alt="" className="size-6 shrink-0" draggable={false} />
            {!collapsed && (
              <p className="truncate text-[14px] font-semibold tracking-[-0.01em]">Port Baba</p>
            )}
          </div>

          <div className="px-3 pb-3">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label={collapsed ? "Search and commands" : undefined}
              title={`Search and commands (${shortcutLabel("Mod+K")})`}
              className={cn(
                "flex h-8 w-full items-center gap-2 rounded-md text-ink-muted transition-colors hover:text-ink",
                collapsed
                  ? "justify-center hover:bg-raised"
                  : "border border-hairline bg-panel px-2.5 hover:border-hairline-strong",
              )}
            >
              <Search aria-hidden className="size-3.5 shrink-0" />
              {!collapsed && (
                <>
                  <span className="truncate">Search</span>
                  <kbd className="ml-auto font-sans text-[11px] text-ink-muted">
                    {shortcutLabel("Mod+K")}
                  </kbd>
                </>
              )}
            </button>
          </div>

          <ul className="flex flex-1 flex-col gap-px px-3">
            {ROUTES.map((target, index) => {
              const { label, icon: Icon } = NAV[target];
              const active = route === target;
              return (
                <li key={target}>
                  <button
                    type="button"
                    onClick={() => navigate(target)}
                    aria-current={active ? "page" : undefined}
                    aria-label={collapsed ? label : undefined}
                    title={`${label} (${shortcutLabel(`Mod+${index + 1}`)})`}
                    className={cn(
                      navButton,
                      collapsed ? "justify-center" : "px-2.5",
                      active && "bg-raised font-medium text-ink",
                    )}
                  >
                    <Icon
                      aria-hidden
                      className={cn("size-4 shrink-0", active ? "text-ink" : "text-ink-muted")}
                    />
                    {!collapsed && <span className="truncate">{label}</span>}
                  </button>
                </li>
              );
            })}
          </ul>

          <div
            className={cn(
              "flex gap-1 border-t border-hairline p-3",
              collapsed ? "flex-col items-center" : "items-center",
            )}
          >
            <button
              type="button"
              onClick={() => void updateSettings({ theme: nextTheme })}
              aria-label={`Switch to ${nextTheme} theme`}
              title={`Switch to ${nextTheme} theme`}
              className={iconButton}
            >
              {resolvedTheme === "dark" ? (
                <Sun aria-hidden className="size-4" />
              ) : (
                <Moon aria-hidden className="size-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setAboutOpen(true)}
              aria-label="About Port Baba"
              title="About Port Baba"
              className={iconButton}
            >
              <Info aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!collapsed}
              title={`${collapsed ? "Expand" : "Collapse"} sidebar (${shortcutLabel("Mod+B")})`}
              className={cn(iconButton, !collapsed && "ml-auto")}
            >
              {collapsed ? (
                <PanelLeftOpen aria-hidden className="size-4" />
              ) : (
                <PanelLeftClose aria-hidden className="size-4" />
              )}
            </button>
          </div>
        </nav>

        <main className="min-w-0 flex-1 overflow-y-auto bg-ground">{children}</main>
      </div>

      <StatusBar />
    </div>
  );
}

/**
 * The bottom strip. Every item is a live fact about the scan or a filter that
 * shapes it; the filters toggle in place so they can be flipped without
 * leaving the page.
 */
function StatusBar() {
  const refresh = useData((s) => s.refresh);
  const refreshing = useData((s) => s.refreshing);
  const lastScan = useData((s) => s.lastScan);
  const scanMs = useData((s) => s.scanMs);
  const error = useData((s) => s.error);
  const ports = useData((s) => s.ports);
  const settings = useSettings((s) => s.settings);
  const system = useSettings((s) => s.system);
  const update = useSettings((s) => s.update);

  const listening = new Set(
    ports.filter((p) => p.state === "LISTEN").map((p) => `${p.port}:${p.pid}`),
  ).size;

  const scan = error
    ? error
    : refreshing && !lastScan
      ? "Scanning…"
      : lastScan
        ? `Scanned ${new Date(lastScan).toLocaleTimeString(undefined, {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hour12: false,
          })}${scanMs !== null ? ` in ${scanMs}ms` : ""}`
        : "";

  return (
    <footer className="flex h-7 shrink-0 items-stretch border-t border-hairline bg-ground px-1.5 text-[12px] text-ink-muted">
      <StatusItem
        onClick={() => void refresh({ manual: true })}
        title={`Rescan (${shortcutLabel("Mod+R")})`}
        className={cn(error && "text-[var(--danger)]")}
      >
        <span
          aria-hidden
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            error ? "bg-[var(--danger)]" : "bg-[var(--free)]",
          )}
        />
        <RefreshSpinner refreshing={refreshing} />
        <span aria-live="polite" className="truncate">
          {scan}
        </span>
      </StatusItem>

      <StatusItem>
        <span className="text-ink-soft">{listening}</span> listening
      </StatusItem>
      <StatusItem>
        <span className="text-ink-soft">{ports.length}</span> sockets
      </StatusItem>

      <div className="ml-auto flex items-stretch">
        <StatusItem
          onClick={() => void update({ devOnly: !settings.devOnly })}
          title="Toggle Dev only"
          pressed={settings.devOnly}
        >
          {settings.devOnly ? "Dev only" : "All sockets"}
        </StatusItem>
        <StatusItem
          onClick={() => void update({ showUdp: !settings.showUdp })}
          title="Toggle UDP"
          pressed={settings.showUdp}
        >
          {settings.showUdp ? "TCP + UDP" : "TCP"}
        </StatusItem>
        <StatusItem title="Change in Settings → Port scanner">
          {settings.autoRefresh ? `Every ${settings.refreshInterval}s` : "Manual refresh"}
        </StatusItem>
        {system && (
          <StatusItem
            title={
              system.elevated
                ? "Running with elevated privileges"
                : "Running as a normal user; processes owned by others cannot be terminated"
            }
            className={cn(system.elevated && "text-[var(--occupied)]")}
          >
            {system.elevated ? "Administrator" : "Standard user"}
          </StatusItem>
        )}
      </div>
    </footer>
  );
}

function StatusItem({
  children,
  onClick,
  title,
  pressed,
  className,
}: {
  children: ReactNode;
  onClick?: () => void;
  title?: string;
  pressed?: boolean;
  className?: string;
}) {
  const base = cn("flex min-w-0 items-center gap-1.5 px-2 whitespace-nowrap", className);
  if (!onClick) {
    return (
      <span title={title} className={base}>
        {children}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={pressed}
      className={cn(base, "transition-colors hover:text-ink")}
    >
      {children}
    </button>
  );
}

/**
 * A scan usually finishes in milliseconds, far too fast for a spinner that
 * stops the moment it ends. So a scan turns the icon at least once, and it
 * only stops at the end of a full turn.
 *
 * With reduced motion on, the timer's background scans stay still, but a
 * scan the person asked for (click, Mod+R, the palette) still turns it once:
 * that motion is the answer to their action, not ambient movement. The class
 * `motion-feedback` exempts it from the global reduced-motion override.
 */
function RefreshSpinner({ refreshing }: { refreshing: boolean }) {
  const [spinning, setSpinning] = useState(false);
  const manualScans = useData((s) => s.manualScans);

  useEffect(() => {
    if (refreshing && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setSpinning(true);
    }
  }, [refreshing]);

  useEffect(() => {
    if (manualScans > 0) setSpinning(true);
  }, [manualScans]);

  return (
    <RefreshCw
      aria-hidden
      className={cn("motion-feedback h-3 w-3 shrink-0", spinning && "animate-spin")}
      onAnimationIteration={() => {
        if (!useData.getState().refreshing) setSpinning(false);
      }}
    />
  );
}

/**
 * A page heading plus its controls. Every page uses the same rhythm: the
 * section name, then a one-line summary of what is on it.
 */
export function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[20px] leading-tight font-semibold tracking-[-0.02em]">{title}</h1>
        {description && <p className="mt-1 text-[13px] text-ink-muted">{description}</p>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}

export function Panel({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn("overflow-hidden rounded-lg border border-hairline bg-panel", className)}
    >
      {children}
    </section>
  );
}

/** Empty states point at the next action rather than describing the void. */
export function Empty({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="mx-auto max-w-md">
      <p className="text-ink-soft">{title}</p>
      {action && <div className="mt-3 flex justify-center">{action}</div>}
    </div>
  );
}
