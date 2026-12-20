#!/usr/bin/env bash
# Generates a self-signed development certificate for the optional local TLS
# Compose override (security/docker-compose.tls.yml). The output directory is
# gitignored; never use this certificate in production.
#
# Usage: security/scripts/generate-dev-cert.sh
#        [CERT_DIR=security/certs/dev] security/scripts/generate-dev-cert.sh
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."

CERT_DIR="${CERT_DIR:-security/certs/dev}"
if [[ "$CERT_DIR" = /* ]]; then
  OUT_DIR="$CERT_DIR"
else
  OUT_DIR="$PWD/$CERT_DIR"
fi

if ! command -v openssl >/dev/null 2>&1; then
  echo "Error: openssl is required to generate the development certificate." >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
umask 077

KEY_FILE="$OUT_DIR/privkey.pem"
CERT_FILE="$OUT_DIR/fullchain.pem"

openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 365 \
  -keyout "$KEY_FILE" \
  -out "$CERT_FILE" \
  -subj "/CN=localhost" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" \
  >/dev/null 2>&1

chmod 600 "$KEY_FILE"
chmod 644 "$CERT_FILE"

echo "Generated self-signed development certificate:"
echo "  certificate: $CERT_DIR/fullchain.pem"
echo "  private key: $CERT_DIR/privkey.pem (gitignored; development only)"
