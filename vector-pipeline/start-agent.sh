#!/bin/sh
# =============================================================================
# start-agent.sh  —  One-command edge agent launcher
#
# Usage:
#   UPSTREAM_ADDRESS=192.168.1.50:9000 ./start-agent.sh
#
# Or just:
#   ./start-agent.sh          (defaults to dummy-lb:9000)
#
# Environment variables:
#   UPSTREAM_ADDRESS   host:port of the central backend  (default: dummy-lb:9000)
#   AGENT_LOG_LEVEL    Vector log verbosity              (default: info)
# =============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

UPSTREAM_ADDRESS="${UPSTREAM_ADDRESS:-dummy-lb:9000}"
TENANT_ID="${TENANT_ID:-default}"
AGENT_LOG_LEVEL="${AGENT_LOG_LEVEL:-info}"

echo "============================================"
echo "  Edge Agent Launcher"
echo "============================================"
echo "  Backend target : ${UPSTREAM_ADDRESS}"
echo "  Tenant ID      : ${TENANT_ID}"
echo "  Log level      : ${AGENT_LOG_LEVEL}"
echo "============================================"

# Export so Vector can interpolate ${UPSTREAM_ADDRESS} and ${TENANT_ID} inside vector.toml
export UPSTREAM_ADDRESS
export TENANT_ID
export VECTOR_LOG="${AGENT_LOG_LEVEL}"

# Create buffer directory if it doesn't exist
mkdir -p "${SCRIPT_DIR}/buffers"

# Start vector, loading both the main config and any dynamic configs
exec vector \
  --config "${SCRIPT_DIR}/vector.toml" \
  --config "${SCRIPT_DIR}/configs.d/*.toml" \
  --watch-config
