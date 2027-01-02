import { useEffect, useState } from "react";
import { Navigate, Route, Routes, useSearchParams } from "react-router-dom";
import type { AuthUser } from "../shared/auth";
import { AuthPage, BootSplash } from "./components/AuthPage";
import { AppShell } from "./components/layout/AppShell";
import { QuickCaptureProvider } from "./components/QuickCapture";
import { SearchPaletteProvider, useSearchPalette } from "./components/SearchPalette";
import { useAuth } from "./hooks/use-auth";
import { prepareLocalForUser } from "./lib/auth/device";
import { initOffline } from "./lib/offline/sync";
import { DashboardPage } from "./pages/DashboardPage";
import { GlobalInboxPage } from "./pages/GlobalInboxPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { ProjectPage } from "./pages/ProjectPage";
import { ChecklistsTab } from "./pages/project/ChecklistsTab";
import { FilesTab } from "./pages/project/FilesTab";
import { IdeasTab } from "./pages/project/IdeasTab";
import { InboxTab } from "./pages/project/InboxTab";
import { PromptsTab } from "./pages/project/PromptsTab";
import { RoadmapTab } from "./pages/project/RoadmapTab";

export default function App() {
  const { session } = useAuth();
  if (!session) return <AuthPage />;
  return <AuthenticatedApp key={session.user.id} user={session.user} />;
}

function AuthenticatedApp({ user }: { user: AuthUser }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void prepareLocalForUser(user.id)
      .then(() => initOffline())
      .catch((error: unknown) => console.error("DevPad could not open its local store", error))
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  if (!ready) return <BootSplash />;

  return (
    <SearchPaletteProvider>
      <QuickCaptureProvider>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/inbox" element={<GlobalInboxPage />} />
            <Route path="/search" element={<SearchRedirect />} />
            <Route path="/projects/:projectId" element={<ProjectPage />}>
              <Route index element={<Navigate to="inbox" replace />} />
              <Route path="inbox" element={<InboxTab />} />
              <Route path="prompts" element={<PromptsTab />} />
              <Route path="roadmap" element={<RoadmapTab />} />
              <Route path="ideas" element={<IdeasTab />} />
              <Route path="checklists" element={<ChecklistsTab />} />
              <Route path="files" element={<FilesTab />} />
            </Route>
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </QuickCaptureProvider>
    </SearchPaletteProvider>
  );
}

/** Old /search links (including the installed app shortcut) open the search popup over the dashboard. */
function SearchRedirect() {
  const { openSearch } = useSearchPalette();
  const [searchParams] = useSearchParams();
  const [opened, setOpened] = useState(false);

  useEffect(() => {
    openSearch({
      query: searchParams.get("q") ?? "",
      projectId: searchParams.get("project_id") ?? "",
    });
    setOpened(true);
    // Open once for this link; later changes belong to the open palette.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return opened ? <Navigate to="/" replace /> : null;
}
