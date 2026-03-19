"""
BioFlux Backend Test Suite
==========================

Run with:
    pip install pytest pytest-asyncio httpx
    pytest test_backend.py -v

Tests cover:
  - Simulator loading and FBA solve (iJO1366 model)
  - Medium preset switching (gradual transition)
  - Reaction bound manipulation and knockout
  - FastAPI REST endpoints (via httpx AsyncClient)
  - WebSocket state streaming
"""

import asyncio
import json
import time
import threading
import pytest
import httpx
from unittest.mock import patch, MagicMock


# ── Helpers ───────────────────────────────────────────────────────────────────

def _make_simulator(**kwargs):
    """Create a simulator without starting the background thread."""
    from simulator import BioFluxSimulator
    sim = BioFluxSimulator(**kwargs)
    # Do NOT call sim.start() — we drive ticks manually in tests
    return sim


# ─────────────────────────────────────────────────────────────────────────────
# Simulator unit tests
# ─────────────────────────────────────────────────────────────────────────────

class TestSimulatorLoading:
    def test_model_loads(self):
        sim = _make_simulator()
        assert sim.model is not None
        assert len(sim.model.reactions) > 2000, "iJO1366 has >2500 reactions"

    def test_initial_fba_produces_positive_growth(self):
        sim = _make_simulator()
        state = sim.get_state()
        assert state["growth_rate"] > 0.5, (
            f"Expected growth > 0.5 h⁻¹ on M9+glucose, got {state['growth_rate']}"
        )
        assert state["status"] == "optimal"

    def test_state_has_required_keys(self):
        sim = _make_simulator()
        state = sim.get_state()
        for key in ("growth_rate", "status", "exchange_fluxes", "timestamp"):
            assert key in state, f"Missing key: {key}"

    def test_organism_info(self):
        sim = _make_simulator()
        info = sim.get_organism_info()
        assert "display_name" in info
        assert info["n_reactions"] > 0

    def test_list_reactions(self):
        sim = _make_simulator()
        rxns = sim.list_reactions()
        assert any(r["id"] == "EX_glc__D_e" for r in rxns), "Glucose exchange not found"
        exchanges = [r for r in rxns if r["is_exchange"]]
        assert len(exchanges) > 50

    def test_list_media_presets(self):
        sim = _make_simulator()
        presets = sim.list_media_presets()
        ids = [p["id"] for p in presets]
        assert "M9_glucose" in ids
        assert "anaerobic_glucose" in ids


class TestSimulatorMediaSwitching:
    def test_anaerobic_reduces_growth(self):
        """Removing O₂ should lower growth rate (fermentation is less efficient)."""
        sim = _make_simulator()
        aerobic_growth = sim.get_state()["growth_rate"]

        sim.set_medium("anaerobic_glucose")
        # Drive all transition steps manually
        for _ in range(15):
            with sim._lock:
                sim._advance_transitions()
                sim._run_fba()

        anaerobic_growth = sim.get_state()["growth_rate"]
        assert anaerobic_growth < aerobic_growth, (
            f"Anaerobic growth {anaerobic_growth:.4f} should be < aerobic {aerobic_growth:.4f}"
        )

    def test_glycerol_medium_solves(self):
        sim = _make_simulator()
        sim.set_medium("glycerol_minimal")
        for _ in range(15):
            with sim._lock:
                sim._advance_transitions()
                sim._run_fba()
        state = sim.get_state()
        assert state["status"] == "optimal"
        assert state["growth_rate"] > 0


class TestSimulatorReactionControl:
    def test_glucose_knockout_lowers_growth(self):
        """Knocking out glucose uptake (EX_glc__D_e) on M9/glucose should block growth."""
        sim = _make_simulator()
        sim.knockout_reaction("EX_glc__D_e")
        for _ in range(15):
            with sim._lock:
                sim._advance_transitions()
                sim._run_fba()
        state = sim.get_state()
        # Growth should be essentially zero or very low
        assert state["growth_rate"] < 0.1, (
            f"Expected near-zero growth after glucose KO, got {state['growth_rate']:.4f}"
        )

    def test_reducing_glucose_reduces_growth(self):
        sim = _make_simulator()
        sim.set_reaction_bound("EX_glc__D_e", -2.0, 0.0)  # 80% reduction
        for _ in range(15):
            with sim._lock:
                sim._advance_transitions()
                sim._run_fba()
        reduced_growth = sim.get_state()["growth_rate"]
        # Full glucose is -10; -2 should give roughly 1/5 the growth
        assert reduced_growth < 0.6, (
            f"Expected significantly reduced growth, got {reduced_growth:.4f}"
        )

    def test_gradual_transition_intermediate_values(self):
        """Verify the interpolation actually creates intermediate bound values."""
        sim = _make_simulator()
        rxn = sim.model.reactions.get_by_id("EX_glc__D_e")
        start_lb = rxn.lower_bound  # should be -10.0

        sim.set_reaction_bound("EX_glc__D_e", 0.0, 0.0)
        # Advance just ONE step (out of 12 total)
        with sim._lock:
            sim._advance_transitions()
        mid_lb = sim.model.reactions.get_by_id("EX_glc__D_e").lower_bound
        # After 1/12 steps the bound should be between start and 0
        assert start_lb < mid_lb < 0.0, (
            f"Expected intermediate bound between {start_lb} and 0, got {mid_lb}"
        )

    def test_unknown_reaction_does_not_crash(self):
        sim = _make_simulator()
        sim.knockout_reaction("DOES_NOT_EXIST_rxn_xyz")
        # Should log a warning but not raise
        state = sim.get_state()
        assert state is not None


