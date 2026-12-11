# Happy Toonzz — AI Video Creator Store

A React storefront and admin panel for Happy Toonzz, a Tamil AI-video creator brand. It sells digital resources with a Node/Express API for local development and a Cloudflare Worker, D1 database, R2 file storage, and Razorpay Checkout for Cloudflare hosting. The catalog starts with example PDF guides, ebooks, prompt packs, templates, and ZIP bundles; replace them with your actual products and licensed files.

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

## Deploy to Cloudflare Workers

The Worker serves the built React app and `/api/*` from one origin. Wrangler runs `npm run build` automatically before deploy and local dev, so the static assets exist when Wrangler reads `dist`. D1 stores products, orders, admin sessions, and login limits; R2 stores private product downloads. The Express/SQLite setup above remains available for local development.

1. Install dependencies with `npm ci`.
2. Authenticate with Cloudflare using `npx wrangler login`.
3. Create the production resources:
   ```sh
   npx wrangler d1 create happy_toonzz_store
   npx wrangler r2 bucket create happy-toonzz-product-files
   ```
4. Copy the D1 database ID returned by Wrangler into `database_id` in `wrangler.jsonc`. Keep the database and bucket names aligned with the configuration.
5. Add local Worker secrets by copying `.dev.vars.example` to `.dev.vars`, then set a unique admin password, a long random session secret, and Razorpay keys. Use Razorpay test keys until checkout has been tested.
6. Apply the local schema and start the Worker:
   ```sh
   npm run cf:d1:migrate:local
   npm run cf:dev
   ```
7. Set production secrets without putting them in source control:
   ```sh
   npx wrangler secret put ADMIN_USERNAME
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put ADMIN_SESSION_SECRET
   npx wrangler secret put RAZORPAY_KEY_ID
   npx wrangler secret put RAZORPAY_KEY_SECRET
   ```
   `wrangler secret put` prompts for each value. Add `ADMIN_USERNAME` as a secret; do not put production credentials in `wrangler.jsonc`.
8. Apply the production schema and deploy:
   ```sh
   npm run cf:d1:migrate:remote
   npm run cf:deploy
   ```
9. Open `/api/health` on the deployed site; it should return `{"status":"ok"}`. Sign in at `/admin`, upload your actual product files, and test a complete Razorpay test payment and download.

Cloudflare authentication and an actual D1 database ID are required for deployment. No production resources or account settings are changed by the local build or local migration commands. The first D1 migration seeds example products, which have no downloadable files until you upload them in the admin panel.

The storefront links to the Happy Toonzz social channels: [Instagram @happy_toonzz](https://www.instagram.com/happy_toonzz/), [YouTube @HappyToonzz-g7f](https://www.youtube.com/@HappyToonzz-g7f?app=desktop), and [Facebook Happy Toonzz](https://www.facebook.com/HappyToonzz/).

## Before accepting real orders

- Replace the example product listings with your actual AI video ebooks, PDF documents, prompt libraries, skill files, and compressed ZIP downloads.
- Add your real product files in the admin panel and test the complete checkout/download flow with Razorpay test credentials.
- Download links are shown after successful payment but are not emailed or attached to a customer account. Add transactional email if customers should be able to recover links later.
- For self-hosted Express deployments, back up SQLite and uploaded files on persistent storage. The Cloudflare Worker uses D1 and R2 instead.
- The local Express server keeps admin sessions in memory. Cloudflare Worker sessions and login rate limits are stored in D1 and expire after eight hours.
- Add your tax, refund, privacy, and support policies, and review Razorpay's current integration requirements.
- Use HTTPS and deployment secrets for live Razorpay keys. Never put `RAZORPAY_KEY_SECRET` in frontend code or commit `.env`.

## Scripts

- `npm run dev` — Vite development server
- `npm run dev:server` — Express API with file watching
- `npm run build` — production frontend build
- `npm test` — run backend tests
- `npm start` — start the API server
- `npm run cf:dev` — build the frontend and run the Cloudflare Worker locally
- `npm run cf:deploy` — build and deploy the Worker and frontend assets
- `npm run cf:d1:migrate:local` / `npm run cf:d1:migrate:remote` — apply D1 migrations locally or remotely
