#!/bin/bash
set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

CERTS_DIR="/etc/envoy/certs"
CA_CRT="$CERTS_DIR/ca.crt"
SERVER_CRT="$CERTS_DIR/server.crt"
SERVER_KEY="$CERTS_DIR/server.key"

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  Envoy TLS/mTLS Certificate Check"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

# Check if certificates exist
if [ -f "$CA_CRT" ] && [ -f "$SERVER_CRT" ] && [ -f "$SERVER_KEY" ]; then
    echo -e "${GREEN}✓${NC} TLS certificates found in $CERTS_DIR"
    echo ""
    
    # Validate certificate expiry
    EXPIRY=$(openssl x509 -in "$SERVER_CRT" -noout -enddate | cut -d= -f2)
    echo "  Server certificate valid until: $EXPIRY"
    echo ""
else
    echo -e "${YELLOW}⚠${NC}  TLS certificates not found. Generating..."
    echo ""
    
    # Create certs directory if it doesn't exist
    mkdir -p "$CERTS_DIR"
    
    echo "  Generating CA key..."
    openssl genrsa -out "$CERTS_DIR/ca.key" 2048 2>/dev/null
    
    echo "  Generating CA certificate..."
    openssl req -new -x509 -days 365 -key "$CERTS_DIR/ca.key" \
        -out "$CA_CRT" -subj "/CN=G17-CA" 2>/dev/null
    
    echo "  Generating server key..."
    openssl genrsa -out "$SERVER_KEY" 2048 2>/dev/null
    
    echo "  Creating server certificate signing request..."
    openssl req -new -key "$SERVER_KEY" -out "$CERTS_DIR/server.csr" \
        -subj "/CN=envoy" 2>/dev/null
    
    echo "  Signing server certificate..."
    openssl x509 -req -in "$CERTS_DIR/server.csr" \
        -CA "$CA_CRT" -CAkey "$CERTS_DIR/ca.key" \
        -CAcreateserial -out "$SERVER_CRT" -days 365 2>/dev/null
    
    echo "  Generating client key..."
    openssl genrsa -out "$CERTS_DIR/client.key" 2048 2>/dev/null
    
    echo "  Creating client certificate signing request..."
    openssl req -new -key "$CERTS_DIR/client.key" -out "$CERTS_DIR/client.csr" \
        -subj "/CN=collector-agent" 2>/dev/null
    
    echo "  Signing client certificate..."
    openssl x509 -req -in "$CERTS_DIR/client.csr" \
        -CA "$CA_CRT" -CAkey "$CERTS_DIR/ca.key" \
        -CAcreateserial -out "$CERTS_DIR/client.crt" -days 365 2>/dev/null
    
    # Clean up temporary files
    rm -f "$CERTS_DIR/server.csr" "$CERTS_DIR/client.csr"
    
    # Set proper permissions
    chmod 600 "$CERTS_DIR/ca.key" "$CERTS_DIR/server.key" "$CERTS_DIR/client.key"
    chmod 644 "$CERTS_DIR/ca.crt" "$CERTS_DIR/server.crt" "$CERTS_DIR/client.crt"
    
    echo -e "${GREEN}✓${NC} TLS certificates generated successfully"
    echo ""
    echo "  Certificates location: $CERTS_DIR/"
    echo "  - ca.crt (shared with collectors)"
    echo "  - client.crt, client.key (for mTLS)"
    echo ""
fi

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  Starting Envoy..."
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

# Run Envoy with the provided arguments
exec /usr/local/bin/envoy "$@"
