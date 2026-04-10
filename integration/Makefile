.PHONY: help up down restart logs build health test test-routing test-schema test-e2e clean status

# Force Git Bash on Windows so Unix commands (sleep, curl, grep, seq) work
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

up: build ## Start the full combined stack (edge + ingestion)
	docker compose up -d
	@echo "Waiting for services to stabilize..."
	@ping -n 11 127.0.0.1 > /dev/null 2>&1 || true
	@$(MAKE) health || true
	@$(MAKE) flink-wait || true
	@echo ""
	@echo "═══════════════════════════════════════════"
	@echo " Integration stack is ready!"
	@echo " Edge Agent:  http://localhost:8686/health"
	@echo " Aggregator:  http://localhost:18686/health"
	@echo " Envoy:       http://localhost:9901/ready"
	@echo " Redpanda:    http://localhost:8080"
	@echo " ClickHouse:  http://localhost:8123"
	@echo " Flink:       http://localhost:8081"
	@echo " Prometheus:  http://localhost:9090"
	@echo "═══════════════════════════════════════════"

up-demo: build ## Start stack with OTel demo traffic generator
	docker compose --profile demo up -d
	@$(MAKE) health || true

down: ## Stop all services
	docker compose down

restart: down up ## Restart the full stack

logs: ## Tail logs from all services
	docker compose logs -f

logs-edge: ## Tail edge agent logs only
	docker compose logs -f vector-edge

logs-agg: ## Tail aggregator logs only
	docker compose logs -f vector-aggregator

status: ## Show service health status
	docker compose ps

health: ## Run health checks on all services
	@echo "═══════════════════════════════════════════"
	@echo " Integration Stack Health Check"
	@echo "═══════════════════════════════════════════"
	@echo ""
	@echo "── Edge Agent ──"
	@curl -sf http://localhost:8686/health > /dev/null 2>&1 && echo "  ✓ Vector Edge (8686)" || echo "  ✗ Vector Edge (8686)"
	@echo ""
	@echo "── Ingestion Layer ──"
	@curl -sf http://localhost:18686/health > /dev/null 2>&1 && echo "  ✓ Vector Aggregator (18686)" || echo "  ✗ Vector Aggregator (18686)"
	@curl -sf http://localhost:9901/ready > /dev/null 2>&1 && echo "  ✓ Envoy LB (9901)" || echo "  ✗ Envoy LB (9901)"
	@echo ""
	@echo "── Data Stores ──"
	@curl -sf http://localhost:9644/v1/cluster/health_overview > /dev/null 2>&1 && echo "  ✓ Redpanda (9644)" || echo "  ✗ Redpanda (9644)"
	@curl -sf http://localhost:8123/ping > /dev/null 2>&1 && echo "  ✓ ClickHouse (8123)" || echo "  ✗ ClickHouse (8123)"
	@echo ""
	@echo "── Stream Processing ──"
	@curl -sf http://localhost:8081/overview > /dev/null 2>&1 && echo "  ✓ Flink JobManager (8081)" || echo "  ✗ Flink JobManager (8081)"
	@echo ""
	@echo "── Monitoring ──"
	@curl -sf http://localhost:9090/-/healthy > /dev/null 2>&1 && echo "  ✓ Prometheus (9090)" || echo "  ✗ Prometheus (9090)"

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

test: ## Run ALL integration tests
	cd tests && $(PYTHON) -m pytest -v --tb=short

test-routing: ## Test edge-to-ingestion routing (hot/cold/dlq)
	cd tests && $(PYTHON) -m pytest test_edge_to_ingestion.py -v --tb=short

test-schema: ## Test PII masking & schema integrity
	cd tests && $(PYTHON) -m pytest test_pii_and_schema.py -v --tb=short

test-e2e: ## Test full pipeline health & performance
	cd tests && $(PYTHON) -m pytest test_full_pipeline.py -v --tb=short

test-quick: ## Run a quick smoke test (health + 1 routing test)
	cd tests && $(PYTHON) -m pytest test_full_pipeline.py::TestServiceHealth -v --tb=short
	cd tests && $(PYTHON) -m pytest test_edge_to_ingestion.py::TestEdgeToKafkaConnectivity::test_direct_aggregator_http_reaches_cold -v --tb=short

install-deps: ## Install Python test dependencies
	cd tests && pip install -r requirements.txt

clean: ## Remove all data and volumes
	docker compose down -v
	@echo "Cleaned integration volumes."
