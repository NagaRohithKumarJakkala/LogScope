# Pin to a specific patch release — avoid floating `:v1.30-latest` tag (supply-chain risk)
FROM envoyproxy/envoy:v1.30.4

# Base image already includes the tooling needed to run Envoy.

# Copy Envoy configuration
COPY envoy.yaml /etc/envoy/envoy.yaml
RUN envoy --mode validate -c /etc/envoy/envoy.yaml

# Copy entrypoint script
COPY entrypoint.sh /
RUN chmod +x /entrypoint.sh

# Ingestion listener + admin API
EXPOSE 15001 15002

# Create certs directory with proper permissions
RUN mkdir -p /etc/envoy/certs && chmod 755 /etc/envoy/certs

HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
    CMD bash -lc 'exec 3<>/dev/tcp/127.0.0.1/15002; printf "GET /ready HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n" >&3; head -n 1 <&3 | grep -q "200"'

# Run entrypoint as root, it will exec Envoy
ENTRYPOINT ["/entrypoint.sh"]
CMD ["-c", "/etc/envoy/envoy.yaml", "--log-level", "info"]
