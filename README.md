# didactic-barnacle

# BioFlux — Metabolic Flux Simulator

A full-stack web application for interactive **Flux Balance Analysis (FBA)** of genome-scale metabolic models, starting with *Escherichia coli* K-12 (iJO1366) and designed for easy organism expansion.

```
Browser (TypeScript/React)
      │  WebSocket + REST
      ▼
Rust Gateway (Axum)          ← port 3000
  ├─ /           → static frontend (dist/)
  ├─ /api/*      → proxy to Python backend
  └─ /ws/state   → WebSocket bridge
      │
      ▼
Python FBA Backend (FastAPI + COBRApy)   ← port 8000
  └─ BioFluxSimulator (threaded FBA loop, gradual transitions)
```

---

## Scientific Background

### Flux Balance Analysis (FBA)

FBA is a constraint-based mathematical approach to analysing the flow of metabolites through a metabolic network. Given:

- A **stoichiometric matrix** S (m metabolites × n reactions)
- **Flux bounds** [lbⱼ, ubⱼ] for each reaction j (encoding thermodynamics and medium)
- An **objective function** (maximise biomass production)

FBA solves the linear programme:

```
maximise   cᵀ · v
subject to S · v = 0      (steady-state mass balance)
           lb ≤ v ≤ ub    (capacity / thermodynamic constraints)
```

The solution v* gives the predicted flux through every reaction, and the objective value gives the **maximum growth rate** μ (h⁻¹).

### Key References

