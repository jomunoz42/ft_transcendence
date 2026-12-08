NAME := ft_transcendence
COMPOSE_FILE := docker-compose.yml
# docker compose v2 (plugin) if present, docker-compose v1 (standalone) otherwise
COMPOSE := $(shell docker compose version >/dev/null 2>&1 && echo "docker compose" || echo "docker-compose")
# Read the numeric published HTTPS port from .env for the manual login helper.
HTTPS_PORT ?= $(shell awk -F= '/^HTTPS_PORT=[0-9]+$$/ {port=$$2} END {print port ? port : 8443}' .env 2>/dev/null)

all: help

help:
	@printf "%s\n" "$(NAME) setup"
	@printf "%s\n" "  make up       Build, start and verify HTTPS"
	@printf "%s\n" "  make trust    Export public CA and verify HTTPS"
	@printf "%s\n" "  make down     Stop the application containers"
	@printf "%s\n" "  make logs     Follow application container logs"
	@printf "%s\n" "  make status   Show application container status"
	@printf "%s\n" "  make db-check Verify Postgres connects and persists across a restart"
	@printf "%s\n" "  make test     Run the backend test suite"
	@printf "%s\n" "  make migrate  Apply outstanding database migrations"
	@printf "%s\n" "  make db-reset DESTRUCTIVE: wipe the database volume and start empty"
	@printf "%s\n" "  make clean    Remove local object/dependency files"

check-compose:
	@test -f "$(COMPOSE_FILE)" || (printf "%s\n" "Missing $(COMPOSE_FILE)."; exit 1)

up: check-compose
	$(COMPOSE) -f "$(COMPOSE_FILE)" up -d --build
	$(MAKE) trust
	@printf "%s\n" "All services started; HTTPS verified."
	@sh scripts/trust-chrome.sh
	@printf "%s\n" "Application: https://myplaylist.localhost:$(HTTPS_PORT)/"

# Export the public CA only, then wait for verified HTTPS. Keep an existing
# certificate intact until the replacement has been successfully exported.
trust: check-compose
	@mkdir -p .scratch
	@set -e; tmp=$$(mktemp .scratch/caddy-root.XXXXXX); \
		trap 'rm -f "$$tmp"' EXIT; \
		for attempt in $$(seq 1 60); do \
			if $(COMPOSE) -f "$(COMPOSE_FILE)" exec -T caddy cat /data/caddy/pki/authorities/local/root.crt > "$$tmp" && test -s "$$tmp" && \
				curl --fail --silent --show-error --noproxy '*' --cacert "$$tmp" --connect-timeout 2 --max-time 5 -o /dev/null "https://myplaylist.localhost:$(HTTPS_PORT)/"; then \
				mv "$$tmp" .scratch/caddy-root.crt; \
				printf '%s\n' "Verified HTTPS: https://myplaylist.localhost:$(HTTPS_PORT)/" "Public CA: $$(pwd)/.scratch/caddy-root.crt" "Browser trust is separate; see docs/deployment.md." "Use make logs to follow service logs."; \
				exit 0; \
			fi; \
			sleep 1; \
		done; \
		echo "HTTPS bootstrap failed; inspect make status and make logs." >&2; exit 1

down: check-compose
	$(COMPOSE) -f "$(COMPOSE_FILE)" down

logs: check-compose
	$(COMPOSE) -f "$(COMPOSE_FILE)" logs -f

status: check-compose
	$(COMPOSE) -f "$(COMPOSE_FILE)" ps

# Wipes the database on purpose: drops the postgres_data volume, then brings
# Postgres back up empty. Run `make migrate` afterwards to recreate the schema.
db-reset: check-compose
	$(COMPOSE) -f "$(COMPOSE_FILE)" down -v
	$(COMPOSE) -f "$(COMPOSE_FILE)" up -d postgres

migrate: check-compose
	$(COMPOSE) -f "$(COMPOSE_FILE)" run --rm backend alembic upgrade head

login:
	@curl -i https://myplaylist.localhost:$(HTTPS_PORT)/api/v1/auth/login \
		-H "Content-type: application/json" \
		-c .cookies -b .cookies \
		-d '{\
				"email": "victor@example.com",\
				"password": "Music4ever!"\
			}'
	@echo "\
		\n\nUpdate the returned cookies inside your browser \n\
		\rF12 > Application > Cookies > Add the Name and Value"

sample: #down db-reset up migrate
	$(COMPOSE) -f "$(COMPOSE_FILE)" exec -T backend python -m app.sample

test: check-compose
	$(COMPOSE) -f "$(COMPOSE_FILE)" run --rm backend pytest

test_backend: check-compose
	$(COMPOSE) -f "$(COMPOSE_FILE)" run --rm backend pytest -s -k test_backend -vv

db-check: check-compose
	./database/db-check.sh

clean:
	find . -name '*.o' -delete
	find . -name '*.d' -delete

fclean: clean

re: fclean all

.PHONY: all help up trust down logs status test test_backend migrate db-reset db-check clean fclean re check-compose login sample
