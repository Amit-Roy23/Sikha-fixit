import { act, approval, area, bool, cancel, commercial, date, datetime, entity, files, masterActions, money, num, pct, ref, revise, ro, sec, select, step, table, text, user, master } from '../helpers';

const bid = [step('Project / commercial head review', 'pm'), step('Director / authorised signatory', 'director')];
const tenderFlow = approval(bid, { amount: 'estimatedValue', from: ['Preparing', 'Returned'] });
const boqFlow = approval(bid, { amount: 'total' });
const quoteFlow = approval(bid, { amount: 'total' });

const awardFields = [text('projectName', 'Project name*'), text('clientPo', 'Client PO / LOA no.*'), date('poDate', 'PO / LOA date*'), date('startDate', 'Start date*'), date('endDate', 'End date*'), user('manager', 'Project manager*', 'pm'), master('projectType', 'Project type*', 'projectTypes'), pct('retention', 'Retention %', { default: 5 }), text('paymentTerms', 'Payment terms*', { default: 'Monthly RA bills, 30 days' })];

export const tender = [
  entity({
    key: 'tenders', label: 'Tender', plural: 'Tender Register', prefix: 'TND', module: 'tender', icon: 'Gavel', title: 'title', read: 'bd estimator pm', write: 'bd estimator', comms: true, dateField: 'deadline',
    statuses: ['Identified', 'Preparing', 'Submitted', 'Returned', 'Approved', 'Bid Submitted', 'Awarded', 'Lost', 'Rejected', 'Cancelled'], editable: ['Identified', 'Preparing', 'Returned'], approval: tenderFlow.config,
    list: ['title', 'organisation', 'nit', 'deadline', 'estimatedValue', 'owner'], search: ['title', 'organisation', 'nit'],
    fields: [
      ...sec('Tender', [text('title', 'Tender title*'), text('organisation', 'Issuing organisation*'), ref('client', 'Client', 'clients', { help: 'Needed before award.' }), text('nit', 'NIT / reference*'), text('location', 'Location'), user('owner', 'Owner', '', { filter: true }), ref('opportunity', 'Opportunity', 'opportunities')]),
      ...sec('Dates', [date('publishDate', 'Published on'), datetime('preBidDate', 'Pre-bid meeting'), datetime('deadline', 'Submission deadline*'), datetime('openingDate', 'Bid opening')]),
      ...sec('Commercial', [money('estimatedValue', 'Estimated value', { min: 0 }), money('emdAmount', 'EMD amount', { min: 0 }), text('emdTerms', 'EMD terms'), text('sdTerms', 'Security deposit terms'), select('emdStatus', 'EMD status', ['Not required', 'Pending', 'Paid', 'Refunded', 'Forfeited'], { default: 'Pending' })]),
      ...sec('Document checklist', [table('checklist', 'Documents', [text('document', 'Document*'), bool('required', 'Mandatory'), bool('ready', 'Ready'), text('remark', 'Remark')])]),
      files('files', 'Tender documents', { section: 'Document checklist' }),
      ...ro(sec('Submission', [ref('submittedBoq', 'Submitted BOQ version', 'boqs'), datetime('submittedAt', 'Bid submitted at'), text('bidReference', 'Submission reference')])),
    ],
    actions: [
      act('prepare', 'Start preparation', ['Identified'], 'Preparing', '', { tone: 'primary' }),
      ...tenderFlow.actions,
      act('submitBid', 'Record bid submission', ['Approved'], 'Bid Submitted', 'bd estimator director', { tone: 'primary', fields: [ref('submittedBoq', 'Submitted BOQ version*', 'boqs', { where: { status: 'Approved' }, dep: { tender: '_id' } }), text('bidReference', 'Submission reference')] }),
      act('award', 'Record award → contract & project', ['Bid Submitted'], 'Awarded', 'bd estimator director', { tone: 'primary', fields: awardFields }),
      act('lose', 'Mark lost', ['Bid Submitted'], 'Lost', 'bd estimator director', { tone: 'danger', remarks: 'required' }),
      cancel(['Identified', 'Preparing', 'Returned', 'Approved']),
    ],
  }),
  entity({
    key: 'rateItems', label: 'Rate item', plural: 'Rate Library', prefix: 'RATE', module: 'tender', icon: 'Library', title: 'description', read: 'bd estimator pm', write: 'estimator', lookup: undefined,
    statuses: ['Active', 'Inactive'], editable: ['Active'], list: ['description', 'category', 'unit', 'cost', 'rate'], search: ['description', 'code', 'category'],
    fields: [
      ...sec('Item', [text('code', 'Code'), text('description', 'Description*'), master('category', 'Category*', 'workCategories', { filter: true }), master('unit', 'Unit*', 'units'), text('spec', 'Specification')]),
      ...sec('Cost components per unit', commercial([money('material', 'Material', { min: 0, default: 0 }), pct('wastage', 'Wastage % on material', { default: 0 }), money('labour', 'Labour', { min: 0, default: 0 }), money('equipment', 'Equipment', { min: 0, default: 0 }), money('subcontract', 'Subcontract', { min: 0, default: 0 })])),
      ...sec('Mark-up & tax', commercial([pct('overhead', 'Overhead %', { default: 8 }), pct('margin', 'Margin %', { default: 12 }), pct('gst', 'GST %', { default: 18 }), money('cost', 'Cost per unit', { readOnly: true }), money('rate', 'Quoted rate per unit', { readOnly: true })])),
    ],
    actions: masterActions(),
  }),
  entity({
    key: 'boqs', label: 'BOQ / Estimate', plural: 'BOQ & Estimates', prefix: 'BOQ', module: 'tender', icon: 'Calculator', title: 'title', read: 'bd estimator pm', write: 'estimator', comms: false,
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Rejected', 'Superseded', 'Cancelled'], editable: ['Draft', 'Returned'], approval: boqFlow.config,
    list: ['title', 'scenario', 'tender', 'client', 'costTotal', 'total', 'marginPct'], search: ['title', 'scenario'], print: { title: 'Bill of Quantities', party: 'client' },
    fields: [
      ...sec('Estimate', [text('title', 'Title*'), text('scenario', 'Scenario', { default: 'Base', help: 'Name alternative versions (Base, Value engineered…) to compare them side by side.' }), ref('tender', 'Tender', 'tenders'), ref('opportunity', 'Opportunity', 'opportunities'), ref('client', 'Client', 'clients')]),
      ...sec('BOQ', [
        table('lines', 'BOQ lines', [
          text('itemNo', 'Item'), ref('rateItem', 'Rate library', 'rateItems', { where: { status: 'Active' } }), text('description', 'Description*'), text('spec', 'Specification'), text('make', 'Proposed make'), text('drawingRef', 'Drawing / ref'), text('unit', 'Unit*'), num('qty', 'Qty*', { min: 0 }),
          money('material', 'Material', { min: 0, default: 0 }), pct('wastage', 'Wastage %', { default: 0 }), money('labour', 'Labour', { min: 0, default: 0 }), money('equipment', 'Equipment', { min: 0, default: 0 }), money('subcontract', 'Subcontract', { min: 0, default: 0 }), pct('overhead', 'Overhead %', { default: 0 }), pct('margin', 'Margin %', { default: 0 }), pct('gst', 'GST %', { default: 18 }),
          money('cost', 'Cost / unit', { readOnly: true }), money('rate', 'Rate', { readOnly: true }), money('amount', 'Amount', { readOnly: true }),
        ], { required: true, minRows: 1 }),
      ]),
      ...sec('Totals', [pct('discount', 'Discount %', { default: 0 }), money('costTotal', 'Estimated cost', { readOnly: true }), money('subTotal', 'Quoted value', { readOnly: true }), money('discountAmount', 'Discount', { readOnly: true }), money('taxable', 'Value after discount', { readOnly: true }), money('gstAmount', 'GST', { readOnly: true }), money('total', 'Grand total', { readOnly: true }), num('marginPct', 'Margin after discount %', { readOnly: true })]),
      area('notes', 'Notes & assumptions', { section: 'Totals' }),
    ],
    actions: [
      ...boqFlow.actions, revise(['Approved', 'Rejected'], 'estimator director'),
      act('copyScenario', 'Copy as new scenario', '*', undefined, 'estimator', { transient: true, fields: [text('scenario', 'Scenario name*'), pct('discount', 'Discount %', { default: 0 })] }),
      act('toQuotation', 'Create quotation', ['Approved'], undefined, 'bd estimator director', { tone: 'primary' }),
      cancel(['Draft', 'Returned']),
    ],
  }),
  entity({
    key: 'quotations', label: 'Quotation', plural: 'Quotations', prefix: 'QTN', module: 'tender', icon: 'FileText', title: 'title', read: 'bd estimator pm accounts', write: 'bd estimator', comms: true, dateField: 'validUntil',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Sent', 'Accepted', 'Declined', 'Rejected', 'Superseded', 'Cancelled'], editable: ['Draft', 'Returned'], approval: quoteFlow.config,
    list: ['title', 'client', 'date', 'validUntil', 'total'], search: ['title'], print: { title: 'Quotation', party: 'client' },
    fields: [
      ...sec('Quotation', [text('title', 'Title*'), ref('client', 'Client*', 'clients', { filter: true }), ref('property', 'Property', 'properties', { dep: { client: 'client' } }), date('date', 'Quotation date*'), date('validUntil', 'Valid until*'), ref('estimate', 'Source BOQ', 'boqs', { readOnly: true }), ref('opportunity', 'Opportunity', 'opportunities', { dep: { client: 'client' } })]),
      ...sec('Items', [table('lines', 'Items', [text('itemNo', 'Item'), text('description', 'Description*'), text('spec', 'Specification'), text('make', 'Make'), text('unit', 'Unit*'), num('qty', 'Qty*', { min: 0 }), money('rate', 'Rate*', { min: 0 }), pct('gst', 'GST %', { default: 18 }), money('amount', 'Amount', { readOnly: true })], { required: true, minRows: 1 })]),
      ...sec('Totals', [pct('discount', 'Discount %', { default: 0 }), money('subTotal', 'Sub-total', { readOnly: true }), money('discountAmount', 'Discount', { readOnly: true }), money('taxable', 'Taxable value', { readOnly: true }), money('gstAmount', 'GST', { readOnly: true }), money('total', 'Grand total', { readOnly: true })]),
      area('terms', 'Terms & conditions', { section: 'Totals' }),
    ],
    actions: [
      ...quoteFlow.actions,
      act('send', 'Mark sent to client', ['Approved'], 'Sent', 'bd estimator director', { tone: 'primary' }),
      act('accept', 'Client accepted → contract & project', ['Sent'], 'Accepted', 'bd estimator director', { tone: 'primary', fields: awardFields }),
      act('decline', 'Client declined', ['Sent'], 'Declined', 'bd estimator director', { tone: 'danger', remarks: 'required' }),
      revise(['Approved', 'Sent', 'Declined', 'Rejected'], 'bd estimator director'), cancel(['Draft', 'Returned', 'Approved']),
    ],
  }),
  entity({
    key: 'deviations', label: 'Compliance item', plural: 'Compliance / Deviation Register', prefix: 'DEV', module: 'tender', icon: 'ListChecks', title: 'requirement', read: 'bd estimator pm', write: 'bd estimator',
    statuses: ['Open', 'Closed'], editable: ['Open'], list: ['requirement', 'tender', 'clause', 'kind', 'owner'], search: ['requirement', 'clause', 'response'],
    fields: [ref('tender', 'Tender*', 'tenders', { filter: true }), text('clause', 'Clause / reference*'), area('requirement', 'Requirement*'), select('kind', 'Type*', ['Compliant', 'Deviation', 'Clarification'], { filter: true }), area('response', 'Our response / justification'), user('owner', 'Owner'), date('dueDate', 'Due date'), files('files', 'Attachments')],
    actions: [act('close', 'Close', ['Open'], 'Closed', '', { tone: 'primary', remarks: 'required' }), act('reopen', 'Reopen', ['Closed'], 'Open', '', { remarks: 'required' })],
  }),
];
