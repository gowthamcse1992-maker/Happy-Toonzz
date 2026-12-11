# Happy Toonzz — AI Video Creator Store

A React storefront and admin panel for Happy Toonzz, a Tamil AI-video creator brand. It sells digital resources with a Node/Express API, SQLite persistence, and Razorpay Checkout. The catalog starts with example PDF guides, ebooks, prompt packs, templates, and ZIP bundles; replace them with your actual products and licensed files.

The storefront includes a responsive campaign-banner slider whose colors update with each banner, responsive channel banners, and the supplied Happy Toonzz favicon under `public/`.

## Run locally

1. Install Node.js 22.13+.
2. Run `npm install`.
3. Copy `.env.example` to `.env`, set a unique admin password, and add your Razorpay **test** key ID and secret from the Razorpay dashboard.
4. In one terminal run `npm run dev:server`.
5. In another terminal run `npm run dev`, then open the Vite URL it prints.
6. Open `/admin` on the Vite URL and sign in with `ADMIN_USERNAME` and `ADMIN_PASSWORD`.

The browser only receives the public Razorpay key ID. The server creates orders using its own catalog prices, stores orders and products in `data/store.sqlite`, and verifies payment signatures against the secret. Use test credentials until you are ready to accept live payments.

Admins can upload one PDF, DOC, DOCX, or ZIP file per product (up to 100 MB). Files are stored outside the public web root in `data/product-files`; a verified paid order receives a private download link on the confirmation screen. Replacing a product file affects new orders, while existing orders keep their original file reference.

The storefront links to the Happy Toonzz social channels: [Instagram @happy_toonzz](https://www.instagram.com/happy_toonzz/), [YouTube @HappyToonzz-g7f](https://www.youtube.com/@HappyToonzz-g7f?app=desktop), and [Facebook Happy Toonzz](https://www.facebook.com/HappyToonzz/).

## Before accepting real orders

- Replace the example product listings with your actual AI video ebooks, PDF documents, prompt libraries, skill files, and compressed ZIP downloads.
- Add your real product files in the admin panel and test the complete checkout/download flow with Razorpay test credentials.
- Download links are shown after successful payment but are not emailed or attached to a customer account. Add transactional email if customers should be able to recover links later.
- Use persistent, backed-up storage for both SQLite and product files in production; local disk is not suitable for many hosting platforms.
- Admin sessions are held in memory and expire after eight hours; use a durable session store and configure HTTPS before production.
- Add your tax, refund, privacy, and support policies, and review Razorpay's current integration requirements.
- Use HTTPS and deployment secrets for live Razorpay keys. Never put `RAZORPAY_KEY_SECRET` in frontend code or commit `.env`.

## Scripts

- `npm run dev` — Vite development server
- `npm run dev:server` — Express API with file watching
- `npm run build` — production frontend build
- `npm test` — run backend tests
- `npm start` — start the API server