| Topic | Citation |
|---|---|
| FBA review | Orth, J.D., Thiele I., Palsson B.Ø. (2010) *What is flux balance analysis?* Nature Biotechnology **28**, 245–248. [doi:10.1038/nbt.1614](https://doi.org/10.1038/nbt.1614) |
| COBRApy | Ebrahim A. et al. (2013) *COBRApy: COnstraints-Based Reconstruction and Analysis for Python.* BMC Systems Biology **7**, 74. [doi:10.1186/1752-0509-7-74](https://doi.org/10.1186/1752-0509-7-74) |
| iJO1366 model | Orth J.D. et al. (2011) *A comprehensive genome-scale reconstruction of Escherichia coli metabolism — 2011.* Mol Syst Biol **7**, 535. [doi:10.1038/msb.2011.65](https://doi.org/10.1038/msb.2011.65) |
| E. coli growth physiology | Bren A. et al. (2016) *Glucose becomes one of the worst carbon sources for E. coli on poor nitrogen sources due to suboptimal levels of cAMP.* Sci Rep **6**, 24834. |

### iJO1366 Model Statistics

| Property | Value |
|---|---|
| Reactions | 2,583 |
| Metabolites | 1,805 |
| Genes | 1,367 |
| Compartments | 3 (cytoplasm, periplasm, extracellular) |
| Predicted μ on M9+glucose | ~0.982 h⁻¹ |
| Experimental μ on M9+glucose | 0.74–0.87 h⁻¹ |

### Gradual Adaptation

When the user changes the medium or modifies reaction bounds, the simulator interpolates bounds linearly over 12 simulation ticks (≈ 12 seconds). This mimics the biological **adaptation lag** that bacteria experience when transitioning between conditions — though the real mechanisms (gene expression changes, enzyme turnover) are far more complex. See:

> Basan M. et al. (2020) *Resource allocation and metabolism: the search for governing principles.* Current Opinion in Microbiology **55**, 35–44.

---

## Project Structure

```
bioflux/
├── backend/
│   ├── simulator.py        # COBRApy FBA engine + organism registry
│   ├── main.py             # FastAPI REST + WebSocket server
│   ├── requirements.txt
│   ├── Dockerfile
│   └── test_backend.py     # pytest suite (unit + integration + biology)
│
├── rust-gateway/
│   ├── src/
│   │   ├── main.rs         # Axum gateway (proxy + WS bridge + static files)
│   │   └── tests.rs        # Rust integration tests
│   ├── Cargo.toml
│   └── Dockerfile
│
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── GrowthGauge.tsx     # Animated SVG radial gauge
│   │   │   ├── GrowthChart.tsx     # Recharts time-series
│   │   │   ├── MediaPanel.tsx      # Medium preset selector
│   │   │   ├── ReactionEditor.tsx  # Exchange reaction bound editor
│   │   │   └── ExchangeFluxes.tsx  # Flux bar heatmap
│   │   ├── hooks/
│   │   │   └── useSimulation.ts    # WebSocket + REST hooks
│   │   ├── lib/
│   │   │   └── api.ts              # Typed API client
│   │   ├── types/index.ts
│   │   ├── App.tsx
│   │   └── main.tsx
│   ├── package.json
│   ├── vite.config.ts
│   ├── vitest.config.ts
│   ├── index.html
│   ├── tsconfig.node.json
│   └── tsconfig.json
│
└── docker-compose.yml
```

---

## Getting Started

### Prerequisites

- Python 3.11+
- Rust 1.85+ (`rustup`)
- Node.js 20+
- `glpk` or `coinor-cbc` solver: `brew install glpk` / `apt install glpk-utils coinor-cbc`

### 1 — Python backend

```bash
cd backend
pip install -r requirements.txt
python main.py
# → http://localhost:8000
# → docs at http://localhost:8000/docs
```

**Run backend tests:**
```bash
pip install pytest pytest-asyncio httpx
pytest test_backend.py -v
```

### 2 — Frontend (development)

```bash
cd frontend
npm install
npm run dev
# → http://localhost:5173  (proxies /api and /ws to :8000)
```

**Run frontend tests:**
```bash
npm test
```

### 3 — Rust gateway (production)

```bash
# Build frontend first
cd frontend && npm run build   # outputs to ../rust-gateway/static/

cd ../rust-gateway
cargo run -- --listen 0.0.0.0:3000 --backend http://localhost:8000
# → http://localhost:3000
```

**Run Rust tests:**
```bash
cargo test
```

### 4 — Docker Compose (full stack)

```bash
# Build frontend
cd frontend && npm run build
cd ..

docker-compose up --build
# App at http://localhost:3000
```

---

## Adding a New Organism

1. **Register** in `backend/simulator.py` → `ORGANISM_REGISTRY`:
   ```python
   "s_cerevisiae_yeast8": {
       "display_name": "Saccharomyces cerevisiae (Yeast8)",
       "cobra_model_id": "yeast8",        # any COBRA-compatible ID or file path
       "biomass_reaction": "r_2111",
       "default_medium": "YPD",
       "description": "Yeast8 genome-scale model (2,742 reactions).",
       "reference": "Lu et al. 2019, PLOS Comput Biol",
   },
   ```

2. **Add medium presets** if needed in `MEDIA_PRESETS`.

3. **Instantiate** the simulator with the new organism ID:
   ```python
   simulator = BioFluxSimulator(organism_id="s_cerevisiae_yeast8")
   ```

4. No frontend changes needed — the UI is fully data-driven.

---

## API Reference

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/state` | Current FBA solution (growth rate, fluxes) |
| `GET` | `/api/organism` | Organism metadata + model stats |
| `GET` | `/api/reactions` | All reactions with current bounds |
| `GET` | `/api/media` | Available medium presets |
| `POST` | `/api/medium/{id}` | Switch medium (gradual transition) |
| `POST` | `/api/reaction/bound` | Set reaction bounds (body: `{reaction_id, lower_bound, upper_bound}`) |
| `POST` | `/api/reaction/knockout` | Knock out reaction (body: `{reaction_id}`) |
| `WS` | `/ws/state` | Real-time state stream (JSON, ~1 Hz) |

Interactive docs: **http://localhost:8000/docs**

to remove the environment:

docker-compose down --rmi all --volumes

then rerun the run.sh script