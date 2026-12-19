# KhataFlow — Multi-User GST Billing & Double-Entry Accounting

Vyapar-style GST invoicing, inventory, and party khata backed by a Tally-style double-entry accounting engine where multiple team members collaborate with role-based permissions.

## Demo Accounts (Seeded Automatically on First Visit)

Password for all demo accounts: `demo1234`

| Name | Email | Role | Access |
| --- | --- | --- | --- |
| Aarav Mehta | `owner@khataflow.in` | `OWNER` | Full access: Team RBAC, Company GST Settings, Reports, Billing |
| Priya Sharma | `accountant@khataflow.in` | `ACCOUNTANT` | Ledgers, Vouchers, Trial Balance, P&L, Balance Sheet, GST |
| Rohan Verma | `billing@khataflow.in` | `BILLING_STAFF` | Sales Invoices, Purchase Bills, Parties, Inventory |
| Neha Kapoor | `viewer@khataflow.in` | `VIEWER` | Read-only access across dashboards and reports |

## Free Cloud Deployment (Vercel + Neon / Supabase PostgreSQL)

1. Create a free PostgreSQL database at [Neon](https://neon.tech) or [Supabase](https://supabase.com) and copy the `postgresql://...` connection string.
2. Push this project to a GitHub repository (`.env` and `prisma/*.db` are ignored by `.gitignore`).
3. Import the GitHub repository in [Vercel](https://vercel.com) and add these Environment Variables:
   - `DATABASE_URL` = your Neon/Supabase PostgreSQL connection string
   - `AUTH_SECRET` = a long random string (32+ characters)
4. Click **Deploy**. `vercel.json` automatically runs `npx prisma db push && npm run build` to create all PostgreSQL tables and deploy the app.

## Local Development with PostgreSQL

1. Copy `.env.example` to `.env` and set `DATABASE_URL` (either your Neon URL or `docker compose up -d` using `docker-compose.yml`).
2. Run:
   ```bash
   npm install
   npx prisma db push
   npm run dev
   ```
   *(Note: If running locally on Windows on ARM64, add `PRISMA_CLIENT_ENGINE_TYPE=binary` to your local `.env` before running `npx prisma generate` — keep `prisma/schema.prisma` unchanged for Vercel.)*
