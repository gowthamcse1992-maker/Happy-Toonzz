import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { handleFetch } from '../worker/index.js';

function createD1Binding() {
  const database = new DatabaseSync(':memory:');
  database.exec(readFileSync(new URL('../migrations/0001_initial.sql', import.meta.url), 'utf8'));
  return {
    prepare(sql) {
      const statement = database.prepare(sql);
      let parameters = [];
      return {
        bind(...values) {
          parameters = values;
          return this;
        },
        first() {
          return statement.get(...parameters) ?? null;
        },
        all() {
          return { results: statement.all(...parameters) };
        },
        run() {
          const result = statement.run(...parameters);
          return { meta: { changes: Number(result.changes) } };
        },
      };
    },
    close() {
      database.close();
    },
  };
}

test('Cloudflare Worker serves D1 products and protects admin product routes', async () => {
  const DB = createD1Binding();
  const env = {
    DB,
    ADMIN_USERNAME: 'shop-owner',
    ADMIN_PASSWORD: 'a-test-password-that-is-long-enough',
    ASSETS: { fetch: async () => new Response('storefront') },
  };
  const request = (path, options = {}) => handleFetch(
    new Request(`https://shop.example${path}`, options),
    env,
  );

  try {
    const health = await request('/api/health');
    assert.deepEqual(await health.json(), { status: 'ok' });

    const catalogResponse = await request('/api/products');
    const catalog = await catalogResponse.json();
    assert.equal(catalog.length, 6);
    assert.equal(catalog[0].hasFile, false);
    assert.equal(Object.hasOwn(catalog[0], 'file_key'), false);

    const unknownApi = await request('/api/not-a-route');
    assert.equal(unknownApi.status, 404);
    assert.equal((await unknownApi.json()).error, 'API route not found.');

    const storefront = await request('/');
    assert.equal(await storefront.text(), 'storefront');

    const protectedResponse = await request('/api/admin/products');
    assert.equal(protectedResponse.status, 401);

    const loginResponse = await request('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: env.ADMIN_USERNAME, password: env.ADMIN_PASSWORD }),
    });
    assert.equal(loginResponse.status, 200);
    const cookie = loginResponse.headers.get('Set-Cookie').split(';', 1)[0];

    const createResponse = await request('/api/admin/products', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test creator guide',
        category: 'PDF Guides',
        price: 250,
        description: 'A guide created by a Worker route test.',
        badge: '',
        artwork: 'studio',
        symbol: '✳',
        format: 'PDF',
      }),
    });
    assert.equal(createResponse.status, 201);
    assert.equal((await createResponse.json()).name, 'Test creator guide');

    const dashboardResponse = await request('/api/admin/dashboard', { headers: { Cookie: cookie } });
    const dashboard = await dashboardResponse.json();
    assert.equal(dashboard.metrics.active_products, 7);
    assert.equal(dashboard.dailySales.length, 7);
  } finally {
    DB.close();
  }
});
