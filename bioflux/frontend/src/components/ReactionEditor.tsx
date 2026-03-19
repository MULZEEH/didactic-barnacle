import React, { useState, useMemo } from "react";
import type { ReactionInfo } from "../types";

interface Props {
  reactions: ReactionInfo[];
  loading: boolean;
  pending: string | null;
  onSetBound: (id: string, lb: number, ub: number) => void;
  onKnockout: (id: string) => void;
}

export const ReactionEditor: React.FC<Props> = ({
  reactions, loading, pending, onSetBound, onKnockout,
}) => {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<ReactionInfo | null>(null);
  const [lbInput, setLbInput] = useState("");
  const [ubInput, setUbInput] = useState("");

  const exchangeReactions = useMemo(
    () => reactions.filter((r) => r.is_exchange),
    [reactions],
  );

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return exchangeReactions.filter(
      (r) =>
        r.id.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q),
    ).slice(0, 40);
  }, [exchangeReactions, search]);

  function selectRxn(r: ReactionInfo) {
    setSelected(r);
    setLbInput(r.lower_bound.toString());
    setUbInput(r.upper_bound.toString());
  }

  function applyBound() {
    if (!selected) return;
    const lb = parseFloat(lbInput);
    const ub = parseFloat(ubInput);
    if (isNaN(lb) || isNaN(ub)) return;
    onSetBound(selected.id, lb, ub);
  }

  if (loading) {
    return <div style={dimText}>Loading reactions…</div>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <h3 style={labelStyle}>Exchange Reactions</h3>

      <input
        type="text"
        placeholder="Search reaction…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        style={inputStyle}
      />

      <div style={{ maxHeight: 220, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
        {filtered.map((r) => {
          const isSelected = selected?.id === r.id;
          const isPending = pending?.includes(r.id);
          return (
            <button
              key={r.id}
              onClick={() => selectRxn(r)}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                background: isSelected ? "rgba(99,102,241,0.2)" : "rgba(255,255,255,0.03)",
                border: `1px solid ${isSelected ? "rgba(99,102,241,0.5)" : "rgba(255,255,255,0.06)"}`,
                borderRadius: 7,
                padding: "7px 10px",
                cursor: "pointer",
                color: "#e2e8f0",
                fontSize: 12,
                textAlign: "left",
                fontFamily: "inherit",
                width: "100%",
                opacity: isPending ? 0.6 : 1,
              }}
            >
              <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}>{r.id}</span>
              <span style={{ fontSize: 10, color: "rgba(255,255,255,0.35)" }}>
                [{r.lower_bound.toFixed(1)}, {r.upper_bound.toFixed(1)}]
              </span>
            </button>
          );
        })}
      </div>

      {selected && (
        <div style={{
          background: "rgba(99,102,241,0.08)",
          border: "1px solid rgba(99,102,241,0.25)",
          borderRadius: 10,
          padding: 14,
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: "#c7d2fe" }}>
            {selected.id}
          </div>
          <div style={{ fontSize: 10, color: "rgba(255,255,255,0.4)" }}>{selected.name}</div>

          <div style={{ display: "flex", gap: 8 }}>
            <label style={{ flex: 1 }}>
              <div style={dimText}>Lower bound (mmol/gDW/h)</div>
              <input
                type="number"
                value={lbInput}
                onChange={(e) => setLbInput(e.target.value)}
                step={0.5}
                style={{ ...inputStyle, marginTop: 4 }}
              />
            </label>
            <label style={{ flex: 1 }}>
              <div style={dimText}>Upper bound</div>
              <input
                type="number"
                value={ubInput}
                onChange={(e) => setUbInput(e.target.value)}
                step={0.5}
                style={{ ...inputStyle, marginTop: 4 }}
              />
            </label>
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={applyBound} disabled={pending !== null} style={btnStyle("#6366f1")}>
              Apply bounds
            </button>
            <button
              onClick={() => onKnockout(selected.id)}
              disabled={pending !== null}
              style={btnStyle("#ef4444")}
            >
              Knockout
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

const inputStyle: React.CSSProperties = {
  background: "rgba(255,255,255,0.06)",
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: 7,
  padding: "7px 10px",
  color: "#e2e8f0",
  fontSize: 13,
  width: "100%",
  boxSizing: "border-box",
  outline: "none",
  fontFamily: "'JetBrains Mono', monospace",
};

const labelStyle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: "0.12em",
  textTransform: "uppercase",
  color: "rgba(255,255,255,0.35)",
  margin: 0,
};

const dimText: React.CSSProperties = {
  fontSize: 10,
  color: "rgba(255,255,255,0.35)",
};

function btnStyle(color: string): React.CSSProperties {
  return {
    flex: 1,
    background: `${color}22`,
    border: `1px solid ${color}66`,
    borderRadius: 7,
    color,
    fontSize: 12,
    fontWeight: 600,
    padding: "7px 0",
    cursor: "pointer",
    fontFamily: "inherit",
    transition: "background 0.15s",
  };
}