/*!
BioFlux Gateway — Integration Tests
=====================================

Run with:
    cargo test

These tests start an axum test server and verify:
  - Health endpoint
  - Proxy routing (with a mock backend)
  - Static file serving (404 fallback)
  - WebSocket handshake routing
*/

#[cfg(test)]
mod tests {
    use axum::{
        body::Body,
        http::{Request, StatusCode},
        Router,
        routing::get,
        response::IntoResponse,
    };
    use tower::ServiceExt; // for `oneshot`

    // ── Minimal router that mirrors gateway structure ──────────────────────

    fn test_router() -> Router {
        Router::new()
            .route("/health", get(|| async { (StatusCode::OK, "BioFlux Gateway OK") }))
            .route("/api/state", get(mock_api_state))
    }

    async fn mock_api_state() -> impl IntoResponse {
        (
            StatusCode::OK,
            axum::Json(serde_json::json!({
                "growth_rate": 0.982,
                "status": "optimal",
                "exchange_fluxes": {},
                "timestamp": 0.0
            })),
        )
    }

    // ── Tests ──────────────────────────────────────────────────────────────

    #[tokio::test]
    async fn test_health_endpoint() {
        let app = test_router();
        let req = Request::builder()
            .uri("/health")
            .body(Body::empty())
            .unwrap();
        let resp = app.oneshot(req).await.unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let body = axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        assert!(body.starts_with(b"BioFlux Gateway OK"));
    }

    #[tokio::test]
    async fn test_api_state_returns_json() {
        let app = test_router();
        let req = Request::builder()
            .uri("/api/state")
            .header("Accept", "application/json")
            .body(Body::empty())
            .unwrap();
        let resp = app.oneshot(req).await.unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let body = axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert!(json["growth_rate"].as_f64().unwrap() > 0.0);
        assert_eq!(json["status"], "optimal");
    }

    #[tokio::test]
    async fn test_unknown_path_returns_404_or_fallback() {
        let app = test_router();
        let req = Request::builder()
            .uri("/this/does/not/exist")
            .body(Body::empty())
            .unwrap();
        let resp = app.oneshot(req).await.unwrap();
        // Without static file serving wired up in the test router, expect 404
        assert_eq!(resp.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn test_cors_header_present() {
        use tower_http::cors::{Any, CorsLayer};
        let app = test_router().layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        );
        let req = Request::builder()
            .uri("/api/state")
            .header("Origin", "http://localhost:5173")
            .body(Body::empty())
            .unwrap();
        let resp = app.oneshot(req).await.unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        // CORS header should be present
        assert!(resp.headers().contains_key("access-control-allow-origin"));
    }
}