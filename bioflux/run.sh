#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────
# BioFlux — launch script
# Usage:
#   ./run.sh          # build frontend + start stack
#   ./run.sh --no-build   # skip frontend build (faster restart)
#   ./run.sh --down       # tear down containers
# ─────────────────────────────────────────────────────────────────

set -euo pipefail

# ── Config ────────────────────────────────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_DIR="$SCRIPT_DIR/logs"
LOG_FILE="$LOG_DIR/bioflux_$(date +%Y%m%d_%H%M%S).log"
FRONTEND_DIR="$SCRIPT_DIR/frontend"

# ── Colors ────────────────────────────────────────────────────────
GREEN="\033[0;32m"
YELLOW="\033[1;33m"
RED="\033[0;31m"
CYAN="\033[0;36m"
DIM="\033[2m"
RESET="\033[0m"

# ── Logging ───────────────────────────────────────────────────────
mkdir -p "$LOG_DIR"

log() {
    local level="$1"; shift
    local msg="$*"
    local ts
    ts="$(date '+%Y-%m-%d %H:%M:%S')"

    # Write plain text to log file
    echo "[$ts] [$level] $msg" >> "$LOG_FILE"

    # Write coloured output to terminal
    case "$level" in
        INFO)  echo -e "${GREEN}[INFO]${RESET}  ${ts}  $msg" ;;
        WARN)  echo -e "${YELLOW}[WARN]${RESET}  ${ts}  $msg" ;;
        ERROR) echo -e "${RED}[ERROR]${RESET} ${ts}  $msg" ;;
        STEP)  echo -e "\n${CYAN}══ $msg${RESET}" ;;
        DIM)   echo -e "${DIM}         $msg${RESET}" ;;
    esac
}

# Redirect all command output to both terminal (dimmed) and log file
run_logged() {
    local label="$1"; shift
    log INFO "Running: $label"
    # tee to log, prefix each line for terminal readability
    "$@" 2>&1 | while IFS= read -r line; do
        echo "[$label] $line" >> "$LOG_FILE"
        echo -e "${DIM}  │ $line${RESET}"
    done
    return "${PIPESTATUS[0]}"
}

# ── Argument parsing ──────────────────────────────────────────────
BUILD_FRONTEND=true
TEAR_DOWN=false

for arg in "$@"; do
    case "$arg" in
        --no-build) BUILD_FRONTEND=false ;;
        --down)     TEAR_DOWN=true ;;
        --help|-h)
            echo "Usage: $0 [--no-build] [--down]"
            echo "  (no args)    Build frontend + start full stack via Docker Compose"
            echo "  --no-build   Skip npm install/build (use existing dist/)"
            echo "  --down       Stop and remove containers"
            exit 0
            ;;
        *) log WARN "Unknown argument: $arg" ;;
    esac
done

# ── Header ────────────────────────────────────────────────────────
echo -e "${CYAN}"
echo "  ██████╗ ██╗ ██████╗ ███████╗██╗     ██╗   ██╗██╗  ██╗"
echo "  ██╔══██╗██║██╔═══██╗██╔════╝██║     ██║   ██║╚██╗██╔╝"
echo "  ██████╔╝██║██║   ██║█████╗  ██║     ██║   ██║ ╚███╔╝ "
echo "  ██╔══██╗██║██║   ██║██╔══╝  ██║     ██║   ██║ ██╔██╗ "
echo "  ██████╔╝██║╚██████╔╝██║     ███████╗╚██████╔╝██╔╝ ██╗"
echo "  ╚═════╝ ╚═╝ ╚═════╝ ╚═╝     ╚══════╝ ╚═════╝ ╚═╝  ╚═╝"
echo -e "${RESET}"
log INFO "Log file: $LOG_FILE"

# ── Tear down ─────────────────────────────────────────────────────
if $TEAR_DOWN; then
    log STEP "Tearing down containers"
    run_logged "docker-compose" docker compose -f "$SCRIPT_DIR/docker-compose.yml" down
    log INFO "Done."
    exit 0
fi

# ── Preflight checks ──────────────────────────────────────────────
log STEP "Preflight checks"

check_cmd() {
    if command -v "$1" &>/dev/null; then
        log INFO "$1 found: $(command -v "$1")"
    else
        log ERROR "$1 not found — please install it and retry."
        exit 1
    fi
}

check_cmd docker
check_cmd node
check_cmd npm

NODE_VER=$(node --version | sed 's/v//')
NODE_MAJOR=$(echo "$NODE_VER" | cut -d. -f1)
if (( NODE_MAJOR < 18 )); then
    log ERROR "Node.js >=18 required (found v$NODE_VER). Run: nvm use 20"
    exit 1
fi
log INFO "Node.js v$NODE_VER — OK"

# ── Frontend build ────────────────────────────────────────────────
if $BUILD_FRONTEND; then
    log STEP "Building frontend"

    log INFO "npm install"
    run_logged "npm-install" npm --prefix "$FRONTEND_DIR" install

    log INFO "npm run build"
    run_logged "npm-build" npm --prefix "$FRONTEND_DIR" run build

    if [[ ! -f "$SCRIPT_DIR/rust-gateway/static/index.html" ]]; then
        log ERROR "Build succeeded but rust-gateway/static/index.html not found — check vite.config.ts outDir"
        exit 1
    fi
    log INFO "Frontend build complete → rust-gateway/static/"
else
    log WARN "--no-build: skipping frontend build, using existing dist/"
    if [[ ! -d "$FRONTEND_DIR/dist" ]]; then
        log ERROR "dist/ not found — run without --no-build at least once."
        exit 1
    fi
fi

# ── Docker Compose ────────────────────────────────────────────────
log STEP "Starting Docker Compose stack"
log INFO "This may take a while on first run (downloading images, compiling Rust...)"

# Build images then start; stream logs to both file and terminal
docker compose -f "$SCRIPT_DIR/docker-compose.yml" up --build 2>&1 | while IFS= read -r line; do
    ts="$(date '+%Y-%m-%d %H:%M:%S')"
    echo "[$ts] [compose] $line" >> "$LOG_FILE"

    # Highlight key events in terminal
    if echo "$line" | grep -qiE "error|failed|exception"; then
        echo -e "${RED}  │ $line${RESET}"
    elif echo "$line" | grep -qiE "warn"; then
        echo -e "${YELLOW}  │ $line${RESET}"
    elif echo "$line" | grep -qiE "started|running|healthy|listening|uvicorn"; then
        echo -e "${GREEN}  │ $line${RESET}"
    else
        echo -e "${DIM}  │ $line${RESET}"
    fi
done

log INFO "Stack stopped. Full log saved to: $LOG_FILE"