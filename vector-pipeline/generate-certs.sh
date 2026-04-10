#!/bin/bash
# =============================================================================
# mTLS Certificate Generation Script
# Generates CA, Server, and Client certificates for mutual TLS
# =============================================================================

set -e

CERT_DIR="./certs"
DAYS=365
KEY_SIZE=2048

echo "================================================"
echo " mTLS Certificate Generation"
echo "================================================"

# Create certs directory if it doesn't exist
mkdir -p "$CERT_DIR"

# -----------------------------------------------
# 1. Generate Certificate Authority (CA)
# -----------------------------------------------
echo "[1/3] Generating Certificate Authority (CA)..."

openssl genrsa -out "$CERT_DIR/ca.key" $KEY_SIZE 2>/dev/null

openssl req -x509 -new -nodes \
    -key "$CERT_DIR/ca.key" \
    -sha256 \
    -days $DAYS \
    -out "$CERT_DIR/ca.crt" \
    -subj "/C=US/ST=State/L=City/O=Sprint1-G17/OU=Telemetry/CN=Telemetry-CA"

echo "  -> CA certificate generated: $CERT_DIR/ca.crt"

# -----------------------------------------------
# 2. Generate Server Certificate (for dummy-lb)
# -----------------------------------------------
echo "[2/3] Generating Server certificate (dummy-lb)..."

openssl genrsa -out "$CERT_DIR/server.key" $KEY_SIZE 2>/dev/null

openssl req -new \
    -key "$CERT_DIR/server.key" \
    -out "$CERT_DIR/server.csr" \
    -subj "/C=US/ST=State/L=City/O=Sprint1-G17/OU=Server/CN=dummy-lb"

# Create SAN extension for hostname matching
cat > "$CERT_DIR/server_ext.cnf" <<EOF
authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage=digitalSignature,nonRepudiation,keyEncipherment,dataEncipherment
subjectAltName=@alt_names

[alt_names]
DNS.1 = dummy-lb
DNS.2 = localhost
IP.1 = 127.0.0.1
EOF

openssl x509 -req \
    -in "$CERT_DIR/server.csr" \
    -CA "$CERT_DIR/ca.crt" \
    -CAkey "$CERT_DIR/ca.key" \
    -CAcreateserial \
    -out "$CERT_DIR/server.crt" \
    -days $DAYS \
    -sha256 \
    -extfile "$CERT_DIR/server_ext.cnf"

echo "  -> Server certificate generated: $CERT_DIR/server.crt"

# -----------------------------------------------
# 3. Generate Client Certificate (for Vector)
# -----------------------------------------------
echo "[3/3] Generating Client certificate (Vector)..."

openssl genrsa -out "$CERT_DIR/client.key" $KEY_SIZE 2>/dev/null

openssl req -new \
    -key "$CERT_DIR/client.key" \
    -out "$CERT_DIR/client.csr" \
    -subj "/C=US/ST=State/L=City/O=Sprint1-G17/OU=Client/CN=vector-agent"

openssl x509 -req \
    -in "$CERT_DIR/client.csr" \
    -CA "$CERT_DIR/ca.crt" \
    -CAkey "$CERT_DIR/ca.key" \
    -CAcreateserial \
    -out "$CERT_DIR/client.crt" \
    -days $DAYS \
    -sha256

echo "  -> Client certificate generated: $CERT_DIR/client.crt"

# -----------------------------------------------
# Cleanup CSR files
# -----------------------------------------------
rm -f "$CERT_DIR"/*.csr "$CERT_DIR"/*.cnf "$CERT_DIR"/*.srl

echo ""
echo "================================================"
echo " Certificates generated successfully!"
echo "================================================"
echo ""
echo "Files in $CERT_DIR/:"
ls -la "$CERT_DIR/"
echo ""
echo "CA cert:     $CERT_DIR/ca.crt"
echo "Server cert: $CERT_DIR/server.crt"
echo "Server key:  $CERT_DIR/server.key"
echo "Client cert: $CERT_DIR/client.crt"
echo "Client key:  $CERT_DIR/client.key"
