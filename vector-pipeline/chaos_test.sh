#!/bin/bash
# =============================================================================
# Chaos Test Script - Simulates Network Partition
# Tests fault tolerance: disk buffer engagement and zero data loss
# =============================================================================

set -e

echo "================================================"
echo " Chaos Engineering Test - Network Partition"
echo "================================================"
echo ""

# Step 1: Verify pipeline is running
echo "[1/5] Verifying pipeline is running..."
if ! docker ps | grep -q "vector-agent"; then
    echo "ERROR: Vector agent is not running. Start with: docker compose up -d"
    exit 1
fi

if ! docker ps | grep -q "dummy-lb"; then
    echo "ERROR: Dummy LB is not running. Start with: docker compose up -d"
    exit 1
fi

echo "  -> All containers running."
echo ""

# Step 2: Check initial vector memory state
echo "[2/5] Checking initial memory state..."
docker stats vector-agent --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}"
echo ""

# Step 3: Simulate network failure
echo "[3/5] Simulating network failure (stopping dummy-lb)..."
docker stop dummy-lb
echo "  -> dummy-lb stopped. Vector should activate memory buffer."
echo ""

echo "  Waiting 15 seconds for buffer to fill..."
sleep 60

# Step 4: Check buffer during outage
echo "[4/5] Checking buffer during outage..."
echo "  Vector container stats:"
docker stats vector-agent --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}"
echo ""

# Step 5: Restore network
echo "[5/5] Restoring network (starting dummy-lb)..."
docker start dummy-lb
echo "  -> dummy-lb restored. Vector should flush buffered data."
echo ""

sleep 10

echo "  Checking dummy-lb logs for flushed data..."
docker logs dummy-lb --tail 20
echo ""

echo "================================================"
echo " Chaos Test Complete"
echo "================================================"
echo ""
echo "Verification Checklist:"
echo "  [ ] Disk buffer grew during outage"
echo "  [ ] No data was lost (check dummy-lb logs)"
echo "  [ ] Vector memory stayed under 512MB"
echo "  [ ] Memory usage grew during outage (buffered in RAM)"
echo ""
echo "Run 'docker ps' to confirm no unexpected restarts."
