// ─────────────────────────────────────────────────────────────────────────────
// BioFlux — Domain types (mirror of Python dataclasses)
// ─────────────────────────────────────────────────────────────────────────────

export interface SimulationState {
  growth_rate: number;           // h⁻¹
  objective_value: number;
  status: "optimal" | "infeasible" | "error" | string;
  active_reactions: Record<string, number>;
  exchange_fluxes: Record<string, number>;
  shadow_prices: Record<string, number>;
  timestamp: number;
}

export interface ReactionInfo {
  id: string;
  name: string;
  lower_bound: number;
  upper_bound: number;
  is_exchange: boolean;
  subsystem: string;
}

export interface MediaComponent {
  reaction_id: string;
  name: string;
  lower_bound: number;
  upper_bound: number;
}

export interface MediaPreset {
  id: string;
  display_name: string;
  components: MediaComponent[];
}

export interface OrganismInfo {
  display_name: string;
  cobra_model_id: string;
  biomass_reaction: string;
  default_medium: string;
  description: string;
  reference: string;
  n_reactions: number;
  n_metabolites: number;
}

// ── History entry for the sparkline chart ────────────────────────────────────

export interface GrowthHistoryPoint {
  t: number;          // relative seconds
  growth_rate: number;
  event?: string;     // optional label (medium switch, etc.)
}