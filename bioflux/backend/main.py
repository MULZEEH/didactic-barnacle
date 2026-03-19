"""
BioFlux API Server — FastAPI application exposing the FBA simulator.

Endpoints
---------
GET  /api/state              — Current simulation state (JSON)
GET  /api/reactions          — Full reaction list with bounds
GET  /api/media              — Available medium presets
GET  /api/organism           — Organism metadata
POST /api/medium/{medium_id} — Switch cultivation medium
POST /api/reaction/bound     — Set arbitrary reaction bounds
POST /api/reaction/knockout  — Knock out a reaction
WS   /ws/state               — WebSocket streaming state every ~1 s

CORS is open to localhost for development; tighten for production.
"""

import asyncio
import json
import logging
import sys
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from simulator import BioFluxSimulator

# ---------------------------------------------------------------------------
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    stream=sys.stdout,
)
logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Shared simulator instance
# ---------------------------------------------------------------------------
simulator: BioFluxSimulator | None = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global simulator
    logger.info("Initialising BioFlux simulator…")
    simulator = BioFluxSimulator(organism_id="e_coli_iJO1366", tick_interval=1.0, transition_steps=12)
    simulator.start()
    yield
    logger.info("Shutting down simulator…")
    simulator.stop()


app = FastAPI(
    title="BioFlux API",
    description="FBA-based metabolic simulation REST + WebSocket API",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],   # Tighten in production
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Request / response models
# ---------------------------------------------------------------------------

class ReactionBoundRequest(BaseModel):
    reaction_id: str = Field(..., description="COBRA reaction ID, e.g. EX_glc__D_e")
    lower_bound: float = Field(..., description="mmol gDW⁻¹ h⁻¹")
    upper_bound: float = Field(..., description="mmol gDW⁻¹ h⁻¹")


class KnockoutRequest(BaseModel):
    reaction_id: str


# ---------------------------------------------------------------------------
# REST endpoints
# ---------------------------------------------------------------------------

@app.get("/api/state", tags=["Simulation"])
async def get_state():
    """Return the latest FBA solution snapshot."""
    return simulator.get_state()


@app.get("/api/reactions", tags=["Model"])
async def get_reactions():
    """Return all reactions with their current bounds."""
    return simulator.list_reactions()


@app.get("/api/media", tags=["Media"])
async def get_media():
    """Return all predefined cultivation media."""
    return simulator.list_media_presets()


@app.get("/api/organism", tags=["Model"])
async def get_organism():
    """Return organism metadata and model statistics."""
    return simulator.get_organism_info()


@app.post("/api/medium/{medium_id}", tags=["Simulation"])
async def set_medium(medium_id: str):
    """Switch to a predefined cultivation medium (gradual transition)."""
    try:
        simulator.set_medium(medium_id)
        return {"status": "queued", "medium_id": medium_id}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.post("/api/reaction/bound", tags=["Simulation"])
async def set_reaction_bound(req: ReactionBoundRequest):
    """Gradually adjust a reaction's flux bounds."""
    simulator.set_reaction_bound(req.reaction_id, req.lower_bound, req.upper_bound)
    return {"status": "queued", "reaction_id": req.reaction_id}


@app.post("/api/reaction/knockout", tags=["Simulation"])
async def knockout_reaction(req: KnockoutRequest):
    """Knock out a reaction (both bounds → 0) gradually."""
    simulator.knockout_reaction(req.reaction_id)
    return {"status": "queued", "reaction_id": req.reaction_id, "action": "knockout"}


# ---------------------------------------------------------------------------
# WebSocket — push state every second
# ---------------------------------------------------------------------------

@app.websocket("/ws/state")
async def ws_state(websocket: WebSocket):
    await websocket.accept()
    logger.info("WebSocket client connected: %s", websocket.client)
    try:
        while True:
            state = simulator.get_state()
            await websocket.send_text(json.dumps(state))
            await asyncio.sleep(1.0)
    except WebSocketDisconnect:
        logger.info("WebSocket client disconnected")
    except Exception as exc:
        logger.error("WebSocket error: %s", exc)


# ---------------------------------------------------------------------------

if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=False, log_level="info")