#!/usr/bin/env bash
# One-command launcher for the BeWelcome v2 local stack.
#
# Usage:
#   ./start.sh                  build images, start db + backend + frontend, open app
#   ./start.sh --no-open        start the stack without opening a browser
#   ./start.sh stop             stop the stack (keep database data)
#   ./start.sh stop --volumes   stop the stack and DELETE the database volume
#   ./start.sh logs             follow logs from all services
#   ./start.sh help             show this help
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

APP_URL="http://127.0.0.1:5173"
OPEN_URL="${APP_URL}/"
API_URL="http://127.0.0.1:3000/api/v1/health"
READY_TIMEOUT_SECONDS="${READY_TIMEOUT_SECONDS:-120}"
COMPOSE=()

usage() {
  cat <<'EOF'
Usage:
  ./start.sh                  Build images, start db + backend + frontend, and open the app
  ./start.sh --no-open        Start the stack without opening a browser
  ./start.sh stop             Stop the stack (keep database data)
  ./start.sh stop --volumes   Stop the stack and DELETE the database volume
  ./start.sh logs             Follow logs from all services
  ./start.sh help             Show this help

Options:
  --no-open                   Do not open the app in the default browser after startup

Environment:
  NO_OPEN=1                   Disable browser auto-open after startup
  BROWSER=<command>           Command used to open the app (overrides desktop detection)
  READY_TIMEOUT_SECONDS=<n>   Readiness timeout in seconds (default: 120)

After a successful start the app is opened in the default desktop browser
(xdg-open on Linux, open on macOS, wslview/cmd.exe on WSL). Browser auto-open
is skipped when no browser launcher or desktop session is available; the stack
stays up and the URL is printed.
EOF
}

die() {
  echo "Error: $*" >&2
  exit 1
}

