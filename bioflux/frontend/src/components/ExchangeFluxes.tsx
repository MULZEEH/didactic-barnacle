import React from "react";

interface Props {
  fluxes: Record<string, number>;
}

const FRIENDLY: Record<string, string> = {
  EX_glc__D_e: "Glucose",
  EX_o2_e:     "O₂",
  EX_co2_e:    "CO₂",
  EX_h2o_e:    "H₂O",
  EX_nh4_e:    "NH₄",
  EX_pi_e:     "Pi",
  EX_so4_e:    "SO₄",
  EX_h_e:      "H⁺",
  EX_ac_e:     "Acetate",
  EX_for_e:    "Formate",
  EX_etoh_e:   "Ethanol",
  EX_succ_e:   "Succinate",
  EX_glyc_e:   "Glycerol",
};

export const ExchangeFluxes: React.FC<Props> = ({ fluxes }) => {
  const entries = Object.entries(fluxes)
    .filter(([, v]) => Math.abs(v) > 1e-4)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, 12);

  if (!entries.length) return null;

  const maxAbs = Math.max(...entries.map(([, v]) => Math.abs(v)));

  return (
    <div>
      <h3 style={labelStyle}>Exchange Fluxes</h3>
      <div style={{ display: "flex", flexDirection: "column", gap: 5, marginTop: 8 }}>
        {entries.map(([id, val]) => {
          const uptake = val < 0;
          const frac = Math.abs(val) / maxAbs;
          const color = uptake ? "#22c55e" : "#f97316";
          const label = FRIENDLY[id] ?? id.replace("EX_", "").replace("_e", "");
          return (
            <div key={id} style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ width: 72, fontSize: 10, color: "rgba(255,255,255,0.5)", textAlign: "right", flexShrink: 0 }}>
                {label}
              </div>
              <div style={{ flex: 1, height: 14, background: "rgba(255,255,255,0.05)", borderRadius: 3, overflow: "hidden" }}>
                <div style={{
                  height: "100%",
                  width: `${frac * 100}%`,
                  background: color,
                  opacity: 0.75,
                  borderRadius: 3,
                  transition: "width 0.5s ease",
                }} />
              </div>
              <div style={{
                width: 62, fontSize: 10,
                color,
                fontFamily: "'JetBrains Mono', monospace",
                textAlign: "right",
                flexShrink: 0,
              }}>
                {val > 0 ? "+" : ""}{val.toFixed(2)}
              </div>
            </div>
          );
        })}
        <div style={{ marginTop: 4, fontSize: 9, color: "rgba(255,255,255,0.2)" }}>
          green = uptake · orange = secretion · mmol gDW⁻¹ h⁻¹
        </div>
      </div>
    </div>
  );
};

const labelStyle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: "0.12em",
  textTransform: "uppercase",
  color: "rgba(255,255,255,0.35)",
  margin: 0,
};