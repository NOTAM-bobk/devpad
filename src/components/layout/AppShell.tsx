import { FolderKanban, Inbox, Keyboard, Monitor, Moon, PenLine, Search, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, matchPath, NavLink, Outlet, useLocation } from "react-router-dom";
import { useTheme, type ThemePreference } from "../../hooks/use-theme";
import { useGlobalInbox } from "../../lib/queries";
import { rememberProject } from "../../lib/recent";
import { cn, MOD_KEY } from "../../lib/utils";
import { Wordmark } from "../Logo";
import { InstallAppButton, OfflineBanner, OfflineStatusControl } from "../OfflineCenter";
import { useQuickCapture } from "../QuickCapture";
import { ShortcutsDialog } from "../ShortcutsDialog";
import { Kbd } from "../ui/badge";
import { SimpleTooltip } from "../ui/tooltip";

const NAV_ITEMS = [
  { to: "/", label: "Projects", icon: FolderKanban, end: true },
  { to: "/inbox", label: "Inbox", icon: Inbox, end: false },
  { to: "/search", label: "Search", icon: Search, end: false },
] as const;

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string; icon: typeof Sun }> = [
  { value: "light", label: "Light theme", icon: Sun },
  { value: "dark", label: "Dark theme", icon: Moon },
  { value: "system", label: "Match system", icon: Monitor },
];

export function AppShell() {
  const { openQuickCapture } = useQuickCapture();
  const { preference, resolved, setPreference } = useTheme();
  const { data: globalInbox } = useGlobalInbox();
  const location = useLocation();
  const inboxCount = globalInbox?.length ?? 0;
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [location.pathname]);

  useEffect(() => {
    const match = matchPath("/projects/:projectId/*", location.pathname);
    if (match?.params.projectId) rememberProject(match.params.projectId);
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "?" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) {
        return;
      }
      event.preventDefault();
      setShortcutsOpen(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="min-h-dvh">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[236px] flex-col border-r border-border bg-surface lg:flex">
        <div className="px-5 pb-1 pt-5">
          <Link
            to="/"
            aria-label="DevPad home"
            className="inline-flex rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Wordmark />
          </Link>
        </div>

        <div className="px-4 pt-4">
          <button
            type="button"
            onClick={() => openQuickCapture()}
            className="group flex h-10 w-full items-center gap-2 rounded-xl border border-border bg-surface-2 px-2.5 text-left text-[13px] font-medium text-text-2 transition-colors hover:border-border-strong hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <PenLine className="size-4 shrink-0 text-accent-strong" aria-hidden="true" />
            <span className="flex-1 whitespace-nowrap">Quick capture</span>
            <span className="flex shrink-0 items-center gap-0.5">
              <Kbd className="h-[18px] min-w-[18px] px-1 text-[9.5px]">{MOD_KEY}</Kbd>
              <Kbd className="h-[18px] min-w-[18px] px-1 text-[9.5px]">K</Kbd>
            </span>
          </button>
        </div>

        <nav aria-label="Main" className="mt-6 flex flex-1 flex-col gap-0.5 px-3">
          <p className="px-3 pb-1.5 text-[11px] font-medium text-text-3">Workspace</p>
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  "group flex h-9 items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  isActive ? "bg-surface-2 text-text" : "text-text-2 hover:bg-surface-2/60 hover:text-text",
                )
              }
            >
              {({ isActive }) => (
                <>
                  <item.icon
                    className={cn(
                      "size-4 shrink-0 transition-colors",
                      isActive ? "text-accent-strong" : "text-text-3 group-hover:text-text-2",
                    )}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                  {item.to === "/inbox" && inboxCount > 0 ? (
                    <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent-soft px-1.5 font-mono text-[10px] font-medium text-accent-strong">
                      {inboxCount}
                    </span>
                  ) : null}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="space-y-2.5 border-t border-border px-4 py-4">
          <OfflineStatusControl variant="sidebar" />
          <InstallAppButton />
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-xs text-text-3">Theme</span>
            <div
              role="group"
              aria-label="Theme"
              className="inline-flex items-center rounded-lg border border-border bg-surface-2 p-0.5"
            >
              {THEME_OPTIONS.map((option) => {
                const active = preference === option.value;
                return (
                  <SimpleTooltip key={option.value} label={option.label} side="top">
                    <button
                      type="button"
                      aria-label={option.label}
                      aria-pressed={active}
                      onClick={() => setPreference(option.value)}
                      className={cn(
                        "inline-flex size-7 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                        active ? "bg-surface text-text shadow-sm" : "text-text-3 hover:text-text",
                      )}
                    >
                      <option.icon className="size-3.5" aria-hidden="true" />
                    </button>
                  </SimpleTooltip>
                );
              })}
            </div>
          </div>
          <div className="flex items-center justify-between text-[11px] text-text-3">
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Keyboard className="size-3.5" aria-hidden="true" />
              Shortcuts
            </button>
            <a
              href="https://github.com/NOTAM-bobk/devpad"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <GitHubMark className="size-3.5" aria-hidden="true" />
              GitHub
            </a>
          </div>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-bg/85 px-4 backdrop-blur lg:hidden">
        <Link
          to="/"
          aria-label="DevPad home"
          className="inline-flex rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Wordmark markClassName="size-7" />
        </Link>
        <div className="flex items-center gap-1">
          <OfflineStatusControl variant="mobile" />
          <Link
            to="/search"
            aria-label="Search"
            className="inline-flex size-9 items-center justify-center rounded-lg text-text-2 transition-colors hover:bg-surface-2 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Search className="size-[18px]" aria-hidden="true" />
          </Link>
          <button
            type="button"
            aria-label={resolved === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            onClick={() => setPreference(resolved === "dark" ? "light" : "dark")}
            className="inline-flex size-9 items-center justify-center rounded-lg text-text-2 transition-colors hover:bg-surface-2 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {resolved === "dark" ? (
              <Sun className="size-[18px]" aria-hidden="true" />
            ) : (
              <Moon className="size-[18px]" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      <main className="min-h-dvh lg:pl-[236px]">
        <div className="mx-auto w-full max-w-[1320px] px-4 pb-28 pt-5 sm:px-6 sm:pt-7 lg:px-10 lg:pb-16 lg:pt-9">
          <OfflineBanner />
          <Outlet />
        </div>
      </main>

      {/* Mobile floating capture button */}
      <button
        type="button"
        onClick={() => openQuickCapture()}
        aria-label="Quick capture"
        className="fixed bottom-[88px] right-4 z-30 inline-flex size-12 items-center justify-center rounded-full bg-accent text-on-accent shadow-lg shadow-black/25 transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg lg:hidden"
      >
        <PenLine className="size-5" aria-hidden="true" />
      </button>

      {/* Mobile bottom nav */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 grid h-16 grid-cols-3 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn(
                "relative flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
                isActive ? "text-accent-strong" : "text-text-2",
              )
            }
          >
            {({ isActive }) => (
              <>
                <span className="relative">
                  <item.icon className="size-5" aria-hidden="true" />
                  {item.to === "/inbox" && inboxCount > 0 ? (
                    <span className="absolute -right-2.5 -top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 font-mono text-[9px] font-semibold text-on-accent">
                      {inboxCount}
                    </span>
                  ) : null}
                </span>
                <span>{item.label}</span>
                {isActive ? <span className="absolute top-0 h-0.5 w-8 rounded-full bg-accent" aria-hidden="true" /> : null}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </div>
  );
}

function GitHubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} focusable="false">
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}
