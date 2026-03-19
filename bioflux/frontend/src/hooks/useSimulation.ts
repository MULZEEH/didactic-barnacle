import { useCallback, useEffect, useRef, useState } from "react";
import { api, createStateSocket } from "../lib/api";
import type {
  GrowthHistoryPoint,
  MediaPreset,
  OrganismInfo,
  ReactionInfo,
  SimulationState,
} from "../types";

const HISTORY_LENGTH = 120; // keep last 120 seconds of data

// ── Live simulation state via WebSocket ──────────────────────────────────────

export function useSimulation() {
  const [state, setState] = useState<SimulationState | null>(null);
  const [history, setHistory] = useState<GrowthHistoryPoint[]>([]);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const t0 = useRef<number>(Date.now());

  useEffect(() => {
    function connect() {
      const ws = createStateSocket(
        (s) => {
          setState(s);
          setConnected(true);
          setHistory((prev) => {
            const t = (Date.now() - t0.current) / 1000;
            const entry: GrowthHistoryPoint = { t, growth_rate: s.growth_rate };
            const next = [...prev, entry];
            return next.length > HISTORY_LENGTH
              ? next.slice(next.length - HISTORY_LENGTH)
              : next;
          });
        },
        () => setConnected(false),
      );
      ws.onclose = () => {
        setConnected(false);
        // Reconnect after 2 s
        setTimeout(connect, 2000);
      };
      wsRef.current = ws;
    }
    connect();
    return () => wsRef.current?.close();
  }, []);

  return { state, history, connected };
}

// ── Static data: organism, media, reactions ───────────────────────────────────

export function useOrganismInfo() {
  const [info, setInfo] = useState<OrganismInfo | null>(null);
  useEffect(() => { api.getOrganism().then(setInfo).catch(console.error); }, []);
  return info;
}

export function useMediaPresets() {
  const [presets, setPresets] = useState<MediaPreset[]>([]);
  useEffect(() => { api.getMedia().then(setPresets).catch(console.error); }, []);
  return presets;
}

export function useReactions() {
  const [reactions, setReactions] = useState<ReactionInfo[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api.getReactions()
      .then((r) => { setReactions(r); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);
  return { reactions, loading };
}

// ── Mutation actions ──────────────────────────────────────────────────────────

export function useSimulationActions() {
  const [pending, setPending] = useState<string | null>(null);

  const switchMedium = useCallback(async (id: string) => {
    setPending(`medium:${id}`);
    try { await api.setMedium(id); }
    finally { setPending(null); }
  }, []);

  const setReactionBound = useCallback(async (
    rxnId: string, lb: number, ub: number,
  ) => {
    setPending(`rxn:${rxnId}`);
    try { await api.setReactionBound(rxnId, lb, ub); }
    finally { setPending(null); }
  }, []);

  const knockoutReaction = useCallback(async (rxnId: string) => {
    setPending(`ko:${rxnId}`);
    try { await api.knockoutReaction(rxnId); }
    finally { setPending(null); }
  }, []);

  return { switchMedium, setReactionBound, knockoutReaction, pending };
}