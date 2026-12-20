#!/usr/bin/env node
/**
 * Dependency-free repository security baseline audit.
 *
 * Usage: node security/tests/security-audit.mjs
 *
 * This is a static guardrail, not a penetration test and not a guarantee that
 * the application is secure. It exits non-zero when a baseline check fails.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const results = [];
let failures = 0;

function check(name, fn) {
  try {
    const detail = fn();
    results.push({ ok: true, name, detail: detail || '' });
  } catch (error) {
    failures += 1;
    results.push({
      ok: false,
      name,
      detail: error instanceof Error ? error.message : String(error),
    });
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function read(relPath) {
  const full = path.join(repoRoot, relPath);
  assert(existsSync(full), `missing required file: ${relPath}`);
  return readFileSync(full, 'utf8');
}

function mustContain(relPath, needles) {
  const content = read(relPath);
  for (const needle of needles) {
    assert(
      content.includes(needle),
      `${relPath} must contain ${JSON.stringify(needle)}`,
    );
  }
}

function gitFiles(args) {
  const output = execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' });
  return output.split('\0').filter(Boolean);
}

function trackedFiles() {
  return gitFiles(['ls-files', '-z']);
}

function nonIgnoredFiles() {
  return gitFiles(['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
}

function parseComposeServices(text) {
  const services = {};
  let inServices = false;
  let current = null;
  let lines = [];
  const flush = () => {
    if (current) services[current] = lines.join('\n');
  };
  for (const line of text.split('\n')) {
    if (/^services:\s*$/.test(line)) {
      inServices = true;
      continue;
    }
    if (inServices && /^\S/.test(line)) {
      flush();
      current = null;
      inServices = false;
      continue;
    }
    if (!inServices) continue;
    const match = /^  ([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (match) {
      flush();
      current = match[1];
      lines = [];
    } else if (current) {
      lines.push(line);
    }
  }
  flush();
  return services;
}

function portMappings(block) {
  const ports = [];
  for (const line of block.split('\n')) {
    const match = /^\s*-\s*["']?([^"'\s]+:\d+)["']?\s*$/.exec(line);
    if (match && /^\S+:\d+$/.test(match[1])) ports.push(match[1]);
  }
  return ports;
}

// ---------------------------------------------------------------------------
// 1. Secrets, environment files, certificates
// ---------------------------------------------------------------------------
check('No tracked .env files, certificates, private keys, or high-confidence secrets', () => {
  const tracked = trackedFiles();
  const forbiddenEnv = tracked.filter(
    (file) => /(^|\/)\.env($|\.)/.test(file) && !file.endsWith('.env.example'),
  );
  assert(forbiddenEnv.length === 0, `tracked env file(s): ${forbiddenEnv.join(', ')}`);

  const forbiddenCert = tracked.filter(
    (file) =>
      /(^|\/)security\/certs\//.test(file) ||
      /\.(pem|key|crt|p12|pfx|jks)$/i.test(file),
  );
  assert(forbiddenCert.length === 0, `tracked certificate/key file(s): ${forbiddenCert.join(', ')}`);

  const privateKeyPattern = new RegExp(
    [
      '-----BEGIN ',
      '(?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?',
      'PRIVATE KEY-----',
    ].join(''),
  );
  const secretPatterns = [
    ['private key block', privateKeyPattern],
    ['GitHub personal access token', /ghp_[A-Za-z0-9]{36}/],
    ['GitHub fine-grained token', /github_pat_[A-Za-z0-9_]{20,}/],
    ['AWS access key id', /AKIA[0-9A-Z]{16}/],
    ['Slack token', /xox[baprs]-[A-Za-z0-9-]{10,}/],
    ['Google API key', /AIza[0-9A-Za-z_-]{35}/],
    ['OpenAI-style secret key', /sk-[A-Za-z0-9]{32,}/],
  ];

  const findings = [];
  for (const relPath of nonIgnoredFiles()) {
    const full = path.join(repoRoot, relPath);
    if (!existsSync(full) || !statSync(full).isFile()) continue;
    if (statSync(full).size > 1_048_576) continue;
    const content = readFileSync(full);
    if (content.includes(0)) continue; // binary
    const text = content.toString('utf8');
    for (const [label, pattern] of secretPatterns) {
      if (pattern.test(text)) findings.push(`${relPath} (${label})`);
    }
  }
  assert(findings.length === 0, `possible secret(s): ${findings.join(', ')}`);
  return `${tracked.length} tracked files checked`;
});

check('.gitignore covers env files, dependencies, build output, logs and certificates', () => {
  const ignore = read('.gitignore');
  const lines = ignore.split('\n').map((line) => line.trim());
  for (const pattern of [
    '.env',
    '.env.*',
    '!.env.example',
    'node_modules/',
    'dist/',
    'coverage/',
    '*.log',
    'security/certs/',
    '*.pem',
    '*.key',
  ]) {
    assert(lines.includes(pattern), `.gitignore missing pattern ${pattern}`);
  }
});

// ---------------------------------------------------------------------------
// 2. Container and Compose hardening
// ---------------------------------------------------------------------------
check('Dockerfiles run the runtime as non-root', () => {
  for (const dockerfile of ['backend/Dockerfile', 'frontend/Dockerfile']) {
    const content = read(dockerfile);
    const finalStart = content.lastIndexOf('\nFROM ');
    assert(finalStart !== -1, `${dockerfile} has no FROM stage`);
    const finalStage = content.slice(finalStart);
    const fromLine = /^\s*FROM\s+(\S+)/m.exec(finalStage);
    assert(fromLine, `${dockerfile} final stage FROM missing`);
    assert(!/^\s*USER\s+(root|0)(?::|\s|$)/m.test(finalStage), `${dockerfile} final stage uses USER root`);
    const userMatch = /^\s*USER\s+(\S+)/m.exec(finalStage);
    if (userMatch) {
      assert(!['root', '0', '0:0'].includes(userMatch[1]), `${dockerfile} runs as root`);
    } else {
      assert(
        /unprivileged/i.test(fromLine[1]) || /nginx-unprivileged/.test(fromLine[1]),
        `${dockerfile} final stage must set a non-root USER or use an unprivileged base image`,
      );
    }
  }
  mustContain('backend/Dockerfile', ['USER node', 'ENV NODE_ENV=production']);
  mustContain('frontend/Dockerfile', ['nginxinc/nginx-unprivileged', 'EXPOSE 8080']);
  return 'backend USER node; frontend nginx-unprivileged on 8080';
});

check('Docker Compose services are hardened and bound to loopback', () => {
  const compose = read('docker-compose.yml');
  const services = parseComposeServices(compose);
  for (const name of ['db', 'backend', 'frontend']) {
    assert(services[name], `compose service ${name} missing`);
    const block = services[name];
    assert(
      /no-new-privileges:true|no-new-privileges:\s*true/.test(block),
      `${name} must set security_opt no-new-privileges:true`,
    );
    assert(/healthcheck:/.test(block), `${name} must define a healthcheck`);
    const ports = portMappings(block);
    assert(ports.length > 0, `${name} should publish a loopback port`);
    for (const mapping of ports) {
      assert(mapping.startsWith('127.0.0.1:'), `${name} port ${mapping} must bind 127.0.0.1`);
    }
  }
  for (const name of ['backend', 'frontend']) {
    assert(
      /cap_drop:\s*\n\s*-\s*ALL/.test(services[name]),
      `${name} must drop all Linux capabilities`,
    );
  }
  assert(!/privileged:\s*true/.test(compose), 'compose must not use privileged: true');
  assert(!/network_mode:\s*host/.test(compose), 'compose must not use host networking');
  assert(!/pid:\s*host/.test(compose), 'compose must not share the host PID namespace');
  assert(/bewelcome_db_data:/.test(compose), 'named database volume missing');
  for (const envName of [
    'SESSION_COOKIE_SECURE',
    'ENABLE_HSTS',
    'TRUST_PROXY',
    'BODY_LIMIT_BYTES',
  ]) {
    assert(services.backend.includes(envName), `backend compose environment missing ${envName}`);
  }
  return 'db/backend/frontend healthchecks, no-new-privileges, backend/frontend cap_drop ALL, loopback ports';
});

check('TLS Compose override enables Secure cookies/HSTS and validates referenced files', () => {
  const override = read('security/docker-compose.tls.yml');
  const services = parseComposeServices(override);
  assert(services.backend, 'TLS override must configure backend');
  assert(['"true"', "'true'", 'true'].some((value) => services.backend.includes(`SESSION_COOKIE_SECURE: ${value}`)), 'TLS override must set SESSION_COOKIE_SECURE=true');
  assert(['"true"', "'true'", 'true'].some((value) => services.backend.includes(`ENABLE_HSTS: ${value}`)), 'TLS override must set ENABLE_HSTS=true');
  assert(['"true"', "'true'", 'true'].some((value) => services.backend.includes(`TRUST_PROXY: ${value}`)), 'TLS override must set TRUST_PROXY=true');
  assert(services.tls, 'TLS override must define a tls service');
  assert(!/privileged:\s*true/.test(override), 'TLS override must not use privileged: true');
  for (const mapping of portMappings(services.tls)) {
    assert(mapping.startsWith('127.0.0.1:'), `tls port ${mapping} must bind 127.0.0.1`);
  }
  mustContain('security/docker-compose.tls.yml', [
    'security/nginx/bewelcome-tls-docker.conf',
    'security/certs/dev',
    ':ro',
  ]);
  assert(existsSync(path.join(repoRoot, 'security/nginx/bewelcome-tls-docker.conf')), 'TLS docker nginx config missing');
  assert(existsSync(path.join(repoRoot, 'security/scripts/generate-dev-cert.sh')), 'dev cert generator missing');
});

// ---------------------------------------------------------------------------
// 3. Backend HTTP hardening implementation
// ---------------------------------------------------------------------------
check('Backend security headers hook covers all responses and HSTS is opt-in', () => {
  mustContain('backend/src/http/security.ts', [
    'registerSecurityHeaders',
    "app.addHook('onSend'",
    "reply.header('x-content-type-options', 'nosniff')",
    "reply.header('x-frame-options', 'DENY')",
    "reply.header('referrer-policy', 'strict-origin-when-cross-origin')",
    "'permissions-policy'",
    "'content-security-policy'",
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    "'strict-transport-security'",
    'enableHsts',
    "reply.header('cache-control', 'no-store')",
    'x-powered-by',
    'reply.removeHeader',
  ]);
  mustContain('backend/src/app.ts', [
    'registerSecurityHeaders(app, securityConfig)',
    'bodyLimit: securityConfig.bodyLimitBytes',
    'trustProxy: securityConfig.trustProxy',
  ]);
  return 'manual onSend headers, no-store API caching, opt-in HSTS, bodyLimit/trustProxy wired';
});

check('Backend errors are sanitized and request logging redacts secrets', () => {
  mustContain('backend/src/app.ts', [
    'setErrorHandler',
    'ERROR_CODES.INTERNAL_ERROR',
    'An unexpected error occurred.',
    'MALFORMED_JSON',
    'PAYLOAD_TOO_LARGE',
    'UNSUPPORTED_MEDIA_TYPE',
    'setNotFoundHandler',
    'disableRequestLogging',
  ]);
  const appSource = read('backend/src/app.ts');
  const errorHandler = appSource.slice(appSource.indexOf('app.setErrorHandler'));
  const fiveHundredTail = errorHandler.slice(errorHandler.indexOf('statusCode >= 400 && statusCode < 500'));
  assert(!/error\.message|error\.stack|err\.message|String\(error\)/.test(fiveHundredTail), '500 response path must not use raw error messages/stacks');
  mustContain('backend/src/http/security.ts', [
    'REQUEST_LOG_REDACT_PATHS',
    'req.headers.authorization',
    'req.headers.cookie',
    'x-csrf-token',
    'set-cookie',
    'req.body.password',
    'req.body.current',
    'req.body.token',
  ]);
  mustContain('backend/src/server.ts', [
    'REQUEST_LOG_REDACT_PATHS',
    'redact:',
    'loadSecurityConfig(process.env)',
  ]);
  mustContain('backend/tests/security.test.ts', ['assertNoInternals', 'An unexpected error occurred.']);
});

check('Cookies are HttpOnly/SameSite with configurable Secure flag and __Host- validation', () => {
  mustContain('backend/src/auth/cookies.ts', [
    'HttpOnly',
    'SameSite=${options.sameSite}',
    'Secure',
    'httpOnly: true',
    'config.cookieSecure',
  ]);
  mustContain('backend/src/auth/authConfig.ts', [
    'SESSION_COOKIE_SECURE',
    'SESSION_COOKIE_SAME_SITE',
    '__Host-',
  ]);
  mustContain('docker-compose.yml', ['SESSION_COOKIE_SECURE']);
  mustContain('.env.example', ['SESSION_COOKIE_SECURE=false']);
});

check('CSRF guard is implemented and enforced on cookie-auth unsafe routes with tests', () => {
  mustContain('backend/src/auth/middleware.ts', [
    'export function requireCsrf',
    "const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])",
    "'x-csrf-token'",
    'CSRF_TOKEN_INVALID',
    "auth.method !== 'cookie'",
    'tokenMatchesHash',
  ]);
  for (const routeFile of [
    'backend/src/routes/auth.ts',
    'backend/src/routes/memberProfile.ts',
    'backend/src/routes/memberSocial.ts',
    'backend/src/routes/publicContent.ts',
  ]) {
    mustContain(routeFile, ['requireCsrf']);
  }
  mustContain('backend/tests/security.test.ts', [
    'CSRF_TOKEN_INVALID',
    'x-csrf-token',
    'Bearer auth',
  ]);
  mustContain('backend/tests/auth.test.ts', ['CSRF_TOKEN_INVALID', 'x-csrf-token']);
  return 'requireCsrf in middleware + auth/member/publicContent routes; route tests present';
});

check('RBAC/self guards are implemented with least-privilege forum moderation', () => {
  mustContain('backend/src/auth/roles.ts', [
    'export function deriveRoles',
    'ROLE_ADMIN_',
    'export function hasAnyRole',
  ]);
  mustContain('backend/src/auth/middleware.ts', [
    'export function requireRole',
    'export function requireSelf',
    'FORBIDDEN',
    'Insufficient permissions.',
  ]);
  mustContain('backend/src/routes/memberProfile.ts', ['requireSelf']);
  mustContain('backend/src/search/forumsSearch.ts', [
    'export function isForumModerator',
    'ROLE_ADMIN_FORUMMODERATOR',
    'ROLE_ADMIN_ADMIN',
  ]);
  const forumMod = read('backend/src/search/forumsSearch.ts');
  const fnBody = forumMod.slice(
    forumMod.indexOf('export function isForumModerator'),
    forumMod.indexOf('function validateQuery'),
  );
  assert(!fnBody.includes('roles.includes(\'ROLE_ADMIN\')'), 'ROLE_ADMIN must not imply forum moderator');
  mustContain('backend/tests/authRoles.test.ts', ['ROLE_ADMIN_ADMIN', 'requireSelf', 'requireRole']);
  mustContain('backend/tests/security.test.ts', ['isForumModerator', 'self-only', 'owner-only']);
});

check('SQL queries are parameterized and route/validation layers use allowlists', () => {
  mustContain('backend/src/repositories/sqlUtils.ts', ['export class SqlParams', 'private readonly values', '$' + '{this.values.length}', 'escapeLikePattern']);
  mustContain('backend/src/repositories/memberSearchSql.ts', ['new SqlParams()', 'params.add(']);
  mustContain('backend/src/repositories/locationSql.ts', ['$1', 'escapeLikePattern']);
  mustContain('backend/src/repositories/memberProfileRepository.ts', ['params.add(', '$1']);
  mustContain('backend/src/repositories/memberSocialRepository.ts', ['$1']);
  mustContain('backend/src/auth/authRepository.ts', ['$1']);
  mustContain('backend/src/validation/searchQuery.ts', ['MEMBER_ORDER_VALUES', 'MEMBER_GENDER_VALUES', 'values.includes(n)']);
  mustContain('backend/src/validation/memberSchemas.ts', ['.strict()', "z.enum(['newest', 'oldest']"]);
  mustContain('backend/src/validation/authSchemas.ts', ['.strict()']);
  // Routes must not construct SQL directly.
  for (const routeFile of [
    'backend/src/routes/auth.ts',
    'backend/src/routes/memberProfile.ts',
    'backend/src/routes/memberSocial.ts',
    'backend/src/routes/members.ts',
    'backend/src/routes/search.ts',
    'backend/src/routes/publicContent.ts',
    'backend/src/routes/locations.ts',
  ]) {
    const source = read(routeFile);
    assert(!/\.query\(/.test(source), `${routeFile} must not execute SQL directly`);
    assert(!/\b(SELECT|INSERT INTO|UPDATE|DELETE FROM)\b/.test(source), `${routeFile} must not embed SQL`);
  }
  return 'SqlParams/positional parameters, zod strict/allowlist validation, no SQL in routes';
});

// ---------------------------------------------------------------------------
// 4. Frontend/edge nginx and TLS configurations
// ---------------------------------------------------------------------------
const commonNginxHeaders = [
  'X-Content-Type-Options "nosniff"',
  'X-Frame-Options "DENY"',
  'Referrer-Policy "strict-origin-when-cross-origin"',
  'Permissions-Policy',
];

check('Base frontend nginx config has security headers, limits, SPA and API proxy', () => {
  const config = read('frontend/nginx.conf');
  assert(/listen\s+8080;/.test(config), 'frontend nginx must listen on unprivileged port 8080');
  assert(/server_tokens\s+off;/.test(config), 'server_tokens off missing');
  assert(/client_max_body_size\s+1m;/.test(config), 'client_max_body_size missing');
  for (const needle of commonNginxHeaders) assert(config.includes(needle), `frontend/nginx.conf missing ${needle}`);
  assert(config.includes("script-src 'self'"), 'SPA CSP script-src self missing');
  assert(config.includes("frame-ancestors 'none'"), 'SPA CSP frame-ancestors none missing');
  assert(config.includes("default-src 'none'; frame-ancestors 'none'"), 'API CSP missing');
  assert(config.includes('proxy_hide_header X-Powered-By;'), 'must hide upstream X-Powered-By');
  assert(config.includes('proxy_pass http://backend:3000;'), 'API proxy missing');
  assert(/proxy_set_header X-Forwarded-Proto \$scheme;/.test(config), 'proxy X-Forwarded-Proto missing');
  assert(config.includes('try_files $uri $uri/ /index.html;'), 'SPA fallback missing');
  assert(/location \/assets\//.test(config), 'immutable asset location missing');
  assert(!/ssl_protocols\s+.*(SSLv2|SSLv3|TLSv1(\.0|\.1)?[,\s;])/i.test(config), 'weak TLS protocols in base config');
});

check('Production TLS nginx example is strong and complete', () => {
  const config = read('security/nginx/bewelcome-tls.conf');
  assert(/listen\s+80;/.test(config), 'port 80 listener missing');
  assert(/return\s+301\s+https:\/\/\$host\$request_uri;/.test(config), '80->443 redirect missing');
  assert(/listen\s+443\s+ssl/.test(config), 'port 443 TLS listener missing');
  assert(/server_tokens\s+off;/.test(config), 'server_tokens off missing');
  const protocols = /ssl_protocols\s+([^;]+);/.exec(config);
  assert(protocols, 'ssl_protocols missing');
  const tokens = protocols[1].trim().split(/\s+/);
  assert(tokens.includes('TLSv1.2') && tokens.includes('TLSv1.3'), 'TLS 1.2 and 1.3 must be enabled');
  for (const token of tokens) {
    assert(['TLSv1.2', 'TLSv1.3'].includes(token), `weak/unsupported protocol enabled: ${token}`);
  }
  const ciphers = /ssl_ciphers\s+['"]?([^'";]+)['"]?;/.exec(config);
  assert(ciphers, 'ssl_ciphers missing');
  assert(!/(RC4|3DES|DES-CBC|NULL|EXPORT|MD5|aNULL|eNULL)/i.test(ciphers[1]), 'weak cipher in ssl_ciphers');
  assert(/ssl_session_cache\s+shared:/.test(config), 'ssl_session_cache missing');
  assert(/ssl_session_timeout\s+/.test(config), 'ssl_session_timeout missing');
  assert(/ssl_session_tickets\s+off;/.test(config), 'ssl_session_tickets off missing');
  const hsts = /Strict-Transport-Security\s+"max-age=(\d+);\s*includeSubDomains"/.exec(config);
  assert(hsts && Number(hsts[1]) >= 15_552_000, 'HSTS max-age >= 180 days with includeSubDomains required');
  for (const needle of commonNginxHeaders) assert(config.includes(needle), `TLS config missing ${needle}`);
  assert(config.includes('frame-ancestors \'none\''), 'TLS CSP frame-ancestors none missing');
  assert(/client_max_body_size\s+1m;/.test(config), 'TLS client_max_body_size missing');
  assert(config.includes('proxy_hide_header X-Powered-By;'), 'TLS must hide upstream X-Powered-By');
  assert(/location \/api\//.test(config), 'TLS /api/ proxy missing');
  assert(config.includes('try_files $uri $uri/ /index.html;'), 'TLS SPA fallback missing');
  assert(/\.well-known\/acme-challenge\//.test(config), 'ACME challenge location missing');
  assert(/ssl_certificate\s+\/etc\/letsencrypt\/live\//.test(config), 'certificate path placeholder missing');
  assert(/ssl_certificate_key\s+\/etc\/letsencrypt\/live\//.test(config), 'certificate key path placeholder missing');
  assert(!/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(config), 'no private key material may be embedded');
});

check('Docker TLS dev override nginx config uses TLS 1.2/1.3, HSTS and headers', () => {
  const config = read('security/nginx/bewelcome-tls-docker.conf');
  assert(/listen\s+8443\s+ssl/.test(config), 'dev TLS config must listen on 8443 ssl');
  const protocols = /ssl_protocols\s+([^;]+);/.exec(config);
  assert(protocols, 'ssl_protocols missing');
  const tokens = protocols[1].trim().split(/\s+/);
  assert(tokens.length === 2 && tokens.includes('TLSv1.2') && tokens.includes('TLSv1.3'), 'dev TLS must enable only TLS 1.2/1.3');
  assert(/Strict-Transport-Security\s+"max-age=\d+;\s*includeSubDomains"/.test(config), 'dev HSTS missing');
  for (const needle of commonNginxHeaders) assert(config.includes(needle), `dev TLS config missing ${needle}`);
  assert(config.includes('proxy_hide_header X-Powered-By;'), 'dev TLS must hide upstream X-Powered-By');
  assert(config.includes('/etc/nginx/certs/dev/fullchain.pem'), 'dev cert mount path missing');
  assert(!/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(config), 'no private key material may be embedded');
});

// ---------------------------------------------------------------------------
// 5. Documentation and tests present
// ---------------------------------------------------------------------------
check('Security documentation, threat model, checklist and SECURITY.md are present and complete', () => {
  for (const file of [
    'security/README.md',
    'security/THREAT_MODEL.md',
    'security/CHECKLIST.md',
    'security/nginx/README.md',
    'SECURITY.md',
  ]) {
    const content = read(file);
    assert(content.length > 500, `${file} is unexpectedly short`);
  }
  const readme = read('security/README.md');
  for (const needle of [
    'node security/tests/security-audit.mjs',
    'backend/tests/security.test.ts',
    'docker compose config',
    'No system can be guaranteed 100% secure',
    'Residual risk',
    'Reporting',
  ]) {
    assert(readme.includes(needle), `security/README.md missing ${JSON.stringify(needle)}`);
  }
  const threatModel = read('security/THREAT_MODEL.md');
  for (const needle of [
    '## Assets',
    '## Actors',
    '## Trust boundaries',
    'Residual risk',
    'CSRF',
    'SQL injection',
    'XSS',
    'SSRF',
    'Docker',
    'Rate limiting',
    'PII',
    'supply chain',
    'DoS',
    'ETL',
    'RBAC',
  ]) {
    assert(threatModel.includes(needle), `security/THREAT_MODEL.md missing ${JSON.stringify(needle)}`);
  }
  const checklist = read('security/CHECKLIST.md');
  for (const needle of ['Done', 'Partial', 'Open', 'Rate limiting', 'captcha', 'OAuth', 'mobile', 'outbox', 'WAF', 'backup', 'secret manager']) {
    assert(checklist.toLowerCase().includes(needle.toLowerCase()), `security/CHECKLIST.md missing ${JSON.stringify(needle)}`);
  }
  const securityMd = read('SECURITY.md');
  assert(securityMd.includes('security/README.md'), 'SECURITY.md must point to security/README.md');
  assert(/report|Report/.test(securityMd), 'SECURITY.md must include reporting instructions');
  mustContain('README.md', ['security/README.md', 'SECURITY.md']);
  mustContain('backend/tests/security.test.ts', [
    'security hardening',
    'assertHardenedHeaders',
    'CSRF_TOKEN_INVALID',
    'Cache-Control: no-store',
    'TRUST_PROXY',
    'body limit',
  ]);
  return 'README, THREAT_MODEL, CHECKLIST, nginx README, SECURITY.md and backend security tests present';
});

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------
const passed = results.length - failures;
for (const result of results) {
  const prefix = result.ok ? 'PASS' : 'FAIL';
  const suffix = result.detail ? ` — ${result.detail}` : '';
  console.log(`${prefix}  ${result.name}${suffix}`);
}
console.log(`\nSecurity audit: ${passed}/${results.length} checks passed, ${failures} failed.`);
if (failures > 0) {
  console.error('Security audit FAILED.');
  process.exit(1);
}
console.log('Security audit PASSED (baseline static checks only; this is not a security guarantee).');
