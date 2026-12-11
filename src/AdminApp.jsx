import { useEffect, useMemo, useState } from 'react';
import './admin.css';

const money = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});
const categories = ['PDF Guides', 'Prompt Packs', 'Templates', 'ZIP Bundles', 'Other'];
const artworks = ['studio', 'type', 'planner', 'color', 'social', 'business'];
const emptyProduct = {
  name: '',
  category: 'Templates',
  price: '',
  description: '',
  badge: '',
  artwork: 'studio',
  symbol: '✳',
  format: '',
  active: true,
  file: null,
  hasFile: false,
};

async function api(path, options = {}) {
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const response = await fetch(path, {
    ...options,
    headers: {
      ...(options.body && !isFormData ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Something went wrong. Please try again.');
  return result;
}

function dateLabel(value) {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
}

function statusLabel(status) {
  return status === 'paid' ? 'Needs fulfillment' : status;
}

export default function AdminApp() {
  const [authenticated, setAuthenticated] = useState(null);
  const [username, setUsername] = useState('admin');
  const [credentials, setCredentials] = useState({ username: 'admin', password: '' });
  const [tab, setTab] = useState('dashboard');
  const [dashboard, setDashboard] = useState(null);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [orderFilter, setOrderFilter] = useState('all');
  const [draft, setDraft] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    api('/api/admin/session')
      .then((result) => {
        setAuthenticated(result.authenticated);
        setUsername(result.username);
      })
      .catch((error) => {
        setAuthenticated(false);
        setNotice(error.message);
      });
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    Promise.all([
      api('/api/admin/dashboard'),
      api('/api/admin/products'),
    ]).then(([nextDashboard, nextProducts]) => {
      setDashboard(nextDashboard);
      setProducts(nextProducts);
    }).catch((error) => setNotice(error.message));
  }, [authenticated, refreshKey]);

  useEffect(() => {
    if (!authenticated) return;
    api(`/api/admin/orders?status=${orderFilter}`)
      .then(setOrders)
      .catch((error) => setNotice(error.message));
  }, [authenticated, orderFilter, refreshKey]);

  const activeProducts = useMemo(() => products.filter((product) => product.active), [products]);

  async function signIn(event) {
    event.preventDefault();
    setBusy(true);
    setNotice('');
    try {
      const result = await api('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify(credentials),
      });
      setUsername(result.username);
      setAuthenticated(true);
      setCredentials((current) => ({ ...current, password: '' }));
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    try {
      await api('/api/admin/logout', { method: 'POST' });
      setAuthenticated(false);
      setDashboard(null);
      setProducts([]);
      setOrders([]);
      setTab('dashboard');
      setNotice('');
    } catch (error) {
      setNotice(error.message);
    }
  }

  async function saveProduct(event) {
    event.preventDefault();
    setBusy(true);
    setNotice('');
    let savedProduct = null;
    try {
      const { file, ...productData } = draft;
      savedProduct = await api(editingId ? `/api/admin/products/${editingId}` : '/api/admin/products', {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify({ ...productData, price: Number(draft.price) }),
      });
      if (file) {
        const upload = new FormData();
        upload.append('file', file);
        await api(`/api/admin/products/${savedProduct.id}/file`, {
          method: 'POST',
          body: upload,
        });
      }
      setDraft(null);
      setEditingId(null);
      setRefreshKey((key) => key + 1);
      setNotice(editingId ? 'Product changes saved.' : 'Product created.');
    } catch (error) {
      if (savedProduct && !editingId) setEditingId(savedProduct.id);
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  function openEditor(product = null) {
    setEditingId(product?.id || null);
    setDraft(product ? { ...product, price: String(product.price), file: null } : { ...emptyProduct });
    setNotice('');
  }

  async function toggleProduct(product) {
    setNotice('');
    try {
      if (product.active) {
        await api(`/api/admin/products/${product.id}`, { method: 'DELETE' });
        setNotice('Product archived from the storefront.');
      } else {
        await api(`/api/admin/products/${product.id}`, {
          method: 'PUT',
          body: JSON.stringify({ ...product, active: true }),
        });
        setNotice('Product restored to the storefront.');
      }
      setRefreshKey((key) => key + 1);
    } catch (error) {
      setNotice(error.message);
    }
  }

  async function fulfill(order) {
    setNotice('');
    try {
      await api(`/api/admin/orders/${order.id}/fulfill`, { method: 'PATCH' });
      setNotice('Order marked as fulfilled.');
      setRefreshKey((key) => key + 1);
    } catch (error) {
      setNotice(error.message);
    }
  }

  if (authenticated === null) {
    return <main className="admin-login-page"><div className="admin-login-card"><img className="admin-login-logo" src="/happy-toonzz-star-mascot.png" alt="Happy Toonzz star mascot logo" /><p className="admin-kicker">HAPPY TOONZZ · ADMIN</p><h1>One moment…</h1></div></main>;
  }

  if (!authenticated) {
    return (
      <main className="admin-login-page">
        <form className="admin-login-card" onSubmit={signIn}>
          <a className="admin-brand" href="/"><img className="admin-brand-image" src="/happy-toonzz-star-mascot.png" alt="" /> Happy Toonzz</a>
          <p className="admin-kicker">YOUR AI VIDEO CREATOR SHOP</p>
          <h1>Welcome back.</h1>
          <p className="login-intro">Sign in to look after your shop.</p>
          <label>Username<input autoComplete="username" value={credentials.username} onChange={(event) => setCredentials({ ...credentials, username: event.target.value })} required /></label>
          <label>Password<input type="password" autoComplete="current-password" value={credentials.password} onChange={(event) => setCredentials({ ...credentials, password: event.target.value })} required /></label>
          {notice && <p className="admin-notice error" role="alert">{notice}</p>}
          <button className="admin-primary-button" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'} <span>↗</span></button>
          <a className="back-to-shop" href="/">← Back to the shop</a>
        </form>
      </main>
    );
  }

  const titles = {
    dashboard: ['Your creator shop at a glance.', 'Here’s what’s happening with your digital resources.'],
    products: ['Your products.', 'Manage your AI video ebooks, guides, prompts and ZIP packs.'],
    orders: ['Your orders.', 'Keep track of payments and digital product fulfillment.'],
  };
  const [title, subtitle] = titles[tab];
  const maxSales = Math.max(1, ...(dashboard?.dailySales || []).map((item) => item.sales));

  return (
    <div className="admin-app">
      <aside className="admin-sidebar">
        <a className="admin-brand" href="/"><img className="admin-brand-image" src="/happy-toonzz-star-mascot.png" alt="" /> Happy Toonzz</a>
        <p className="sidebar-label">YOUR SHOP</p>
        <nav className="admin-nav" aria-label="Admin navigation">
          <button className={tab === 'dashboard' ? 'selected' : ''} onClick={() => setTab('dashboard')}><span>◫</span> Dashboard</button>
          <button className={tab === 'products' ? 'selected' : ''} onClick={() => setTab('products')}><span>▤</span> Products <small>{activeProducts.length}</small></button>
          <button className={tab === 'orders' ? 'selected' : ''} onClick={() => setTab('orders')}><span>↗</span> Orders {dashboard?.metrics.awaiting_fulfillment > 0 && <small className="nav-alert">{dashboard.metrics.awaiting_fulfillment}</small>}</button>
        </nav>
        <div className="sidebar-bottom">
          <div className="admin-user"><span>{username.slice(0, 1).toUpperCase()}</span><div><strong>{username}</strong><small>Shop admin</small></div></div>
          <button className="signout-button" onClick={signOut}>Sign out ↗</button>
          <a className="view-shop-link" href="/">← View storefront</a>
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-header"><div><p className="admin-kicker">HAPPY TOONZZ <span>·</span> {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p><h1>{title}</h1><p>{subtitle}</p></div><a className="storefront-button" href="/">View shop ↗</a></header>
        {notice && <div className="admin-notice" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss">×</button></div>}

        {tab === 'dashboard' && (
          <section className="dashboard-content">
            <div className="metric-grid">
              <article className="metric-card metric-primary"><span>Total sales</span><strong>{money.format((dashboard?.metrics.gross_sales || 0) / 100)}</strong><small>From successfully paid orders</small><span className="metric-flower">✳</span></article>
              <article className="metric-card"><span>Paid orders</span><strong>{dashboard?.metrics.paid_orders ?? '—'}</strong><small>Payments confirmed</small><span className="metric-icon">↗</span></article>
              <article className="metric-card"><span>To fulfill</span><strong>{dashboard?.metrics.awaiting_fulfillment ?? '—'}</strong><small>Paid, awaiting your action</small><span className="metric-icon">○</span></article>
              <article className="metric-card"><span>Live products</span><strong>{dashboard?.metrics.active_products ?? '—'}</strong><small>Available in the shop</small><span className="metric-icon">✳</span></article>
            </div>
            <div className="dashboard-columns">
              <section className="admin-panel sales-panel">
                <div className="panel-heading"><div><p className="admin-kicker">THE LAST SEVEN DAYS</p><h2>Sales at a glance</h2></div><span className="chart-total">{money.format((dashboard?.dailySales || []).reduce((sum, item) => sum + item.sales, 0) / 100)}</span></div>
                <div className="sales-chart" aria-label="Daily sales for the last seven days">
                  {(dashboard?.dailySales || []).map((item) => (
                    <div className="chart-column" key={item.day} title={`${item.day}: ${money.format(item.sales / 100)}`}>
                      <span className="chart-value">{item.sales ? money.format(item.sales / 100) : ''}</span>
                      <div className="chart-track"><div className="chart-bar" style={{ height: `${Math.max(4, (item.sales / maxSales) * 100)}%` }} /></div>
                      <small>{new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${item.day}T12:00:00Z`))}</small>
                    </div>
                  ))}
                </div>
              </section>
              <section className="admin-panel quick-panel">
                <p className="admin-kicker">QUICK ACTION</p><h2>Add a creator resource.</h2><p>Got a new AI video ebook, prompt pack or ZIP bundle? Add it to the shop.</p><button className="admin-primary-button" onClick={() => { setTab('products'); openEditor(); }}>Create a product <span>＋</span></button>
                <div className="quick-stats"><span>Pending payments</span><strong>{dashboard?.metrics.pending_payments ?? '—'}</strong></div>
              </section>
            </div>
            <section className="admin-panel recent-panel">
              <div className="panel-heading"><div><p className="admin-kicker">JUST IN</p><h2>Recent orders</h2></div><button className="view-all-button" onClick={() => setTab('orders')}>View all orders ↗</button></div>
              <OrdersTable orders={dashboard?.recentOrders || []} onFulfill={fulfill} compact />
            </section>
          </section>
        )}

        {tab === 'products' && (
          <section className="admin-panel products-panel">
            <div className="panel-heading"><div><p className="admin-kicker">YOUR CREATIVE SHELF</p><h2>Products <span className="count-pill">{products.length}</span></h2></div><button className="admin-primary-button add-product-button" onClick={() => openEditor()}>Add product <span>＋</span></button></div>
            <div className="table-scroll"><table className="admin-table"><thead><tr><th>PRODUCT</th><th>CATEGORY</th><th>PRICE</th><th>DOWNLOAD FILE</th><th>STATUS</th><th /></tr></thead><tbody>
              {products.map((product) => <tr key={product.id}>
                <td><div className="product-cell"><span className={`product-swatch art-${product.artwork}`}>{product.symbol}</span><div><strong>{product.name}</strong><small>{product.format}</small></div></div></td>
                <td>{product.category}</td><td>{money.format(product.price)}</td><td><span className={`status-pill ${product.hasFile ? 'status-fulfilled' : 'status-archived'}`}>{product.hasFile ? 'File ready' : 'Add file'}</span>{product.hasFile && <small className="admin-file-name">{product.fileName}</small>}</td><td><span className={`status-pill ${product.active ? 'status-live' : 'status-archived'}`}>{product.active ? 'Live' : 'Archived'}</span></td>
                <td className="table-actions"><button onClick={() => openEditor(product)}>Edit</button><button className={product.active ? 'archive-action' : ''} onClick={() => toggleProduct(product)}>{product.active ? 'Archive' : 'Restore'}</button></td>
              </tr>)}
              {!products.length && <tr><td className="table-empty" colSpan="6">No products yet. Add your first creator resource.</td></tr>}
            </tbody></table></div>
          </section>
        )}

        {tab === 'orders' && (
          <section className="admin-panel orders-panel">
            <div className="panel-heading"><div><p className="admin-kicker">PAYMENTS & DELIVERY</p><h2>Order history <span className="count-pill">{orders.length}</span></h2></div><label className="filter-select">Show<select value={orderFilter} onChange={(event) => setOrderFilter(event.target.value)}><option value="all">All orders</option><option value="pending">Pending payment</option><option value="paid">Needs fulfillment</option><option value="fulfilled">Fulfilled</option></select></label></div>
            <OrdersTable orders={orders} onFulfill={fulfill} />
          </section>
        )}
      </main>

      {draft && <div className="admin-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) { setDraft(null); setEditingId(null); } }}>
        <form className="product-editor" onSubmit={saveProduct}>
          <header><div><p className="admin-kicker">{editingId ? 'TWEAK THE DETAILS' : 'ADD A CREATOR RESOURCE'}</p><h2>{editingId ? 'Edit product' : 'Create product'}</h2></div><button type="button" className="editor-close" onClick={() => { setDraft(null); setEditingId(null); }} aria-label="Close">×</button></header>
          <div className="editor-grid">
            <label className="field-wide">Product name<input maxLength="80" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required placeholder="e.g. AI Video Generation Guide" /></label>
            <label>Category<select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}>{categories.map((item) => <option key={item}>{item}</option>)}</select></label>
            <label>Price (INR)<input type="number" min="1" max="1000000" step="1" value={draft.price} onChange={(event) => setDraft({ ...draft, price: event.target.value })} required placeholder="599" /></label>
            <label className="field-wide">Description<textarea maxLength="240" rows="3" value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} required placeholder="What will creators learn or be able to make?" /></label>
            <label>Download format<input maxLength="60" value={draft.format} onChange={(event) => setDraft({ ...draft, format: event.target.value })} required placeholder="PDF ebook, ZIP bundle" /></label>
            <label>Small badge <span className="field-hint">Optional</span><input maxLength="20" value={draft.badge} onChange={(event) => setDraft({ ...draft, badge: event.target.value })} placeholder="BESTSELLER" /></label>
            <label>Artwork style<select value={draft.artwork} onChange={(event) => setDraft({ ...draft, artwork: event.target.value })}>{artworks.map((item) => <option key={item}>{item}</option>)}</select></label>
            <label>Artwork symbol<input maxLength="4" value={draft.symbol} onChange={(event) => setDraft({ ...draft, symbol: event.target.value })} required placeholder="✳" /></label>
            <label className="field-wide file-upload-field">Digital product file <span className="field-hint">PDF, DOC, DOCX or ZIP · up to 100 MB</span>{draft.hasFile && <small className="current-file">Current file: {draft.fileName}. Upload another to replace it for future orders.</small>}<input type="file" accept=".pdf,.doc,.docx,.zip,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/zip" onChange={(event) => setDraft({ ...draft, file: event.target.files?.[0] || null })} required={!draft.hasFile} /></label>
          </div>
          {notice && <p className="admin-notice error" role="alert">{notice}</p>}
          <footer><button type="button" className="editor-cancel" onClick={() => { setDraft(null); setEditingId(null); }}>Cancel</button><button className="admin-primary-button" disabled={busy}>{busy ? 'Saving…' : editingId ? 'Save changes' : 'Create product'} <span>↗</span></button></footer>
        </form>
      </div>}
    </div>
  );
}

function OrdersTable({ orders, onFulfill, compact = false }) {
  if (!orders.length) return <div className="orders-empty"><span>✳</span><p>No orders to show yet.</p><small>When a customer checks out, their order will appear here.</small></div>;
  return (
    <div className="table-scroll"><table className="admin-table order-table"><thead><tr><th>ORDER</th><th>CUSTOMER</th><th>DATE</th><th>AMOUNT</th><th>STATUS</th>{!compact && <th />}</tr></thead><tbody>
      {orders.map((order) => <tr key={order.id}>
        <td><strong className="order-items">{order.items.map((item) => item.name).join(', ')}</strong><small className="order-id">{order.razorpay_payment_id || order.razorpay_order_id}</small></td>
        <td><strong>{order.customer_name}</strong><small>{order.customer_email}</small></td>
        <td>{dateLabel(order.created_at)}</td><td>{money.format(order.amount / 100)}</td>
        <td><span className={`status-pill status-${order.status}`}>{statusLabel(order.status)}</span></td>
        {!compact && <td className="table-actions">{order.status === 'paid' && <button className="fulfill-action" onClick={() => onFulfill(order)}>Mark fulfilled</button>}</td>}
      </tr>)}
    </tbody></table></div>
  );
}
