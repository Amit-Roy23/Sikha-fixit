import bcrypt from 'bcryptjs';
import type { Doc } from '@/config/types';
import { addDays, daysBetween, daysInMonth, fmtMonth, r2, r3, sum, today } from '@/lib/format';
import { newId } from '../db';
import { c, S, type Ctx, type Rec } from '../ctx';
import { assert } from '../errors';
import { find, insert, load, nextNo, notify, patch, type Hooks } from '../engine';
import { post } from '../ledger';
import { range } from './commercial';

export const workedHours = (a?: string | null, b?: string | null) => { if (!a || !b) return null; const m = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3)); return r2(((m(b) - m(a) + 1440) % 1440) / 60); };
export const dayStatus = (ctx: Ctx, hours: number | null) => (hours !== null && hours <= ctx.settings.payroll.halfDayHours ? 'Half Day' : 'Present');
const LEAVE: Record<string, string> = { Casual: 'casualLeave', Sick: 'sickLeave', Earned: 'earnedLeave' };

async function checkLeave(ctx: Ctx, d: Rec) {
  const clash = await c(ctx, 'leaves').findOne({ employee: d.employee, _id: { $ne: d._id }, status: { $in: ['Submitted', 'Approved'] }, from: { $lte: d.to }, to: { $gte: d.from } }, S(ctx));
  assert(!clash, `These dates overlap with ${clash?.no}.`);
  const k = LEAVE[d.leaveType]; if (!k) return;
  const e = await load(ctx, 'employees', d.employee), y = d.from.slice(0, 4);
  const used = sum(await find(ctx, 'leaves', { employee: d.employee, leaveType: d.leaveType, status: 'Approved', from: { $gte: `${y}-01-01`, $lte: `${y}-12-31` } }), (l) => l.days);
  assert(used + d.days <= (e[k] || 0), `Only ${r2((e[k] || 0) - used)} ${d.leaveType.toLowerCase()} leave day(s) left this year.`);
}

async function calculate(ctx: Ctx, d: Rec) {
  const { payroll: P, holidays } = ctx.settings, m = d.month, n = daysInMonth(m), first = `${m}-01`, last = `${m}-${String(n).padStart(2, '0')}`;
  assert(last <= today() || m === today().slice(0, 7), 'Payroll cannot be calculated for a future month.');
  const emps = await find(ctx, 'employees', { joinDate: { $lte: last }, $or: [{ status: { $in: ['Active', 'On Notice'] } }, { status: 'Left', leaveDate: { $gte: first } }] }, { sort: { no: 1 } });
  assert(emps.length, 'No active employees for this month.');
  const att = await find(ctx, 'attendance', { date: { $gte: first, $lte: last } }), lv = await find(ctx, 'leaves', { status: 'Approved', from: { $lte: last }, to: { $gte: first } });
  const off = new Set(holidays.map((h) => h.date)), prev = new Map((d.lines ?? []).map((l: Doc) => [l.employee, l]));
  const slabs = P.ptSlabs, pt = (g: number) => (g > 0 ? (slabs.find((s) => s.upTo && g <= s.upTo) ?? slabs[slabs.length - 1]).amount : 0);
  d.lines = emps.map((e) => {
    const a = new Map(att.filter((x) => x.employee === e._id).map((x) => [x.date, x.status])), mine = lv.filter((x) => x.employee === e._id && x.leaveType !== 'Unpaid');
    let payable = 0;
    for (let i = 0; i < n; i++) {
      const day = addDays(first, i); if (day < e.joinDate || (e.leaveDate && day > e.leaveDate)) continue;
      const st = a.get(day), leave = mine.find((x) => x.from <= day && x.to >= day);
      const isOff = off.has(day) || P.weeklyOff.includes(new Date(day + 'T00:00:00Z').getUTCDay());
      if (isOff) payable += 1;
      else payable += Math.min(1, (st === 'Present' ? 1 : st === 'Half Day' ? 0.5 : 0) + (leave ? (leave.halfDay ? 0.5 : 1) : 0));
    }
    const k = payable / n, basic = r2((e.basic || 0) * k), hra = r2((e.hra || 0) * k), allowance = r2((e.allowance || 0) * k), gross = r2(basic + hra + allowance);
    const pfWage = Math.min(basic, P.pfWageCeiling), pf = e.pfApplicable ? Math.round((pfWage * P.pfRate) / 100) : 0, esiOk = e.esiApplicable && (e.grossSalary || 0) <= P.esiWageCeiling;
    return { id: (prev.get(e._id) as Doc)?.id ?? newId(), employee: e._id, payable: r2(payable), lop: r2(n - payable), basic, hra, allowance, gross, pf, esi: esiOk ? Math.ceil((gross * P.esiRate) / 100) : 0, pt: pt(gross), advance: (prev.get(e._id) as Doc)?.advance ?? 0, employerPf: pf, employerEsi: esiOk ? Math.ceil((gross * P.esiEmployerRate) / 100) : 0 };
  });
}

