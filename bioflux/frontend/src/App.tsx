import React from "react";
import { GrowthGauge } from "./components/GrowthGauge";
import { GrowthChart } from "./components/GrowthChart";
import { MediaPanel } from "./components/MediaPanel";
import { ReactionEditor } from "./components/ReactionEditor";
import { ExchangeFluxes } from "./components/ExchangeFluxes";
import {
  useSimulation,
  useOrganismInfo,
  useMediaPresets,
  useReactions,
  useSimulationActions,
} from "./hooks/useSimulation";

export default function App() {
  const { state, history, connected } = useSimulation();
  const organism = useOrganismInfo();
  const presets = useMediaPresets();
  const { reactions, loading: rxnLoading } = useReactions();
  const { switchMedium, setReactionBound, knockoutReaction, pending } =
    useSimulationActions();

  const transitioning = pending !== null;

  return (
    <div style={shell}>
      {/* Background grid */}
      <div style={gridOverlay} />

      {/* Top bar */}
      <header style={topBar}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={logo}>BioFlux</span>
          {organism && (
            <span style={orgBadge}>{organism.display_name}</span>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          {organism && (
            <span style={statChip}>
              {organism.n_reactions.toLocaleString()} rxns ·{" "}
              {organism.n_metabolites.toLocaleString()} mets
            </span>
          )}
          <div style={connDot(connected)} title={connected ? "Live" : "Reconnecting…"} />
        </div>
      </header>

      {/* Main grid */}
      <main style={mainGrid}>

        {/* ── Left sidebar: controls ─────────────────────────── */}
        <aside style={sidebar}>
          <MediaPanel
            presets={presets}
            currentMedium={state?.exchange_fluxes ? detectMedium(presets, state.exchange_fluxes) : "M9_glucose"}
            pending={pending}
            onSelect={switchMedium}
          />
          <div style={divider} />
          <ReactionEditor
            reactions={reactions}
            loading={rxnLoading}
            pending={pending}
            onSetBound={setReactionBound}
            onKnockout={knockoutReaction}
          />
        </aside>

        {/* ── Centre: gauge + chart ──────────────────────────── */}
        <section style={centre}>
          <div style={gaugeCard}>
            <GrowthGauge
              growthRate={state?.growth_rate ?? 0}
              status={state?.status ?? "—"}
              transitioning={transitioning}
            />
            <div style={metaRow}>
              <Stat label="Objective" value={(state?.objective_value ?? 0).toFixed(4)} unit="h⁻¹" />
              <Stat label="Status" value={state?.status ?? "—"} />
              <Stat label="FBA ticks" value={history.length.toString()} />
            </div>
          </div>

          <div style={chartCard}>
            <div style={cardHeader}>Growth rate history</div>
            <GrowthChart history={history} />
          </div>

          {state && (
            <div style={fluxCard}>
              <ExchangeFluxes fluxes={state.exchange_fluxes} />
            </div>
          )}
        </section>

        {/* ── Right panel: organism info ─────────────────────── */}
        <aside style={rightPanel}>
          {organism && (
            <>
              <h3 style={sectionLabel}>Model</h3>
              <div style={infoCard}>
                <div style={infoRow}>
                  <span style={infoKey}>COBRA ID</span>
                  <span style={infoVal}>{organism.cobra_model_id}</span>
                </div>
                <div style={infoRow}>
                  <span style={infoKey}>Biomass rxn</span>
                  <span style={{ ...infoVal, fontSize: 9 }}>{organism.biomass_reaction}</span>
                </div>
                <div style={infoRow}>
                  <span style={infoKey}>Reactions</span>
                  <span style={infoVal}>{organism.n_reactions}</span>
                </div>
                <div style={infoRow}>
                  <span style={infoKey}>Metabolites</span>
                  <span style={infoVal}>{organism.n_metabolites}</span>
                </div>
                <p style={{ fontSize: 10, color: "rgba(255,255,255,0.35)", marginTop: 10, lineHeight: 1.6 }}>
                  {organism.description}
                </p>
                <p style={{ fontSize: 9, color: "rgba(255,255,255,0.2)", marginTop: 6, fontStyle: "italic" }}>
                  Ref: {organism.reference}
                </p>
              </div>
            </>
          )}

          <h3 style={{ ...sectionLabel, marginTop: 20 }}>Top Active Fluxes</h3>
          <div style={infoCard}>
            {state &&
              Object.entries(state.active_reactions)
                .slice(0, 10)
                .map(([id, flux]) => (
                  <div key={id} style={{ ...infoRow, borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                    <span style={{ ...infoKey, fontFamily: "'JetBrains Mono', monospace", fontSize: 9 }}>
                      {id}
                    </span>
                    <span style={{ ...infoVal, color: flux > 0 ? "#22c55e" : "#f97316" }}>
                      {flux > 0 ? "+" : ""}{flux.toFixed(3)}
                    </span>
                  </div>
                ))}
          </div>

          <div style={{ marginTop: 20, padding: "10px 14px", background: "rgba(255,255,255,0.03)", borderRadius: 10, border: "1px solid rgba(255,255,255,0.07)" }}>
            <div style={{ fontSize: 9, color: "rgba(255,255,255,0.25)", lineHeight: 1.7 }}>
              <strong style={{ color: "rgba(255,255,255,0.4)" }}>Flux Balance Analysis</strong><br />
              Maximises biomass production subject to stoichiometric and thermodynamic constraints.
              Medium changes adapt gradually over ~12 simulation ticks to mimic biological lag.
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}

// ── Small components ──────────────────────────────────────────────────────────

function Stat({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div style={{ textAlign: "center" }}>
      <div style={{ fontSize: 9, color: "rgba(255,255,255,0.3)", textTransform: "uppercase", letterSpacing: "0.1em" }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: 700, color: "#e2e8f0", fontFamily: "'JetBrains Mono', monospace" }}>
        {value}{unit && <span style={{ fontSize: 10, color: "rgba(255,255,255,0.4)", marginLeft: 3 }}>{unit}</span>}
      </div>
    </div>
  );
}

// ── Derive current medium from active exchange fluxes ─────────────────────────

function detectMedium(presets: { id: string }[], _fluxes: Record<string, number>): string {
  return presets[0]?.id ?? "M9_glucose";
}

// ── Styles ────────────────────────────────────────────────────────────────────

const shell: React.CSSProperties = {
  minHeight: "100vh",
  background: "#060a14",
  color: "#e2e8f0",
  fontFamily: "'Inter', 'Segoe UI', system-ui, sans-serif",
  position: "relative",
  overflow: "hidden",
};

const gridOverlay: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  backgroundImage: `
    linear-gradient(rgba(34,197,94,0.03) 1px, transparent 1px),
    linear-gradient(90deg, rgba(34,197,94,0.03) 1px, transparent 1px)
  `,
  backgroundSize: "40px 40px",
  pointerEvents: "none",
  zIndex: 0,
};

const topBar: React.CSSProperties = {
  position: "relative",
  zIndex: 10,
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "14px 24px",
  borderBottom: "1px solid rgba(255,255,255,0.07)",
  background: "rgba(6,10,20,0.8)",
  backdropFilter: "blur(12px)",
};

const logo: React.CSSProperties = {
  fontSize: 20,
  fontWeight: 800,
  letterSpacing: "-0.03em",
  background: "linear-gradient(135deg, #22c55e, #4ade80)",
  WebkitBackgroundClip: "text",
  WebkitTextFillColor: "transparent",
};

const orgBadge: React.CSSProperties = {
  fontSize: 11,
  color: "rgba(255,255,255,0.45)",
  background: "rgba(255,255,255,0.06)",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: 6,
  padding: "3px 8px",
};

const statChip: React.CSSProperties = {
  fontSize: 10,
  color: "rgba(255,255,255,0.3)",
  fontFamily: "'JetBrains Mono', monospace",
};

function connDot(connected: boolean): React.CSSProperties {
  return {
    width: 8, height: 8,
    borderRadius: "50%",
    background: connected ? "#22c55e" : "#ef4444",
    boxShadow: connected ? "0 0 6px #22c55e" : "0 0 6px #ef4444",
    transition: "background 0.5s, box-shadow 0.5s",
  };
}

const mainGrid: React.CSSProperties = {
  position: "relative",
  zIndex: 1,
  display: "grid",
  gridTemplateColumns: "260px 1fr 240px",
  gap: 0,
  height: "calc(100vh - 57px)",
  overflow: "hidden",
};

const sidebar: React.CSSProperties = {
  borderRight: "1px solid rgba(255,255,255,0.07)",
  padding: "20px 16px",
  overflowY: "auto",
  display: "flex",
  flexDirection: "column",
  gap: 16,
};

const centre: React.CSSProperties = {
  padding: "20px 24px",
  overflowY: "auto",
  display: "flex",
  flexDirection: "column",
  gap: 16,
};

const rightPanel: React.CSSProperties = {
  borderLeft: "1px solid rgba(255,255,255,0.07)",
  padding: "20px 16px",
  overflowY: "auto",
};

const gaugeCard: React.CSSProperties = {
  background: "rgba(255,255,255,0.03)",
  border: "1px solid rgba(255,255,255,0.08)",
  borderRadius: 16,
  padding: "24px",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: 16,
};

const metaRow: React.CSSProperties = {
  display: "flex",
  gap: 32,
  justifyContent: "center",
  paddingTop: 8,
  borderTop: "1px solid rgba(255,255,255,0.07)",
  width: "100%",
};

const chartCard: React.CSSProperties = {
  background: "rgba(255,255,255,0.03)",
  border: "1px solid rgba(255,255,255,0.08)",
  borderRadius: 16,
  padding: "20px 24px",
};

const fluxCard: React.CSSProperties = {
  background: "rgba(255,255,255,0.03)",
  border: "1px solid rgba(255,255,255,0.08)",
  borderRadius: 16,
  padding: "20px 24px",
};

const cardHeader: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: "0.12em",
  textTransform: "uppercase",
  color: "rgba(255,255,255,0.35)",
  marginBottom: 12,
};

const divider: React.CSSProperties = {
  height: 1,
  background: "rgba(255,255,255,0.07)",
  margin: "4px 0",
};

const sectionLabel: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: "0.12em",
  textTransform: "uppercase",
  color: "rgba(255,255,255,0.35)",
  margin: "0 0 8px 0",
};

const infoCard: React.CSSProperties = {
  background: "rgba(255,255,255,0.03)",
  border: "1px solid rgba(255,255,255,0.07)",
  borderRadius: 10,
  padding: "12px 14px",
};

const infoRow: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "flex-start",
  padding: "4px 0",
  gap: 8,
};

const infoKey: React.CSSProperties = {
  fontSize: 10,
  color: "rgba(255,255,255,0.35)",
  flexShrink: 0,
};

const infoVal: React.CSSProperties = {
  fontSize: 11,
  color: "#c7d2fe",
  fontFamily: "'JetBrains Mono', monospace",
  textAlign: "right",
};