# Security Policy

BeWelcome v2 is an experimental Version 1 foundation and is **not production
ready**. We take security reports seriously and welcome responsible disclosure.

**No system can be guaranteed 100% secure.** This repository provides a
documented security baseline, automated tests and a static audit, plus honest
residual-risk documentation — not a security guarantee.

## Documentation

- [security/ARCHITECTURE.md](security/ARCHITECTURE.md) — main end-to-end ASCII
  security architecture map: edge/TLS, React, Fastify/auth pipeline, data zone,
  runtime, assurance and enforced-vs-open controls.
- [security/README.md](security/README.md) — overview, how to run checks,
  covered controls, residual risks and reporting instructions.
- [security/THREAT_MODEL.md](security/THREAT_MODEL.md) — assets, actors, trust
  boundaries, threats, mitigations and residual risks.
- [security/CHECKLIST.md](security/CHECKLIST.md) — actionable checklist with
  Done / Partial / Open status and file references.
- [security/nginx/README.md](security/nginx/README.md) — production TLS reverse
  proxy example and local HTTPS development override.

## Running the security checks

```bash
node security/tests/security-audit.mjs
cd backend && npm test && npm run typecheck && npm run build
cd ../frontend && npm test && npm run typecheck && npm run build
docker compose config >/dev/null
docker compose -f docker-compose.yml -f security/docker-compose.tls.yml config >/dev/null
```

## Reporting a vulnerability

Please **do not open a public issue** for a suspected security vulnerability.
Use the maintainers' private reporting channel:

> **[SECURITY CONTACT PLACEHOLDER — maintainers must configure a monitored
> private contact (for example a private email address or GitHub private
> vulnerability reporting) before production use.]**

No contact address is fabricated here. Until a monitored channel is
configured, report privately to the repository owner via their existing
private GitHub channel.

Please include:

- affected version/commit and component;
- description of the issue and potential impact;
- reproduction steps or proof of concept;
- any suggested remediation;
- whether you intend to disclose publicly and your preferred timeline.

## Scope and safe harbour

- Do not access, modify or exfiltrate other users' data, and do not perform
  denial-of-service, spam or destructive testing.
- Only test against systems you own or have explicit written permission to
  test; do not test the public internet or third-party deployments.
- Report findings privately and allow maintainers reasonable time to triage
  and fix before disclosure.
- Good-faith research that follows this policy will not be pursued by the
  maintainers; this is not a legal safe-harbour agreement.

## Known open items

Rate limiting/CAPTCHA, OAuth/mobile token flows, email delivery/outbox
handling, production secret management, backups, monitoring, WAF/DDoS
protection and an independent penetration test are not in place yet. See
[security/ARCHITECTURE.md](security/ARCHITECTURE.md) for the end-to-end map and
[security/CHECKLIST.md](security/CHECKLIST.md) for the full honest status.
