import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');

describe('BUG-011: AuthContext HMR / cache-bust stability', () => {
  after(() => {
    delete globalThis.__TRUSTSPHERE_AUTH_CONTEXT__;
  });

  it('returns the exact same singleton AuthContext across fresh query-busted ESM imports', async () => {
    const contextObjPath = path.join(frontendRoot, 'src', 'context', 'authContextObject.js');
    const urlA = `${pathToFileURL(contextObjPath).href}?t=1001`;
    const urlB = `${pathToFileURL(contextObjPath).href}?t=1002`;

    const modA = await import(urlA);
    const modB = await import(urlB);

    assert.equal(modA.AuthContext, modB.AuthContext);
    assert.equal(modA.getAuthContext(), modB.getAuthContext());
  });
});
