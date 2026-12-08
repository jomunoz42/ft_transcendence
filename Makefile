NAME := ft_transcendence
COMPOSE_FILE := docker-compose.yml
# docker compose v2 (plugin) if present, docker-compose v1 (standalone) otherwise
COMPOSE := $(shell docker compose version >/dev/null 2>&1 && echo "docker compose" || echo "docker-compose")
# Read the numeric published HTTPS port from .env for the manual login helper.
HTTPS_PORT ?= $(shell awk -F= '/^HTTPS_PORT=[0-9]+$$/ {port=$$2} END {print port ? port : 8443}' .env 2>/dev/null)

all: help

help:
	@printf "%s\n" "$(NAME) setup"
	@printf "%s\n" "  make up       Build and start the application"
	@printf "%s\n" "  make trust    Export the public Caddy CA and verify HTTPS"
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

# Export Caddy's public CA and verify HTTPS against it. The private key stays in
# the caddy_data volume. Browser trust is a manual import, printed at the end.
trust: check-compose
	@mkdir -p .scratch
	@tmp=$$(mktemp .scratch/caddy-root.XXXXXX); trap 'rm -f "$$tmp"' EXIT; \
	for i in $$(seq 1 60); do \
		if $(COMPOSE) -f "$(COMPOSE_FILE)" exec -T caddy cat /data/caddy/pki/authorities/local/root.crt > "$$tmp" 2>/dev/null && test -s "$$tmp" && \
			curl -sf --noproxy '*' --resolve myplaylist.localhost:$(HTTPS_PORT):127.0.0.1 --cacert "$$tmp" --max-time 5 -o /dev/null "https://myplaylist.localhost:$(HTTPS_PORT)/"; then \
			mv "$$tmp" .scratch/caddy-root.crt; \
			printf '%s\n' "HTTPS verified: https://myplaylist.localhost:$(HTTPS_PORT)/" \
				"Public CA:      $$(pwd)/.scratch/caddy-root.crt" \
				"Import it once in Chrome: chrome://certificate-manager" \
				"  > Local certificates > Custom > Installed by you > Trusted certificates > Import" \
				"Then restart Chrome. Follow logs with: make logs"; \
			exit 0; \
		fi; \
		sleep 1; \
	done; \
	echo "HTTPS check failed; inspect make status and make logs." >&2; exit 1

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