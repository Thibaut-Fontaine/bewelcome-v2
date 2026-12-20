# nginx / TLS guide

This folder contains two nginx configurations:

| File | Purpose |
|---|---|
| `bewelcome-tls.conf` | Production host nginx reverse-proxy example: port 80 ACME + 80→443 redirect, TLS 1.2/1.3, HSTS, security headers, static SPA serving from `/var/www/bewelcome`, `/api/` proxying to `127.0.0.1:3000`. |
| `bewelcome-tls-docker.conf` | Development-only TLS proxy used by `security/docker-compose.tls.yml` in front of the frontend (`frontend:8080`) and backend (`backend:3000`) containers on `https://localhost:9443`. |

The base local stack (`./start.sh`) stays plain HTTP on purpose and serves the
frontend with the hardened nginx config in `frontend/nginx.conf` (unprivileged
nginx on port 8080, security headers, CSP, request limits).

## Production (host nginx)

1. Build the frontend (`cd frontend && npm ci && npm run build`) and copy
   `frontend/dist/` to `/var/www/bewelcome`.
2. Replace `bewelcome.example.org` in `security/nginx/bewelcome-tls.conf` with
   your hostname and adjust the `ssl_certificate` / `ssl_certificate_key` paths
   if your certificates live elsewhere (the example assumes Let's Encrypt at
   `/etc/letsencrypt/live/bewelcome.example.org/`). No certificates or private
   keys belong in this repository.
3. Ensure `/var/www/acme` exists for HTTP-01 renewal challenges (or change the
   ACME location to your challenge method).
4. Install the file under `/etc/nginx/sites-available/` and link it into
   `/etc/nginx/sites-enabled/`, then run `sudo nginx -t` and reload nginx.
5. Run the backend with:
   - `SESSION_COOKIE_SECURE=true`
   - `ENABLE_HSTS=true`
   - `TRUST_PROXY=true` (only because it is behind this trusted proxy; keep
     the backend bound to `127.0.0.1`/private network)
   - preferably `SESSION_COOKIE_NAME=__Host-bw_session` and
     `REMEMBER_COOKIE_NAME=__Host-bw_remember` (requires `Secure`, `Path=/` and
     no `Domain`, all of which this app emits).

Note on `add_header` inheritance: nginx does not inherit `add_header` from the
`server` block into a `location` that defines its own `add_header`. The example
therefore repeats the security headers in `/api/` and `/assets/`. Keep that in
mind if you customize the config.

## Development HTTPS via Docker Compose

```bash
security/scripts/generate-dev-cert.sh
docker compose -f docker-compose.yml -f security/docker-compose.tls.yml config
docker compose -f docker-compose.yml -f security/docker-compose.tls.yml up --build -d
curl -k -I https://127.0.0.1:9443/
curl -k -i https://127.0.0.1:9443/api/v1/health
docker compose -f docker-compose.yml -f security/docker-compose.tls.yml down -v
```

The generator writes a self-signed certificate/key for `localhost` /
`127.0.0.1` into `security/certs/dev/` (gitignored, key mode 600). Browsers
will show a certificate warning: that is expected for a local self-signed dev
certificate. The override sets `SESSION_COOKIE_SECURE=true`, `ENABLE_HSTS=true`
and `TRUST_PROXY=true` on the backend and adds a `tls` service on
`127.0.0.1:9443`. It is additive: the default `./start.sh` flow on port 5173 is
unchanged.

If the `nginx:1.27-alpine` image cannot be pulled in your environment, the
production example can still be validated statically (or with any local nginx
using `nginx -t -c`), and `frontend/nginx.conf` is tested by the default stack.
