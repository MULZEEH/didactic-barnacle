"""
BioFlux Simulator — COBRApy-based metabolic flux analysis engine.

References:
  - Orth, J.D., Thiele I., and Palsson, B.Ø. (2010) "What is flux balance analysis?"
    Nature Biotechnology 28, 245–248. https://doi.org/10.1038/nbt.1614
  - Ebrahim, A., et al. (2013) "COBRApy: COnstraints-Based Reconstruction and Analysis
    for Python." BMC Systems Biology 7, 74. https://doi.org/10.1186/1752-0509-7-74
  - iJO1366 model: Orth et al. (2011) "A comprehensive genome‐scale reconstruction of
    Escherichia coli metabolism." Mol Syst Biol 7:535.

The simulator uses Flux Balance Analysis (FBA) to predict the maximum growth rate
(objective: BIOMASS_Ec_iJO1366_core_53p95M) given a set of exchange reaction bounds
that define the cultivation medium and user-imposed constraints.
"""

from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass, field, asdict
from typing import Optional

import cobra
from cobra.io import load_model

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Data structures
# ---------------------------------------------------------------------------

@dataclass
class SimulationState:
    """Snapshot of the FBA solution at a given simulation tick."""
    growth_rate: float = 0.0          # h⁻¹
    objective_value: float = 0.0
    status: str = "optimal"
    active_reactions: dict[str, float] = field(default_factory=dict)
    exchange_fluxes: dict[str, float] = field(default_factory=dict)
    shadow_prices: dict[str, float] = field(default_factory=dict)
    timestamp: float = field(default_factory=time.time)

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class MediaComponent:
    """A single nutrient exchange in the cultivation medium."""
    reaction_id: str
    name: str
    lower_bound: float   # mmol/(gDW·h), negative = uptake
    upper_bound: float = 0.0


# ---------------------------------------------------------------------------
# Pre-defined media recipes
# (bounds in mmol gDW⁻¹ h⁻¹; negative = import into cell)
# ---------------------------------------------------------------------------

MEDIA_PRESETS: dict[str, list[MediaComponent]] = {
    "M9_glucose": [
        MediaComponent("EX_glc__D_e",  "D-Glucose",    -10.0),
        MediaComponent("EX_o2_e",      "O₂",           -20.0),
        MediaComponent("EX_nh4_e",     "Ammonium",     -10.0),
        MediaComponent("EX_pi_e",      "Phosphate",    -10.0),
        MediaComponent("EX_so4_e",     "Sulfate",      -10.0),
        MediaComponent("EX_h2o_e",     "Water",       -1000.0),
        MediaComponent("EX_h_e",       "Proton",      -1000.0),
        MediaComponent("EX_co2_e",     "CO₂",         1000.0, 1000.0),
    ],
    "LB_rich": [
        MediaComponent("EX_glc__D_e",  "D-Glucose",    -10.0),
        MediaComponent("EX_o2_e",      "O₂",           -20.0),
        MediaComponent("EX_nh4_e",     "Ammonium",     -10.0),
        MediaComponent("EX_pi_e",      "Phosphate",    -10.0),
        MediaComponent("EX_so4_e",     "Sulfate",      -10.0),
        MediaComponent("EX_trp__L_e",  "L-Tryptophan", -1.0),
        MediaComponent("EX_h2o_e",     "Water",       -1000.0),
        MediaComponent("EX_h_e",       "Proton",      -1000.0),
        MediaComponent("EX_co2_e",     "CO₂",         1000.0, 1000.0),
        MediaComponent("EX_ac_e",      "Acetate",      -5.0),
    ],
    "anaerobic_glucose": [
        MediaComponent("EX_glc__D_e",  "D-Glucose",    -10.0),
        MediaComponent("EX_o2_e",      "O₂",            0.0),   # No oxygen
        MediaComponent("EX_nh4_e",     "Ammonium",     -10.0),
        MediaComponent("EX_pi_e",      "Phosphate",    -10.0),
        MediaComponent("EX_so4_e",     "Sulfate",      -10.0),
        MediaComponent("EX_h2o_e",     "Water",       -1000.0),
        MediaComponent("EX_h_e",       "Proton",      -1000.0),
        MediaComponent("EX_co2_e",     "CO₂",         1000.0, 1000.0),
    ],
    "glycerol_minimal": [
        MediaComponent("EX_glyc_e",    "Glycerol",     -10.0),
        MediaComponent("EX_o2_e",      "O₂",           -20.0),
        MediaComponent("EX_nh4_e",     "Ammonium",     -10.0),
        MediaComponent("EX_pi_e",      "Phosphate",    -10.0),
        MediaComponent("EX_so4_e",     "Sulfate",      -10.0),
        MediaComponent("EX_h2o_e",     "Water",       -1000.0),
        MediaComponent("EX_h_e",       "Proton",      -1000.0),
        MediaComponent("EX_co2_e",     "CO₂",         1000.0, 1000.0),
    ],
}


