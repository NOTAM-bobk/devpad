import {
  ArrowRight,
  Cloud,
  Eye,
  EyeOff,
  FolderOpen,
  ListChecks,
  MessageSquareCode,
  RefreshCw,
  SquareKanban,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";
import { normalizeUsername, validatePassword, validateUsername } from "../../shared/auth";
import { AuthRequestError, registerAccount, signInAccount } from "../lib/auth/session";
import { cn } from "../lib/utils";
import { Wordmark } from "./Logo";
import { Button } from "./ui/button";
import { Field, Input } from "./ui/input";

type AuthMode = "signin" | "signup";

export function BootSplash({ label = "Opening your workspace…" }: { label?: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <Wordmark />
      <p className="inline-flex items-center gap-2 text-[13px] text-text-2" role="status">
        <RefreshCw className="size-3.5 animate-spin text-text-3" aria-hidden="true" />
        {label}
      </p>
    </div>
  );
}

export function AuthPage() {
  const [mode, setMode] = useState<AuthMode>("signin");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const usernameId = useId();
  const passwordId = useId();
  const errorId = useId();

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  const switchMode = (next: AuthMode) => {
    if (next === mode || submitting) return;
    setMode(next);
    setError(null);
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const normalized = normalizeUsername(username);
    const problem = validateUsername(normalized) ?? validatePassword(password);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      if (mode === "signup") await registerAccount(normalized, password);
      else await signInAccount(normalized, password);
      // Reload so the app starts with a clean data cache for this account.
      window.location.reload();
    } catch (caught) {
      setError(caught instanceof AuthRequestError ? caught.message : "Something went wrong. Try again.");
      setSubmitting(false);
    }
  };

  const isSignup = mode === "signup";

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(420px,0.88fr)_minmax(0,1.12fr)]">
      <main className="flex min-h-dvh flex-col px-5 py-6 sm:px-10 lg:px-14 lg:py-8">
        <header className="flex items-center justify-between">
          <Wordmark />
        </header>

        <div className="flex flex-1 items-center py-10">
          <div className="w-full max-w-[392px]">
            <h1 className="font-display text-[32px] font-semibold leading-[1.08] tracking-[-0.03em] text-text sm:text-[38px]">
              {isSignup ? "Create your DevPad account" : "Sign in to DevPad"}
            </h1>
            <p className="mt-3 text-[15px] leading-relaxed text-text-2">
              Projects, prompts, roadmap, and files, saved to your account and kept on this device for offline work.
            </p>

            <div
              className="mt-7 inline-flex rounded-lg border border-border bg-surface p-0.5"
              role="tablist"
              aria-label="Account action"
            >
              {(
                [
                  { value: "signin", label: "Sign in" },
                  { value: "signup", label: "Create account" },
                ] as const
              ).map((tab) => {
                const active = mode === tab.value;
                return (
                  <button
                    key={tab.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => switchMode(tab.value)}
                    className={cn(
                      "h-8 rounded-md px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                      active ? "bg-text text-bg" : "text-text-2 hover:text-text",
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {!online ? (
              <p
                className="mt-5 flex items-start gap-2 rounded-lg border border-border bg-surface-2/70 px-3 py-2 text-[13px] leading-relaxed text-text-2"
                role="status"
              >
                <WifiOff className="mt-0.5 size-3.5 shrink-0 text-text-3" aria-hidden="true" />
                You are offline. Connect to sign in or create an account. Projects already on this device open as soon as you are signed in.
              </p>
            ) : null}

            <form className="mt-6 space-y-5" onSubmit={(event) => void onSubmit(event)} noValidate>
              <Field
                label="Username"
                htmlFor={usernameId}
                hint={isSignup ? "3–24 characters. Letters, numbers, or underscores." : undefined}
              >
                <div className="relative">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[15px] text-text-3"
                  >
                    @
                  </span>
                  <Input
                    id={usernameId}
                    name="username"
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    placeholder="your_username"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={24}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? errorId : undefined}
                    className="h-11 pl-8 text-[15px]"
                  />
                </div>
              </Field>

              <Field
                label="Password"
                htmlFor={passwordId}
                hint={isSignup ? "At least 8 characters." : undefined}
              >
                <div className="relative">
                  <Input
                    id={passwordId}
                    name="password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder={isSignup ? "Choose a password" : "Your password"}
                    autoComplete={isSignup ? "new-password" : "current-password"}
                    maxLength={72}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? errorId : undefined}
                    className="h-11 pr-11 text-[15px]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute right-1.5 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-text-3 transition-colors hover:bg-surface-2 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    {showPassword ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </Field>

              {error ? (
                <p
                  id={errorId}
                  role="alert"
                  className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-[13px] leading-relaxed text-danger"
                >
                  {error}
                </p>
              ) : null}

              <Button type="submit" variant="primary" size="lg" className="h-11 w-full text-[15px]" disabled={submitting}>
                {submitting ? (
                  <>
                    <RefreshCw className="animate-spin" aria-hidden="true" />
                    {isSignup ? "Creating account…" : "Signing in…"}
                  </>
                ) : (
                  <>
                    {isSignup ? "Create account" : "Sign in"}
                    <ArrowRight aria-hidden="true" />
                  </>
                )}
              </Button>
            </form>

            <p className="mt-5 text-[13px] leading-relaxed text-text-3">
              {isSignup
                ? "Projects already on this device move into the new account. You can install DevPad and keep working offline."
                : "New to DevPad? Create an account and your work syncs across browsers."}
            </p>
          </div>
        </div>

        <footer className="text-xs text-text-3">Free and open source. Your data stays in your account.</footer>
      </main>

      <aside className="relative hidden border-l border-border bg-surface/55 lg:flex lg:items-center lg:justify-center lg:px-12">
        <WorkbenchPreview />
      </aside>
    </div>
  );
}

function WorkbenchPreview() {
  const rows: Array<{ icon: LucideIcon; title: string; detail: string; meta: string; mono?: boolean }> = [
    {
      icon: MessageSquareCode,
      title: "Hydration dashboard UI",
      detail: "Prompt · v2 for Cursor",
      meta: "3 prompts",
    },
    {
      icon: SquareKanban,
      title: "Daily goal calculator",
      detail: "Card · In progress",
      meta: "2 of 8 done",
    },
    {
      icon: ListChecks,
      title: "Launch prep",
      detail: "Checklist · Nested tasks",
      meta: "2 of 9 checked",
    },
    {
      icon: FolderOpen,
      title: "hydration-copy-notes.md",
      detail: "Markdown · Copy notes",
      meta: "251 B",
      mono: true,
    },
  ];

  return (
    <div className="w-full max-w-[470px]">
      <div className="flex items-center justify-between gap-3">
        <p className="font-mono text-xs text-text-3">A project workspace</p>
        <p className="inline-flex items-center gap-1.5 text-xs text-text-3">
          <Cloud className="size-3.5" aria-hidden="true" />
          Saved to your account
        </p>
      </div>

      <div className="relative mt-4 rounded-2xl border border-border bg-surface p-6">
        <span aria-hidden="true" className="absolute inset-y-5 left-0 w-1 rounded-r-full bg-accent" />
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-text-2">
            <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
            Building
          </span>
          <span className="text-xs text-text-3">Updated today</span>
        </div>

        <h2 className="mt-4 font-display text-[24px] font-semibold leading-tight tracking-[-0.02em] text-text">
          Water Intake Tracker App
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-text-2">
          Simple mobile-first web app to log daily hydration, one glass at a time.
        </p>

        <div className="mt-5 flex items-center gap-2.5">
          <span className="font-display text-[22px] font-semibold leading-none tracking-[-0.02em] text-text tabular-nums">
            24%
          </span>
          <span className="text-xs text-text-3">complete</span>
          <span className="ml-2 h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
            <span className="block h-full w-[24%] rounded-full bg-accent" />
          </span>
        </div>

        <ul className="mt-5 divide-y divide-border border-t border-border">
          {rows.map((row) => (
            <li key={row.title} className="flex items-center gap-3 py-3">
              <row.icon className="size-4 shrink-0 text-text-3" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className={row.mono ? "truncate font-mono text-[12px] font-medium text-text" : "truncate text-[13px] font-medium text-text"}>
                  {row.title}
                </p>
                <p className="truncate text-xs text-text-3">{row.detail}</p>
              </div>
              <span className="shrink-0 font-mono text-[11px] text-text-3">{row.meta}</span>
            </li>
          ))}
        </ul>
      </div>

      <ul className="mt-6 space-y-2.5 text-[13px] leading-relaxed text-text-2">
        <li className="flex gap-2.5">
          <Cloud className="mt-0.5 size-4 shrink-0 text-text-3" aria-hidden="true" />
          <span>Sign in from any browser and your projects are there.</span>
        </li>
        <li className="flex gap-2.5">
          <WifiOff className="mt-0.5 size-4 shrink-0 text-text-3" aria-hidden="true" />
          <span>Keep editing offline. Changes sync when you reconnect.</span>
        </li>
      </ul>
    </div>
  );
}
