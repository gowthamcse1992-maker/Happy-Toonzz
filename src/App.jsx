import { useEffect, useMemo, useState } from 'react';

const categories = ['Everything', 'PDF Guides', 'Prompt Packs', 'Templates', 'ZIP Bundles'];
const bannerSlides = [
  {
    theme: 'peach',
    accentColor: '#dd216e',
    desktop: '/happy-toonzz-hero-desktop.png',
    mobile: '/happy-toonzz-hero-mobile.png',
    alt: 'Happy Toonzz Store: Make Your Own AI Animated Videos. Step-by-step guides and ready-to-use prompts. Shop Now.',
  },
  {
    theme: 'rainbow',
    accentColor: '#9134f5',
    desktop: '/happy-toonzz-rainbow-feature.png',
    alt: 'Rainbow kitten: Make Your Own AI Animated Videos. Step-by-step guides and ready-to-use prompts. Shop Now.',
  },
];
const money = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

async function loadRazorpay() {
  if (window.Razorpay) return true;
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export default function App() {
  const [products, setProducts] = useState([]);
  const [bannerIndex, setBannerIndex] = useState(0);
  const [category, setCategory] = useState('Everything');
  const [query, setQuery] = useState('');
  const [cart, setCart] = useState([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [loadingProduct, setLoadingProduct] = useState(null);
  const [notice, setNotice] = useState('');
  const [purchase, setPurchase] = useState(null);
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');

  useEffect(() => {
    fetch('/api/products')
      .then((response) => {
        if (!response.ok) throw new Error('Could not load products.');
        return response.json();
      })
      .then(setProducts)
      .catch(() => setNotice('Could not load the shop. Check that the API server is running.'));
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = bannerSlides[bannerIndex].theme;
  }, [bannerIndex]);

  useEffect(() => () => {
    delete document.documentElement.dataset.theme;
  }, []);

  const visibleProducts = useMemo(() => products.filter((product) => {
    const categoryMatches = category === 'Everything' || product.category === category;
    const searchMatches = `${product.name} ${product.description} ${product.category}`
      .toLowerCase()
      .includes(query.toLowerCase().trim());
    return categoryMatches && searchMatches;
  }), [products, category, query]);

  const cartItems = cart.map((id) => products.find((product) => product.id === id)).filter(Boolean);
  const total = cartItems.reduce((sum, product) => sum + product.price, 0);

  function addToCart(product) {
    if (!product.hasFile) {
      setNotice('This creator resource is being prepared. Check back soon.');
      return;
    }
    setCart((items) => items.includes(product.id) ? items : [...items, product.id]);
    setNotice(`${product.name} added to your bag.`);
    window.setTimeout(() => setNotice(''), 2600);
  }

  async function checkout(items) {
    if (!customerName.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail.trim())) {
      setNotice('Add your name and a valid email address before checkout.');
      return;
    }
    setLoadingProduct('bag');
    setNotice('');
    try {
      const response = await fetch('/api/checkout/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productIds: items.map((item) => item.id),
          customerName,
          customerEmail,
        }),
      });
      const order = await response.json();
      if (!response.ok) throw new Error(order.error || 'Could not start checkout.');

      const loaded = await loadRazorpay();
      if (!loaded) throw new Error('Razorpay checkout could not be loaded. Check your connection and try again.');

      const razorpay = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: 'Happy Toonzz',
        description: order.products.map((item) => item.name).join(', '),
        order_id: order.orderId,
        prefill: { name: customerName, email: customerEmail },
        theme: { color: bannerSlides[bannerIndex].accentColor },
        handler: async (payment) => {
          try {
            const verification = await fetch('/api/checkout/verify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payment),
            });
            const result = await verification.json();
            if (!verification.ok || !result.verified) throw new Error(result.error || 'Payment verification failed.');
            const purchasedProducts = result.productIds
              .map((id) => products.find((item) => item.id === id))
              .filter(Boolean);
            setPurchase({ products: purchasedProducts, paymentId: result.paymentId, downloadToken: order.downloadToken });
            setCart((cartIds) => cartIds.filter((id) => !result.productIds.includes(id)));
            setCartOpen(false);
            setLoadingProduct(null);
          } catch (error) {
            setNotice(error.message);
            setLoadingProduct(null);
          }
        },
        modal: {
          ondismiss: () => setLoadingProduct(null),
        },
      });
      razorpay.on('payment.failed', (event) => {
        setNotice(event.error?.description || 'Payment did not go through. Please try again.');
        setLoadingProduct(null);
      });
      razorpay.open();
    } catch (error) {
      setNotice(error.message);
      setLoadingProduct(null);
    }
  }

  return (
    <div className="site-shell">
      <div className="announcement">Tamil creativity, AI video magic &amp; creator packs <span>✳</span> Happy creating.</div>
      <header className="topbar">
        <a className="brand" href="#" aria-label="Happy Toonzz home"><img className="brand-logo" src="/happy-toonzz-star-mascot.png" alt="" /><span>Happy Toonzz</span></a>
        <nav className="main-nav" aria-label="Main navigation">
          <a href="#shop">The shop</a>
          <a href="#story">Meet Happy Toonzz</a>
        </nav>
        <button className="bag-button" onClick={() => setCartOpen(true)} aria-label={`Open bag with ${cart.length} items`}>
          <span>your bag</span><span className="bag-count">{cart.length}</span>
        </button>
      </header>

      <main>
        <section className="hero" aria-label="Happy Toonzz AI video banners" aria-roledescription="carousel">
          <a className="hero-banner" href="#shop" aria-label="Shop guides and prompts for making AI animated videos">
            <picture>
              {bannerSlides[bannerIndex].mobile && <source media="(max-width: 640px)" srcSet={bannerSlides[bannerIndex].mobile} />}
              <img key={bannerIndex} src={bannerSlides[bannerIndex].desktop} alt={bannerSlides[bannerIndex].alt} fetchPriority="high" />
            </picture>
          </a>
          <div className="hero-slider-controls" role="group" aria-label="Banner slides">
            <button type="button" className="hero-slider-arrow" onClick={() => setBannerIndex((index) => (index - 1 + bannerSlides.length) % bannerSlides.length)} aria-label="Previous banner">‹</button>
            <div className="hero-slide-dots">
              {bannerSlides.map((banner, index) => <button key={banner.desktop} type="button" className={bannerIndex === index ? 'hero-slide-dot active' : 'hero-slide-dot'} onClick={() => setBannerIndex(index)} aria-label={`Show banner ${index + 1} of ${bannerSlides.length}`} aria-pressed={bannerIndex === index} />)}
            </div>
            <button type="button" className="hero-slider-arrow" onClick={() => setBannerIndex((index) => (index + 1) % bannerSlides.length)} aria-label="Next banner">›</button>
          </div>
        </section>

        <section id="shop" className="shop-section">
          <div className="section-heading">
            <div><p className="eyebrow">GUIDES, PROMPTS &amp; CREATOR PACKS</p><h2>Make cute, creative videos. <em>Start here.</em></h2></div>
            <p className="section-aside">Ebooks, PDFs, documents<br />and compressed ZIP bundles. <span>♡</span></p>
          </div>
          <div className="shop-controls">
            <div className="filters" role="group" aria-label="Filter products by category">
              {categories.map((item) => <button key={item} className={category === item ? 'filter active' : 'filter'} onClick={() => setCategory(item)}>{item}</button>)}
            </div>
            <label className="search-box"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search creator resources" aria-label="Search products" /><kbd>↵</kbd></label>
          </div>
          <div className="product-grid">
            {visibleProducts.map((product, index) => (
              <article className="product-card" key={product.id}>
                <button className={`product-art art-${product.artwork}`} onClick={() => addToCart(product)} disabled={!product.hasFile} aria-label={`${product.hasFile ? 'Add' : 'Coming soon:'} ${product.name}${product.hasFile ? ' to your bag' : ''}`}>
                  {product.badge && <span className="product-badge">{product.badge}</span>}
                  <span className="art-symbol">{product.symbol}</span>
                  <span className="art-title">{product.name}</span>
                  <span className="art-index">GT—0{index + 1}</span>
                  <span className="art-add">+</span>
                </button>
                <div className="product-meta"><span>{product.category} <i>·</i> {product.format}</span><span>{money.format(product.price)}</span></div>
                <h3>{product.name}</h3>
                <p className="product-description">{product.description}</p>
                <button className="text-link" disabled={!product.hasFile} onClick={() => addToCart(product)}>{product.hasFile ? 'Add to bag' : 'File coming soon'} <span>{product.hasFile ? '↗' : '·'}</span></button>
              </article>
            ))}
            {visibleProducts.length === 0 && <div className="empty-results">No creator resources found. Try another search. <button onClick={() => { setQuery(''); setCategory('Everything'); }}>Clear filters</button></div>}
          </div>
        </section>

        <section className="promise-strip" id="story">
          <div><span className="promise-icon">✳</span><p>Tamil creator roots</p><small>A little local masti in every creative idea.</small></div>
          <div><span className="promise-icon">♡</span><p>Cute &amp; creative AI videos</p><small>Explore playful ideas, prompts and storytelling.</small></div>
          <div><span className="promise-icon">↗</span><p>Make your own</p><small>Guides, PDFs, documents and ZIP skill packs.</small></div>
        </section>
        <section className="social-section" aria-labelledby="social-title">
          <div className="social-heading">
            <p className="eyebrow">FOLLOW HAPPY TOONZZ</p>
            <h2 id="social-title">Come hang out <em>with us.</em></h2>
            <p>Find cute AI videos, new stories and creator updates on our social channels.</p>
          </div>
          <div className="social-card-grid">
            <a className="social-card instagram-card" href="https://www.instagram.com/happy_toonzz/" target="_blank" rel="noreferrer">
              <span className="social-card-top">
                <span className="social-platform-icon instagram-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none">
                    <rect x="3" y="3" width="18" height="18" rx="5" />
                    <circle cx="12" cy="12" r="4" />
                    <circle cx="17.5" cy="6.5" r="1" className="icon-dot" />
                  </svg>
                </span>
                <span className="social-card-arrow" aria-hidden="true">↗</span>
              </span>
              <span className="instagram-community">
                <strong>30K+</strong>
                <span>IN THE HAPPY TOONZZ COMMUNITY</span>
              </span>
              <span className="social-card-copy">
                <span className="social-platform-name">INSTAGRAM</span>
                <strong>@happy_toonzz</strong>
                <span>See cute AI videos, promos and collabs from the creator.</span>
              </span>
            </a>
            <a className="social-card youtube-card" href="https://www.youtube.com/@HappyToonzz-g7f?app=desktop" target="_blank" rel="noreferrer">
              <span className="social-card-top">
                <span className="social-platform-icon youtube-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8ZM9.6 15.6V8.4l6.3 3.6-6.3 3.6Z" />
                  </svg>
                </span>
                <span className="social-card-arrow" aria-hidden="true">↗</span>
              </span>
              <picture className="youtube-banner-preview">
                <source media="(max-width: 640px)" srcSet="/happy-toonzz-channel-mobile.png" />
                <img src="/happy-toonzz-channel-desktop.png" alt="Happy Toonzz: Stories, Animation, Fun." loading="lazy" />
              </picture>
              <span className="social-card-copy">
                <span className="social-platform-name">YOUTUBE</span>
                <strong>@HappyToonzz-g7f</strong>
                <span>Watch our stories, animation and fun. Subscribe for new videos.</span>
              </span>
            </a>
            <a className="social-card facebook-card" href="https://www.facebook.com/HappyToonzz/" target="_blank" rel="noreferrer">
              <span className="social-card-top">
                <span className="social-platform-icon facebook-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <path d="M13.5 21v-8h2.7l.4-3h-3.1V8.1c0-.9.3-1.6 1.6-1.6h1.7V3.8c-.3 0-1.3-.1-2.5-.1-2.5 0-4.1 1.5-4.1 4.3V10H7.4v3h2.8v8h3.3Z" />
                  </svg>
                </span>
                <span className="social-card-arrow" aria-hidden="true">↗</span>
              </span>
              <span className="facebook-community">
                <strong>Stories. Animation. Fun.</strong>
                <span>Keep up with the latest from Happy Toonzz.</span>
              </span>
              <span className="social-card-copy">
                <span className="social-platform-name">FACEBOOK</span>
                <strong>Happy Toonzz</strong>
                <span>Follow our page for new posts and updates.</span>
              </span>
            </a>
          </div>
        </section>
        <section className="closing-note"><span>✳</span><p>Your next great video starts with an idea.</p><a href="#shop">Find a guide or creator pack ↗</a></section>
      </main>

      <footer className="footer"><a className="brand" href="#"><img className="brand-logo footer-logo" src="/happy-toonzz-star-mascot.png" alt="" /><span>Happy Toonzz</span></a><p>Tamil AI content creator &amp; digital resource shop.</p><a className="admin-footer-link" href="/admin">Studio admin</a><a className="social-link" href="https://www.instagram.com/happy_toonzz/" target="_blank" rel="noreferrer">Instagram ↗</a><a className="social-link" href="https://www.youtube.com/@HappyToonzz-g7f?app=desktop" target="_blank" rel="noreferrer">YouTube ↗</a><a className="social-link" href="https://www.facebook.com/HappyToonzz/" target="_blank" rel="noreferrer">Facebook ↗</a><span>© 2026 HAPPY TOONZZ</span></footer>

      {notice && <div className="toast" role="status">{notice}</div>}
      {cartOpen && <div className="drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setCartOpen(false); }}>
        <aside className="cart-drawer" aria-label="Shopping bag">
          <div className="drawer-heading"><div><p className="eyebrow">YOUR CREATOR PACKS</p><h2>Your bag <span>({cartItems.length})</span></h2></div><button className="close-button" onClick={() => setCartOpen(false)} aria-label="Close bag">×</button></div>
          {cartItems.length ? <>
            <div className="cart-list">{cartItems.map((product) => <div className="cart-item" key={product.id}>
              <div className={`cart-thumb art-${product.artwork}`}><span>{product.symbol}</span></div>
              <div className="cart-item-copy"><strong>{product.name}</strong><small>{product.format}</small><button onClick={() => setCart((items) => items.filter((id) => id !== product.id))}>Remove</button></div>
              <span className="cart-price">{money.format(product.price)}</span>
            </div>)}</div>
            <div className="cart-bottom">
              <label className="checkout-field">Your name<input autoComplete="name" value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder="How should we address you?" /></label>
              <label className="checkout-field">Email for your order<input type="email" autoComplete="email" value={customerEmail} onChange={(event) => setCustomerEmail(event.target.value)} placeholder="you@example.com" /></label>
              <div className="subtotal"><span>Subtotal</span><strong>{money.format(total)}</strong></div><p>Taxes, if applicable, calculated at checkout.</p><button className="button button-dark checkout-button" disabled={Boolean(loadingProduct)} onClick={() => checkout(cartItems)}>{loadingProduct ? 'Opening checkout…' : `Checkout · ${money.format(total)}`} <span>↗</span></button><small className="secure-note">Secure checkout powered by Razorpay</small>
            </div>
          </> : <div className="empty-bag"><span>✳</span><h3>Your bag is waiting for a good idea.</h3><p>Explore guides, prompt packs and creator resources.</p><button className="button button-dark" onClick={() => setCartOpen(false)}>Explore the shop ↗</button></div>}
        </aside>
      </div>}

      {purchase && <div className="modal-backdrop" role="presentation"><section className="success-modal" role="dialog" aria-modal="true" aria-labelledby="purchase-title">
        <button className="close-button" onClick={() => setPurchase(null)} aria-label="Close confirmation">×</button>
        <span className="success-mark">✓</span><p className="eyebrow">PAYMENT CONFIRMED</p><h2 id="purchase-title">You're ready to create.</h2><p>Your payment for <strong>{purchase.products.map((product) => product.name).join(', ')}</strong> has been verified.</p><p className="payment-reference">Payment ID · {purchase.paymentId}</p><div className="download-links">{purchase.products.map((product) => <a className="button button-dark" key={product.id} href={`/api/downloads/${encodeURIComponent(purchase.downloadToken)}/${encodeURIComponent(product.id)}`}>Download {product.fileName || product.format} <span>↓</span></a>)}</div><small>Your order is saved in the Happy Toonzz shop admin. Keep this page open until your files are downloaded.</small>
        <button className="button button-dark" onClick={() => setPurchase(null)}>Back to the good stuff</button>
      </section></div>}
    </div>
  );
}
