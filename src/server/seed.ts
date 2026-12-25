import type { Doc } from '@/config/types';
import { addDays, addMonths, today } from '@/lib/format';
import { c, SYSTEM, type Ctx, type Rec } from './ctx';
import { AppError } from './errors';
import { act, create } from './engine';

/** Sample data. Built only through the normal engine, so it follows every business rule. */
export const SEED_STAGES = 6;
const U: [string, string, string, string][] = [['Arindam Sen', 'director', 'Director', 'Management'], ['Priya Das', 'bd', 'Project Manager', 'Commercial'], ['Subhash Roy', 'estimator', 'Estimator', 'Commercial'], ['Rahul Ghosh', 'pm', 'Project Manager', 'Projects'], ['Sourav Pal', 'site', 'Site Engineer', 'Projects'], ['Mita Saha', 'purchase', 'Purchase Officer', 'Purchase & Stores'], ['Bikash Mondal', 'store', 'Storekeeper', 'Purchase & Stores'], ['Rina Bose', 'hr', 'HR Executive', 'HR'], ['Amit Dutta', 'accounts', 'Accountant', 'Accounts'], ['Nisha Paul', 'amc', 'Service Coordinator', 'Maintenance'], ['Raju Das', 'tech', 'Technician', 'Maintenance'], ['Kamal Shaw', 'tech', 'Technician', 'Maintenance']];

