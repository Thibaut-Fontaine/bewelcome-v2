import { setupServer } from 'msw/node';
import { handlers } from './handlers';

/** MSW node server used by all Vitest tests (no real network). */
export const server = setupServer(...handlers);
