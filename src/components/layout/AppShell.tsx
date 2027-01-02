import { FolderKanban, Inbox, Moon, Plus, Search, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, matchPath, NavLink, Outlet, useLocation } from "react-router-dom";
import { useTheme } from "../../hooks/use-theme";
import { useGlobalInbox } from "../../lib/queries";
import { rememberProject } from "../../lib/recent";
import { cn, MOD_KEY } from "../../lib/utils";
import { HeaderAccountMenu } from "../AccountControl";
import { Wordmark } from "../Logo";
import { InstallAppButton, OfflineBanner, OfflineStatusControl } from "../OfflineCenter";
import { useQuickCapture } from "../QuickCapture";
import { useSearchPalette } from "../SearchPalette";
import { ShortcutsDialog } from "../ShortcutsDialog";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { Separator } from "../ui/separator";
import { SimpleTooltip } from "../ui/tooltip";

const NAV_ITEMS = [
  { to: "/", label: "Projects", icon: FolderKanban, end: true },
  { to: "/inbox", label: "Inbox", icon: Inbox, end: false },
] as const;

const iconButtonClass =
  "inline-flex size-9 items-center justify-center rounded-full text-muted-foreground transition-[color,background-color,transform] duration-150 hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none active:scale-95";

export function AppShell() {
  const { openQuickCapture } = useQuickCapture();
  const { openSearch } = useSearchPalette();
  const { resolved, setPreference } = useTheme();
  const { data: globalInbox } = useGlobalInbox();
  const location = useLocation();
  const routeProjectId = matchPath("/projects/:projectId/*", location.pathname)?.params.projectId;
  const routeKey = routeProjectId ? `/projects/${routeProjectId}` : location.pathname;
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
      {/* Desktop header */}
      <header className="sticky top-0 z-30 hidden bg-background/80 backdrop-blur-xl lg:block">
        <div className="mx-auto flex h-16 w-full max-w-[1280px] items-center gap-8 px-8">
          <Link
            to="/"
            aria-label="DevPad home"
            className="inline-flex rounded-full focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <Wordmark markClassName="size-7" />
          </Link>

          <nav aria-label="Main" className="flex items-center gap-1">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    "inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-sm font-medium transition-[color,background-color,transform] duration-150 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none active:scale-95",
                    isActive ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground",
                  )
                }
              >
                {item.label}
                {item.to === "/inbox" && inboxCount > 0 ? (
                  <span className="rounded-full bg-foreground px-1.5 font-mono text-[10px] leading-4 font-medium tabular-nums text-background">
                    {inboxCount > 99 ? "99+" : inboxCount}
                  </span>
                ) : null}
              </NavLink>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => openSearch()}
              className="group flex h-9 w-60 items-center gap-2 rounded-full bg-muted px-3.5 text-sm text-muted-foreground transition-[color,background-color,transform] duration-150 hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none active:scale-[0.98]"
            >
              <Search
                className="size-4 transition-transform duration-200 group-hover:scale-110"
                aria-hidden="true"
              />
              <span className="flex-1 text-left">Search…</span>
              <Kbd className="h-[18px] min-w-[18px] px-1 text-[9.5px]">/</Kbd>
            </button>
            <Separator orientation="vertical" className="mx-1 !h-5" />
            <SimpleTooltip label="GitHub" side="bottom">
              <a
                href="https://github.com/NOTAM-bobk/devpad"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="DevPad on GitHub"
                className={iconButtonClass}
              >
                <GitHubMark className="size-[18px]" aria-hidden="true" />
              </a>
            </SimpleTooltip>
            <SimpleTooltip label={resolved === "dark" ? "Light theme" : "Dark theme"} side="bottom">
              <button
                type="button"
                aria-label={resolved === "dark" ? "Switch to light theme" : "Switch to dark theme"}
                onClick={() => setPreference(resolved === "dark" ? "light" : "dark")}
                className={iconButtonClass}
              >
                {resolved === "dark" ? (
                  <Sun key="sun" className="size-[18px] animate-[dp-pop-in_220ms_ease-out]" aria-hidden="true" />
                ) : (
                  <Moon key="moon" className="size-[18px] animate-[dp-pop-in_220ms_ease-out]" aria-hidden="true" />
                )}
              </button>
            </SimpleTooltip>
            <OfflineStatusControl variant="mobile" />
            <InstallAppButton compact />
            <Separator orientation="vertical" className="mx-1 !h-5" />
            <Button onClick={() => openQuickCapture()} className="gap-1.5">
              <Plus aria-hidden="true" />
              Capture
              <span className="ml-1 hidden items-center gap-1.5 opacity-65 xl:flex">
                <span className="font-mono text-[11px]">{MOD_KEY}</span>
                <span className="font-mono text-[11px]">K</span>
              </span>
            </Button>
            <HeaderAccountMenu onShowShortcuts={() => setShortcutsOpen(true)} />
          </div>
        </div>
      </header>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between bg-background/80 px-4 backdrop-blur-xl lg:hidden">
        <Link
          to="/"
          aria-label="DevPad home"
          className="inline-flex rounded-full focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <Wordmark markClassName="size-7" />
        </Link>
        <div className="flex items-center gap-0.5">
          <OfflineStatusControl variant="mobile" />
          <button type="button" onClick={() => openSearch()} aria-label="Search" className={iconButtonClass}>
            <Search className="size-[18px]" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={resolved === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            onClick={() => setPreference(resolved === "dark" ? "light" : "dark")}
            className={iconButtonClass}
          >
            {resolved === "dark" ? (
              <Sun key="sun" className="size-[18px] animate-[dp-pop-in_220ms_ease-out]" aria-hidden="true" />
            ) : (
              <Moon key="moon" className="size-[18px] animate-[dp-pop-in_220ms_ease-out]" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      <main className="min-h-dvh">
        <div className="mx-auto w-full max-w-[1280px] px-4 pt-6 pb-28 sm:px-6 lg:px-8 lg:pt-10 lg:pb-16">
          <OfflineBanner />
          <div key={routeKey} className="dp-page-enter">
            <Outlet />
          </div>
        </div>
      </main>

      {/* Mobile floating capture button */}
      <Button
        size="icon"
        onClick={() => openQuickCapture()}
        aria-label="Quick capture"
        className="fixed right-4 bottom-[96px] z-30 size-13 rounded-full shadow-xl shadow-black/25 lg:hidden"
      >
        <Plus className="size-5" aria-hidden="true" />
      </Button>

      {/* Mobile bottom nav */}
      <nav
        aria-label="Main"
        className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-30 grid h-16 grid-cols-3 gap-1 rounded-full border border-border bg-card/90 p-1.5 shadow-xl shadow-black/10 backdrop-blur-xl lg:hidden"
      >
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn(
                "relative flex flex-col items-center justify-center gap-0.5 rounded-full text-[11px] font-medium transition-[color,background-color,transform] duration-200 active:scale-95 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
                isActive ? "bg-secondary text-foreground" : "text-muted-foreground",
              )
            }
          >
            <span className="relative">
              <item.icon className="size-[18px]" aria-hidden="true" />
              {item.to === "/inbox" && inboxCount > 0 ? (
                <span className="absolute -top-1.5 -right-3.5 min-w-4 rounded-full bg-foreground px-1 text-center font-mono text-[9px] leading-4 font-medium tabular-nums text-background">
                  {inboxCount > 99 ? "99+" : inboxCount}
                </span>
              ) : null}
            </span>
            <span>{item.label}</span>
          </NavLink>
        ))}
        <button
          type="button"
          onClick={() => openSearch()}
          className="relative flex flex-col items-center justify-center gap-0.5 rounded-full text-[11px] font-medium text-muted-foreground transition-[color,background-color,transform] duration-200 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-95"
        >
          <Search className="size-[18px]" aria-hidden="true" />
          <span>Search</span>
        </button>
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
