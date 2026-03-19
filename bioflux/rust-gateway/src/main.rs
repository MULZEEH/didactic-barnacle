/*!
BioFlux Gateway — Rust (Axum) reverse-proxy + WebSocket bridge.

Architecture
─────────────
  Browser ──→ :3000  (this gateway)
                │
                ├── GET /           → serve frontend/dist/  (static files)
                ├── /api/          → proxy to Python API at :8000
                └── /ws/state       → WebSocket proxy to Python WS at :8000

Rationale for a Rust gateway
──────────────────────────────
• Single binary deployment (no Node runtime needed in production).
• Zero-copy WebSocket proxying with tokio.
• Middleware: CORS headers, structured tracing, easy rate-limiting later.
• The Python FBA server can run isolated without CORS/TLS concerns.
*/

use anyhow::Result;
use axum::{
    body::Body,
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        State,
    },
    http::{Request, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Router,
};
use clap::Parser;
use futures_util::{SinkExt, StreamExt};
use reqwest::Client;
use std::{net::SocketAddr, sync::Arc};
use tokio::net::TcpStream;
use tokio_tungstenite::{connect_async, MaybeTlsStream, WebSocketStream};
use tower_http::{
    cors::{Any, CorsLayer},
    services::ServeDir,
    trace::TraceLayer,
};
use tracing::{error, info, warn};

// ─────────────────────────────────────────────────────────────────────────────
// CLI config
// ─────────────────────────────────────────────────────────────────────────────

#[derive(Parser, Debug)]
#[command(author, version, about = "BioFlux reverse-proxy gateway")]
struct Cli {
    /// Address to listen on
    #[arg(long, default_value = "0.0.0.0:3000")]
    listen: SocketAddr,

    /// Python FBA backend base URL
    #[arg(long, default_value = "http://127.0.0.1:8000")]
    backend: String,

    /// Directory of compiled frontend assets
    #[arg(long, default_value = "./frontend/dist")]
    static_dir: String,
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared application state
// ─────────────────────────────────────────────────────────────────────────────

#[derive(Clone)]
struct AppState {
    backend_url: Arc<String>,
    http_client: Client,
}

// ─────────────────────────────────────────────────────────────────────────────
// Entry point
// ─────────────────────────────────────────────────────────────────────────────

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::from_default_env()
                .add_directive("bioflux_gateway=debug".parse()?)
                .add_directive("tower_http=info".parse()?),
        )
        .init();

    let cli = Cli::parse();
    info!("BioFlux Gateway starting — listen={} backend={}", cli.listen, cli.backend);

    let state = AppState {
        backend_url: Arc::new(cli.backend.clone()),
        http_client: Client::builder()
            .timeout(std::time::Duration::from_secs(30))
            .build()?,
    };

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    // Build WS proxy URL: http → ws, https → wss
    let ws_backend = cli
        .backend
        .replacen("http://", "ws://", 1)
        .replacen("https://", "wss://", 1);
    let ws_backend = Arc::new(ws_backend);

    let app = Router::new()
        // WebSocket proxy
        .route(
            "/ws/state",
            get({
                let ws_backend = ws_backend.clone();
                move |ws: WebSocketUpgrade| {
                    let ws_backend = ws_backend.clone();
                    async move {
                        ws.on_upgrade(move |socket| handle_ws(socket, ws_backend))
                    }
                }
            }),
        )
        // REST API proxy (catch-all under /api)
        .route("/api/*path", axum::routing::any(proxy_handler))
        .route("/api/", axum::routing::any(proxy_handler))
        // Health check
        .route("/health", get(health_handler))
        // Serve compiled frontend (SPA fallback)
        .fallback_service(
            ServeDir::new(&cli.static_dir)
                .append_index_html_on_directories(true)
                .fallback(ServeDir::new(&cli.static_dir).append_index_html_on_directories(true)),
        )
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(cli.listen).await?;
    info!("Listening on http://{}", cli.listen);
    axum::serve(listener, app).await?;
    Ok(())
}

// ─────────────────────────────────────────────────────────────────────────────
// Health check
// ─────────────────────────────────────────────────────────────────────────────