require_docker() {
  if ! command -v docker >/dev/null 2>&1; then
    cat >&2 <<'EOF'
Error: Docker is not installed (or not on your PATH).

Install Docker Desktop (https://www.docker.com/products/docker-desktop/)
or Docker Engine (https://docs.docker.com/engine/install/), then run ./start.sh again.
EOF
    exit 1
  fi

  if ! docker info >/dev/null 2>&1; then
    cat >&2 <<'EOF'
Error: Cannot reach the Docker daemon.

Make sure Docker is running and your user can access it:
- open Docker Desktop, or start the service (e.g. `sudo systemctl start docker`);
- if needed, add your user to the `docker` group and log in again.
Then run ./start.sh again.
EOF
    exit 1
  fi

  if docker compose version >/dev/null 2>&1; then
    COMPOSE=(docker compose)
  elif command -v docker-compose >/dev/null 2>&1 && docker-compose version >/dev/null 2>&1; then
    COMPOSE=(docker-compose)
  else
    cat >&2 <<'EOF'
Error: Docker Compose is not available.

Install Docker Compose v2 (https://docs.docker.com/compose/install/) or use a
Docker Desktop installation that includes `docker compose`, then try again.
EOF
    exit 1
  fi
}

http_ok() {
  local url="$1"
  if command -v curl >/dev/null 2>&1; then
    curl -fsS -o /dev/null --max-time 5 "$url" >/dev/null 2>&1
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O /dev/null --timeout=5 "$url" >/dev/null 2>&1
  else
    return 127
  fi
}

wait_until_ready() {
  local deadline=$((SECONDS + READY_TIMEOUT_SECONDS))
  local api_ok=false
  local web_ok=false

  printf 'Waiting for backend and frontend to be reachable (up to %ss)' "$READY_TIMEOUT_SECONDS"
  while true; do
    api_ok=false
    web_ok=false
    if http_ok "$API_URL"; then api_ok=true; fi
    if http_ok "$APP_URL"; then web_ok=true; fi

    if [[ "$api_ok" == true && "$web_ok" == true ]]; then
      printf ' ready!\n'
      return 0
    fi

    if (( SECONDS >= deadline )); then
      printf '\n\n'
      echo "Error: the stack did not become ready within ${READY_TIMEOUT_SECONDS}s." >&2
      echo "  Backend health ($API_URL): $([[ "$api_ok" == true ]] && echo reachable || echo unreachable)" >&2
      echo "  Frontend ($APP_URL): $([[ "$web_ok" == true ]] && echo reachable || echo unreachable)" >&2
      echo >&2
      echo "--- ${COMPOSE[*]} ps ---" >&2
      "${COMPOSE[@]}" ps >&2 || true
      echo >&2
      echo "--- ${COMPOSE[*]} logs (last 100 lines) ---" >&2
      "${COMPOSE[@]}" logs --tail=100 >&2 || true
      return 1
    fi

    printf '.'
    sleep 2
  done
}

show_diagnostics() {
  echo >&2
  echo "--- ${COMPOSE[*]} ps ---" >&2
  "${COMPOSE[@]}" ps >&2 || true
  echo >&2
  echo "--- ${COMPOSE[*]} logs (last 100 lines) ---" >&2
  "${COMPOSE[@]}" logs --tail=100 >&2 || true
}

open_browser() {
  local url="$1"
  local -a launcher=()
  local uname_s
  local is_wsl=false

  if [[ "$no_open" == true ]]; then
    echo "Browser auto-open skipped (--no-open / NO_OPEN)."
    return 0
  fi

  uname_s="$(uname -s 2>/dev/null || echo unknown)"
  if [[ "$uname_s" == "Linux" ]] && grep -qiE 'microsoft|wsl' /proc/version 2>/dev/null; then
    is_wsl=true
  fi

  # Explicit BROWSER override: split on whitespace without eval so arguments
  # (and paths) are passed literally to the launcher.
  if [[ -n "${BROWSER:-}" ]]; then
    read -r -a launcher <<< "$BROWSER"
  fi

  if [[ ${#launcher[@]} -eq 0 ]]; then
    if [[ "$is_wsl" == true ]]; then
      if command -v wslview >/dev/null 2>&1; then
        launcher=(wslview)
      elif command -v cmd.exe >/dev/null 2>&1; then
        launcher=(cmd.exe /c start "")
      fi
    fi
  fi

  if [[ ${#launcher[@]} -eq 0 ]]; then
    case "$uname_s" in
      Darwin)
        if command -v open >/dev/null 2>&1; then
          launcher=(open)
        fi
        ;;
      MINGW*|MSYS*|CYGWIN*)
        if command -v cmd.exe >/dev/null 2>&1; then
          launcher=(cmd.exe /c start "")
        fi
        ;;
    esac
  fi

  # Fallback for Linux and WSL systems with an X/Wayland session.
  if [[ ${#launcher[@]} -eq 0 ]] && command -v xdg-open >/dev/null 2>&1; then
    launcher=(xdg-open)
  fi

  if [[ ${#launcher[@]} -eq 0 ]]; then
    echo "Note: no browser launcher found. Open $url manually when ready."
    return 0
  fi

  # Only auto-open a GUI browser when a desktop session looks available.
  # An explicit BROWSER override or WSL (Windows browser) is honored as-is.
  if [[ -z "${BROWSER:-}" && "$is_wsl" != true ]]; then
    case "$uname_s" in
      Linux|MINGW*|MSYS*|CYGWIN*)
        if [[ -z "${DISPLAY:-}" && -z "${WAYLAND_DISPLAY:-}" ]]; then
          echo "Note: no desktop session detected (DISPLAY/WAYLAND_DISPLAY unset). Open $url manually."
          return 0
        fi
        ;;
    esac
  fi

  echo "Opening $url in your browser..."
  if command -v nohup >/dev/null 2>&1; then
    nohup "${launcher[@]}" "$url" >/dev/null 2>&1 &
  else
    "${launcher[@]}" "$url" >/dev/null 2>&1 &
  fi
  disown 2>/dev/null || true
  return 0
}

no_open=false
if [[ "${NO_OPEN:-}" == "1" || "${NO_OPEN:-}" == "true" || "${NO_OPEN:-}" == "yes" ]]; then
  no_open=true
fi
command_name=""
remove_volumes=false

for arg in "$@"; do
  case "$arg" in
    --no-open)
      no_open=true
      ;;
    start|stop|logs|help|-h|--help)
      if [[ -n "$command_name" ]]; then
        usage >&2
        die "Unexpected argument: $arg"
      fi
      command_name="$arg"
      ;;
    --volumes|-v)
      if [[ "$command_name" == "stop" ]]; then
        remove_volumes=true
      elif [[ -z "$command_name" ]]; then
        usage >&2
        die "Unknown command: $arg"
      else
        usage >&2
        die "Unknown option for '$command_name': $arg"
      fi
      ;;
    *)
      if [[ -z "$command_name" ]]; then
        usage >&2
        die "Unknown command: $arg"
      fi
      usage >&2
      die "Unknown option for '$command_name': $arg"
      ;;
  esac
done
command_name="${command_name:-start}"

case "$command_name" in
  start)
    require_docker
    if ! command -v curl >/dev/null 2>&1 && ! command -v wget >/dev/null 2>&1; then
      die "curl or wget is required to check that the stack is ready. Install one of them and try again."
    fi

    echo "Building images and starting BeWelcome v2 (db, backend, frontend)..."
    echo "The first run installs Node dependencies inside Docker and can take a few minutes."

    if ! "${COMPOSE[@]}" up --build -d; then
      echo >&2
      echo "Error: '${COMPOSE[*]} up --build -d' failed." >&2
      show_diagnostics
      exit 1
    fi

    if ! wait_until_ready; then
      echo >&2
      echo "The stack was left running for inspection. Stop it with ./start.sh stop" >&2
      exit 1
    fi

    cat <<EOF

BeWelcome v2 is up and running!

  App:                    $APP_URL
  API health:             $API_URL
  API health (frontend):  $APP_URL/api/v1/health

The database starts empty (no seed data). On your first visit, open
$APP_URL/signup to create the first account.

Database migrations run automatically when the backend container starts.
Follow logs: ./start.sh logs
Stop:        ./start.sh stop
EOF

    open_browser "$OPEN_URL"
    ;;

  stop)
    require_docker

    if [[ "$remove_volumes" == true ]]; then
      echo "Stopping BeWelcome v2 and deleting the database volume..."
      "${COMPOSE[@]}" down -v
      echo "Stack stopped and database volume deleted."
    else
      echo "Stopping BeWelcome v2 (keeping database data)..."
      "${COMPOSE[@]}" down
      echo "Stack stopped. Database data remains in the 'bewelcome_db_data' volume."
    fi
    ;;

  logs)
    require_docker
    "${COMPOSE[@]}" logs -f
    ;;

  help|-h|--help)
    usage
    ;;

  *)
    usage >&2
    die "Unknown command: $command_name"
    ;;
esac
