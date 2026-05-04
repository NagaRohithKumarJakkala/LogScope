.PHONY: help up up-bundled-ml up-demo down restart logs build test health status generate generate-demo clean flink-wait logs-edge logs-agg logs-portal

#
#  ══════════════════════════════════════════════════════════════════════════════
#  IDOP - Makefile for Complete Platform Orchestration
#  Intelligence-Driven Observability Platform
#  ══════════════════════════════════════════════════════════════════════════════
#
#  This Makefile orchestrates the full IDOP ecosystem:
#    • Vector Pipeline (Edge Agent) - Telemetry normalization & PII masking
#    • Ingestion Layer - Aggregation, routing, stream processing (Flink)
#    • ML Pipeline - Embeddings, anomaly detection, vector DB (Milvus)
#    • Frontend - Developer portal for observability
#
#  Docker Compose Structure:
#    Root docker-compose.yml includes:
#      - vector-pipeline/docker-compose.yml
#      - ingestion-layer/docker-compose.yml
#      - ml-pipeline/docker-compose.yml
#      - frontend/docker-compose.yml
#
#  All services run on shared network (idop-net) with unified volumes
#
# ══════════════════════════════════════════════════════════════════════════════
#

# Force Git Bash on Windows so Unix commands work
ifeq ($(OS),Windows_NT)
    SHELL := C:/PROGRA~1/Git/bin/bash.exe
    .SHELLFLAGS := -c
endif

ifeq ($(OS),Windows_NT)
    PYTHON ?= python
else
    PYTHON ?= python3
endif

