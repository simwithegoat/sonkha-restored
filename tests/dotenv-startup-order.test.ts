import { describe, it, expect } from 'vitest';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

describe('dotenv startup initialization order', () => {
  it('server.ts imports dotenv/config as the first import before local server modules', () => {
    const source = fs.readFileSync(path.join(REPO_ROOT, 'server.ts'), 'utf8');
    const importLines = source
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.startsWith('import '));

    expect(importLines.length).toBeGreaterThan(0);
    expect(importLines[0]).toMatch(/^import\s+['"]dotenv\/config['"];?$/);
    expect(source).not.toMatch(/\bdotenv\.config\s*\(/);
  });

  it('loads dummy .env variables before server/db.ts and server/auth.ts initialize', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonkha-dotenv-order-'));
    const envFile = path.join(tmpDir, '.env');
    const entryFile = path.join(tmpDir, 'probe.mjs');

    const dummyUrl = 'https://dummy-init-order.supabase.co';
    const dummyKey = 'sb_secret_DUMMY_INIT_ORDER_TEST_KEY';
    const dummySecret = 'dummy-session-signing-secret-for-unit-test-only';

    const dotenvConfigUrl = pathToFileURL(path.join(REPO_ROOT, 'node_modules/dotenv/config.js')).href;
    const dbUrl = pathToFileURL(path.join(REPO_ROOT, 'server/db.ts')).href;
    const authUrl = pathToFileURL(path.join(REPO_ROOT, 'server/auth.ts')).href;

    try {
      fs.writeFileSync(
        envFile,
        [
          `SUPABASE_URL=${dummyUrl}`,
          `SUPABASE_SERVICE_ROLE_KEY=${dummyKey}`,
          `SESSION_SIGNING_SECRET=${dummySecret}`,
        ].join('\r\n'),
        'utf8',
      );

      // Uses the same ESM static import order as server.ts:
      // dotenv/config first, then server/db.ts and server/auth.ts.
      // Never performs any network request.
      fs.writeFileSync(
        entryFile,
        [
          `import ${JSON.stringify(dotenvConfigUrl)};`,
          `import { isSupabaseConfigured, supabaseClient } from ${JSON.stringify(dbUrl)};`,
          `import { hashToken } from ${JSON.stringify(authUrl)};`,
          `import crypto from 'crypto';`,
          `const expectedHash = crypto.createHash('sha256').update('probe-token' + ${JSON.stringify(dummySecret)}).digest('hex');`,
          `const defaultHash = crypto.createHash('sha256').update('probe-token' + 'sonkha-secure-salt-2026').digest('hex');`,
          `const actualHash = hashToken('probe-token');`,
          `console.log(JSON.stringify({`,
          `  isSupabaseConfigured,`,
          `  hasSupabaseClient: supabaseClient !== null,`,
          `  usedEnvSigningSecret: actualHash === expectedHash,`,
          `  usedDefaultSalt: actualHash === defaultHash,`,
          `}));`,
        ].join('\n'),
        'utf8',
      );

      const cleanEnv: NodeJS.ProcessEnv = { ...process.env };
      delete cleanEnv.SUPABASE_URL;
      delete cleanEnv.VITE_SUPABASE_URL;
      delete cleanEnv.SUPABASE_SERVICE_ROLE_KEY;
      delete cleanEnv.SUPABASE_ANON_KEY;
      delete cleanEnv.VITE_SUPABASE_ANON_KEY;
      delete cleanEnv.SESSION_SIGNING_SECRET;

      const stdout = execFileSync(process.execPath, [entryFile], {
        cwd: tmpDir,
        env: cleanEnv,
        encoding: 'utf8',
      });

      const lastLine = stdout.trim().split(/\r?\n/).pop() || '{}';
      const result = JSON.parse(lastLine);

      expect(result.isSupabaseConfigured).toBe(true);
      expect(result.hasSupabaseClient).toBe(true);
      expect(result.usedEnvSigningSecret).toBe(true);
      expect(result.usedDefaultSalt).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
