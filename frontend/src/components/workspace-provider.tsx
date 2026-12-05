"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNotifications } from "./notification-center";
import { ApiClient, connect } from "@/lib/api";
import { errorMessage } from "@/lib/format";
import type { RequestData, WorkspaceState } from "@/lib/models";

interface WorkspaceContextValue {
  state: WorkspaceState;
  stateRead: number;
  client: ApiClient;
  refreshError: string;
  notify: ReturnType<typeof useNotifications>["notify"];
  refresh: (onReadStarted?: (sequence: number) => void) => Promise<void>;
  isCurrentWorkspace: (path: string) => boolean;
  run: <T = unknown>(
    action: string,
    data?: RequestData,
    message?: string,
  ) => Promise<T>;
  profileId: string;
  selectProfile: (id: string) => void;
  clearSession: () => void;
}
const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [client, setClient] = useState<ApiClient>();
  const [snapshot, setSnapshot] = useState<{ state: WorkspaceState; read: number }>();
  const state = snapshot?.state;
  const [error, setError] = useState("");
  const { notify, clearNotifications } = useNotifications();
  const [refreshError, setRefreshError] = useState("");
  const [signedIn, setSignedIn] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [selectedProfile, selectProfile] = useState("");
  const refreshSequence = useRef(0);
  const activePoll = useRef(0);
  const version = useRef<string | undefined>(undefined);
  const workspace = useRef("");
  const isCurrentWorkspace = useCallback((path: string) => workspace.current === path, []);

  useEffect(() => {
    let alive = true;
    connect()
      .then(async ({ client, signedIn }) => {
        if (!alive) return;
        setClient(client);
        setSignedIn(signedIn);
        if (signedIn) {
          const read = refreshSequence.current;
          const result = await client.state();
          if (alive) {
            workspace.current = result.state._workspace.path;
            version.current = result.version;
            setSnapshot({ state: result.state, read });
            setError("");
          }
        }
      })
      .catch((error) => {
        if (alive) setError(errorMessage(error));
      });
    return () => {
      alive = false;
    };
  }, [attempt]);

  const refresh = useCallback(async (onReadStarted?: (sequence: number) => void, poll = false) => {
    if (!client || (poll && activePoll.current)) return;
    const sequence = ++refreshSequence.current;
    onReadStarted?.(sequence);
    if (poll) activePoll.current = sequence;
    else version.current = undefined;
    // A post-mutation read must advance stateRead even for a no-op write.
    // Only idle polls can reuse the last accepted overview without rendering.
    const result = await client.state(poll ? version.current : undefined).catch((error) => {
      if (sequence === refreshSequence.current) {
        version.current = undefined;
        setRefreshError(errorMessage(error));
      }
      throw error;
    }).finally(() => {
      if (sequence === activePoll.current) activePoll.current = 0;
    });
    if (sequence !== refreshSequence.current || !result) return;
    version.current = result.version;
    setRefreshError("");
    if (workspace.current !== result.state._workspace.path) {
      selectProfile("");
      clearNotifications();
      notify("Workspace changed.", "info");
      workspace.current = result.state._workspace.path;
    }
    setSnapshot({ state: result.state, read: sequence });
  }, [client, clearNotifications, notify]);

  const running = state?.runs.some((run) => run.status === "running");
  const ready = Boolean(state);
  useEffect(() => {
    if (!ready || !client || client.preview || (!running && client.hosted))
      return;
    const interval = setInterval(
      () => {
        if (document.visibilityState !== "hidden") {
          refresh(undefined, true).catch(() => {
            // Refresh failures remain visible in the provider's scoped alert.
          });
        }
      },
      running ? 2000 : 8000,
    );
    return () => clearInterval(interval);
  }, [ready, client, running, refresh]);

  const run = useCallback(
    async <T,>(action: string, data: RequestData = {}, message = "Saved.") => {
      if (!client) throw new Error("Application is still loading.");
      const path = workspace.current;
      const result = await client.action<T>(action, data);
      await refresh();
      if (
        result &&
        typeof result === "object" &&
        "error" in result &&
        typeof result.error === "string"
      )
        throw new Error(result.error);
      if (workspace.current === path) notify(message);
      return result;
    },
    [client, notify, refresh],
  );

  const clearSession = useCallback(() => {
    refreshSequence.current++;
    activePoll.current = 0;
    version.current = undefined;
    workspace.current = "";
    client?.auth?.clear();
    setError("");
    setSignedIn(false);
    setSnapshot(undefined);
    selectProfile("");
    clearNotifications();
    setRefreshError("");
  }, [client, clearNotifications]);

  if (error)
    return (
      <main className="boot">
        <h1>Unable to open your workspace</h1>
        <p role="alert">{error}</p>
        <button
          onClick={() => {
            setError("");
            setAttempt((value) => value + 1);
          }}
        >
          Retry
        </button>
        {client?.hosted && (
          <button onClick={clearSession}>Sign in again</button>
        )}
      </main>
    );
  if (client?.hosted && !signedIn)
    return (
      <main className="boot">
        <h1>Your private career workspace</h1>
        <p>
          Invite-only pilot. Your career information and documents stay in your
          cloud account. Nothing is sent to employers.
        </p>
        <button
          onClick={() =>
            client.auth?.login().catch((error) => setError(errorMessage(error)))
          }
        >
          Continue with Google
        </button>
      </main>
    );
  if (!snapshot || !state || !client)
    return (
      <main className="workspace-boot" aria-busy="true">
        <div className="workspace-boot-rail" aria-hidden="true">
          <span className="workspace-boot-placeholder workspace-boot-brand" />
          <span className="workspace-boot-placeholder" />
          <span className="workspace-boot-placeholder" />
          <span className="workspace-boot-placeholder" />
        </div>
        <div className="workspace-boot-content">
          <div className="workspace-boot-header" aria-hidden="true">
            <span className="workspace-boot-placeholder workspace-boot-brand" />
            <span className="workspace-boot-placeholder workspace-boot-avatar" />
          </div>
          <p className="workspace-boot-message" role="status">
            Loading workspace…
          </p>
          <div aria-hidden="true">
            <div className="workspace-boot-search" />
            <div className="workspace-boot-tabs">
              {[0, 1, 2].map((tab) => (
                <span className="workspace-boot-placeholder" key={tab} />
              ))}
            </div>
            <div className="workspace-boot-cards">
              {[0, 1, 2, 3].map((card) => (
                <div className="workspace-boot-card" key={card}>
                  <span className="workspace-boot-placeholder workspace-boot-badge" />
                  <span className="workspace-boot-placeholder workspace-boot-title" />
                  <span className="workspace-boot-placeholder" />
                  <span className="workspace-boot-placeholder" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </main>
    );
  const profileId = state.profiles.some(
    (profile) => profile.id === selectedProfile,
  )
    ? selectedProfile
    : state.profiles[0]?.id || "";
  return (
    <WorkspaceContext.Provider
      value={{
        state,
        stateRead: snapshot.read,
        client,
        refreshError,
        notify,
        refresh,
        isCurrentWorkspace,
        run,
        profileId,
        selectProfile,
        clearSession,
      }}
    >
      <div key={state._workspace.path}>{children}</div>
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context)
    throw new Error("Workspace components must be inside WorkspaceProvider.");
  return context;
}
