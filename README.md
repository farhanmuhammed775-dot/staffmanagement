# SleepCore — Mattress Business Management & Staff Administration System

A complete, full-stack, mobile-first Mattress Business Management and Staff Administration System with two separate portals sharing a centralized real-time database:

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

## Quick Start

```bash
# 1. Install dependencies (if not already installed)
npm install

# 2. Build frontend & backend
npm run build

# 3. Start production server (serves API + UI on http://localhost:4000)
npm start
```

For local development with hot reload:
```bash
npm run dev
# Frontend: http://localhost:5173 (proxies /api to :4000)
# Backend:  http://localhost:4000
```

To reset and re-seed the centralized SQLite database:
```bash
npm run db:reset
```

---

## Architecture & Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Recharts, Leaflet (GPS map verification), jsPDF + autoTable (printable PDF reports)
- **Backend:** Node.js v24 + Express 5 + TypeScript
- **Database:** Centralized SQLite (`node:sqlite` `DatabaseSync`) with WAL mode, foreign keys, ACID transactions, and automatic schema initialization stored at `data/mattress.db`
- **Real-Time Sync:** Authenticated, role-scoped Server-Sent Events (`/api/events`)
- **Security:** `crypto.scryptSync` per-user salted password hashing, timing-safe comparison, JWT in `httpOnly` `SameSite=Lax` cookies, strict server-side RBAC, Zod server-side validation, persistent audit trail (`audit_logs`)
- **Backups:** Admin one-click SQLite snapshot download via `VACUUM INTO` (`/api/admin/backup`)

---

## Core Business Formulas

- **Order Remaining Balance:** `Total Bill - Amount Paid`
- **Salary Calculation:**
  - `Daily Salary = Monthly Salary / Working Days` (e.g., ₹7,020 / 27 = ₹260)
  - `Hourly Salary = Daily Salary / Daily Working Hours` (e.g., ₹260 / 6 = ₹43.33)
  - `Deduction = Missing Hours × Hourly Salary`
  - Approved and Paid salary records lock a **historical snapshot**, so future salary rule changes never alter previous payroll.
- **Commission Engine:**
  - Configurable per staff (`fixed_per_mattress`, `fixed_per_order`, or `percentage`) and trigger (`confirmed` or `delivered`)
  - Unique constraint on `order_id` prevents double-counting when orders are edited or cancelled.
- **Net Profit:**
  - `Net Profit = Sales Revenue - Product Costs - Business Expenses - Salary Expenses - Commission Expenses`
  - Sales revenue, actual cash collections (`payments` table), and unpaid customer balances are strictly separated.
