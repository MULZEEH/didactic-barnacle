FROM rust:1.86-slim AS builder
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends \
    pkg-config libssl-dev \
    && rm -rf /var/lib/apt/lists/*
COPY Cargo.toml Cargo.lock* ./
COPY src ./src
RUN cargo build --release
 
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/target/release/bioflux-gateway /usr/local/bin/
COPY static /app/static
 
EXPOSE 3000
CMD ["bioflux-gateway", \
     "--listen", "0.0.0.0:3000", \
     "--backend", "http://fba-backend:8000", \
     "--static-dir", "/app/static"]