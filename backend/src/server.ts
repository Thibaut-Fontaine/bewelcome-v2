import { pathToFileURL } from 'node:url';
import { buildApp } from './app.js';
import { loadAuthConfig } from './auth/authConfig.js';
import { PostgresAuthRepository } from './auth/authRepository.js';
import { AuthService } from './auth/service.js';
import { loadConfig, requireDatabaseUrl } from './config.js';
import { createPool } from './db/pool.js';
import {
  REQUEST_LOG_REDACT_PATHS,
  loadSecurityConfig,
} from './http/security.js';
import { PostgresLocationRepository } from './repositories/locationRepository.js';
import { PostgresMemberSearchRepository } from './repositories/memberSearchRepository.js';
import { PostgresMemberProfileRepository } from './repositories/memberProfileRepository.js';
import { PostgresMemberSocialRepository } from './repositories/memberSocialRepository.js';
import { PostgresPublicContentRepository } from './repositories/publicContentRepository.js';
import { PostgresMemberSuggestionRepository } from './search/memberSuggestions.js';
import { PostgresMemberPreviewRepository } from './search/memberPreview.js';
import { PostgresWikiSearchRepository } from './search/wikiSearch.js';
import { PostgresGroupSearchRepository } from './search/groupsSearch.js';
import { PostgresForumSearchRepository } from './search/forumsSearch.js';
import { PostgresActivitySearchRepository } from './search/activitiesSearch.js';
import { PostgresInboxSearchRepository } from './search/inboxSearch.js';

export async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const authConfig = loadAuthConfig(process.env);
  const securityConfig = loadSecurityConfig(process.env);
  const databaseUrl = requireDatabaseUrl(config);
  const pool = createPool(databaseUrl);
  const authService = new AuthService({
    repository: new PostgresAuthRepository(pool),
    config: authConfig,
    now: () => new Date(),
  });

  const app = buildApp({
    locationRepository: new PostgresLocationRepository(pool),
    memberSearchRepository: new PostgresMemberSearchRepository(pool),
    memberSuggestionRepository: new PostgresMemberSuggestionRepository(pool),
    memberPreviewRepository: new PostgresMemberPreviewRepository(pool),
    wikiSearchRepository: new PostgresWikiSearchRepository(pool),
    groupSearchRepository: new PostgresGroupSearchRepository(pool),
    forumSearchRepository: new PostgresForumSearchRepository(pool),
    activitySearchRepository: new PostgresActivitySearchRepository(pool),
    inboxSearchRepository: new PostgresInboxSearchRepository(pool),
    memberProfileRepository: new PostgresMemberProfileRepository(pool),
    memberSocialRepository: new PostgresMemberSocialRepository(pool),
    publicContentRepository: new PostgresPublicContentRepository(pool),
    authService,
    authConfig,
    securityConfig,
    logger: {
      level: config.logLevel,
      redact: {
        paths: [...REQUEST_LOG_REDACT_PATHS],
        censor: '[redacted]',
      },
    },
  });

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, 'Shutting down backend');
    try {
      await app.close();
    } finally {
      await pool.end();
    }
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  try {
    await app.listen({ port: config.port, host: config.host });
  } catch (error) {
    app.log.error({ err: error }, 'Failed to start server');
    await pool.end();
    process.exitCode = 1;
  }
}

const entryArgument = process.argv[1];
const isEntrypoint =
  entryArgument !== undefined &&
  import.meta.url === pathToFileURL(entryArgument).href;

if (isEntrypoint) {
  main().catch((error: unknown) => {
    // Startup configuration errors never contain secrets by construction.
    const message = error instanceof Error ? error.message : 'Unknown startup error';
    process.stderr.write(`Backend startup failed: ${message}\n`);
    process.exitCode = 1;
  });
}
