.PHONY: help up up-bundled-ml up-ml-pipeline down restart logs build test health status generate generate-demo clean flink-wait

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

FLINK_API_URL ?= http://localhost:8081
FLINK_DEPLOY_WAIT_SECONDS ?= 45

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-20s\033[0m %s\n", $$1, $$2}'

build: ## Build all Docker images
	docker compose build

up: build ## Start the complete IDOP platform (edge + ingestion + portal)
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
	@echo "   Aggregator API: http://localhost:8686/health"
	@echo "   Envoy Admin:    http://localhost:9901/ready"
	@echo ""
	@echo " ── Data Stores ──"
	@echo "   Redpanda UI:    http://localhost:$${REDPANDA_CONSOLE_HOST_PORT:-8080}"
	@echo "   ClickHouse:     http://localhost:8123"
	@echo "   Milvus:         localhost:$${MILVUS_PORT:-19530}"
	@echo ""
	@echo " ── Stream Processing ──"
	@echo "   Flink UI:       http://localhost:8081"
	@echo ""
	@echo " ── Monitoring ──"
	@echo "   Prometheus:     http://localhost:9090"
	@echo "   Grafana:        http://localhost:3000  (admin/admin)"
	@echo "   Alertmanager:   http://localhost:9093"
	@echo ""
	@echo " ── Frontend ──"
	@echo "   Portal:         http://localhost:7000"
	@echo ""
	@echo " Run 'make generate' to send test data through the pipeline"
	@echo "═══════════════════════════════════════════════════════════"

up-bundled-ml: build ## Start full platform including bundled ML services
	docker compose --profile bundled-ml up -d

up-ml-pipeline: ## Start standalone ML pipeline entity
	docker compose -f ml-pipeline/docker-compose.yml up -d --build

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
	@curl -sf http://localhost:8686/health > /dev/null 2>&1 && echo "  ✓ Vector Aggregator (8686)" || echo "  ✗ Vector Aggregator (8686)"
	@curl -sf http://localhost:9901/ready > /dev/null 2>&1 && echo "  ✓ Envoy LB (9901)" || echo "  ✗ Envoy LB (9901)"
	@echo ""
	@echo "── Data Stores ──"
	@curl -sf http://localhost:9644/v1/cluster/health_overview > /dev/null 2>&1 && echo "  ✓ Redpanda (9644)" || echo "  ✗ Redpanda (9644)"
	@curl -sf http://localhost:8123/ping > /dev/null 2>&1 && echo "  ✓ ClickHouse (8123)" || echo "  ✗ ClickHouse (8123)"
	@curl -sf http://localhost:$${MILVUS_HTTP_PORT:-9091}/healthz > /dev/null 2>&1 && echo "  ✓ Milvus ($${MILVUS_HTTP_PORT:-9091})" || echo "  ✗ Milvus ($${MILVUS_HTTP_PORT:-9091})"
	@echo ""
	@echo "── Stream Processing ──"
	@curl -sf http://localhost:8081/overview > /dev/null 2>&1 && echo "  ✓ Flink JobManager (8081)" || echo "  ✗ Flink JobManager (8081)"
	@echo ""
	@echo "── Monitoring ──"
	@curl -sf http://localhost:9090/-/healthy > /dev/null 2>&1 && echo "  ✓ Prometheus (9090)" || echo "  ✗ Prometheus (9090)"
	@curl -sf http://localhost:3000/api/health > /dev/null 2>&1 && echo "  ✓ Grafana (3000)" || echo "  ✗ Grafana (3000)"
	@curl -sf http://localhost:9093/-/healthy > /dev/null 2>&1 && echo "  ✓ Alertmanager (9093)" || echo "  ✗ Alertmanager (9093)"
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