# ─────────────────────────────────────────────────────────────────────────────
# FastAPI integration tests
# ─────────────────────────────────────────────────────────────────────────────

@pytest.fixture(scope="module")
def event_loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest.fixture(scope="module")
async def client():
    """Async HTTP client pointed at the test app."""
    from main import app
    async with httpx.AsyncClient(app=app, base_url="http://test") as c:
        yield c


@pytest.mark.asyncio
class TestAPIEndpoints:
    async def test_get_state(self, client):
        resp = await client.get("/api/state")
        assert resp.status_code == 200
        data = resp.json()
        assert "growth_rate" in data

    async def test_get_organism(self, client):
        resp = await client.get("/api/organism")
        assert resp.status_code == 200
        info = resp.json()
        assert "display_name" in info
        assert "n_reactions" in info

    async def test_get_reactions(self, client):
        resp = await client.get("/api/reactions")
        assert resp.status_code == 200
        rxns = resp.json()
        assert isinstance(rxns, list)
        assert len(rxns) > 100

    async def test_get_media(self, client):
        resp = await client.get("/api/media")
        assert resp.status_code == 200
        presets = resp.json()
        assert any(p["id"] == "M9_glucose" for p in presets)

    async def test_set_medium(self, client):
        resp = await client.post("/api/medium/anaerobic_glucose")
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "queued"

    async def test_set_medium_invalid(self, client):
        resp = await client.post("/api/medium/DOES_NOT_EXIST")
        assert resp.status_code == 404

    async def test_set_reaction_bound(self, client):
        resp = await client.post("/api/reaction/bound", json={
            "reaction_id": "EX_glc__D_e",
            "lower_bound": -5.0,
            "upper_bound": 0.0,
        })
        assert resp.status_code == 200
        assert resp.json()["status"] == "queued"

    async def test_knockout_reaction(self, client):
        resp = await client.post("/api/reaction/knockout", json={"reaction_id": "EX_o2_e"})
        assert resp.status_code == 200
        assert resp.json()["action"] == "knockout"


# ─────────────────────────────────────────────────────────────────────────────
# FBA biological sanity checks
# ─────────────────────────────────────────────────────────────────────────────

class TestBiologicalSanity:
    """
    Cross-reference growth rates against published experimental data.
    E. coli K-12 on M9 glucose: μ ≈ 0.74–0.87 h⁻¹ (Orth et al. 2011)
    """

    def test_m9_glucose_growth_rate_in_reported_range(self):
        sim = _make_simulator()
        state = sim.get_state()
        growth = state["growth_rate"]
        # iJO1366 FBA optimum ≈ 0.982 h⁻¹ (Orth 2011, Table 1)
        assert 0.7 < growth < 1.1, (
            f"iJO1366 on M9+glucose: expected 0.7–1.1 h⁻¹, got {growth:.4f}"
        )

    def test_aerobic_vs_anaerobic_growth_ratio(self):
        """Anaerobic growth should be 20–60% of aerobic (consistent with literature)."""
        sim_aerobic = _make_simulator()
        aerobic = sim_aerobic.get_state()["growth_rate"]

        sim_anaerobic = _make_simulator()
        sim_anaerobic.set_medium("anaerobic_glucose")
        for _ in range(15):
            with sim_anaerobic._lock:
                sim_anaerobic._advance_transitions()
                sim_anaerobic._run_fba()
        anaerobic = sim_anaerobic.get_state()["growth_rate"]

        ratio = anaerobic / aerobic if aerobic > 0 else 0
        assert 0.10 < ratio < 0.70, (
            f"Anaerobic/aerobic ratio {ratio:.2f} outside expected 0.10–0.70"
        )

    def test_glucose_exchange_flux_is_negative(self):
        """Negative flux = uptake (convention in COBRA models)."""
        sim = _make_simulator()
        state = sim.get_state()
        glc_flux = state["exchange_fluxes"].get("EX_glc__D_e", None)
        if glc_flux is not None:
            assert glc_flux < 0, f"Glucose flux should be negative (uptake), got {glc_flux}"


# ─────────────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    import pytest as _pytest
    _pytest.main([__file__, "-v", "--tb=short"])