export async function runSeed(ctx0: Ctx, stage: number, password: string): Promise<string> {
  const ctx: Ctx = { ...ctx0, user: SYSTEM }, t = today(), ago = (n: number) => addDays(t, -n), ahead = (n: number) => addDays(t, n);
  const mk = (e: string, d: Doc) => create({ ...ctx, scope: undefined }, e, d);
  const go = async (e: string, d: Rec, key: string, input: Doc = {}, remarks = 'OK') => (await act({ ...ctx, scope: undefined }, e, d._id, key, { input, remarks })).doc;
  const approve = async (e: string, d: Rec, remarks = 'Checked') => { let x = await go(e, d, 'submit'); while (x.status === 'Submitted') x = await go(e, x, 'approve', {}, remarks); return x; };
  const one = async (e: string, f: Doc) => { const r = await c(ctx, e).findOne(f); if (!r) throw new AppError(500, `Sample data: ${e} missing`); return r; };
  const user = (role: string) => one('users', { email: `${role}@demo.shikhafixit.com` });

  if (stage === 0) {
    if (password.length < 8) throw new AppError(422, 'The sample user password needs at least 8 characters.');
    const seen: Record<string, number> = {};
    for (const [i, [name, role, designation, department]] of U.entries()) {
      const n = (seen[role] = (seen[role] ?? 0) + 1), basic = [90000, 32000, 34000, 48000, 26000, 24000, 16000, 24000, 30000, 24000, 15000, 14000][i];
      const e = await mk('employees', { name, designation, department, joinDate: addMonths(t, -14), phone: `98300${10000 + i}`, basic, hra: Math.round(basic * 0.4), allowance: Math.round(basic * 0.1), onboarding: [{ item: 'ID and address proof', done: true }, { item: 'Bank details', done: true }] });
      await go('employees', e, 'activate');
      await mk('users', { name, email: `${role}${n > 1 ? n : ''}@demo.shikhafixit.com`, role, password, employee: e._id });
    }
    return 'People and logins';
  }
  if (stage === 1) {
    const bd = await user('bd');
    for (const [clientName, contactName, businessType, source, location, expectedValue, requirement, days] of [['Eastern Logistics Pvt Ltd', 'S. Agarwal', 'Construction', 'Reference', 'Dankuni', 8500000, 'Warehouse floor and office block', 2], ['Lakeview Apartment Association', 'T. Banerjee', 'AMC', 'Website', 'New Town', 640000, 'Lift, pump and DG set maintenance', 0], ['Bright Minds School', 'K. Mitra', 'Regular Maintenance', 'Cold call', 'Barasat', 180000, 'Electrical and plumbing on call', 5]] as const)
      await mk('leads', { clientName, contactName, businessType, source, location, expectedValue, requirement, phone: '9831012345', owner: bd._id, followUpDate: ahead(days), nextAction: 'Call for site visit' });
    let l = await mk('leads', { clientName: 'Greenfield Hospitals Ltd', contactName: 'Dr. A. Nandi', businessType: 'Construction', source: 'Existing client', location: 'Salt Lake, Sector V', expectedValue: 4200000, requirement: 'Renovation of OPD block', phone: '9830098300', email: 'projects@greenfield.example', owner: bd._id, followUpDate: t });
    await mk('communications', { channel: 'Site Visit', summary: 'Visited OPD block, took measurements and photos.', relatedEntity: 'leads', relatedId: l._id, assignedTo: bd._id });
    l = await go('leads', l, 'qualify'); l = await go('leads', l, 'win'); l = await go('leads', l, 'convert');
    const cl = await one('clients', { _id: l.client }); await go('clients', cl, 'verify');
    for (const [code, description, category, unit, material, labour, equipment] of [['CIV-01', 'Brick masonry in cement mortar 1:6', 'Civil', 'Cum', 4200, 1450, 60], ['PLS-01', '12 mm cement plaster 1:4', 'Plastering', 'Sqm', 135, 120, 5], ['PNT-01', 'Two coats premium emulsion paint', 'Painting', 'Sqm', 62, 48, 0], ['FLR-01', 'Vitrified tile flooring 600×600', 'Flooring', 'Sqm', 780, 230, 10]] as const) await mk('rateItems', { code, description, category, unit, material, labour, equipment, wastage: 3, overhead: 8, margin: 12, gst: 18 });
    const opp = await one('opportunities', { _id: l.opportunity }), b0 = (await go('opportunities', opp, 'toEstimate'), await one('boqs', { opportunity: opp._id })), rates = await c(ctx, 'rateItems').find({}).sort({ code: 1 }).toArray();
    const { update } = await import('./engine');
    const b = await update({ ...ctx }, 'boqs', b0._id, { lines: rates.map((r, i) => ({ itemNo: String(i + 1), rateItem: r._id, description: r.description, unit: r.unit, qty: [90, 650, 2400, 1800][i], ...Object.fromEntries(['material', 'wastage', 'labour', 'equipment', 'overhead', 'margin', 'gst'].map((k) => [k, r[k]])) })) }, b0.version);
    await approve('boqs', b); await go('boqs', await one('boqs', { _id: b._id }), 'toQuotation');
    let q = await approve('quotations', await one('quotations', { estimate: b._id })); q = await go('quotations', q, 'send');
    const pm = await user('pm'); await go('quotations', q, 'accept', { projectName: 'Greenfield OPD Renovation', clientPo: 'GH/PO/1182', poDate: ago(50), startDate: ago(45), endDate: ahead(90), manager: pm._id, projectType: 'Renovation', retention: 5, paymentTerms: 'Monthly RA bills, 30 days' });
    await mk('tenders', { title: 'Municipal community hall construction', organisation: 'Barasat Municipality', nit: 'BM/PWD/NIT-14', location: 'Barasat', publishDate: ago(6), deadline: `${ahead(9)}T09:30:00.000Z`, estimatedValue: 12500000, emdAmount: 250000, owner: bd._id, checklist: [{ document: 'GST registration', required: true, ready: true }, { document: 'Experience certificate', required: true, ready: false }] });
    return 'Leads, rate library, estimate, quotation and award';
  }
  const project = stage < 5 ? await one('projects', { name: 'Greenfield OPD Renovation' }) : (null as unknown as Rec);
  if (stage === 2) {
    const { update } = await import('./engine'), site = await user('site'), sk = await user('store');
    let p = await update(ctx, 'projects', project._id, { team: [site._id, sk._id] }, project.version); p = await go('projects', p, 'mobilise');
    const wp = await mk('tasks', { project: p._id, code: '1', title: 'Civil and finishing works', kind: 'Work Package', owner: p.manager, plannedStart: ago(45), plannedFinish: ahead(80) }), B = p.boq, made: Rec[] = [];
    for (const [code, title, i, a, z] of [['1.1', 'Masonry partitions', 0, -45, -20], ['1.2', 'Internal plaster', 2, -25, 10], ['1.3', 'Floor tiling', 1, 5, 45], ['1.4', 'Painting', 3, 40, 80]] as const) { const line = B.find((x: Doc) => x.description.toLowerCase().includes(['brick', 'tile', 'plaster', 'paint'][i]))!; made.push(await mk('tasks', { project: p._id, code, title, kind: 'Activity', parent: wp._id, owner: site._id, plannedStart: addDays(t, a), plannedFinish: addDays(t, z), boqLine: line.id, qty: line.qty, predecessors: made.length ? [made[made.length - 1]._id] : [] })); }
    await mk('tasks', { project: p._id, code: '2', title: 'Client handover', kind: 'Milestone', owner: p.manager, plannedStart: ahead(88), plannedFinish: ahead(88), predecessors: [made[3]._id] });
    p = await go('projects', await one('projects', { _id: p._id }), 'baseline'); await go('projects', p, 'activate');
    for (const [d, k, done] of [[30, 0, 0.6], [22, 0, 0.4], [8, 1, 0.3], [1, 1, 0.15]] as const) { const l = B.find((x: Doc) => x.id === made[k].boqLine)!; const r = await mk('dprs', { project: p._id, date: ago(d), weather: 'Clear', manpower: [{ trade: 'Mason', count: 6 }, { trade: 'Helper', count: 9 }], work: [{ task: made[k]._id, boqLine: l.id, description: made[k].title, location: 'Ground floor', qty: Math.round(l.qty * done * 100) / 100 }], safety: 'Toolbox talk held, PPE checked' }); if (d > 1) await approve('dprs', r); else await go('dprs', r, 'submit'); }
    const m = await approve('measurements', await mk('measurements', { project: p._id, boqLine: made[0].boqLine, date: ago(20), reference: 'MB-1/01', location: 'Ground floor', billable: true, dims: [{ description: 'Partition walls', nos: 12, length: 6.25, breadth: 0.25, height: 3.2 }] })); void m;
    await approve('raBills', await mk('raBills', { project: p._id, title: 'RA-01', billType: 'Running', date: ago(15) }));
    const inv = await go('invoices', await one('invoices', { project: p._id }), 'post'); await go('receipts', await mk('receipts', { client: p.client, receiptType: 'Against invoice', date: ago(1), reference: 'NEFT-558201', amount: Math.round(inv.balance / 2), allocations: [{ invoice: inv._id, amount: Math.round(inv.balance / 2) }] }), 'post');
    await mk('measurements', { project: p._id, boqLine: made[1].boqLine, date: ago(2), reference: 'MB-1/02', location: 'Ground floor', billable: true, dims: [{ description: 'Wall plaster', nos: 10, length: 12, height: 3.2 }] }).then((x) => go('measurements', x, 'submit'));
    await mk('issues', { project: p._id, title: 'Shaft access blocked by hospital stores', description: 'Client to clear the shaft before tiling starts.', priority: 'High', kind: 'Site access', owner: p.manager, dueDate: ahead(3) });
    return 'Project plan, DPR, measurement, RA bill and receipt';
  }
  if (stage === 3) {
    const sk = await user('store'), items: Rec[] = [], vendors: Rec[] = [];
    for (const [name, category, unit, stdRate, reorderLevel] of [['Cement OPC 53', 'Cement', 'Bag', 390, 50], ['River sand', 'Aggregate', 'Cum', 1850, 5], ['AC filter 24×24', 'HVAC spares', 'Nos', 450, 10], ['Interior emulsion 20 L', 'Paint', 'Box', 3900, 4]] as const) items.push(await mk('items', { name, category, unit, stdRate, reorderLevel, gst: 18 }));
    for (const [name, vendorType, category] of [['Bengal Building Supplies', 'Supplier', 'Material supply'], ['Hooghly Traders', 'Supplier', 'Material supply'], ['Rapid Plaster Works', 'Subcontractor', 'Plastering']] as const) vendors.push(await approve('vendors', await mk('vendors', { name, vendorType, category, contactName: 'Manager', phone: '9836000000', address: 'Kolkata', state: 'West Bengal', prequalScore: 78, tds: vendorType === 'Subcontractor' ? 1 : 0 })));
    const store = await mk('stores', { name: 'Greenfield site store', location: 'Salt Lake', project: project._id, keepers: [sk._id] }); const main = await mk('stores', { name: 'Central store', location: 'Barasat', keepers: [sk._id] });
    const mr = await approve('materialRequests', await mk('materialRequests', { purpose: 'Cement and sand for plaster', project: project._id, store: store._id, requiredBy: ahead(2), lines: [{ item: items[0]._id, qty: 200 }, { item: items[1]._id, qty: 12 }] }));
    await go('materialRequests', mr, 'toRfq', { vendors: [vendors[0]._id, vendors[1]._id], dueDate: ahead(1) }); let rfq = await go('rfqs', await one('rfqs', { materialRequest: mr._id }), 'send');
    for (const [v, a, b, d] of [[0, 382, 1820, 2], [1, 388, 1790, 4]] as const) await mk('vendorQuotes', { rfq: rfq._id, vendor: vendors[v]._id, reference: `Q-${100 + v}`, date: t, deliveryDays: d, lines: [{ item: items[0]._id, qty: 200, rate: a, gst: 18 }, { item: items[1]._id, qty: 12, rate: b, gst: 18 }] });
    rfq = await go('rfqs', rfq, 'award', { vendor: vendors[0]._id }); let po = await approve('purchaseOrders', await one('purchaseOrders', { _id: rfq.purchaseOrder })); po = await go('purchaseOrders', po, 'send');
    await go('grns', await mk('grns', { purchaseOrder: po._id, store: store._id, challan: 'BBS/771', date: t, lines: [{ item: items[0]._id, received: 150, rejected: 2, remark: '2 bags torn' }, { item: items[1]._id, received: 12, rejected: 0 }] }), 'post');
    await go('purchaseOrders', await one('purchaseOrders', { _id: po._id }), 'bill', { billNo: 'BBS/INV/2045', date: t }); const vb = await approve('vendorBills', await one('vendorBills', { purchaseOrder: po._id })); void vb;
    await go('materialRequests', await one('materialRequests', { _id: mr._id }), 'issue', { store: store._id }); const s = await one('stockTxns', { materialRequest: mr._id }), { update } = await import('./engine'); await go('stockTxns', await update(ctx, 'stockTxns', s._id, { lines: [{ item: items[0]._id, qty: 60 }, { item: items[1]._id, qty: 4 }] }, s.version), 'post');
    const mr2 = await approve('materialRequests', await mk('materialRequests', { purpose: 'HVAC spares stock', instruction: 'Service stock plan', store: main._id, requiredBy: t, lines: [{ item: items[2]._id, qty: 40 }] })); await go('materialRequests', mr2, 'toPo', { vendor: vendors[1]._id }); let po2 = await one('purchaseOrders', { materialRequest: mr2._id }); po2 = await go('purchaseOrders', await approve('purchaseOrders', po2), 'send'); await go('grns', await mk('grns', { purchaseOrder: po2._id, store: main._id, challan: 'HT/090', date: t, lines: [{ item: items[2]._id, received: 40, rejected: 0 }] }), 'post');
    const e = await mk('expenses', { description: 'Site travel and local transport', category: 'Travel', date: ago(3), project: project._id, paidBy: 'Company cash', amount: 1850 }); await approve('expenses', e);
    return 'Vendors, stock, purchase and issue';
  }
  if (stage === 4) {
    const pl = project.boq.find((x: Doc) => x.description.includes('plaster')), v = await one('vendors', { name: 'Rapid Plaster Works' });
    const sc = await approve('subcontracts', await mk('subcontracts', { title: 'Internal plaster – labour rate', project: project._id, vendor: v._id, scope: 'Internal plaster including curing', startDate: ago(25), endDate: ahead(15), safetyReq: 'PPE, scaffold tags, daily toolbox talk', insuranceReq: 'Workmen compensation policy', retention: 5, gst: 18, tds: 1, lines: [{ boqLine: pl.id, description: pl.description, unit: 'Sqm', qty: 2400, rate: 118 }] }));
    await approve('subMeasurements', await mk('subMeasurements', { subcontract: sc._id, line: sc.lines[0].id, date: ago(4), reference: 'SMB-01', location: 'Ground floor', qty: 700 })); await go('subBills', await mk('subBills', { subcontract: sc._id, billNo: 'RPW-01', date: ago(2) }), 'submit');
    const itp = await approve('itps', await mk('itps', { title: 'Plaster ITP', project: project._id, activity: 'Internal plaster', lines: [{ check: 'Surface preparation', criteria: 'Raked joints, clean and wet', point: 'Hold', frequency: 'Each room' }, { check: 'Plumb and level', criteria: 'Within 3 mm in 3 m', point: 'Witness', frequency: 'Each wall' }] }));
    const ins = await mk('inspections', { title: 'Plaster – ground floor', kind: 'Quality', project: project._id, itp: itp._id, date: ago(3), location: 'Ground floor', inspector: project.manager }); await go('inspections', ins, 'record', { results: ins.results.map((r: Doc, i: number) => ({ id: r.id, result: i ? 'Fail' : 'Pass', remark: i ? '6 mm out of plumb in room 4' : '' })) });
    const jsa = await approve('jsas', await mk('jsas', { activity: 'Work on scaffold', project: project._id, date: ago(10), ppe: 'Helmet, harness, shoes', hazards: [{ stepName: 'Erect scaffold', hazard: 'Fall from height', risk: 'High', control: 'Harness, tagged scaffold, trained crew' }] })); await approve('permits', await mk('permits', { permitType: 'Work at height', project: project._id, jsa: jsa._id, work: 'Plaster above 2 m', location: 'Ground floor', validFrom: new Date().toISOString(), validTo: `${ahead(2)}T12:00:00.000Z`, holder: 'Sourav Pal', precautions: 'Harness tied off, area barricaded' }));
    const eq = await mk('equipment', { name: 'Concrete mixer 10/7', category: 'Concrete mixer', serial: 'CM-2231', ownership: 'Owned', insuranceUntil: ahead(20) }); await go('equipment', eq, 'assign', { project: project._id }); await go('equipmentLogs', await mk('equipmentLogs', { equipment: eq._id, logType: 'Fuel', date: ago(2), fuelQty: 25, cost: 2350, details: 'Diesel', paidVia: 'Cash' }), 'post');
    return 'Subcontract, quality, safety and equipment';
  }
  // Maintenance
  const cl = await mk('clients', { name: 'Skyline Business Park', clientType: 'Company', contactName: 'R. Khanna', phone: '9830055555', email: 'facility@skyline.example', billingAddress: 'Action Area II, New Town, Kolkata', state: 'West Bengal' }); await go('clients', cl, 'verify');
  const pr = await mk('properties', { name: 'Skyline Tower A', client: cl._id, propertyType: 'Office', address: 'New Town, Kolkata', contacts: [{ name: 'Facility desk', phone: '9830055556' }], accessRules: 'Gate pass from the facility desk' }); await mk('users', { name: 'R. Khanna', email: 'client@demo.shikhafixit.com', role: 'client', client: cl._id, password });
  await mk('checklists', { name: 'AC preventive checklist', use: 'Preventive maintenance', assetCategory: 'AC', items: [{ item: 'Clean filters' }, { item: 'Check refrigerant pressure', criteria: '65–75 psi', reading: true }, { item: 'Check drain line' }] });
  const as: Rec[] = []; for (const [name, tag, category, location] of [['AHU 1', 'SK-AC-01', 'AC', 'Floor 1'], ['AHU 2', 'SK-AC-02', 'AC', 'Floor 2'], ['DG set 250 kVA', 'SK-DG-01', 'DG Set', 'Basement']] as const) as.push(await mk('assets', { name, tag, category, client: cl._id, property: pr._id, location, make: 'Blue Star', warrantyUntil: ahead(200) }));
  const co = await user('amc'), tech = await user('tech'); const amc = await approve('amcs', await mk('amcs', { title: 'Skyline Tower A – comprehensive AMC', client: cl._id, property: pr._id, assets: as.map((a) => a._id), inclusions: 'Labour, consumables and filters', exclusions: 'Compressor and major spares', visitFrequency: 'Quarterly', responseHours: 4, resolutionHours: 24, coordinator: co._id, technician: tech._id, startDate: addMonths(t, -3), endDate: addDays(addMonths(t, 9), -1), price: 480000, billingFrequency: 'Quarterly' })); await go('amcs', amc, 'activate');
  const tk = await mk('tickets', { title: 'AHU 1 not cooling', client: cl._id, property: pr._id, asset: as[0]._id, category: 'HVAC', priority: 'High', location: 'Floor 1', description: 'Temperature above 28°C since morning.' }); let x = await go('tickets', tk, 'validate', { category: 'HVAC', priority: 'High' }); x = await go('tickets', x, 'assign', { technician: tech._id, scheduledDate: t });
  await mk('tickets', { title: 'Water leakage near pantry', client: cl._id, property: pr._id, category: 'Plumbing', priority: 'Medium', location: 'Floor 2 pantry', description: 'Slow leak under the sink.' });
  const ag = await mk('agreements', { title: 'Greenfield – on-call maintenance', client: (await one('clients', { name: 'Greenfield Hospitals Ltd' }))._id, property: (await one('properties', { address: 'Salt Lake, Sector V' }))._id, scope: 'Electrical and plumbing on call', startDate: ago(30), endDate: ahead(330), serviceContact: 'Dr. A. Nandi', responseHours: 8, resolutionHours: 48, billingMode: 'Per job', rateCard: [{ service: 'Electrician visit', unit: 'Visit', rate: 650, gst: 18 }] }); await approve('agreements', ag);
  return 'Client portal, AMC, preventive schedule and complaints';
}
