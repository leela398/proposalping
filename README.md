# ProposalPing

**ProposalPing** is a lightweight proposal tracker for freelancers who draft proposals in **Claude**.
Claude does all the writing in chat, then calls ProposalPing's MCP server to save the draft, publish a shareable client link, track views, and record client acceptance.

> **Zero AI inside the app:** ProposalPing contains no LLM SDKs or AI API keys. Claude connects strictly over MCP.

---

## Features

- **Stateless Streamable HTTP MCP Server** (`/mcp/:token`) with 6 tools:
  - `create_proposal` — saves a draft and returns `edit_url` & `public_url`
  - `publish_proposal` — sets status to `sent` so the public link goes live
  - `list_proposals` — lists proposals (optionally filtered by status)
  - `get_proposal` — fetches full proposal details
  - `update_proposal` — partial updates logged to the activity timeline
  - `get_proposal_status` — returns status, view count, acceptance details, and event timeline
- **Freelancer Dashboard** (`/app`): status filters, view counts, proposal editor with live public preview, publish/unpublish/delete, activity timeline, and personal MCP URL management.
- **Public Proposal Page** (`/p/:slug`): clean, printable layout with safe Markdown rendering, 30-minute view deduplication (ignoring owner views), and **Accept** / **Decline** client actions (locked read-only once accepted or declined).

---

## Tech Stack

- **Runtime & Web:** Node.js 20+, TypeScript, Express, EJS templates, vanilla JS & CSS
- **MCP:** `@modelcontextprotocol/sdk` (`StreamableHTTPServerTransport`, stateless mode) + `zod`
- **Database:** PostgreSQL (`pg`, auto-migrated on startup, `connect-pg-simple` sessions)
- **Security:** `bcrypt`, `helmet`, `express-rate-limit`, `express-session`, parameterized SQL, HTML-escaped Markdown

---

## Local Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   Set `DATABASE_URL` to your PostgreSQL connection string (Neon, Render Postgres, or local Postgres) and `SESSION_SECRET` to a random string.

3. **Build and start:**
   ```bash
   npm run build
   npm start
   ```
   Or run in watch mode during development:
   ```bash
   npm run dev
   ```
   On first startup (when `users` is empty), ProposalPing automatically runs migrations and seeds the demo account and 2 sample proposals.

4. **Run checks & tests:**
   ```bash
   npm run typecheck
   npm run test:mcp
   npx tsx scripts/test-e2e.ts
   bash scripts/check-no-ai.sh
   ```

---

## Demo Login Credentials

- **Email:** `demo@proposalping.app`
- **Password:** `Demo@12345`

*(Your personal MCP token is visible inside the **Connect Claude** panel on `/app`.)*

---

## How to Connect to Claude

1. Log in to ProposalPing and open your **Dashboard** (`/app`).
2. In the **Connect Claude** panel, click **Copy URL** to copy your personal MCP URL (`https://<your-domain>/mcp/<token>`).
3. In Claude, open **Claude → Settings → Connectors → Add custom connector**, paste `https://<your-domain>/mcp/<token>`, and save.

### 3 Example Prompts to Try in Claude

1. *"Write a proposal for a website redesign for Green Leaf Organics, ₹85,000, 3 weeks, and save it in ProposalPing."*
2. *"Show me all my proposals and which have been viewed."*
3. *"Change the price of the Green Leaf proposal to ₹75,000 and publish it."*

---

## Deploying to Vercel (Free, No Credit Card Required)

Vercel hosts ProposalPing's Express app and stateless MCP endpoint over HTTPS with **no credit card required** and **no 15-minute spin-down**, paired with your free **Neon** PostgreSQL database:

1. Push this repo to GitHub (already configured via `api/index.ts` and `vercel.json`).
2. Go to [vercel.com/new](https://vercel.com/new), import your `proposalping` GitHub repo.
3. Add these **Environment Variables** in Vercel:
   - `DATABASE_URL` = your Neon PostgreSQL connection string
   - `SESSION_SECRET` = a long random secret string
   - `DEMO_MCP_TOKEN` = `demo_proposalping_mcp_token_32chars_01` (or your own 32+ char token)
   - `NODE_ENV` = `production`
4. Click **Deploy**. Once live, add `BASE_URL=https://<your-project>.vercel.app` in **Project Settings → Environment Variables** and redeploy so generated share links use your production domain.

---

## Deploying to Render (HTTPS)

1. Push this repository to **GitHub**.
2. In the **Render Dashboard**, click **New → Blueprint** and select your repository. Render will read `render.yaml` and provision:
   - The `proposalping` Node web service (`npm install && npm run build`, `npm start`, health check `/health`)
   - The `proposalping-db` PostgreSQL database
3. After the service gets its public URL (e.g. `https://proposalping.onrender.com`), open the web service **Environment** tab on Render and set:
   - `BASE_URL=https://<your-render-service>.onrender.com` (no trailing slash)
4. Trigger a deploy (or wait for the initial deploy to finish) and verify `https://<your-render-service>.onrender.com/health` returns `{"ok":true,...}`.

> **Free-tier cold start tip:** Render's free web service spins down after 15 minutes of inactivity, causing a ~30–50 second cold start on the next request (which can time out Claude's MCP request if it hits a sleeping instance). Before a live demo, open `/health` or `/login` in your browser ~1 minute ahead of time—or ping `/health` every 10 minutes during your demo window—to keep the instance warm.
