import type {
  MediaPreset,
  OrganismInfo,
  ReactionInfo,
  SimulationState,
} from "../types";

const BASE = "/api";

async function get<T>(path: string): Promise<T> {
  const resp = await fetch(`${BASE}${path}`);
  if (!resp.ok) throw new Error(`GET ${path} → ${resp.status}`);
  return resp.json() as Promise<T>;
}

async function post<T>(path: string, body?: unknown): Promise<T> {
  const resp = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body != null ? JSON.stringify(body) : undefined,
  });
  if (!resp.ok) throw new Error(`POST ${path} → ${resp.status}`);
  return resp.json() as Promise<T>;
}

// ── REST API wrappers ─────────────────────────────────────────────────────────

export const api = {
  getState:    ()           => get<SimulationState>("/state"),
  getOrganism: ()           => get<OrganismInfo>("/organism"),
  getReactions:()           => get<ReactionInfo[]>("/reactions"),
  getMedia:    ()           => get<MediaPreset[]>("/media"),

  setMedium: (id: string) =>
    post<{ status: string }>(`/medium/${encodeURIComponent(id)}`),

  setReactionBound: (reaction_id: string, lower_bound: number, upper_bound: number) =>
    post<{ status: string }>("/reaction/bound", { reaction_id, lower_bound, upper_bound }),

  knockoutReaction: (reaction_id: string) =>
    post<{ status: string }>("/reaction/knockout", { reaction_id }),
};

// ── WebSocket factory ─────────────────────────────────────────────────────────

export function createStateSocket(
  onMessage: (state: SimulationState) => void,
  onError?: (e: Event) => void,
): WebSocket {
  const protocol = location.protocol === "https:" ? "wss" : "ws";
  const ws = new WebSocket(`${protocol}://${location.host}/ws/state`);
  ws.onmessage = (ev) => {
    try {
      onMessage(JSON.parse(ev.data as string) as SimulationState);
    } catch {
      // ignore malformed frames
    }
  };
  if (onError) ws.onerror = onError;
  return ws;
}