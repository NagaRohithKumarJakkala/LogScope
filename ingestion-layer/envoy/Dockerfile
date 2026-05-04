# Pin to a specific patch release — avoid floating `:v1.30-latest` tag (supply-chain risk)
FROM envoyproxy/envoy:v1.30.4

# Install curl and openssl for healthchecks and TLS cert generation (run as root before USER switch)
RUN apt-get update && apt-get install -y --no-install-recommends curl openssl && rm -rf /var/lib/apt/lists/*

# Copy configuration and validate it at build time (fail-fast on bad YAML)
COPY envoy.yaml /etc/envoy/envoy.yaml
RUN envoy --mode validate -c /etc/envoy/envoy.yaml

# Copy entrypoint script that generates certs if missing
COPY entrypoint.sh /
RUN chmod +x /entrypoint.sh

# Ingestion listener + admin API
EXPOSE 15001 15002

# Create certs directory with proper permissions
RUN mkdir -p /etc/envoy/certs && chmod 755 /etc/envoy/certs

HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
    CMD curl -sf http://127.0.0.1:15002/ready || exit 1

# Run entrypoint as root (needed for cert generation), it will exec Envoy
ENTRYPOINT ["/entrypoint.sh"]
CMD ["-c", "/etc/envoy/envoy.yaml", "--log-level", "info"]
