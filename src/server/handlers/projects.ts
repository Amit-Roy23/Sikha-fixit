import type { Doc } from '@/config/types';
import { daysBetween, r2, r3, sum, today } from '@/lib/format';
import { newId } from '../db';
import { c, S, type Ctx, type Rec } from '../ctx';
import { assert, bad } from '../errors';
import { find, insert, load, notify, patch, type Hooks } from '../engine';
import { range } from './commercial';

const RUNNING = ['Mobilisation', 'Active'];
export async function runningProject(ctx: Ctx, id: string) {
  const p = await load(ctx, 'projects', id);
  assert(RUNNING.includes(p.status), `Project ${p.no} is ${p.status}. Site records need a project in Mobilisation or Active status.`);
  return p;
}
/** Rolls activity progress up to work packages and the project (weighted by duration). */
export async function rollUp(ctx: Ctx, project: string, changed?: Rec) {
  const tasks = (await find(ctx, 'tasks', { project, status: { $ne: 'Cancelled' } })).map((t) => (t._id === changed?._id ? changed : t));
  const calc = (rows: Rec[]) => { const w = sum(rows, (t) => t.duration || 1); return w ? r2(sum(rows, (t) => (t.duration || 1) * (t.progress || 0)) / w) : 0; };
  for (const p of tasks.filter((t) => t.kind === 'Work Package' && t._id !== changed?._id)) {
    const kids = tasks.filter((t) => t.parent === p._id);
    if (!kids.length) continue;
    const progress = calc(kids);
    if (progress !== p.progress) { p.progress = progress; await patch(ctx, 'tasks', p._id, { progress, actualStart: p.actualStart ?? (progress ? today() : null), ...(progress >= 100 ? { actualFinish: today() } : { actualFinish: null }) }, { ...(progress >= 100 && p.status !== 'Completed' ? { status: 'Completed', action: 'Completed by roll-up' } : progress > 0 && ['Not Started', 'Completed'].includes(p.status) ? { status: 'In Progress', action: 'Progress roll-up' } : {}) }); }
  }
  const leaves = tasks.filter((t) => t.kind !== 'Work Package' || !tasks.some((x) => x.parent === t._id));
  await patch(ctx, 'projects', project, { progress: calc(leaves) });
}
const setBoq = (ctx: Ctx, p: Rec, set: Doc = {}) => patch(ctx, 'projects', p._id, { boq: p.boq, ...set });
export const boqLine = (p: Rec, id: string) => p.boq.find((l: Doc) => l.id === id) ?? bad('BOQ item not found on the project');

function applyProgress(d: Rec) {
  if (d.progress > 0 && !d.actualStart) d.actualStart = today();
  if (d.progress >= 100) { d.progress = 100; d.actualFinish ??= today(); } else d.actualFinish = null;
}

