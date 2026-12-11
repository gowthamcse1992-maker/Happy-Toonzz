import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import Razorpay from 'razorpay';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import {
  archiveProduct,
  attachProductFile,
  createOrder,
  createProduct,
  findOrderByDownloadToken,
  findOrderByRazorpayId,
  findProduct,
  fulfillOrder,
  getDashboard,
  listOrders,
  listProducts,
  markOrderPaid,
  updateProduct,
} from './store.js';

const app = express();
const port = Number(process.env.PORT || 3001);
const sessions = new Map();
const loginAttempts = new Map();
const sessionLifetime = 8 * 60 * 60 * 1000;
const allowedCategories = new Set(['PDF Guides', 'Prompt Packs', 'Templates', 'ZIP Bundles', 'Other']);
const allowedArtwork = new Set(['studio', 'type', 'planner', 'color', 'social', 'business']);
const productFilesDirectory = resolve(process.env.UPLOADS_DIR || 'data/product-files');
const supportedFileTypes = new Map([
  ['.pdf', 'application/pdf'],
  ['.zip', 'application/zip'],
  ['.doc', 'application/msword'],
  ['.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
]);

app.use(express.json({ limit: '20kb' }));
mkdirSync(productFilesDirectory, { recursive: true });

const productFileUpload = multer({
  storage: multer.diskStorage({
    destination: productFilesDirectory,
    filename: (_req, file, callback) => callback(null, `${randomUUID()}${extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 100 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (!supportedFileTypes.has(extname(file.originalname).toLowerCase())) {
      return callback(new Error('Upload a PDF, DOC, DOCX or ZIP file.'));
    }
    return callback(null, true);
  },
});

function handleProductFileUpload(req, res, next) {
  productFileUpload.single('file')(req, res, (error) => {
    if (!error) return next();
    const tooLarge = error.code === 'LIMIT_FILE_SIZE';
    return res.status(tooLarge ? 413 : 400).json({
      error: tooLarge ? 'Files must be 100 MB or smaller.' : error.message,
    });
  });
}

function publicProduct(product) {
  const { file_path: filePath, file_name: fileName, file_size: fileSize, file_type: fileType, ...details } = product;
  return {
    ...details,
    hasFile: Boolean(filePath),
    fileName: fileName || '',
    fileSize: fileSize || 0,
    fileType: fileType || '',
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/products', (_req, res) => {
  res.json(listProducts().map(publicProduct));
});

function getRazorpay() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) return null;
  return {
    keyId,
    client: new Razorpay({ key_id: keyId, key_secret: keySecret }),
  };
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  const length = Math.max(leftBuffer.length, rightBuffer.length, 1);
  const paddedLeft = Buffer.alloc(length);
  const paddedRight = Buffer.alloc(length);
  leftBuffer.copy(paddedLeft);
  rightBuffer.copy(paddedRight);
  return timingSafeEqual(paddedLeft, paddedRight) && leftBuffer.length === rightBuffer.length;
}

function getAdminSession(req) {
  const token = req.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('happytoonzz_admin='))
    ?.slice('happytoonzz_admin='.length);
  if (!token) return null;
  const session = sessions.get(token);
  if (!session || session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  session.expiresAt = Date.now() + sessionLifetime;
  return session;
}

function requireAdmin(req, res, next) {
  const session = getAdminSession(req);
  if (!session) return res.status(401).json({ error: 'Please sign in to continue.' });
  req.adminSession = session;
  return next();
}

function requireExistingProduct(req, res, next) {
  if (!findProduct(req.params.id)) return res.status(404).json({ error: 'Product not found.' });
  return next();
}

function validateProduct(body) {
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const category = typeof body?.category === 'string' ? body.category : '';
  const price = Number(body?.price);
  const description = typeof body?.description === 'string' ? body.description.trim() : '';
  const badge = typeof body?.badge === 'string' ? body.badge.trim() : '';
  const artwork = typeof body?.artwork === 'string' ? body.artwork : '';
  const symbol = typeof body?.symbol === 'string' ? body.symbol.trim() : '';
  const format = typeof body?.format === 'string' ? body.format.trim() : '';

  if (!name || name.length > 80) return { error: 'Product name is required and must be 80 characters or fewer.' };
  if (!allowedCategories.has(category)) return { error: 'Choose a valid product category.' };
  if (!Number.isSafeInteger(price) || price < 1 || price > 1000000) return { error: 'Price must be a whole number between ₹1 and ₹10,00,000.' };
  if (!description || description.length > 240) return { error: 'Description is required and must be 240 characters or fewer.' };
  if (badge.length > 20) return { error: 'Badge must be 20 characters or fewer.' };
  if (!allowedArtwork.has(artwork)) return { error: 'Choose a valid product artwork style.' };
  if (!symbol || [...symbol].length > 4) return { error: 'Symbol is required and must be 4 characters or fewer.' };
  if (!format || format.length > 60) return { error: 'Format is required and must be 60 characters or fewer.' };

  return { name, category, price, description, badge, artwork, symbol, format, active: body.active !== false };
}

app.post('/api/checkout/order', async (req, res) => {
  const { productIds, customerName, customerEmail } = req.body ?? {};
  if (
    !Array.isArray(productIds) ||
    productIds.length === 0 ||
    productIds.length > 30 ||
    productIds.some((id) => typeof id !== 'string')
  ) {
    return res.status(400).json({ error: 'Choose valid products to continue.' });
  }
  const uniqueIds = [...new Set(productIds)];
  const orderProducts = uniqueIds.map((id) => findProduct(id));
  if (orderProducts.some((product) => !product || !product.active)) {
    return res.status(400).json({ error: 'One or more products are no longer available.' });
  }
  if (orderProducts.some((product) => !product.file_path)) {
    return res.status(409).json({ error: 'One or more products are still being prepared for download.' });
  }
  const cleanName = typeof customerName === 'string' ? customerName.trim() : '';
  const cleanEmail = typeof customerEmail === 'string' ? customerEmail.trim().toLowerCase() : '';
  if (!cleanName || cleanName.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 254) {
    return res.status(400).json({ error: 'Enter a valid name and email address before checkout.' });
  }

  const amount = orderProducts.reduce((sum, product) => sum + product.price, 0) * 100;
  const razorpay = getRazorpay();
  if (!razorpay) {
    return res.status(503).json({ error: 'Payments are not configured yet. Add your Razorpay keys to .env.' });
  }

  try {
    const order = await razorpay.client.orders.create({
      amount,
      currency: 'INR',
      receipt: `happytoonzz_${Date.now()}`.slice(0, 40),
      notes: { shop: 'happy_toonzz' },
    });
    const items = orderProducts.map((product) => ({
      id: product.id,
      name: product.name,
      category: product.category,
      price: product.price,
      format: product.format,
      filePath: product.file_path,
      fileName: product.file_name,
      fileType: product.file_type,
    }));
    const downloadToken = randomBytes(32).toString('base64url');
    createOrder({
      razorpayOrderId: order.id,
      amount: order.amount,
      customerName: cleanName,
      customerEmail: cleanEmail,
      items,
      downloadTokenHash: createHash('sha256').update(downloadToken).digest('hex'),
    });
    return res.json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: razorpay.keyId,
      products: orderProducts.map(({ id, name }) => ({ id, name })),
      downloadToken,
    });
  } catch (error) {
    console.error('Razorpay order creation or persistence failed:', error);
    return res.status(502).json({ error: 'Could not start checkout. Please try again.' });
  }
});

app.post('/api/checkout/verify', async (req, res) => {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body ?? {};
  if (
    typeof orderId !== 'string' ||
    typeof paymentId !== 'string' ||
    typeof signature !== 'string' ||
    !/^[\da-f]{64}$/i.test(signature)
  ) {
    return res.status(400).json({ error: 'Payment details are incomplete or invalid.' });
  }

  const razorpay = getRazorpay();
  if (!razorpay) {
    return res.status(503).json({ error: 'Payments are not configured yet. Add your Razorpay keys to .env.' });
  }

  const expected = createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest();
  const received = Buffer.from(signature, 'hex');
  if (received.length !== expected.length || !timingSafeEqual(expected, received)) {
    return res.status(400).json({ error: 'We could not verify this payment. Please contact support before trying again.' });
  }

  try {
    const savedOrder = findOrderByRazorpayId(orderId);
    if (!savedOrder) {
      return res.status(404).json({ error: 'This order could not be found. Please contact support.' });
    }
    if (savedOrder.status !== 'pending') {
      if (savedOrder.razorpay_payment_id !== paymentId) {
        return res.status(409).json({ error: 'This order has already been confirmed with different payment details.' });
      }
      return res.json({ verified: true, paymentId, productIds: savedOrder.items.map((item) => item.id) });
    }

    const gatewayOrder = await razorpay.client.orders.fetch(orderId);
    if (
      gatewayOrder.status !== 'paid' ||
      gatewayOrder.currency !== savedOrder.currency ||
      gatewayOrder.amount !== savedOrder.amount ||
      gatewayOrder.notes?.shop !== 'happy_toonzz'
    ) {
      return res.status(400).json({ error: 'This order is not marked as paid. Please contact support if you were charged.' });
    }

    const paidOrder = markOrderPaid(orderId, paymentId);
    if (!paidOrder || paidOrder.razorpay_payment_id !== paymentId) {
      return res.status(409).json({ error: 'This payment is already being processed. Please check your orders shortly.' });
    }
    return res.json({ verified: true, paymentId, productIds: paidOrder.items.map((item) => item.id) });
  } catch (error) {
    console.error('Razorpay payment verification failed:', error);
    return res.status(502).json({ error: 'Could not confirm payment status. Please contact support with your payment ID.' });
  }
});

app.get('/api/admin/session', (req, res) => {
  res.json({ authenticated: Boolean(getAdminSession(req)), username: process.env.ADMIN_USERNAME || 'admin' });
});

app.post('/api/admin/login', (req, res) => {
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;
  if (!username || !password || password.length < 12 || password === 'replace_with_a_long_unique_password') {
    return res.status(503).json({ error: 'Set a unique ADMIN_USERNAME and an ADMIN_PASSWORD of at least 12 characters in .env.' });
  }

  const now = Date.now();
  const attemptKey = req.ip;
  const attempts = loginAttempts.get(attemptKey);
  if (attempts && now - attempts.startedAt < 15 * 60 * 1000 && attempts.count >= 8) {
    return res.status(429).json({ error: 'Too many sign-in attempts. Please wait 15 minutes and try again.' });
  }

  const suppliedUsername = typeof req.body?.username === 'string' ? req.body.username : '';
  const suppliedPassword = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!safeEqual(suppliedUsername, username) || !safeEqual(suppliedPassword, password)) {
    if (!attempts || now - attempts.startedAt >= 15 * 60 * 1000) {
      loginAttempts.set(attemptKey, { count: 1, startedAt: now });
    } else {
      attempts.count += 1;
    }
    return res.status(401).json({ error: 'That username or password was not recognized.' });
  }

  loginAttempts.delete(attemptKey);
  const token = randomBytes(32).toString('base64url');
  sessions.set(token, { expiresAt: now + sessionLifetime });
  res.cookie('happytoonzz_admin', token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    maxAge: sessionLifetime,
    path: '/api/admin',
  });
  return res.json({ authenticated: true, username });
});

app.post('/api/admin/logout', (req, res) => {
  const session = getAdminSession(req);
  if (session) {
    const token = req.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith('happytoonzz_admin='))?.slice('happytoonzz_admin='.length);
    sessions.delete(token);
  }
  res.clearCookie('happytoonzz_admin', { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/api/admin' });
  return res.json({ authenticated: false });
});

app.get('/api/admin/dashboard', requireAdmin, (_req, res) => {
  res.json(getDashboard());
});

app.get('/api/admin/products', requireAdmin, (_req, res) => {
  res.json(listProducts({ includeArchived: true }).map(publicProduct));
});

app.post('/api/admin/products', requireAdmin, (req, res) => {
  const product = validateProduct(req.body);
  if (product.error) return res.status(400).json({ error: product.error });
  return res.status(201).json(publicProduct(createProduct(product)));
});

app.put('/api/admin/products/:id', requireAdmin, (req, res) => {
  const product = validateProduct(req.body);
  if (product.error) return res.status(400).json({ error: product.error });
  const updated = updateProduct(req.params.id, product);
  if (!updated) return res.status(404).json({ error: 'Product not found.' });
  return res.json(publicProduct(updated));
});

app.delete('/api/admin/products/:id', requireAdmin, (req, res) => {
  if (!archiveProduct(req.params.id)) return res.status(404).json({ error: 'Active product not found.' });
  return res.json({ archived: true });
});

app.post('/api/admin/products/:id/file', requireAdmin, requireExistingProduct, handleProductFileUpload, (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a PDF, DOC, DOCX or ZIP file to upload.' });
  const extension = extname(req.file.originalname).toLowerCase();
  const fileName = basename(req.file.originalname.split(/[\\/]/).pop() || 'download')
    .replace(/[^a-zA-Z0-9._ -]/g, '_')
    .slice(0, 120) || `download${extension}`;
  const updated = attachProductFile(req.params.id, {
    filePath: req.file.filename,
    fileName,
    fileSize: req.file.size,
    fileType: supportedFileTypes.get(extension),
  });
  if (!updated) return res.status(404).json({ error: 'Product not found.' });
  return res.json(publicProduct(updated));
});

app.get('/api/admin/orders', requireAdmin, (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : 'all';
  if (!['all', 'pending', 'paid', 'fulfilled'].includes(status)) {
    return res.status(400).json({ error: 'Choose a valid order status.' });
  }
  return res.json(listOrders(status));
});

app.patch('/api/admin/orders/:id/fulfill', requireAdmin, (req, res) => {
  const existing = listOrders().find((order) => order.id === req.params.id);
  if (!existing) return res.status(404).json({ error: 'Order not found.' });
  if (existing.status === 'fulfilled') return res.json(existing);
  if (!fulfillOrder(req.params.id)) return res.status(409).json({ error: 'Only paid orders can be marked fulfilled.' });
  return res.json(listOrders().find((order) => order.id === req.params.id));
});

app.get('/api/downloads/:token/:productId', (req, res) => {
  const { token, productId } = req.params;
  if (!/^[\da-zA-Z_-]{43}$/.test(token)) {
    return res.status(404).json({ error: 'This download link is invalid or has expired.' });
  }
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const order = findOrderByDownloadToken(tokenHash);
  if (!order || !['paid', 'fulfilled'].includes(order.status)) {
    return res.status(404).json({ error: 'This download is not available.' });
  }
  const item = order.items.find((product) => product.id === productId);
  if (!item || typeof item.filePath !== 'string' || basename(item.filePath) !== item.filePath) {
    return res.status(404).json({ error: 'This product is not included in the order.' });
  }
  const filePath = resolve(productFilesDirectory, item.filePath);
  if (!existsSync(filePath)) {
    return res.status(404).json({ error: 'This product file is unavailable. Please contact support.' });
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.download(filePath, item.fileName, {
    headers: { 'Content-Type': 'application/octet-stream' },
  }, (error) => {
    if (error && !res.headersSent) {
      res.status(500).json({ error: 'The download could not be completed.' });
    }
  });
});

app.use(express.static(join(process.cwd(), 'dist')));
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
  return res.sendFile(join(process.cwd(), 'dist', 'index.html'), (error) => {
    if (error) next();
  });
});

app.listen(port, () => {
  console.log(`Happy Toonzz API listening on http://localhost:${port}`);
});
