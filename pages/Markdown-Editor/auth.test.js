import test from 'node:test';
import assert from 'node:assert/strict';
import { DRIVE_SCOPE, DRIVE_APPDATA_SCOPE, OAUTH_SESSION_KEY } from './config.js';

test('sign-in requests both file access and private settings access', () => {
    assert.ok(DRIVE_SCOPE.split(' ').includes('https://www.googleapis.com/auth/drive'));
    assert.ok(DRIVE_SCOPE.split(' ').includes(DRIVE_APPDATA_SCOPE));
});

for (const [label, scope, allowed] of [
    ['legacy cached token', undefined, false],
    ['Drive-only token', 'https://www.googleapis.com/auth/drive', false],
    ['settings permission granted', DRIVE_SCOPE, true],
]) {
    test(label, async (t) => {
        const previous = globalThis.localStorage;
        globalThis.localStorage = { getItem: key => key === OAUTH_SESSION_KEY
            ? JSON.stringify({ accessToken: 'fixture', expiresAt: Date.now() + 3600000, scope }) : null };
        t.after(() => { globalThis.localStorage = previous; });
        const auth = await import(`./auth.js?test=${encodeURIComponent(label)}`);
        assert.equal(auth.getAccessToken(), 'fixture', 'ordinary Drive access stays available');
        assert.equal(auth.hasCloudSettingsScope(), allowed);
    });
}

test('a silent restore with no callback releases startup and ignores late responses', async (t) => {
    const previous = { window: globalThis.window, storage: globalThis.localStorage };
    const clients = [];
    let timeout;
    globalThis.window = { google: { accounts: { oauth2: {
        initTokenClient: () => {
            const client = { requestAccessToken() {} };
            clients.push(client);
            return client;
        },
    } } } };
    globalThis.localStorage = { getItem: key => key === OAUTH_SESSION_KEY ? null : '1', setItem() {} };
    t.after(() => {
        globalThis.window = previous.window;
        globalThis.localStorage = previous.storage;
    });
    const auth = await import('./auth.js?test=stalled');
    t.mock.method(globalThis, 'setTimeout', callback => { timeout = callback; });
    const restore = auth.tryRestoreSession();
    await Promise.resolve();
    timeout();
    assert.equal(await restore, false);
    const login = auth.requestAccessToken();
    await Promise.resolve();
    clients[0].callback({ access_token: 'stale' });
    assert.equal(auth.getAccessToken(), null);
    clients[1].callback({ access_token: 'new' });
    assert.equal(await login, 'new');
});