export const projectHooks: Record<string, Hooks> = {
  projects: {
    beforeSave: (_ctx, d) => { range(d.startDate, d.endDate); if (d.manager) d.team = (d.team ?? []).filter((x: string) => x !== d.manager); },
    actions: {
      mobilise: async (ctx, d) => { await notify(ctx, { users: d.team, title: `Project ${d.no} is mobilising`, body: d.name, entity: 'projects', docId: d._id }); },
      activate: async (_ctx, d) => { assert(d.baselineAt, 'Set the baseline schedule before activating the project.'); },
      baseline: async (ctx, d) => {
        const tasks = await find(ctx, 'tasks', { project: d._id, status: { $ne: 'Cancelled' } });
        assert(tasks.length, 'Add WBS activities before setting the baseline.');
        for (const t of tasks) await patch(ctx, 'tasks', t._id, { baselineStart: t.plannedStart, baselineFinish: t.plannedFinish });
        d.baselineAt = new Date().toISOString();
        return { message: `Baseline set for ${tasks.length} activities` };
      },
      practicalCompletion: async (ctx, d, i) => {
        assert(await c(ctx, 'handovers').countDocuments({ project: d._id, status: 'Approved' }, S(ctx)), 'An approved handover is needed before practical completion.');
        assert(i.actualEnd <= today(), 'Completion date cannot be in the future.');
      },
      close: async (ctx, d) => {
        const checks: [string, Doc, string][] = [
          ['issues', { status: { $ne: 'Closed' } }, 'open issue(s)'], ['ncrs', { status: { $nin: ['Closed', 'Cancelled'] } }, 'open NCR(s)'], ['incidents', { status: { $ne: 'Closed' } }, 'open incident(s)'],
          ['dprs', { status: { $in: ['Draft', 'Submitted', 'Returned'] } }, 'pending DPR(s)'], ['measurements', { billable: true, status: { $in: ['Draft', 'Submitted', 'Returned', 'Verified'] } }, 'unbilled measurement(s)'],
          ['raBills', { status: { $in: ['Draft', 'Submitted', 'Returned'] } }, 'open RA bill(s)'], ['subBills', { status: { $in: ['Draft', 'Submitted', 'Returned'] } }, 'open subcontractor bill(s)'], ['permits', { status: { $in: ['Active', 'Suspended'] } }, 'open permit(s)'],
          ['equipment', { status: 'Assigned' }, 'equipment still on site'],
        ];
        const open: string[] = [];
        for (const [e, f, label] of checks) { const n = await c(ctx, e).countDocuments({ project: d._id, ...f }, S(ctx)); if (n) open.push(`${n} ${label}`); }
        assert(!open.length, `Project cannot be closed yet: ${open.join(', ')}.`);
      },
    },
  },
  tasks: {
    beforeSave: async (ctx, d, prev) => {
      range(d.plannedStart, d.plannedFinish, 'Planned finish');
      if (d.kind === 'Work Package') d.parent = null;
      if (!prev || prev.code !== d.code) assert(!(await c(ctx, 'tasks').findOne({ project: d.project, code: d.code, _id: { $ne: d._id }, status: { $ne: 'Cancelled' } }, S(ctx))), `WBS code ${d.code} is already used in this project.`);
      if (prev) assert(prev.project === d.project, 'An activity cannot move to another project.');
      if (d.predecessors?.length && d._id) {
        const all = new Map((await find(ctx, 'tasks', { project: d.project }, { projection: { predecessors: 1 } })).map((t) => [t._id, t.predecessors ?? []]));
        const seen = new Set<string>(), stack = [...d.predecessors];
        while (stack.length) { const x = stack.pop()!; assert(x !== d._id, 'Predecessors form a loop.'); if (!seen.has(x)) { seen.add(x); stack.push(...(all.get(x) ?? [])); } }
      }
      applyProgress(d);
      if (d.progress >= 100) { if (prev) d.status = 'Completed'; } else if (d.progress > 0 && d.status === 'Not Started') d.status = 'In Progress';
    },
    afterCreate: (ctx, d) => rollUp(ctx, d.project),
    afterUpdate: (ctx, d) => rollUp(ctx, d.project),
    actions: {
      start: async (_ctx, d) => { d.actualStart ??= today(); },
      update: async (ctx, d) => {
        if (d.forecastFinish && d.forecastFinish > d.plannedFinish) assert(d.delayReason && d.recovery, 'Forecast is later than planned: enter the delay reason and the recovery action.');
        applyProgress(d); await rollUp(ctx, d.project, d);
        return { status: d.progress >= 100 ? 'Completed' : d.progress > 0 ? 'In Progress' : d.status };
      },
      complete: async (ctx, d) => { d.progress = 100; applyProgress(d); await rollUp(ctx, d.project, d); },
      reopen: async (ctx, d) => { d.progress = Math.min(d.progress ?? 0, 95); d.actualFinish = null; await rollUp(ctx, d.project, d); },
    },
  },
  scheduleRevisions: {
    beforeSave: async (ctx, d) => { const p = await load(ctx, 'projects', d.project); assert(p.baselineAt, 'This project has no baseline yet. Set the baseline first.'); assert(d.newEnd >= p.startDate, 'Revised completion cannot be before the project start.'); d.previousEnd = p.endDate; },
    actions: {
      approve: async (ctx, d) => {
        const tasks = await find(ctx, 'tasks', { project: d.project, status: { $ne: 'Cancelled' } }, { sort: { code: 1 } });
        d.changes = tasks.filter((t) => t.baselineStart !== t.plannedStart || t.baselineFinish !== t.plannedFinish).map((t) => ({ id: newId(), code: t.code, title: t.title, oldStart: t.baselineStart, oldFinish: t.baselineFinish, newStart: t.plannedStart, newFinish: t.plannedFinish }));
        for (const t of tasks) await patch(ctx, 'tasks', t._id, { baselineStart: t.plannedStart, baselineFinish: t.plannedFinish });
        await patch(ctx, 'projects', d.project, { endDate: d.newEnd, baselineAt: new Date().toISOString() }, { note: `Schedule revised by ${d.no}` });
      },
    },
  },
  dprs: {
    beforeSave: async (ctx, d) => {
      const p = await runningProject(ctx, d.project);
      assert(d.date <= today(), 'A DPR cannot be dated in the future.');
      assert(d.date >= p.startDate || daysBetween(d.date, p.startDate) <= 60, 'The date is long before the project started.');
      for (const w of d.work ?? []) if (w.boqLine) { const l = boqLine(p, w.boqLine); w.unit = l.unit; }
    },
    actions: {
      submit: async (_ctx, d) => { assert(d.work?.length || d.constraints || d.hindrances, 'Record the work completed, or the constraint that stopped work.'); },
      approve: async (ctx, d) => {
        const p = await load(ctx, 'projects', d.project); let over = '';
        for (const w of d.work ?? []) {
          if (w.boqLine) { const l = boqLine(p, w.boqLine); l.earnedQty = r3((l.earnedQty || 0) + w.qty); if (l.earnedQty > l.qty) over = l.description; }
          if (w.task) {
            const t = await load(ctx, 'tasks', w.task), doneQty = r3((t.doneQty || 0) + w.qty);
            const progress = t.qty ? Math.min(100, r2((doneQty / t.qty) * 100)) : t.progress;
            await patch(ctx, 'tasks', t._id, { doneQty, progress, actualStart: t.actualStart ?? d.date, actualFinish: progress >= 100 ? t.actualFinish ?? d.date : null }, progress >= 100 && t.status !== 'Completed' ? { status: 'Completed', action: 'Completed from DPR', note: d.no } : t.status === 'Not Started' ? { status: 'In Progress', action: 'Started from DPR', note: d.no } : {});
          }
        }
        await setBoq(ctx, p); await rollUp(ctx, d.project);
        if (over) await notify(ctx, { roles: ['estimator', 'pm'], project: p._id, level: 'warning', title: `${p.no}: progress exceeds BOQ quantity`, body: `${over}. Raise a variation if the extra work is billable.`, entity: 'projects', docId: p._id });
      },
    },
  },
  measurements: {
    beforeSave: async (ctx, d) => { const p = await load(ctx, 'projects', d.project); assert(!['Draft', 'Closed'].includes(p.status), `Project ${p.no} is ${p.status}.`); assert(d.date <= today(), 'Measurement date cannot be in the future.'); },
    actions: {
      submit: async (_ctx, d) => { assert(d.qty > 0, 'Measured quantity must be more than zero.'); },
      approve: async (ctx, d) => {
        if (!d.billable) return;
        const p = await load(ctx, 'projects', d.project), l = boqLine(p, d.boqLine), next = r3((l.certifiedQty || 0) + d.qty);
        assert(next <= l.qty + 0.0005, `Verified quantity would be ${next} ${l.unit}, above the BOQ quantity of ${l.qty}. Get a variation approved first.`);
        l.certifiedQty = next; await setBoq(ctx, p);
      },
      unverify: async (ctx, d) => { if (!d.billable) return; const p = await load(ctx, 'projects', d.project), l = boqLine(p, d.boqLine); l.certifiedQty = r3(l.certifiedQty - d.qty); await setBoq(ctx, p); },
    },
  },
  variations: {
    beforeSave: async (ctx, d) => {
      const p = await load(ctx, 'projects', d.project); assert(p.status !== 'Closed', 'The project is closed.');
      for (const l of d.lines ?? []) {
        if (l.boqLine) { const b = boqLine(p, l.boqLine); l.rate = b.rate; l.unit = b.unit; assert(b.qty + l.qty >= (b.certifiedQty || 0), `${b.description}: quantity cannot go below what is already verified (${b.certifiedQty}).`); }
        else assert(l.qty > 0, 'A new item needs a positive quantity.');
      }
    },
    actions: {
      approve: async (ctx, d) => {
        const p = await load(ctx, 'projects', d.project); let n = p.boq.filter((l: Doc) => String(l.itemNo).startsWith('V')).length;
        for (const l of d.lines) {
          if (l.boqLine) { const b = boqLine(p, l.boqLine); b.qty = r3(b.qty + l.qty); assert(b.qty >= (b.certifiedQty || 0), `${b.description}: quantity cannot go below what is already verified.`); b.amount = r2(b.qty * b.rate); }
          else p.boq.push({ id: newId(), itemNo: `V${++n}`, description: l.description, unit: l.unit, qty: l.qty, rate: l.rate, amount: l.amount, earnedQty: 0, certifiedQty: 0, billedQty: 0, variation: d._id });
        }
        await patch(ctx, 'projects', p._id, { boq: p.boq, contractValue: r2((p.contractValue || 0) + d.amount) }, { note: `Variation ${d.no} approved (₹${d.amount})`, action: 'Variation' });
      },
    },
  },
  handovers: {
    beforeSave: async (ctx, d) => { const p = await load(ctx, 'projects', d.project); assert(!['Draft', 'Closed'].includes(p.status), `Project ${p.no} is ${p.status}.`); },
    actions: { submit: async (_ctx, d) => { const n = d.checklist.filter((x: Doc) => !x.done).length; assert(!n, `${n} handover checklist item(s) are not done.`); } },
  },
};
void insert;
