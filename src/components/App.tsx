"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { api } from "./api";
import { StoreProvider, useStore, type Me } from "./store";
import AuthScreen from "./AuthScreen";
import Sidebar from "./Sidebar";
import { Toasts, Spinner } from "./ui";
import MemoryPanel from "./MemoryPanel";
import MemoryEditor from "./MemoryEditor";
import CommandPalette from "./CommandPalette";

const Universe = dynamic(() => import("./universe/Universe"), { ssr: false, loading: () => <Loading /> });
const ChatView = dynamic(() => import("./views/ChatView"));
const MemoriesView = dynamic(() => import("./views/MemoriesView"));
const ProjectsView = dynamic(() => import("./views/ProjectsView"));
const GoalsTasksView = dynamic(() => import("./views/GoalsTasksView"));
const LibraryView = dynamic(() => import("./views/LibraryView"));
const TimelineView = dynamic(() => import("./views/TimelineView"));
const ImportExportView = dynamic(() => import("./views/ImportExportView"));
const IntegrationsView = dynamic(() => import("./views/IntegrationsView"));
const SettingsView = dynamic(() => import("./views/SettingsView"));
const ReviewView = dynamic(() => import("./views/ReviewView"));

function Loading() {
  return <div className="absolute inset-0 flex items-center justify-center text-dim gap-3"><Spinner /> Entering your universe…</div>;
}

type MeResponse =
  | (Me & { needsSetup?: undefined })
  | { user: null; needsSetup: boolean; signupOpen: boolean; setupTokenRequired: boolean };

export default function App() {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api<MeResponse>("/api/auth/me").then(setMe).catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  if (error) return <div className="h-full flex items-center justify-center p-6 text-center"><div className="glass rounded-2xl p-6 max-w-md"><div className="font-semibold mb-2">Cannot reach the server</div><div className="text-dim text-sm">{error}</div><button className="btn mt-4" onClick={() => { setError(null); load(); }}>Retry</button></div></div>;
  if (!me) return <div className="h-full relative space-bg"><Loading /></div>;
  if (!me.user) return <AuthScreen info={me} onDone={load} />;
  return (
    <StoreProvider me={me as Me}>
      <Shell />
    </StoreProvider>
  );
}

function Shell() {
  const { view, settings, selectedId, editor } = useStore();
  const lite = settings.resolvedQuality === "low" || settings.lightweight;
  return (
    <div className={`h-dvh w-full flex overflow-hidden ${settings.animations ? "anim" : "no-anim"} ${lite ? "lite" : ""}`}>
      <Sidebar />
      <main className="relative flex-1 min-w-0 h-full">
        {view === "universe" ? <Universe /> : (
          <div className="absolute inset-0 space-bg overflow-y-auto scroll-thin">
            <div className="relative max-w-6xl mx-auto px-4 sm:px-8 py-6 sm:py-8 pb-24 fade-up" key={view}>
              {view === "chat" && <ChatView />}
              {view === "memories" && <MemoriesView />}
              {view === "projects" && <ProjectsView />}
              {view === "goals" && <GoalsTasksView mode="goal" />}
              {view === "tasks" && <GoalsTasksView mode="task" />}
              {view === "library" && <LibraryView />}
              {view === "timeline" && <TimelineView />}
              {view === "import" && <ImportExportView />}
              {view === "integrations" && <IntegrationsView />}
              {view === "settings" && <SettingsView />}
              {view === "review" && <ReviewView />}
            </div>
          </div>
        )}
        {selectedId && <MemoryPanel key={selectedId} id={selectedId} />}
      </main>
      {editor && <MemoryEditor />}
      <CommandPalette />
      <Toasts />
    </div>
  );
}