FLINK_API_URL ?= http://localhost:15013
FLINK_DEPLOY_WAIT_SECONDS ?= 45

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-20s\033[0m %s\n", $$1, $$2}'

build: ## Build all Docker images
	docker compose build

up: build ## Start the complete IDOP platform (edge + ingestion + ML + frontend)
	docker compose up -d
	@echo "Waiting for services to stabilize..."
	@ping -n 11 127.0.0.1 > /dev/null 2>&1 || sleep 10
	@$(MAKE) health || true
	@$(MAKE) flink-wait || true
	@echo ""
	@echo "═══════════════════════════════════════════════════════════"
	@echo " IDOP Platform is ready!"
	@echo "═══════════════════════════════════════════════════════════"
	@echo ""
	@echo " ── Edge Agent ──"
	@echo "   OTLP gRPC:     localhost:4317"
	@echo "   OTLP HTTP:     localhost:4318"
	@echo "   Edge API:      http://localhost:8688/health"
	@echo ""
	@echo " ── Ingestion Layer ──"
	@echo "   Aggregator API: http://localhost:15003/health"
	@echo "   Envoy Admin:    http://localhost:15002/ready"
	@echo ""
	@echo " ── Data Stores ──"
	@echo "   Redpanda UI:    http://localhost:15010"
	@echo "   ClickHouse:     http://localhost:15011"
	@echo "   Milvus:         localhost:$${MILVUS_PORT:-19530}"
	@echo ""
	@echo " ── Stream Processing ──"
	@echo "   Flink UI:       http://localhost:15013"
	@echo ""
	@echo " ── Monitoring ──"
	@echo "   Prometheus:     http://localhost:15014"
	@echo "   Grafana:        http://localhost:15015  (admin/admin)"
	@echo "   Alertmanager:   http://localhost:15016"
	@echo ""
	@echo " ── Frontend ──"
	@echo "   Portal:         http://localhost:7000"
	@echo ""
	@echo " Run 'make generate' to send test data through the pipeline"
	@echo "═══════════════════════════════════════════════════════════"

up-bundled-ml: build ## Start full platform including bundled ML services
	docker compose --profile bundled-ml up -d
	@$(MAKE) health || true

up-demo: build ## Start platform with OTel demo traffic generator
	docker compose --profile demo up -d
	@$(MAKE) health || true

down: ## Stop all services
	docker compose down

restart: down up ## Restart the full platform

logs: ## Tail logs from all services
	docker compose logs -f

logs-edge: ## Tail edge agent logs only
	docker compose logs -f vector-edge

logs-agg: ## Tail aggregator logs only
	docker compose logs -f vector-aggregator

logs-portal: ## Tail portal logs only
	docker compose logs -f portal

status: ## Show service health status
	docker compose ps

health: ## Run health checks on all services
	@echo "═══════════════════════════════════════════════════════════"
	@echo " IDOP Platform Health Check"
	@echo "═══════════════════════════════════════════════════════════"
	@echo ""
	@echo "── Edge Agent ──"
	@curl -sf http://localhost:8688/health > /dev/null 2>&1 && echo "  ✓ Vector Edge (8688)" || echo "  ✗ Vector Edge (8688)"
	@echo ""
	@echo "── Ingestion Layer ──"
	@curl -sf http://localhost:15003/health > /dev/null 2>&1 && echo "  ✓ Vector Aggregator (15003)" || echo "  ✗ Vector Aggregator (15003)"
	@curl -sf http://localhost:15002/ready > /dev/null 2>&1 && echo "  ✓ Envoy LB (15002)" || echo "  ✗ Envoy LB (15002)"
	@echo ""
	@echo "── Data Stores ──"
	@curl -sf http://localhost:15009/v1/cluster/health_overview > /dev/null 2>&1 && echo "  ✓ Redpanda (15009)" || echo "  ✗ Redpanda (15009)"
	@curl -sf http://localhost:15011/ping > /dev/null 2>&1 && echo "  ✓ ClickHouse (15011)" || echo "  ✗ ClickHouse (15011)"
	@curl -sf http://localhost:$${MILVUS_HTTP_PORT:-9091}/healthz > /dev/null 2>&1 && echo "  ✓ Milvus ($${MILVUS_HTTP_PORT:-9091})" || echo "  ✗ Milvus ($${MILVUS_HTTP_PORT:-9091})"
	@echo ""
	@echo "── Stream Processing ──"
	@curl -sf http://localhost:15013/overview > /dev/null 2>&1 && echo "  ✓ Flink JobManager (15013)" || echo "  ✗ Flink JobManager (15013)"
	@echo ""
	@echo "── Monitoring ──"
	@curl -sf http://localhost:15014/-/healthy > /dev/null 2>&1 && echo "  ✓ Prometheus (15014)" || echo "  ✗ Prometheus (15014)"
	@curl -sf http://localhost:15015/api/health > /dev/null 2>&1 && echo "  ✓ Grafana (15015)" || echo "  ✗ Grafana (15015)"
	@curl -sf http://localhost:15016/-/healthy > /dev/null 2>&1 && echo "  ✓ Alertmanager (15016)" || echo "  ✗ Alertmanager (15016)"
	@echo ""
	@echo "── Frontend ──"
	@curl -sf http://localhost:7000/health > /dev/null 2>&1 && echo "  ✓ Portal (7000)" || echo "  ✗ Portal (7000)"

flink-wait: ## Wait for Flink job to reach RUNNING state
	@echo "Waiting for Flink job to reach RUNNING state..."
	@for i in $$(seq 1 $(FLINK_DEPLOY_WAIT_SECONDS)); do \
		RUNNING=$$(curl -sf "$(FLINK_API_URL)/jobs/overview" 2>/dev/null | grep -o '"state":"RUNNING"' | wc -l | tr -d ' '); \
		if [ "$$RUNNING" -gt 0 ]; then \
			echo "  ✓ Flink job is RUNNING."; \
			exit 0; \
		fi; \
		sleep 1; \
	done; \
	echo "  ✗ No RUNNING Flink job after $(FLINK_DEPLOY_WAIT_SECONDS)s" >&2

generate: ## Generate test data: Edge Agent → Ingestion → ClickHouse → Portal
	$(PYTHON) scripts/generate-e2e-data.py

generate-demo: ## Generate larger dataset with multiple tenants
	$(PYTHON) scripts/generate-e2e-data.py --multi-tenant --count 50000

test: ## Run ingestion layer integration tests
	cd ingestion-layer/tests && $(PYTHON) -m pytest -v --tb=short

clean: ## Remove all containers and volumes
	docker compose down -v
