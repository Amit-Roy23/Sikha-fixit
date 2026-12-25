export const ROLES = {
  super_admin: { label: 'Super Admin', desc: 'System setup, users, roles, master configuration, audit and backup monitoring. Sensitive actions are logged.' },
  director: { label: 'Director / Management', desc: 'Company-wide dashboards, approvals, profitability, exceptions and strategic reports.' },
  bd: { label: 'Business Development / CRM', desc: 'Leads, client communication, tender calendar, quotation follow-up and assigned commercial records.' },
  estimator: { label: 'Estimator / QS', desc: 'BOQ, rate analysis, estimation, variations and measurement review.' },
  pm: { label: 'Project Manager', desc: 'Assigned project plan, resources, site progress, DPR, issues and handover.' },
  site: { label: 'Site Engineer / Supervisor', desc: 'Assigned sites, daily reports, measurements, labour, material requests, photos and checklists; limited commercial visibility.' },
  purchase: { label: 'Purchase Officer', desc: 'RFQ, vendor comparison, PO, delivery follow-up and GRN coordination.' },
  store: { label: 'Storekeeper', desc: 'Assigned stores, GRN, stock, issue, return, transfer and stock count.' },
  hr: { label: 'HR / Payroll', desc: 'Employee records, attendance, leave, payroll and statutory data; payroll restricted.' },
  accounts: { label: 'Accounts / Finance', desc: 'Invoices, receipts, expenses, payables, reconciliation and ledgers.' },
  amc: { label: 'AMC / Service Coordinator', desc: 'PM calendar, complaint tickets, SLA, dispatch and service closure.' },
  tech: { label: 'Technician / Field Staff', desc: 'Own assigned work orders, check-in/out, checklist, photos, parts used and completion.' },
  client: { label: 'Client User', desc: 'Own organisation/property only; raise complaint, track ticket, view permitted documents/invoices and confirm service.' },
  auditor: { label: 'Auditor / Read-only', desc: 'Scoped read-only access to reports, transactions and supporting documents.' },
} as const;

export type Role = keyof typeof ROLES;
export const ROLE_KEYS = Object.keys(ROLES) as Role[];
export const STAFF: Role[] = ROLE_KEYS.filter((r) => r !== 'client');
/** 'bd pm site' -> Role[] */
export const R = (s: string) => s.split(' ').filter(Boolean) as Role[];
export const roleLabel = (r: string) => (ROLES as any)[r]?.label ?? r;

/** Never see fields flagged `commercial`. */
export const NO_COMMERCIAL: Role[] = ['site', 'tech'];
/** The only roles that see fields flagged `payroll`. */
export const PAYROLL_ROLES: Role[] = ['super_admin', 'director', 'hr', 'accounts'];
