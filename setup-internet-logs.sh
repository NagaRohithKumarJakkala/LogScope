#!/bin/bash

# Internet Log Collection Setup Script
# This script sets up TLS/mTLS for internet-based log collection

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INGESTION_DIR="${SCRIPT_DIR}/ingestion-layer"
CERTS_DIR="${INGESTION_DIR}/certs"

echo "🔐 Internet Log Collection Setup"
echo "================================="
echo ""

# Step 1: Check if certs already exist
if [ -d "$CERTS_DIR" ] && [ -f "$CERTS_DIR/ca.crt" ]; then
    echo "✅ Certificates found in $CERTS_DIR"
    echo ""
else
    echo "❌ Certificates not found! Please run certificate generation first."
    exit 1
fi

# Step 2: Verify Envoy configuration
echo "Checking Envoy TLS configuration..."
if grep -q "transport_socket:" "$INGESTION_DIR/envoy/envoy.yaml"; then
    echo "✅ Envoy TLS configuration found"
else
    echo "⚠️  Warning: Envoy TLS configuration may be missing"
fi

# Step 3: Check docker-compose volumes
echo "Checking Docker Compose volumes..."
if grep -q "./certs:/etc/envoy/certs" "$INGESTION_DIR/docker-compose.yml"; then
    echo "✅ Certificate volume mount configured"
else
    echo "⚠️  Warning: Certificate volume mount may be missing"
fi

# Step 4: Prompt for server IP/domain
echo ""
echo "Network Configuration"
echo "====================="
read -p "Enter your server's public IP or domain (e.g., 192.168.1.100 or logs.example.com): " SERVER_ADDRESS

if [ -z "$SERVER_ADDRESS" ]; then
    echo "❌ Server address cannot be empty"
    exit 1
fi

# Step 5: Create environment file
echo ""
echo "Creating .env file for ingestion layer..."
cat > "$INGESTION_DIR/.env" << EOF
# Internet Ingestion Layer Configuration
ENVOY_LISTEN_PORT=443
ENVOY_ADMIN_PORT=9901
VECTOR_AGG_PORT=8686
VECTOR_AGG_GRPC_PORT=4317
VECTOR_HEALTH_PORT=8687

# Server address for collectors
SERVER_ADDRESS=$SERVER_ADDRESS

# Optional: Override broker if needed
# REDPANDA_BROKER=redpanda:9092
EOF

echo "✅ Created $INGESTION_DIR/.env"

# Step 6: Display next steps
echo ""
echo "📋 Next Steps:"
echo "=============="
echo ""
echo "1. Start the ingestion layer:"
echo "   cd $INGESTION_DIR && docker compose up -d"
echo ""
echo "2. Wait for services to be healthy (30-60 seconds)"
echo ""
echo "3. On remote collectors, create vector-collector.toml with:"
echo "   - uri = \"https://$SERVER_ADDRESS:443\""
echo "   - Copy certificates: ca.crt, client.crt, client.key"
echo ""
echo "4. Copy certificates to remote machines:"
echo "   scp $CERTS_DIR/ca.crt user@remote-machine:/etc/vector/certs/"
echo "   scp $CERTS_DIR/client.crt user@remote-machine:/etc/vector/certs/"
echo "   scp $CERTS_DIR/client.key user@remote-machine:/etc/vector/certs/"
echo ""
echo "5. Verify connectivity:"
echo "   curl -v https://$SERVER_ADDRESS:443 \\"
echo "     --cacert $CERTS_DIR/ca.crt \\"
echo "     --cert $CERTS_DIR/client.crt \\"
echo "     --key $CERTS_DIR/client.key"
echo ""
echo "For full details, see: INTERNET_LOG_COLLECTION_SETUP.md"
echo ""