async fn health_handler() -> impl IntoResponse {
    (StatusCode::OK, "BioFlux Gateway OK")
}

// ─────────────────────────────────────────────────────────────────────────────
// HTTP reverse proxy
// ─────────────────────────────────────────────────────────────────────────────

async fn proxy_handler(State(state): State<AppState>, req: Request<Body>) -> Response {
    let path_and_query = req
        .uri()
        .path_and_query()
        .map(|pq| pq.as_str())
        .unwrap_or("/");

    let target_url = format!("{}{}", state.backend_url, path_and_query);
    info!("Proxying {} {} → {}", req.method(), path_and_query, target_url);

    // Forward method, headers, body
    let method = req.method().clone();
    let headers = req.headers().clone();
    let body_bytes = match axum::body::to_bytes(req.into_body(), usize::MAX).await {
        Ok(b) => b,
        Err(e) => {
            error!("Failed to read request body: {}", e);
            return (StatusCode::BAD_GATEWAY, "Failed to read body").into_response();
        }
    };

    let mut proxy_req = state
        .http_client
        .request(method, &target_url)
        .body(body_bytes);

    // Forward relevant headers
    for (name, value) in headers.iter() {
        let n = name.as_str().to_lowercase();
        if n == "content-type" || n == "accept" || n == "authorization" {
            proxy_req = proxy_req.header(name, value);
        }
    }

    match proxy_req.send().await {
        Ok(resp) => {
            let status = resp.status();
            let headers = resp.headers().clone();
            let body = resp.bytes().await.unwrap_or_default();

            let mut response = Response::new(Body::from(body));
            *response.status_mut() = status;
            for (k, v) in headers.iter() {
                response.headers_mut().insert(k, v.clone());
            }
            response
        }
        Err(e) => {
            error!("Proxy request failed: {}", e);
            (
                StatusCode::BAD_GATEWAY,
                format!("Backend unreachable: {}", e),
            )
                .into_response()
        }
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// WebSocket proxy — bridge browser ↔ Python backend
// ─────────────────────────────────────────────────────────────────────────────

async fn handle_ws(browser_socket: WebSocket, ws_backend: Arc<String>) {
    let backend_ws_url = format!("{}/ws/state", ws_backend);
    info!("WS proxy: connecting to backend at {}", backend_ws_url);

    let backend_conn = match connect_async(&backend_ws_url).await {
        Ok((ws, _)) => ws,
        Err(e) => {
            error!("Failed to connect to backend WS: {}", e);
            return;
        }
    };

    info!("WS proxy: backend connected, bridging…");

    let (mut browser_tx, mut browser_rx) = browser_socket.split();
    let (mut backend_tx, mut backend_rx) = backend_conn.split();

    // Backend → Browser
    let fwd = tokio::spawn(async move {
        while let Some(msg) = backend_rx.next().await {
            match msg {
                Ok(tokio_tungstenite::tungstenite::Message::Text(text)) => {
                    if browser_tx.send(Message::Text(text.into())).await.is_err() {
                        break;
                    }
                }
                Ok(tokio_tungstenite::tungstenite::Message::Close(_)) => break,
                Err(e) => {
                    warn!("Backend WS error: {}", e);
                    break;
                }
                _ => {}
            }
        }
    });

    // Browser → Backend (control messages: medium switches, etc.)
    let rev = tokio::spawn(async move {
        while let Some(msg) = browser_rx.next().await {
            match msg {
                Ok(Message::Text(text)) => {
                    if backend_tx
                        .send(tokio_tungstenite::tungstenite::Message::Text(
                            text.to_string().into(),
                        ))
                        .await
                        .is_err()
                    {
                        break;
                    }
                }
                Ok(Message::Close(_)) => break,
                Err(e) => {
                    warn!("Browser WS error: {}", e);
                    break;
                }
                _ => {}
            }
        }
    });

    // Wait for either side to close
    tokio::select! {
        _ = fwd => info!("Backend WS closed"),
        _ = rev => info!("Browser WS closed"),
    }
}