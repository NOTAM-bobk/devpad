import "@fontsource-variable/instrument-sans";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/jetbrains-mono";
import "./index.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { Toaster } from "sonner";
import App from "./App";
import { TooltipProvider } from "./components/ui/tooltip";
import { ThemeProvider, useTheme } from "./hooks/use-theme";
import { initOffline } from "./lib/offline/sync";
import { initPWA } from "./lib/pwa";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: false,
    },
  },
});

// Use the Worker when it is reachable, and the on-device store otherwise.
initPWA();
void initOffline();

// After a sync completes, refresh mounted views from the local store / server.
window.addEventListener("devpad:synced", () => {
  void queryClient.invalidateQueries();
});

function ThemedToaster() {
  const { resolved } = useTheme();
  return (
    <Toaster
      theme={resolved}
      position="bottom-right"
      offset={{ bottom: 20, right: 20 }}
      mobileOffset={{ bottom: 88, right: 12, left: 12 }}
      toastOptions={{
        style: {
          background: "var(--surface)",
          color: "var(--text)",
          border: "1px solid var(--border)",
          borderRadius: "14px",
          boxShadow: "0 18px 40px -12px rgba(0, 0, 0, 0.35)",
          fontFamily: "var(--font-sans)",
          fontSize: "13.5px",
        },
        classNames: {
          description: "!text-text-2",
          actionButton: "!rounded-lg !bg-accent !font-medium !text-on-accent",
          cancelButton: "!rounded-lg !bg-surface-2 !text-text-2",
        },
      }}
    />
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <TooltipProvider delayDuration={350}>
          <BrowserRouter>
            <App />
          </BrowserRouter>
          <ThemedToaster />
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>,
);