# ---------------------------------------------------------------------------
# Organism registry — add new organisms here for future expansion
# ---------------------------------------------------------------------------

ORGANISM_REGISTRY: dict[str, dict] = {
    "e_coli_iJO1366": {
        "display_name": "Escherichia coli K-12 (iJO1366)",
        "cobra_model_id": "iJO1366",
        "biomass_reaction": "BIOMASS_Ec_iJO1366_core_53p95M",
        "default_medium": "M9_glucose",
        "description": (
            "Genome-scale metabolic reconstruction of E. coli K-12 MG1655, "
            "comprising 2,583 reactions and 1,805 metabolites."
        ),
        "reference": "Orth et al. 2011, Mol Syst Biol 7:535",
    },
    # Future organisms — just register here + add COBRA model loading logic
    # "s_cerevisiae_yeast8": { ... },
    # "p_putida_iJN1462":   { ... },
}


# ---------------------------------------------------------------------------
# Main simulator class
# ---------------------------------------------------------------------------

class BioFluxSimulator:
    """
    Thread-safe FBA simulator with gradual parameter adoption.

    The 'gradual adoption' mimics biological adaptation lag: when a user
    changes the medium or knocks out a reaction, the bounds shift in small
    steps over `transition_steps` ticks rather than instantaneously.
    """

    def __init__(
        self,
        organism_id: str = "e_coli_iJO1366",
        tick_interval: float = 1.0,       # seconds between simulation ticks
        transition_steps: int = 10,       # steps to interpolate parameter changes
    ):
        self._lock = threading.RLock()
        self.organism_id = organism_id
        self.tick_interval = tick_interval
        self.transition_steps = transition_steps

        info = ORGANISM_REGISTRY[organism_id]
        logger.info("Loading COBRA model '%s'…", info["cobra_model_id"])
        self.model: cobra.Model = load_model(info["cobra_model_id"])
        self.biomass_rxn_id: str = info["biomass_reaction"]

        # Set objective
        self.model.objective = self.biomass_rxn_id

        # Apply default medium
        default_medium = info["default_medium"]
        self._apply_medium_instant(MEDIA_PRESETS[default_medium])
        self.current_medium_id: str = default_medium

        # Transition state: list of (reaction_id, target_lb, target_ub, step, total_steps)
        self._transitions: list[dict] = []

        # Latest solution
        self._state: SimulationState = SimulationState()
        self._run_fba()   # initial solve

        # Background tick thread
        self._running = False
        self._thread: Optional[threading.Thread] = None

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def start(self):
        """Start the background simulation loop."""
        self._running = True
        self._thread = threading.Thread(target=self._loop, daemon=True)
        self._thread.start()
        logger.info("Simulation loop started (organism=%s)", self.organism_id)

    def stop(self):
        self._running = False
        if self._thread:
            self._thread.join(timeout=5)

    def get_state(self) -> dict:
        with self._lock:
            return self._state.to_dict()

    def list_reactions(self) -> list[dict]:
        """Return all reactions with current bounds — exchange reactions flagged."""
        with self._lock:
            return [
                {
                    "id": r.id,
                    "name": r.name,
                    "lower_bound": r.lower_bound,
                    "upper_bound": r.upper_bound,
                    "is_exchange": r.id.startswith("EX_"),
                    "subsystem": r.subsystem,
                }
                for r in self.model.reactions
            ]

    def list_media_presets(self) -> list[dict]:
        return [
            {
                "id": k,
                "display_name": k.replace("_", " "),
                "components": [asdict(c) for c in v],
            }
            for k, v in MEDIA_PRESETS.items()
        ]

    def set_medium(self, medium_id: str):
        """Gradually transition to a pre-defined medium."""
        if medium_id not in MEDIA_PRESETS:
            raise ValueError(f"Unknown medium: {medium_id}")
        components = MEDIA_PRESETS[medium_id]
        with self._lock:
            for comp in components:
                self._queue_transition(comp.reaction_id, comp.lower_bound, comp.upper_bound)
            self.current_medium_id = medium_id
        logger.info("Medium change queued → %s", medium_id)

    def set_reaction_bound(self, reaction_id: str, lower_bound: float, upper_bound: float):
        """Gradually transition a single reaction's bounds."""
        with self._lock:
            self._queue_transition(reaction_id, lower_bound, upper_bound)
        logger.info("Reaction bound change queued: %s [%f, %f]", reaction_id, lower_bound, upper_bound)

    def knockout_reaction(self, reaction_id: str):
        """Knock out a reaction (set both bounds to 0) gradually."""
        self.set_reaction_bound(reaction_id, 0.0, 0.0)

    def get_organism_info(self) -> dict:
        info = ORGANISM_REGISTRY[self.organism_id].copy()
        with self._lock:
            info["n_reactions"] = len(self.model.reactions)
            info["n_metabolites"] = len(self.model.metabolites)
        return info

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------

    def _apply_medium_instant(self, components: list[MediaComponent]):
        """Apply medium bounds immediately (used only at startup)."""
        medium: dict[str, float] = {}
        for comp in components:
            if comp.reaction_id in self.model.reactions:
                # COBRA medium dict uses positive values for uptake rates
                medium[comp.reaction_id] = abs(comp.lower_bound)
        self.model.medium = medium

    def _queue_transition(self, reaction_id: str, target_lb: float, target_ub: float):
        """Queue a gradual parameter transition (called under lock)."""
        try:
            rxn = self.model.reactions.get_by_id(reaction_id)
        except KeyError:
            logger.warning("Cannot queue transition: reaction %s not found", reaction_id)
            return
        # Remove any existing transition for same reaction
        self._transitions = [t for t in self._transitions if t["reaction_id"] != reaction_id]
        self._transitions.append({
            "reaction_id": reaction_id,
            "start_lb": rxn.lower_bound,
            "start_ub": rxn.upper_bound,
            "target_lb": target_lb,
            "target_ub": target_ub,
            "step": 0,
            "total_steps": self.transition_steps,
        })

    def _advance_transitions(self):
        """Advance all pending transitions by one step."""
        completed = []
        for t in self._transitions:
            t["step"] += 1
            frac = t["step"] / t["total_steps"]
            frac = min(frac, 1.0)
            new_lb = t["start_lb"] + frac * (t["target_lb"] - t["start_lb"])
            new_ub = t["start_ub"] + frac * (t["target_ub"] - t["start_ub"])
            try:
                rxn = self.model.reactions.get_by_id(t["reaction_id"])
                rxn.lower_bound = new_lb
                rxn.upper_bound = new_ub
            except KeyError:
                pass
            if t["step"] >= t["total_steps"]:
                completed.append(t)
        for t in completed:
            self._transitions.remove(t)

    def _run_fba(self):
        """Solve FBA and update internal state."""
        try:
            with self.model:
                solution = self.model.optimize()
            growth = solution.objective_value if solution.status == "optimal" else 0.0

            exchange_fluxes = {}
            for rxn in self.model.exchanges:
                try:
                    flux = solution.fluxes.get(rxn.id, 0.0)
                    if abs(flux) > 1e-6:
                        exchange_fluxes[rxn.id] = round(float(flux), 6)
                except Exception:
                    pass

            top_reactions = {}
            try:
                sorted_fluxes = solution.fluxes.abs().nlargest(20)
                for rxn_id, val in sorted_fluxes.items():
                    top_reactions[rxn_id] = round(float(solution.fluxes[rxn_id]), 6)
            except Exception:
                pass

            self._state = SimulationState(
                growth_rate=round(float(growth), 6),
                objective_value=round(float(growth), 6),
                status=solution.status,
                active_reactions=top_reactions,
                exchange_fluxes=exchange_fluxes,
                timestamp=time.time(),
            )
        except Exception as exc:
            logger.error("FBA solve failed: %s", exc)
            self._state = SimulationState(status="error", growth_rate=0.0)

    def _loop(self):
        while self._running:
            start = time.time()
            with self._lock:
                self._advance_transitions()
                self._run_fba()
            elapsed = time.time() - start
            sleep_time = max(0, self.tick_interval - elapsed)
            time.sleep(sleep_time)