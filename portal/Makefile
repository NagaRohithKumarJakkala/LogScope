.PHONY: help up down restart logs build health clean status

# Use Git Bash on Windows so Unix shell syntax works in recipes
ifeq ($(OS),Windows_NT)
    SHELL := C:/PROGRA~1/Git/bin/bash.exe
endif

INGESTION_COMPOSE := ../ingestion-layer/docker-compose.yml

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-20s\033[0m %s\n", $$1, $$2}'

build: ## Build the portal Docker image
	docker compose build

up: build ## Start the developer portal (ingestion layer must be running)
	@docker network inspect ingestion-layer_ingestion-net >/dev/null 2>&1 || \
		{ echo "ERROR: ingestion-layer network not found. Start the ingestion layer first: cd ../ingestion-layer && make up"; exit 1; }
	docker compose up -d

down: ## Stop the developer portal
	docker compose down

restart: down up ## Restart the portal

logs: ## Tail portal logs
	docker compose logs -f

status: ## Show portal service status
	docker compose ps

health: ## Check portal health
	@curl -sf http://localhost:7000/health && echo " Portal is healthy" || echo " Portal is not responding"

clean: ## Remove portal container and image
	docker compose down --rmi local
