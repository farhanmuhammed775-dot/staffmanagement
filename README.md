# SleepCore — Mattress Business Management & Staff Administration System

A complete, full-stack, mobile-first Mattress Business Management and Staff Administration System with two separate portals sharing a centralized database:

1. **Staff Portal** (`/staff/login` → `/staff`)
2. **Admin Portal** (`/admin/login` → `/admin`)

---

## Default Login Credentials

| Portal | Login URL | Username / Staff ID | Password |
| :--- | :--- | :--- | :--- |
| **Admin Portal** | `/admin/login` | `admin` | `Admin@123` |
| **Staff Portal** | `/staff/login` | `aarav` (or `STF-0001`) | `Staff@123` |
| **Staff Portal** | `/staff/login` | `priya` (or `STF-0002`) | `Staff@123` |
| **Staff Portal** | `/staff/login` | `rohan` (or `STF-0003`) | `Staff@123` |

> **Security Note:** Change default passwords after first login using the **Password** button in the sidebar/menu.

---

## Deploy on Cloudflare Workers + Supabase (Production)

The repository includes a full **Hono Cloudflare Worker** (`worker/index.ts`), **Workers Static Assets** config ([`wrangler.jsonc`](wrangler.jsonc)), and **Supabase PostgreSQL** schema & seed SQL (`supabase/`).

### Step 1: Set up Supabase Database
1. Create a project at https://supabase.com
2. Open **SQL Editor → New Query** and run [`supabase/schema.sql`](supabase/schema.sql) (creates all 16 tables, indexes, RLS policies, and the private `receipts` Storage bucket).
3. *(Optional demo data)* Run [`supabase/seed.sql`](supabase/seed.sql) in SQL Editor to create the default admin (`admin / Admin@123`), demo staff (`aarav`, `priya`, `rohan / Staff@123`), catalog, partner accounts, orders, attendance, leaves, and expenses.
4. Go to **Project Settings → API** and copy:
   - **Project URL** (`SUPABASE_URL`)
   - **`service_role` secret key** (`SUPABASE_SERVICE_ROLE_KEY`)

### Step 2: Configure Cloudflare Workers Secrets
In **Cloudflare Dashboard → Workers & Pages → `staffmanagement` → Settings → Variables and Secrets**, add these 3 values (mark keys as **Secret / Encrypted**):

| Variable Name | Value |
| :--- | :--- |
| `SUPABASE_URL` | `https://YOUR_PROJECT_REF.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Your Supabase `service_role` key |
| `JWT_SECRET` | Any random string of 32+ characters |

### Step 3: Build & Deploy Command on Cloudflare
- **Build command:** `npm run build`
- **Deploy command:** `npx wrangler deploy` (automatic when pushing to `main`)

### Step 4: Verify
Open `https://<your-worker-url>/api/health` — confirm:
```json
{
  "status": "ok",
  "runtime": "cloudflare-workers",
  "configured": {
    "supabase_url": true,
    "supabase_service_key": true,
    "jwt_secret": true
  }
}
```
Then log in at `/admin/login` (`admin / Admin@123`) and `/staff/login` (`aarav / Staff@123`).

---

## Local Development (SQLite)

```bash
npm install
npm run dev      # Frontend :5173 + Express/SQLite API :4000
npm run build    # Build dist/ + dist-server/
npm start        # Run local production server on http://localhost:4000
```
