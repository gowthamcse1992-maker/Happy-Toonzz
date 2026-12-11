import { createStore } from './store.js';

const SESSION_LIFETIME_MS = 8 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 8;
const MAX_JSON_BYTES = 20 * 1024;
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
const encoder = new TextEncoder();
const supportedFileTypes = new Map([
  ['.pdf', 'application/pdf'],
  ['.zip', 'application/zip'],
  ['.doc', 'application/msword'],
  ['.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
]);
const allowedCategories = new Set(['PDF Guides', 'Prompt Packs', 'Templates', 'ZIP Bundles', 'Other']);
const allowedArtwork = new Set(['studio', 'type', 'planner', 'color', 'social', 'business']);

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

async function readJson(request) {
  const text = await request.text();
  if (encoder.encode(text).byteLength > MAX_JSON_BYTES) {
    return { error: 'Request body is too large.' };
  }
  try {
    return { value: text ? JSON.parse(text) : {} };
  } catch {
    return { error: 'Request body must be valid JSON.' };
  }
}

function publicProduct(product) {
  const { file_key: fileKey, file_name: fileName, file_size: fileSize, file_type: fileType, ...details } = product;
  return {
    ...details,
    hasFile: Boolean(fileKey),
    fileName: fileName || '',
    fileSize: fileSize || 0,
    fileType: fileType || '',
  };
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
  return { value: { name, category, price, description, badge, artwork, symbol, format, active: body.active !== false } };
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function safeEqual(left, right) {
  const leftBytes = encoder.encode(left);
  const rightBytes = encoder.encode(right);
  let difference = leftBytes.length ^ rightBytes.length;
  const length = Math.max(leftBytes.length, rightBytes.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (leftBytes[index] || 0) ^ (rightBytes[index] || 0);
  }
  return difference === 0;
}

function getCookie(request, name) {
  const cookie = request.headers.get('Cookie');
  if (!cookie) return '';
  const match = cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return match ? match.slice(name.length + 1) : '';
}

async function getAdminSession(request, env, store) {
  const token = getCookie(request, 'happytoonzz_admin');
  if (!/^[\da-zA-Z_-]{43}$/.test(token)) return null;
  const tokenHash = await sha256Hex(token);
  const session = await store.findAdminSession(tokenHash, new Date().toISOString());
  if (!session) return null;
  const expiresAt = new Date(Date.now() + SESSION_LIFETIME_MS).toISOString();
  await store.extendAdminSession(tokenHash, expiresAt);
  return { tokenHash, username: env.ADMIN_USERNAME, expiresAt };
}

function sessionCookie(token, request) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `happytoonzz_admin=${token}; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=${SESSION_LIFETIME_MS / 1000}${secure}`;
}

function expiredSessionCookie(request) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `happytoonzz_admin=; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=0${secure}`;
}

