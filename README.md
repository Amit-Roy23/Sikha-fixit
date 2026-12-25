# SHIKHA FIXIT Operations

One platform for construction projects and facility maintenance (regular jobs and AMC) for SHIKHA FIXIT PRIVATE LIMITED: CRM, tender and BOQ, projects, AMC and complaints, HR and payroll, purchase and stock, subcontractors, equipment, quality and safety, finance, reports and administration.

Built with Next.js, React, TypeScript, Tailwind CSS and MongoDB.

## Demo mode

Demo mode is **on by default**. The login page lists the 14 roles and signs in with one click, without a password. The first visit loads sample data into a separate database, named like your database with `_demo` at the end.

Anyone with the link can use the demo, so never enter real data in it. For the final setup, add `DEMO_MODE=off` in Vercel and redeploy. The app then uses the real, empty database and asks for the first account on `/setup`. Delete the `_demo` database in Atlas when you no longer need it.

## Deploy on Vercel

1. **MongoDB Atlas**: create a cluster and a database user. Under *Network Access*, allow `0.0.0.0/0` (Vercel has no fixed addresses). Copy the connection string and add a database name, for example `…mongodb.net/shikha_fixit`.
2. **Vercel**: import this repository. No build settings are needed.
3. In *Settings → Environment Variables* add `MONGODB_URI`. The build also works without it; the app then shows the setup steps.
4. Deploy (or redeploy after adding the variable). For real use, set `DEMO_MODE=off` and open `/setup` **straight away**. The first person to complete it becomes the Super Admin. To protect the page, set `SETUP_KEY` before you deploy.

| Variable | Needed | Use |
|---|---|---|
| `MONGODB_URI` | yes | Connection string. A replica set is required for transactions; every Atlas cluster is one. |
| `DEMO_MODE` | for real use | `off` ends the demo |
| `MONGODB_DB` | no | Database name, if it is not in the connection string |
| `AUTH_SECRET` | no | Signs login sessions. Without it, a random secret is created and kept in the database. |
| `SETUP_KEY` | no | Asked for on `/setup` |

`vercel.json` runs the functions in Mumbai (`bom1`) and starts the daily automation at 06:00 IST. Choose an Atlas region close to Mumbai.

## Before going live

- *Administration → Company & masters*: check company details, bank details, SLA hours, holidays and choice lists. **Ask your accountant to confirm the PF, ESI and professional tax rates.**
- *HR → Employees*, then *Administration → Users*: create the people, then their logins. Link each login to its employee record for attendance and leave.
- *Administration → Approval rules*: add amount limits, for example a second approver above ₹5 lakh.
- Sample data is for trying the system in a separate database. Records are kept for audit and cannot be deleted one by one.

## Run locally

Needs Node.js 22.24 or later and a MongoDB replica set.

```bash
cp .env.example .env.local
npm install
npm run dev
```

## Tests

The end-to-end test needs a running server with an **empty** database. It creates sample data and runs the workflows as every role.

```bash
npm run typecheck
npm run build
DEMO_MODE=off ALLOW_HTTP=1 npm start
BASE=http://localhost:3000 npm test
```

`ALLOW_HTTP=1` lets the login cookie work without HTTPS on your own computer. Never set it on Vercel.

## How it is organised

- `src/config/entities` defines every record type: fields, statuses, approval steps, actions and who can use them. Lists, forms, record pages and the API all read these definitions.
- `src/server/engine.ts` applies permissions, validation, workflow, history and audit in one database transaction.
- `src/server/handlers` holds the business rules per area. `src/server/ledger.ts` posts stock and double-entry accounts.
- `src/server/views.ts` and `src/server/reports.ts` serve the dashboard, calendars, ledgers and reports.
- `src/lib/offline.ts` and `public/sw.js` keep field entries on the device while offline and send them once.
