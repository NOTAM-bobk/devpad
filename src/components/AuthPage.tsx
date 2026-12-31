import {
  ArrowRight,
  Cloud,
  Eye,
  EyeOff,
  FolderOpen,
  ListChecks,
  MessageSquareCode,
  SquareKanban,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";
import { normalizeUsername, validatePassword, validateUsername } from "../../shared/auth";
import { AuthRequestError, registerAccount, signInAccount } from "../lib/auth/session";
import { cn } from "../lib/utils";
import { Wordmark } from "./Logo";
import { StatusBadge } from "./StatusBadge";
import { Button } from "./ui/button";
import { Card, CardContent } from "./ui/card";
import { Field } from "./ui/field";
import { Input } from "./ui/input";
import { Spinner } from "./ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";

type AuthMode = "signin" | "signup";

export function BootSplash({ label = "Opening your workspace…" }: { label?: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <Wordmark />
      <p className="inline-flex items-center gap-2 text-[13px] text-muted-foreground" role="status">
        <Spinner className="size-3.5" />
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
    <div className="grid min-h-dvh lg:grid-cols-[minmax(420px,0.9fr)_minmax(0,1.1fr)]">
      <main className="flex min-h-dvh flex-col px-5 py-6 sm:px-10 lg:px-14 lg:py-8">
        <header className="flex items-center justify-between">
          <Wordmark />
        </header>

        <div className="flex flex-1 items-center py-10">
          <div className="w-full max-w-[392px]">
            <h1 className="font-display text-[32px] leading-[1.08] font-semibold tracking-[-0.03em] text-foreground sm:text-[38px]">
              {isSignup ? "Create your DevPad account" : "Sign in to DevPad"}
            </h1>
            <p className="mt-3 text-[15px] leading-relaxed text-foreground/75">
              Projects, prompts, roadmap, and files, saved to your account and kept on this device for offline work.
            </p>

            <Tabs
              value={mode}
              onValueChange={(next) => switchMode(next as AuthMode)}
              className="mt-7 w-full gap-0 sm:w-[292px]"
            >
              <TabsList className="grid h-9 w-full grid-cols-2">
                <TabsTrigger value="signin" className="text-[13px]">
                  Sign in
                </TabsTrigger>
                <TabsTrigger value="signup" className="text-[13px]">
                  Create account
                </TabsTrigger>
              </TabsList>
            </Tabs>

            {!online ? (
              <p
                className="mt-5 flex items-start gap-2 rounded-lg border border-border bg-muted/60 px-3 py-2 text-[13px] leading-relaxed text-muted-foreground"
                role="status"
              >
                <WifiOff className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                You are offline. Connect to sign in or create an account. Projects already on this device open as soon as
                you are signed in.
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
                    className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[15px] text-muted-foreground"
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
                    className="absolute top-1/2 right-1.5 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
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
                  className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-[13px] leading-relaxed text-destructive"
                >
                  {error}
                </p>
              ) : null}

              <Button type="submit" size="lg" className="h-11 w-full text-[15px]" disabled={submitting}>
                {submitting ? (
                  <>
                    <Spinner className="size-4" />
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

            <p className="mt-5 text-[13px] leading-relaxed text-muted-foreground">
              {isSignup
                ? "Projects already on this device move into the new account. You can install DevPad and keep working offline."
                : "New to DevPad? Create an account and your work syncs across browsers."}
            </p>
          </div>
        </div>

        <footer className="text-xs text-muted-foreground">Free and open source. Your data stays in your account.</footer>
      </main>

      <aside className="relative hidden items-center justify-center border-l border-border bg-card/40 px-12 lg:flex">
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
    <div className="w-full max-w-[480px]">
      <div className="flex items-center justify-between gap-3">
        <p className="font-mono text-xs text-muted-foreground">A project workspace</p>
        <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <Cloud className="size-3.5" aria-hidden="true" />
          Saved to your account
        </p>
      </div>

      <Card className="relative mt-4 gap-0 overflow-hidden py-0 pl-1">
        <span aria-hidden="true" className="absolute inset-y-5 left-0 w-1 rounded-r-full bg-primary" />
        <CardContent className="px-5 py-5 sm:px-6 sm:py-6">
          <div className="flex items-center justify-between gap-3">
            <StatusBadge status="building" />
            <span className="text-xs text-muted-foreground">Updated today</span>
          </div>

          <h2 className="mt-4 font-display text-[24px] leading-tight font-semibold tracking-[-0.02em] text-foreground">
            Water Intake Tracker App
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            Simple mobile-first web app to log daily hydration, one glass at a time.
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-y border-border py-3 text-xs">
            <span className="text-muted-foreground">
              <span className="font-medium text-foreground tabular-nums">4</span> of{" "}
              <span className="tabular-nums">17</span> tasks done
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">3 prompts · 1 checklist</span>
          </div>

          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li key={row.title} className="flex items-center gap-3 py-3">
                <row.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p
                    className={cn(
                      "truncate text-[13px] font-medium text-foreground",
                      row.mono && "font-mono text-[12px]",
                    )}
                  >
                    {row.title}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{row.detail}</p>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{row.meta}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <ul className="mt-6 space-y-2.5 text-[13px] leading-relaxed text-foreground/75">
        <li className="flex gap-2.5">
          <Cloud className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>Sign in from any browser and your projects are there.</span>
        </li>
        <li className="flex gap-2.5">
          <WifiOff className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>Keep editing offline. Changes sync when you reconnect.</span>
        </li>
      </ul>
    </div>
  );
}
