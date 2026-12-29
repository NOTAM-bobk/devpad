import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/layout/AppShell";
import { QuickCaptureProvider } from "./components/QuickCapture";
import { DashboardPage } from "./pages/DashboardPage";
import { GlobalInboxPage } from "./pages/GlobalInboxPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { ProjectPage } from "./pages/ProjectPage";
import { SearchPage } from "./pages/SearchPage";
import { ChecklistsTab } from "./pages/project/ChecklistsTab";
import { FilesTab } from "./pages/project/FilesTab";
import { IdeasTab } from "./pages/project/IdeasTab";
import { InboxTab } from "./pages/project/InboxTab";
import { PromptsTab } from "./pages/project/PromptsTab";
import { RoadmapTab } from "./pages/project/RoadmapTab";

export default function App() {
  return (
    <QuickCaptureProvider>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/inbox" element={<GlobalInboxPage />} />
          <Route path="/search" element={<SearchPage />} />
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
  );
}
