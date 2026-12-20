import { describe, expect, it } from 'vitest';
import { loadConfig, requireDatabaseUrl } from '../src/config.js';

describe('loadConfig', () => {
  it('uses safe local defaults when the environment is empty', () => {
    expect(loadConfig({})).toEqual({
      port: 3000,
      host: '127.0.0.1',
      databaseUrl: null,
      logLevel: 'info',
      nodeEnv: 'development',
    });
  });

  it('reads PORT, HOST, LOG_LEVEL and DATABASE_URL from the environment', () => {
    const config = loadConfig({
      PORT: '8080',
      HOST: '0.0.0.0',
      DATABASE_URL: 'postgres://example-user:example-pass@localhost:5432/bewelcome',
      LOG_LEVEL: 'debug',
      NODE_ENV: 'test',
    });

    expect(config.port).toBe(8080);
    expect(config.host).toBe('0.0.0.0');
    expect(config.databaseUrl).toBe(
      'postgres://example-user:example-pass@localhost:5432/bewelcome',
    );
    expect(config.logLevel).toBe('debug');
    expect(config.nodeEnv).toBe('test');
  });

  it('treats a blank DATABASE_URL as absent', () => {
    expect(loadConfig({ DATABASE_URL: '   ' }).databaseUrl).toBeNull();
  });

  it.each(['0', '65536', '-1', 'abc', '3000.5'])('rejects invalid PORT=%s', (port) => {
    expect(() => loadConfig({ PORT: port })).toThrow(/PORT/);
  });

  it('rejects an empty HOST', () => {
    expect(() => loadConfig({ HOST: '  ' })).toThrow(/HOST/);
  });

  it('rejects an unknown LOG_LEVEL', () => {
    expect(() => loadConfig({ LOG_LEVEL: 'verbose' })).toThrow(/LOG_LEVEL/);
  });

  it('does not include the DATABASE_URL in error messages', () => {
    const secretUrl = 'postgres://user:very-secret@localhost:5432/db';
    try {
      loadConfig({ PORT: 'abc', DATABASE_URL: secretUrl });
      throw new Error('expected loadConfig to throw');
    } catch (error) {
      expect(String(error)).not.toContain('very-secret');
      expect(String(error)).not.toContain(secretUrl);
    }
  });
});

describe('requireDatabaseUrl', () => {
  it('returns the configured URL', () => {
    const config = loadConfig({ DATABASE_URL: 'postgres://u:p@localhost:5432/bewelcome' });
    expect(requireDatabaseUrl(config)).toBe('postgres://u:p@localhost:5432/bewelcome');
  });

  it('throws a clear error when DATABASE_URL is absent', () => {
    const config = loadConfig({});
    expect(() => requireDatabaseUrl(config)).toThrow(/DATABASE_URL is required/);
  });
});
