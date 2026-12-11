import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const temporaryDirectory = mkdtempSync(join(tmpdir(), 'goodthings-store-'));
process.env.DB_PATH = join(temporaryDirectory, 'store.sqlite');
const store = await import('../server/store.js');

after(() => {
  store.database.close();
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

test('starter products can be created, updated, archived, and restored', () => {
  const starterProducts = store.listProducts();
  assert.equal(starterProducts.length, 6);

  const product = store.createProduct({
    name: 'Test download',
    category: 'PDF Guides',
    price: 250,
    description: 'A test digital product.',
    badge: '',
    artwork: 'color',
    symbol: '✳',
    format: 'PDF',
  });
  assert.equal(product.active, true);
  assert.equal(product.price, 250);

  const changed = store.updateProduct(product.id, {
    name: 'Updated download',
    category: 'PDF Guides',
    price: 350,
    description: 'Updated description.',
    badge: 'NEW',
    artwork: 'type',
    symbol: 'Aa',
    format: 'PDF',
    active: false,
  });
  assert.equal(changed.active, false);
  assert.equal(store.listProducts().some((item) => item.id === product.id), false);
  assert.equal(store.listProducts({ includeArchived: true }).some((item) => item.id === product.id), true);

  store.updateProduct(product.id, { ...changed, active: true });
  const readyProduct = store.attachProductFile(product.id, {
    filePath: 'test-download.zip',
    fileName: 'test-download.zip',
    fileSize: 512,
    fileType: 'application/zip',
  });
  assert.equal(readyProduct.active, true);
  assert.equal(readyProduct.file_path, 'test-download.zip');
});

test('orders persist payment and fulfillment transitions and dashboard totals', () => {
  const order = store.createOrder({
    razorpayOrderId: 'order_test_goodthings',
    amount: 125000,
    customerName: 'Sample Customer',
    customerEmail: 'customer@example.com',
    items: [{ id: 'studio-kit', name: 'Studio Kit', price: 1250, filePath: 'studio-guide.pdf', fileName: 'studio-guide.pdf' }],
    downloadTokenHash: 'test-download-token-hash',
  });
  assert.equal(order.status, 'pending');
  assert.equal(store.findOrderByDownloadToken('test-download-token-hash').status, 'pending');
  assert.equal(store.fulfillOrder(order.id), false);

  const paid = store.markOrderPaid(order.razorpay_order_id, 'pay_test_goodthings');
  assert.equal(paid.status, 'paid');
  assert.equal(paid.razorpay_payment_id, 'pay_test_goodthings');
  assert.equal(store.fulfillOrder(order.id), true);

  const fulfilled = store.findOrderByRazorpayId(order.razorpay_order_id);
  assert.equal(fulfilled.status, 'fulfilled');
  assert.deepEqual(fulfilled.items, [{ id: 'studio-kit', name: 'Studio Kit', price: 1250, filePath: 'studio-guide.pdf', fileName: 'studio-guide.pdf' }]);
  const dashboard = store.getDashboard();
  assert.equal(dashboard.metrics.paid_orders, 1);
  assert.equal(dashboard.metrics.gross_sales, 125000);
  assert.equal(dashboard.metrics.awaiting_fulfillment, 0);
});
