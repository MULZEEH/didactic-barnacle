import React from "react";
import type { MediaPreset } from "../types";

interface Props {
  presets: MediaPreset[];
  currentMedium: string;
  pending: string | null;
  onSelect: (id: string) => void;
}

const MEDIUM_ICONS: Record<string, string> = {
  M9_glucose:        "⬡",
  LB_rich:           "⬡⬡",
  anaerobic_glucose: "∅",
  glycerol_minimal:  "◇",
};

export const MediaPanel: React.FC<Props> = ({
  presets, currentMedium, pending, onSelect,
}) => {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h3 style={label}>Cultivation Medium</h3>
      {presets.map((p) => {
        const isActive = p.id === currentMedium;
        const isLoading = pending === `medium:${p.id}`;
        return (
          <button
            key={p.id}
            onClick={() => onSelect(p.id)}
            disabled={isActive || pending !== null}
            style={cardStyle(isActive, isLoading)}
          >
            <span style={{ fontSize: 18, marginRight: 10, opacity: 0.8 }}>
              {MEDIUM_ICONS[p.id] ?? "◻"}
            </span>
            <span style={{ flex: 1, textAlign: "left" }}>
              <div style={{ fontWeight: 600, fontSize: 13 }}>
                {p.display_name.replace(/_/g, " ")}
              </div>
              <div style={{ fontSize: 10, opacity: 0.5, marginTop: 2 }}>
                {p.components.length} exchange components
              </div>
            </span>
            {isActive && (
              <span style={{ fontSize: 10, color: "#22c55e", fontWeight: 700 }}>ACTIVE</span>
            )}
            {isLoading && (
              <span style={{ fontSize: 10, color: "#fbbf24" }}>→</span>
            )}
          </button>
        );
      })}
    </div>
  );
};

const label: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: "0.12em",
  textTransform: "uppercase",
  color: "rgba(255,255,255,0.35)",
  margin: "0 0 4px 0",
};

function cardStyle(active: boolean, loading: boolean): React.CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    background: active
      ? "rgba(34,197,94,0.12)"
      : "rgba(255,255,255,0.04)",
    border: `1px solid ${active ? "rgba(34,197,94,0.4)" : "rgba(255,255,255,0.08)"}`,
    borderRadius: 10,
    padding: "10px 14px",
    cursor: active ? "default" : "pointer",
    color: "#e2e8f0",
    transition: "background 0.2s, border-color 0.2s",
    opacity: loading ? 0.7 : 1,
    fontFamily: "inherit",
    width: "100%",
  };
}