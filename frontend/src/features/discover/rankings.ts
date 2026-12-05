import type { ApiClient } from "@/lib/api";
import type { RankedJob } from "@/lib/models";

type RankingClient = Pick<ApiClient, "action">;
export type BoardRanking = { job: Pick<RankedJob["job"], "id">; match: RankedJob["match"] };
interface Entry {
  key: string;
  expiresAt: number;
  rows?: BoardRanking[];
  pending?: Promise<BoardRanking[]>;
}
interface WorkspaceCache {
  workspace: string;
  profiles: Map<string, Entry>;
}

// Private matches live only in this client's memory, never browser storage.
const caches = new WeakMap<RankingClient, WorkspaceCache>();
const MAX_AGE_MS = 60_000;

function cacheFor(client: RankingClient, workspace: string) {
  let cache = caches.get(client);
  if (!cache || cache.workspace !== workspace) {
    cache = { workspace, profiles: new Map() };
    caches.set(client, cache);
  }
  return cache.profiles;
}

export function cachedRanking(
  client: RankingClient,
  workspace: string,
  profileId: string,
  key: string,
) {
  const entry = cacheFor(client, workspace).get(profileId);
  return entry?.key === key && entry.expiresAt > Date.now()
    ? entry.rows
    : undefined;
}

export async function loadRanking(
  client: RankingClient,
  workspace: string,
  profileId: string,
  key: string,
  force = false,
  board = false,
): Promise<BoardRanking[]> {
  const cache = cacheFor(client, workspace);
  const previous = cache.get(profileId);
  if (!force && previous?.key === key) {
    if (previous.pending) return previous.pending;
    if (previous.rows && previous.expiresAt > Date.now()) return previous.rows;
  }
  const entry: Entry = { key, expiresAt: 0 };
  entry.pending = client
    .action<BoardRanking[]>("rank", { profile_id: profileId, ...(board ? { board: true } : {}) })
    .then(
      (rows) => {
        if (cache.get(profileId) === entry) {
          entry.rows = rows;
          entry.expiresAt = Date.now() + MAX_AGE_MS;
          entry.pending = undefined;
        }
        return rows;
      },
      (error: unknown) => {
        if (cache.get(profileId) === entry) cache.delete(profileId);
        throw error;
      },
    );
  // A profile may contain thousands of matches. Bound memory across profile switches.
  cache.delete(profileId);
  if (cache.size >= 2) cache.delete(cache.keys().next().value!);
  cache.set(profileId, entry);
  return entry.pending;
}