function razorpayAuthorization(env) {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) return null;
  return `Basic ${btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`)}`;
}

async function razorpayRequest(env, path, init = {}) {
  const authorization = razorpayAuthorization(env);
  if (!authorization) return null;
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    ...init,
    headers: {
      Authorization: authorization,
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  return { response, payload };
}

async function verifyPaymentSignature(secret, message, signature) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const signatureBytes = new Uint8Array(signature.match(/.{2}/g).map((byte) => Number.parseInt(byte, 16)));
  return crypto.subtle.verify('HMAC', key, signatureBytes, encoder.encode(message));
}

function downloadResponse(object, fileName) {
  const safeName = fileName.replace(/[\r\n"\\]/g, '_').replace(/[^\x20-\x7E]/g, '_').slice(0, 120) || 'download';
  const headers = new Headers({
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${safeName}"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  if (object.size !== undefined) headers.set('Content-Length', String(object.size));
  if (object.httpEtag) headers.set('ETag', object.httpEtag);
  return new Response(object.body, { headers });
}

function normalizedFileName(name, extension) {
  const leafName = name.split(/[\\/]/).pop() || 'download';
  return leafName.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120) || `download${extension}`;
}

async function handleLogin(request, env, store) {
  const username = env.ADMIN_USERNAME;
  const password = env.ADMIN_PASSWORD;
  if (!username || !password || password.length < 12 || password.startsWith('replace_')) {
    return json({ error: 'Set a unique ADMIN_USERNAME and an ADMIN_PASSWORD of at least 12 characters.' }, 503);
  }
  const parsed = await readJson(request);
  if (parsed.error) return json({ error: parsed.error }, 400);
  const ipAddress = request.headers.get('CF-Connecting-IP') || 'unknown';
  const keyHash = await sha256Hex(`${env.ADMIN_SESSION_SECRET || password}:${ipAddress}`);
  const nowMs = Date.now();
  const attempts = await store.findLoginAttempt(keyHash);
  if (
    attempts &&
    nowMs - attempts.window_started_at < LOGIN_WINDOW_MS &&
    attempts.attempts >= MAX_LOGIN_ATTEMPTS
  ) {
    return json({ error: 'Too many sign-in attempts. Please wait 15 minutes and try again.' }, 429);
  }

  const suppliedUsername = typeof parsed.value?.username === 'string' ? parsed.value.username : '';
  const suppliedPassword = typeof parsed.value?.password === 'string' ? parsed.value.password : '';
  if (!safeEqual(suppliedUsername, username) || !safeEqual(suppliedPassword, password)) {
    await store.recordLoginFailure(keyHash, nowMs, LOGIN_WINDOW_MS);
    return json({ error: 'That username or password was not recognized.' }, 401);
  }

  await store.clearLoginAttempt(keyHash);
  const token = randomToken();
  await store.createAdminSession(await sha256Hex(token), new Date(nowMs + SESSION_LIFETIME_MS).toISOString());
  return json({ authenticated: true, username }, 200, { 'Set-Cookie': sessionCookie(token, request) });
}

async function handleProductUpload(request, env, store, productId) {
  const product = await store.findProduct(productId);
  if (!product) return json({ error: 'Product not found.' }, 404);
  if (!env.PRODUCT_FILES) return json({ error: 'R2 product storage is not configured.' }, 503);

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return json({ error: 'Choose a PDF, DOC, DOCX or ZIP file to upload.' }, 400);
  }
  const file = formData.get('file');
  if (!file || typeof file.stream !== 'function' || typeof file.name !== 'string') {
    return json({ error: 'Choose a PDF, DOC, DOCX or ZIP file to upload.' }, 400);
  }
  if (file.size > MAX_UPLOAD_BYTES) return json({ error: 'Files must be 100 MB or smaller.' }, 413);

  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  const fileType = supportedFileTypes.get(extension);
  if (!fileType) return json({ error: 'Upload a PDF, DOC, DOCX or ZIP file.' }, 400);
  const fileKey = `products/${crypto.randomUUID()}${extension}`;
  const fileName = normalizedFileName(file.name, extension);

  await env.PRODUCT_FILES.put(fileKey, file.stream(), { httpMetadata: { contentType: fileType } });
  let updated;
  try {
    updated = await store.attachProductFile(productId, {
      fileKey,
      fileName,
      fileSize: file.size,
      fileType,
    });
  } catch (error) {
    await env.PRODUCT_FILES.delete(fileKey);
    throw error;
  }
  if (!updated) {
    await env.PRODUCT_FILES.delete(fileKey);
    return json({ error: 'Product not found.' }, 404);
  }
  return json(publicProduct(updated));
}

async function handleDownload(request, env, store, token, productId) {
  if (!/^[\da-zA-Z_-]{43}$/.test(token)) {
    return json({ error: 'This download link is invalid or has expired.' }, 404);
  }
  const order = await store.findOrderByDownloadToken(await sha256Hex(token));
  if (!order || !['paid', 'fulfilled'].includes(order.status)) {
    return json({ error: 'This download is not available.' }, 404);
  }
  const item = order.items.find((product) => product.id === productId);
  if (!item || typeof item.fileKey !== 'string' || !item.fileKey.startsWith('products/')) {
    return json({ error: 'This product is not included in the order.' }, 404);
  }
  if (!env.PRODUCT_FILES) return json({ error: 'R2 product storage is not configured.' }, 503);
  const object = await env.PRODUCT_FILES.get(item.fileKey);
  if (!object) return json({ error: 'This product file is unavailable. Please contact support.' }, 404);
  return downloadResponse(object, item.fileName || 'download');
}

async function handleApi(request, env) {
  if (!env.DB) return json({ error: 'D1 database binding DB is not configured.' }, 503);
  const store = createStore(env);
  const url = new URL(request.url);
  const { pathname } = url;

  if (request.method === 'GET' && pathname === '/api/health') {
    await env.DB.prepare('SELECT 1 AS ok').first();
    return json({ status: 'ok' });
  }
  if (request.method === 'GET' && pathname === '/api/products') {
    return json((await store.listProducts()).map(publicProduct));
  }

  if (request.method === 'POST' && pathname === '/api/checkout/order') {
    const parsed = await readJson(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const { productIds, customerName, customerEmail } = parsed.value ?? {};
    if (
      !Array.isArray(productIds) ||
      productIds.length === 0 ||
      productIds.length > 30 ||
      productIds.some((id) => typeof id !== 'string')
    ) {
      return json({ error: 'Choose valid products to continue.' }, 400);
    }
    const uniqueIds = [...new Set(productIds)];
    const orderProducts = await Promise.all(uniqueIds.map((id) => store.findProduct(id)));
    if (orderProducts.some((product) => !product || !product.active)) {
      return json({ error: 'One or more products are no longer available.' }, 400);
    }
    if (orderProducts.some((product) => !product.file_key)) {
      return json({ error: 'One or more products are still being prepared for download.' }, 409);
    }
    const cleanName = typeof customerName === 'string' ? customerName.trim() : '';
    const cleanEmail = typeof customerEmail === 'string' ? customerEmail.trim().toLowerCase() : '';
    if (!cleanName || cleanName.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 254) {
      return json({ error: 'Enter a valid name and email address before checkout.' }, 400);
    }
    const authorization = razorpayAuthorization(env);
    if (!authorization) return json({ error: 'Payments are not configured yet. Add your Razorpay keys as Worker secrets.' }, 503);

    const amount = orderProducts.reduce((sum, product) => sum + product.price, 0) * 100;
    try {
      const gateway = await razorpayRequest(env, '/orders', {
        method: 'POST',
        body: JSON.stringify({
          amount,
          currency: 'INR',
          receipt: `happytoonzz_${Date.now()}`.slice(0, 40),
          notes: { shop: 'happy_toonzz' },
        }),
      });
      if (!gateway?.response.ok || !gateway.payload?.id) {
        console.error('Razorpay order creation failed with status:', gateway?.response.status || 'no response');
        return json({ error: 'Could not start checkout. Please try again.' }, 502);
      }

      const items = orderProducts.map((product) => ({
        id: product.id,
        name: product.name,
        category: product.category,
        price: product.price,
        format: product.format,
        fileKey: product.file_key,
        fileName: product.file_name,
        fileType: product.file_type,
      }));
      const downloadToken = randomToken();
      await store.createOrder({
        razorpayOrderId: gateway.payload.id,
        amount: gateway.payload.amount,
        currency: gateway.payload.currency,
        customerName: cleanName,
        customerEmail: cleanEmail,
        items,
        downloadTokenHash: await sha256Hex(downloadToken),
      });
      return json({
        orderId: gateway.payload.id,
        amount: gateway.payload.amount,
        currency: gateway.payload.currency,
        keyId: env.RAZORPAY_KEY_ID,
        products: orderProducts.map(({ id, name }) => ({ id, name })),
        downloadToken,
      });
    } catch (error) {
      console.error('Razorpay order creation or D1 persistence failed:', error);
      return json({ error: 'Could not start checkout. Please try again.' }, 502);
    }
  }

  if (request.method === 'POST' && pathname === '/api/checkout/verify') {
    const parsed = await readJson(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const {
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: signature,
    } = parsed.value ?? {};
    if (
      typeof orderId !== 'string' ||
      typeof paymentId !== 'string' ||
      typeof signature !== 'string' ||
      !/^[\da-f]{64}$/i.test(signature)
    ) {
      return json({ error: 'Payment details are incomplete or invalid.' }, 400);
    }
    const authorization = razorpayAuthorization(env);
    if (!authorization) return json({ error: 'Payments are not configured yet. Add your Razorpay keys as Worker secrets.' }, 503);
    if (!(await verifyPaymentSignature(env.RAZORPAY_KEY_SECRET, `${orderId}|${paymentId}`, signature))) {
      return json({ error: 'We could not verify this payment. Please contact support before trying again.' }, 400);
    }

    try {
      const savedOrder = await store.findOrderByRazorpayId(orderId);
      if (!savedOrder) return json({ error: 'This order could not be found. Please contact support.' }, 404);
      if (savedOrder.status !== 'pending') {
        if (savedOrder.razorpay_payment_id !== paymentId) {
          return json({ error: 'This order has already been confirmed with different payment details.' }, 409);
        }
        return json({ verified: true, paymentId, productIds: savedOrder.items.map((item) => item.id) });
      }

      const gateway = await razorpayRequest(env, `/orders/${encodeURIComponent(orderId)}`);
      if (!gateway?.response.ok || !gateway.payload) {
        console.error('Razorpay order lookup failed with status:', gateway?.response.status || 'no response');
        return json({ error: 'Could not confirm payment status. Please contact support with your payment ID.' }, 502);
      }
      if (
        gateway.payload.status !== 'paid' ||
        gateway.payload.currency !== savedOrder.currency ||
        gateway.payload.amount !== savedOrder.amount ||
        gateway.payload.notes?.shop !== 'happy_toonzz'
      ) {
        return json({ error: 'This order is not marked as paid. Please contact support if you were charged.' }, 400);
      }

      const paidOrder = await store.markOrderPaid(orderId, paymentId);
      if (!paidOrder || paidOrder.razorpay_payment_id !== paymentId) {
        return json({ error: 'This payment is already being processed. Please check your orders shortly.' }, 409);
      }
      return json({ verified: true, paymentId, productIds: paidOrder.items.map((item) => item.id) });
    } catch (error) {
      console.error('Razorpay payment verification or D1 lookup failed:', error);
      return json({ error: 'Could not confirm payment status. Please contact support with your payment ID.' }, 502);
    }
  }

  if (request.method === 'GET' && pathname === '/api/admin/session') {
    const session = await getAdminSession(request, env, store);
    return json({ authenticated: Boolean(session), username: env.ADMIN_USERNAME || 'admin' });
  }
  if (request.method === 'POST' && pathname === '/api/admin/login') {
    return handleLogin(request, env, store);
  }
  if (request.method === 'POST' && pathname === '/api/admin/logout') {
    const token = getCookie(request, 'happytoonzz_admin');
    if (/^[\da-zA-Z_-]{43}$/.test(token)) {
      await store.deleteAdminSession(await sha256Hex(token));
    }
    return json({ authenticated: false }, 200, { 'Set-Cookie': expiredSessionCookie(request) });
  }

  const session = await getAdminSession(request, env, store);
  if (pathname.startsWith('/api/admin/')) {
    if (!session) return json({ error: 'Please sign in to continue.' }, 401);
    if (request.method === 'GET' && pathname === '/api/admin/dashboard') {
      return json(await store.getDashboard());
    }
    if (request.method === 'GET' && pathname === '/api/admin/products') {
      return json((await store.listProducts({ includeArchived: true })).map(publicProduct));
    }
    if (request.method === 'POST' && pathname === '/api/admin/products') {
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, 400);
      const product = validateProduct(parsed.value);
      if (product.error) return json({ error: product.error }, 400);
      return json(publicProduct(await store.createProduct(product.value)), 201);
    }
    if (request.method === 'GET' && pathname === '/api/admin/orders') {
      const status = url.searchParams.get('status') || 'all';
      if (!['all', 'pending', 'paid', 'fulfilled'].includes(status)) {
        return json({ error: 'Choose a valid order status.' }, 400);
      }
      return json(await store.listOrders(status));
    }

    const uploadMatch = pathname.match(/^\/api\/admin\/products\/([^/]+)\/file$/);
    if (request.method === 'POST' && uploadMatch) {
      return handleProductUpload(request, env, store, decodeURIComponent(uploadMatch[1]));
    }
    const productMatch = pathname.match(/^\/api\/admin\/products\/([^/]+)$/);
    if (productMatch) {
      const productId = decodeURIComponent(productMatch[1]);
      if (request.method === 'PUT') {
        const parsed = await readJson(request);
        if (parsed.error) return json({ error: parsed.error }, 400);
        const product = validateProduct(parsed.value);
        if (product.error) return json({ error: product.error }, 400);
        const updated = await store.updateProduct(productId, product.value);
        return updated ? json(publicProduct(updated)) : json({ error: 'Product not found.' }, 404);
      }
      if (request.method === 'DELETE') {
        if (!(await store.archiveProduct(productId))) return json({ error: 'Active product not found.' }, 404);
        return json({ archived: true });
      }
    }
    const fulfillMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)\/fulfill$/);
    if (request.method === 'PATCH' && fulfillMatch) {
      const orderId = decodeURIComponent(fulfillMatch[1]);
      const existing = (await store.listOrders()).find((order) => order.id === orderId);
      if (!existing) return json({ error: 'Order not found.' }, 404);
      if (existing.status === 'fulfilled') return json(existing);
      if (!(await store.fulfillOrder(orderId))) {
        return json({ error: 'Only paid orders can be marked fulfilled.' }, 409);
      }
      return json((await store.listOrders()).find((order) => order.id === orderId));
    }
    return json({ error: 'Admin API route not found.' }, 404);
  }

  const downloadMatch = pathname.match(/^\/api\/downloads\/([^/]+)\/([^/]+)$/);
  if (request.method === 'GET' && downloadMatch) {
    return handleDownload(
      request,
      env,
      store,
      decodeURIComponent(downloadMatch[1]),
      decodeURIComponent(downloadMatch[2]),
    );
  }
  return json({ error: 'API route not found.' }, 404);
}

async function handleFetch(request, env) {
  const url = new URL(request.url);
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    try {
      return await handleApi(request, env);
    } catch (error) {
      console.error('Cloudflare Worker API request failed:', error);
      return json({ error: 'The service could not complete this request.' }, 500);
    }
  }
  if (!env.ASSETS) return json({ error: 'Static asset binding ASSETS is not configured.' }, 503);
  return env.ASSETS.fetch(request);
}

export { handleFetch };
export default { fetch: handleFetch };
