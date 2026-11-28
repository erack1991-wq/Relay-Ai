import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../app/api/health/route.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source.replace("import { env } from 'cloudflare:workers';", ''), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
}).outputText;
const past = '2020-01-01T00:00:00Z';
async function health(overrides = {}) {
  const env = {
    DB: { prepare: () => ({ all: async () => ({ results: [] }) }), batch: async () => [{}, {}, {}] },
    TWILIO_ACCOUNT_SID: 'test', TWILIO_AUTH_TOKEN: 'test', TWILIO_PHONE_NUMBER: 'test',
    OPENAI_API_KEY: 'test', AI_BACKUP_API_KEY: 'test', AI_BACKUP_BASE_URL: 'test',
    PUBLIC_BASE_URL: 'test', STRIPE_SECRET_KEY: 'test', STRIPE_PRICE_ID: 'test', STRIPE_WEBHOOK_SECRET: 'test',
    PRODUCTION_AUTH_VERIFIED_AT: past, PROVIDER_VERIFIED_AT: past,
    BACKUP_VERIFIED_AT: past, BACKUP_RESTORE_TESTED_AT: past, ...overrides
  };
  const { GET } = await import('data:text/javascript;base64,' + Buffer.from('const env = ' + JSON.stringify({...env, DB: undefined}) + '; env.DB = {prepare: () => ({all: async () => ({results: []})}), batch: async () => [{}, {}, {}]};\n' + compiled).toString('base64'));
  const response = await GET();
  assert.equal(response.status, 200);
  return response.json();
}
test('all evidence permits readiness in a mocked healthy environment', async () => {
  assert.equal((await health()).readyForPilot, true);
});
for (const value of ['', 'invalid', '2999-01-01T00:00:00Z']) {
  test('authentication evidence fails closed: ' + value, async () => {
    const result = await health({ PRODUCTION_AUTH_VERIFIED_AT: value });
    assert.equal(result.readyForPilot, false);
    assert.ok(result.pilotBlockers.some(b => b.id === 'auth:production'));
  });
}
test('missing backup AI does not conceal missing required integration', async () => {
  const result = await health({ AI_BACKUP_API_KEY: '', OPENAI_API_KEY: '' });
  assert.equal(result.readyForPilot, false);
  assert.ok(result.pilotWarnings.some(w => w.id === 'config:ai'));
  assert.ok(!result.pilotWarnings.some(w => w.id === 'config:aiBackup'));
});
