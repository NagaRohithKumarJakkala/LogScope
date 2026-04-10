#!/bin/bash
# =============================================================================
# Ubuntu 24.04 LTS - Environment Setup Script
# Installs Docker, Docker Compose, and OpenSSL for the telemetry pipeline
# =============================================================================

set -e

echo "================================================"
echo " Sprint 1 - Ubuntu 24.04 Environment Setup"
echo "================================================"
echo ""

# -----------------------------------------------
# 1. Update system packages
# -----------------------------------------------
echo "[1/5] Updating system packages..."
sudo apt-get update -y
sudo apt-get upgrade -y

# -----------------------------------------------
# 2. Install prerequisites
# -----------------------------------------------
echo "[2/5] Installing prerequisites..."
sudo apt-get install -y \
    ca-certificates \
    curl \
    gnupg \
    lsb-release \
    openssl \
    git

# -----------------------------------------------
# 3. Install Docker Engine
# -----------------------------------------------
echo "[3/5] Installing Docker Engine..."

# Add Docker's official GPG key
sudo install -m 0755 -d /etc/apt/keyrings
if [ ! -f /etc/apt/keyrings/docker.gpg ]; then
    curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
    sudo chmod a+r /etc/apt/keyrings/docker.gpg
fi

# Add Docker repository
echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt-get update -y
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# -----------------------------------------------
# 4. Configure Docker for non-root usage
# -----------------------------------------------
echo "[4/5] Configuring Docker permissions..."
sudo usermod -aG docker $USER

# -----------------------------------------------
# 5. Verify installations
# -----------------------------------------------
echo "[5/5] Verifying installations..."
echo ""
echo "Docker version:"
docker --version
echo ""
echo "Docker Compose version:"
docker compose version
echo ""
echo "OpenSSL version:"
openssl version
echo ""
echo "Git version:"
git --version

echo ""
echo "================================================"
echo " Setup Complete!"
echo "================================================"
echo ""
echo "IMPORTANT: Log out and back in (or run 'newgrp docker')"
echo "           for Docker group permissions to take effect."
echo ""
echo "Next steps:"
echo "  1. cd vector-pipeline"
echo "  2. bash generate-certs.sh"
echo "  3. docker compose up -d"
echo "  4. docker logs -f vector-agent"