export const opsHooks: Record<string, Hooks> = {
  employees: { actions: { activate: async (_ctx, d) => { const n = (d.onboarding ?? []).filter((x: Doc) => !x.done).length; assert(!n, `${n} onboarding item(s) are not done.`); }, exit: async (ctx, d) => { for (const u of await find(ctx, 'users', { employee: d._id, status: 'Active' })) await patch(ctx, 'users', u._id, { sessionVersion: (u.sessionVersion || 0) + 1 }, { status: 'Inactive', action: 'Employee exit', note: d.no }); } } },
  attendance: {
    beforeSave: async (ctx, d, prev) => {
      assert(d.date <= today(), 'Attendance cannot be entered for a future date.');
      if (!prev) assert(!(await c(ctx, 'attendance').findOne({ employee: d.employee, date: d.date, _id: { $ne: d._id } }, S(ctx))), 'Attendance for this day already exists. Raise an attendance correction instead.');
      d.hours = workedHours(d.inTime, d.outTime); if (d.outTime) d.status = dayStatus(ctx, d.hours);
    },
  },
  attendanceCorrections: {
    beforeSave: (_ctx, d) => { assert(d.date <= today(), 'You can only correct past or current dates.'); if (d.result !== 'Absent') assert(d.inTime && d.outTime, 'Enter both in and out time.'); },
    actions: {
      approve: async (ctx, d) => {
        const a = await c(ctx, 'attendance').findOne({ employee: d.employee, date: d.date }, S(ctx)), absent = d.result === 'Absent';
        const set = { inTime: absent ? null : d.inTime, outTime: absent ? null : d.outTime, hours: absent ? 0 : workedHours(d.inTime, d.outTime), note: `Corrected by ${d.no}` };
        const id = a ? a._id : (await insert(ctx, 'attendance', { employee: d.employee, date: d.date, ...set })) ._id;
        await patch(ctx, 'attendance', id, set, { status: d.result, action: 'Corrected', note: `${d.no}: ${d.reason}` });
      },
    },
  },
  leaves: {
    beforeSave: (_ctx, d) => { range(d.from, d.to, 'To date'); assert(d.from.slice(0, 4) === d.to.slice(0, 4), 'Split leave that crosses the calendar year into two requests.'); if (d.halfDay) assert(d.from === d.to, 'A half day must start and end on the same date.'); },
    actions: { submit: (ctx, d) => checkLeave(ctx, d), approve: (ctx, d) => checkLeave(ctx, d), cancel: async (_ctx, d) => { assert(d.status !== 'Approved' || d.from >= today(), 'Leave that has already started cannot be cancelled. Use an attendance correction.'); } },
  },
  timesheets: {
    beforeSave: async (ctx, d) => {
      assert(d.project || d.workOrder, 'Choose the project or work order this time belongs to.');
      assert(d.date <= today(), 'Timesheets cannot be entered for future dates.');
      const other = sum(await find(ctx, 'timesheets', { employee: d.employee, date: d.date, active: true, _id: { $ne: d._id } }), (t) => t.hours);
      assert(other + d.hours <= 24, `Total for the day would be ${other + d.hours} hours.`);
    },
    actions: { approve: async (ctx, d) => { const e = await load(ctx, 'employees', d.employee); d.cost = r2(d.hours * (e.hourlyRate || (e.grossSalary || 0) / (26 * ctx.settings.payroll.fullDayHours))); } },
  },
  payrolls: {
    beforeSave: async (ctx, d) => { const o = await c(ctx, 'payrolls').findOne({ month: d.month, active: true, _id: { $ne: d._id } }, S(ctx)); assert(!o, `Payroll for ${fmtMonth(d.month)} already exists (${o?.no}).`); },
    actions: {
      calculate: (ctx, d) => calculate(ctx, d),
      submit: async (_ctx, d) => { assert(d.lines?.length, 'Calculate the payroll first.'); const neg = d.lines.find((l: Doc) => l.net < 0); assert(!neg, 'A deduction is higher than the salary of an employee.'); },
      post: async (ctx, d) => {
        for (const l of d.lines) await insert(ctx, 'payslips', { ...Object.fromEntries(['employee', 'payable', 'lop', 'basic', 'hra', 'allowance', 'gross', 'pf', 'esi', 'pt', 'advance', 'net'].map((k) => [k, l[k]])), month: d.month, payroll: d._id });
        const adv = r2(sum(d.lines, (l: Doc) => l.advance)), stat = r2(d.deductionTotal - adv + d.employerTotal);
        await post(ctx, { date: d.payDate <= today() ? d.payDate : today(), entity: 'payrolls', docId: d._id, no: d.no, narration: `Salary for ${fmtMonth(d.month)}`, lines: [{ account: '5200', debit: r2(d.grossTotal + d.employerTotal) }, { account: '2140', credit: d.netTotal }, { account: '2150', credit: stat }, { account: '2180', credit: adv }] });
        const users = await find(ctx, 'users', { employee: { $in: d.lines.map((l: Doc) => l.employee) } });
        await notify(ctx, { users: users.map((u) => u._id), title: `Payslip for ${fmtMonth(d.month)} is ready`, entity: 'payslips' });
        return { message: `${d.lines.length} payslips issued` };
      },
    },
  },
  equipment: { actions: { release: async (_ctx, d) => { d.project = null; d.custodian = null; }, maintain: async (_ctx, d) => { d.project = null; d.custodian = null; }, retire: async (_ctx, d) => { d.project = null; d.custodian = null; } } },
  equipmentLogs: {
    beforeSave: async (ctx, d, prev) => {
      const e = await load(ctx, 'equipment', d.equipment); if (!prev && !d.project) d.project = e.project;
      assert(d.date <= today(), 'Date cannot be in the future.');
      if (d.meter && e.meter) assert(d.meter >= e.meter, `Meter reading is lower than the last one (${e.meter}).`);
      if (d.logType === 'Fuel') assert(d.fuelQty > 0, 'Enter the fuel quantity.');
      if (d.logType === 'Calibration' || d.logType === 'Insurance / Certificate') assert(d.nextDue, 'Enter the date it is valid until.');
    },
    actions: {
      post: async (ctx, d) => {
        const set: Doc = {}; if (d.meter) set.meter = d.meter;
        if (d.nextDue) set[{ Maintenance: 'nextServiceDue', Inspection: 'nextServiceDue', Calibration: 'calibrationDue', 'Insurance / Certificate': 'insuranceUntil', Fuel: 'nextServiceDue' }[d.logType as string]!] = d.nextDue;
        if (Object.keys(set).length) await patch(ctx, 'equipment', d.equipment, set, { note: `${d.logType} ${d.no}` });
        if (d.cost > 0) await post(ctx, { date: d.date, entity: 'equipmentLogs', docId: d._id, no: d.no, narration: `${d.logType}: ${d.details}`.slice(0, 200), project: d.project, lines: [{ account: '5400', debit: d.cost }, { account: d.paidVia === 'Cash' ? '1110' : '1100', credit: d.cost }] });
      },
    },
  },
  inspections: {
    beforeSave: async (ctx, d) => {
      if (d.results?.length) return;
      const rows = d.itp ? (await load(ctx, 'itps', d.itp)).lines.map((l: Doc) => [l.check, l.criteria]) : d.checklistTemplate ? (await load(ctx, 'checklists', d.checklistTemplate)).items.map((l: Doc) => [l.item, l.criteria]) : [];
      d.results = rows.map(([check, criteria]: string[]) => ({ id: newId(), check, criteria, result: null, remark: null }));
    },
    actions: {
      record: async (ctx, d) => {
        assert(d.results?.length, 'Add at least one check.'); assert(d.results.every((r: Doc) => r.result), 'Give a result for every check.');
        const fail = d.results.filter((r: Doc) => r.result === 'Fail'); if (!fail.length) return { status: 'Passed' };
        const p = await load(ctx, 'projects', d.project);
        const n = await insert(ctx, 'ncrs', { title: `Failed inspection: ${d.title}`.slice(0, 200), project: d.project, severity: 'Major', description: fail.map((r: Doc) => `${r.check}${r.remark ? ` – ${r.remark}` : ''}`).join('\n'), location: d.location, owner: p.manager, dueDate: addDays(today(), 7), inspection: d._id, photos: d.photos }, { note: d.no });
        d.ncr = n._id; await notify(ctx, { users: [p.manager], level: 'warning', title: `NCR ${n.no} raised`, body: n.title, entity: 'ncrs', docId: n._id });
        return { status: 'Failed', message: `Inspection failed. NCR ${n.no} was raised.` };
      },
    },
  },
  permits: { beforeSave: (_ctx, d) => { if (d.validFrom && d.validTo) { assert(d.validTo > d.validFrom, 'Permit end must be after its start.'); assert(daysBetween(d.validFrom, d.validTo) <= 7, 'A permit can be valid for at most 7 days.'); } }, actions: { submit: async (_ctx, d) => { assert(d.validTo > new Date().toISOString(), 'The permit validity has already passed.'); } } },
  incidents: {
    afterCreate: (ctx, d) => notify(ctx, { roles: ['pm', 'director', 'hr'], project: d.project, level: d.severity === 'Critical' ? 'critical' : 'warning', title: `Incident reported: ${d.no}`, body: `${d.kind}: ${d.title}`, entity: 'incidents', docId: d._id }),
    actions: { close: async (ctx, d) => { assert(d.rootCause, 'Record the root cause first.'); const n = await c(ctx, 'correctiveActions').countDocuments({ incident: d._id, status: { $in: ['Open', 'Done'] } }, S(ctx)); assert(!n, `${n} corrective action(s) are not verified yet.`); } },
  },
  users: {
    beforeSave: async (ctx, d, prev) => {
      if (d.password && d.password !== prev?.password) { d.password = await bcrypt.hash(d.password, 11); if (prev) d.sessionVersion = (prev.sessionVersion || 0) + 1; }
      else if (prev) d.password = prev.password;
      assert(d.password, 'Set a password for the new user.');
      assert(!(await c(ctx, 'users').findOne({ email: d.email, _id: { $ne: d._id } }, S(ctx))), 'This email already has a login.');
      if (d.role === 'client') { assert(d.client, 'Choose the client organisation for a client user.'); d.employee = null; } else { d.client = null; d.properties = []; }
      if (d.role !== 'auditor') d.projects = [];
      if (d.employee) assert(!(await c(ctx, 'users').findOne({ employee: d.employee, _id: { $ne: d._id } }, S(ctx))), 'This employee is already linked to another login.');
      if (prev?.role === 'super_admin' && d.role !== 'super_admin') await lastAdmin(ctx, d._id);
    },
    actions: {
      deactivate: async (ctx, d) => { assert(d._id !== ctx.user.id, 'You cannot deactivate yourself.'); if (d.role === 'super_admin') await lastAdmin(ctx, d._id); d.sessionVersion = (d.sessionVersion || 0) + 1; },
      signOut: async (_ctx, d) => { d.sessionVersion = (d.sessionVersion || 0) + 1; return { message: 'All sessions ended' }; },
    },
  },
  approvalRules: { beforeSave: (_ctx, d) => { if (d.maxAmount !== null && d.maxAmount !== undefined) assert(d.maxAmount >= (d.minAmount || 0), '“Up to” must be more than “From”.'); } },
};
async function lastAdmin(ctx: Ctx, id: string) { assert(await c(ctx, 'users').countDocuments({ role: 'super_admin', status: 'Active', _id: { $ne: id } }, S(ctx)), 'At least one active Super Admin is needed.'); }
void nextNo; void r3;
