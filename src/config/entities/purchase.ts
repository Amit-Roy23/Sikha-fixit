import { act, approval, area, bool, cancel, commercial, date, email, entity, files, masterActions, money, num, pct, phone, ref, refs, revise, ro, sec, select, step, table, text, user, master } from '../helpers';

const vendorFlow = approval([step('Prequalification approval', 'director accounts')], { approved: 'Approved' });
const mrFlow = approval([step('Project / service approval', 'pm amc')]);
const poFlow = approval([step('Accounts check', 'accounts'), step('Director approval', 'director')], { amount: 'total' });
const countFlow = approval([step('Stock adjustment approval', 'accounts director')], { approved: 'Posted' });
const quoteCols = [ref('item', 'Item*', 'items'), num('qty', 'Qty*', { min: 0.001 }), money('rate', 'Rate*', { min: 0 }), pct('gst', 'GST %', { default: 18 }), money('amount', 'Amount', { readOnly: true })];
const totals = ro([money('subTotal', 'Sub-total'), money('gstAmount', 'GST'), money('total', 'Total')]);

export const purchase = [
  entity({
    key: 'vendors', label: 'Vendor', plural: 'Vendors & Subcontractors', prefix: 'VEN', module: 'purchase', icon: 'Truck', title: 'name', lookup: 'staff', read: 'pm purchase store accounts estimator', write: 'purchase accounts',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Rejected', 'Blacklisted'], editable: ['Draft', 'Returned'], approval: vendorFlow.config, list: ['name', 'vendorType', 'category', 'contactName', 'phone', 'rating'], search: ['name', 'contactName', 'phone', 'gstin', 'category'],
    help: 'Only approved vendors can receive RFQs, purchase orders or subcontracts.',
    fields: [
      ...sec('Profile', [text('name', 'Name*'), select('vendorType', 'Type*', ['Supplier', 'Subcontractor', 'Both'], { filter: true, default: 'Supplier' }), master('category', 'Work / supply category*', 'workCategories', { filter: true }), text('contactName', 'Contact person*'), phone('phone', 'Phone*'), email('email', 'Email'), area('address', 'Address*'), master('state', 'State*', 'states', { default: 'West Bengal' })]),
      ...sec('Tax & bank', [{ key: 'gstin', label: 'GSTIN', type: 'gstin' }, { key: 'pan', label: 'PAN', type: 'pan' }, text('bankName', 'Bank', { commercial: true }), text('bankAccount', 'Account number', { commercial: true }), text('ifsc', 'IFSC', { commercial: true }), pct('tds', 'TDS %', { default: 0 }), num('creditDays', 'Credit days', { default: 30, min: 0 })]),
      ...sec('Prequalification', [text('capacity', 'Capacity (manpower / turnover)'), area('experience', 'Past performance'), num('prequalScore', 'Prequalification score (0–100)', { min: 0, max: 100 }), num('rating', 'Performance rating', { readOnly: true }), num('ratingCount', 'Ratings', { readOnly: true })]),
      ...sec('Documents & validity', [table('docs', 'Documents', [text('name', 'Document*'), text('number', 'Number'), date('validUntil', 'Valid until')]), files('files', 'Document files')]),
    ],
    actions: [...vendorFlow.actions, act('update', 'Reopen profile for correction', ['Approved', 'Rejected'], 'Returned', 'purchase accounts director', { remarks: 'required' }), act('blacklist', 'Blacklist', ['Approved'], 'Blacklisted', 'director', { tone: 'danger', remarks: 'required' })],
  }),
  entity({
    key: 'items', label: 'Item', plural: 'Items', prefix: 'ITM', module: 'purchase', icon: 'Package', title: 'name', lookup: 'staff', read: 'pm site purchase store accounts estimator amc tech', write: 'purchase store',
    statuses: ['Active', 'Inactive'], editable: ['Active'], list: ['name', 'category', 'unit', 'stdRate', 'reorderLevel'], search: ['name', 'code', 'hsn'],
    fields: [text('name', 'Item name*'), text('code', 'Code'), master('category', 'Category*', 'itemCategories', { filter: true }), master('unit', 'Unit*', 'units'), text('hsn', 'HSN code'), pct('gst', 'GST %', { default: 18 }), money('stdRate', 'Standard rate', { min: 0, commercial: true }), num('reorderLevel', 'Reorder level', { min: 0, default: 0 }), area('spec', 'Specification')],
    actions: masterActions(),
  }),
  entity({
    key: 'stores', label: 'Store', plural: 'Stores', prefix: 'STR', module: 'purchase', icon: 'Warehouse', title: 'name', lookup: 'staff', read: 'pm site purchase store accounts amc', write: 'purchase',
    statuses: ['Active', 'Inactive'], editable: ['Active'], list: ['name', 'location', 'project', 'keepers'], search: ['name', 'location'],
    fields: [text('name', 'Store name*'), text('location', 'Location*'), ref('project', 'Project (site store)', 'projects'), refs('keepers', 'Storekeepers', 'users', { where: { status: 'Active', role: ['store'] } })],
    actions: masterActions(),
  }),
  entity({
    key: 'materialRequests', label: 'Material request', plural: 'Material Requests', prefix: 'MR', module: 'purchase', icon: 'ClipboardList', title: 'purpose', read: 'pm site purchase store amc', write: 'pm site amc store', dateField: 'requiredBy',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Closed', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: mrFlow.config, list: ['purpose', 'project', 'workOrder', 'requiredBy'], search: ['purpose'],
    fields: [text('purpose', 'Purpose*'), ref('project', 'Project', 'projects', { filter: true }), ref('workOrder', 'Work order', 'workOrders'), ref('ticket', 'Service ticket', 'tickets'), ref('store', 'Deliver to / issue from store', 'stores', { where: { status: 'Active' } }), text('instruction', 'Approved instruction ref.', { help: 'Needed when there is no project, work order or ticket.' }), date('requiredBy', 'Required by*'), table('lines', 'Materials', [ref('item', 'Item*', 'items', { where: { status: 'Active' } }), num('qty', 'Qty*', { min: 0.001 }), num('issuedQty', 'Issued', { readOnly: true }), num('orderedQty', 'Ordered', { readOnly: true }), text('remark', 'Remark')], { required: true, minRows: 1 })],
    actions: [
      ...mrFlow.actions,
      act('toRfq', 'Create RFQ', ['Approved'], undefined, 'purchase director', { tone: 'primary', transient: true, fields: [refs('vendors', 'Invite vendors', 'vendors', { required: true, where: { status: 'Approved', vendorType: ['Supplier', 'Both'] } }), date('dueDate', 'Quotes due by*')] }),
      act('toPo', 'Direct purchase order', ['Approved'], undefined, 'purchase director', { transient: true, remarks: 'required', fields: [ref('vendor', 'Vendor*', 'vendors', { where: { status: 'Approved', vendorType: ['Supplier', 'Both'] } })] }),
      act('issue', 'Issue from store', ['Approved'], undefined, 'store director', { transient: true, fields: [ref('store', 'Store*', 'stores', { where: { status: 'Active' } })] }),
      act('close', 'Close request', ['Approved'], 'Closed', 'pm purchase store amc director', { remarks: 'optional' }), cancel(['Draft', 'Returned']),
    ],
  }),
  entity({
    key: 'rfqs', label: 'RFQ', plural: 'RFQs & Comparison', prefix: 'RFQ', module: 'purchase', icon: 'Scale', title: 'subject', read: 'purchase pm accounts', write: 'purchase', dateField: 'dueDate',
    statuses: ['Draft', 'Sent', 'Awarded', 'Cancelled'], editable: ['Draft'], list: ['subject', 'project', 'vendors', 'dueDate'], search: ['subject'], print: { title: 'Request for Quotation' },
    fields: [text('subject', 'Subject*'), ref('materialRequest', 'Material request*', 'materialRequests', { where: { status: 'Approved' } }), ref('project', 'Project', 'projects', { filter: true }), refs('vendors', 'Vendors invited', 'vendors', { required: true, where: { status: 'Approved' } }), date('dueDate', 'Quotes due by*'), table('lines', 'Items', [ref('item', 'Item*', 'items'), num('qty', 'Qty*', { min: 0.001 }), text('spec', 'Specification')], { required: true, minRows: 1 }), area('terms', 'Terms requested'), ref('awardedVendor', 'Awarded vendor', 'vendors', { readOnly: true }), area('awardReason', 'Award justification', { readOnly: true }), ref('purchaseOrder', 'Purchase order', 'purchaseOrders', { readOnly: true })],
    actions: [
      act('send', 'Mark sent to vendors', ['Draft'], 'Sent', '', { tone: 'primary' }),
      act('award', 'Award & create PO', ['Sent'], 'Awarded', 'purchase director', { tone: 'primary', transient: true, fields: [ref('vendor', 'Vendor*', 'vendors'), area('awardReason', 'Justification', { help: 'Required when the vendor is not the lowest, or fewer than two quotes were received.' })] }),
      cancel(['Draft', 'Sent']),
    ],
  }),
  entity({
    key: 'vendorQuotes', label: 'Vendor quote', plural: 'Vendor Quotes', prefix: 'VQ', module: 'purchase', icon: 'ReceiptText', title: 'reference', read: 'purchase pm accounts', write: 'purchase',
    statuses: ['Received', 'Withdrawn'], editable: ['Received'], list: ['reference', 'rfq', 'vendor', 'total', 'deliveryDays'], search: ['reference'],
    fields: [ref('rfq', 'RFQ*', 'rfqs', { filter: true, where: { status: 'Sent' } }), ref('vendor', 'Vendor*', 'vendors', { filter: true }), text('reference', 'Vendor reference*'), date('date', 'Quote date*'), table('lines', 'Quoted items', quoteCols, { required: true, minRows: 1 }), money('freight', 'Freight & other', { default: 0, min: 0 }), ...totals, num('deliveryDays', 'Delivery (days)*', { min: 0 }), text('paymentTerms', 'Payment terms'), files('files', 'Quotation file')],
    actions: [act('withdraw', 'Withdraw', ['Received'], 'Withdrawn', '', { tone: 'danger', remarks: 'required' })],
  }),
  entity({
    key: 'purchaseOrders', label: 'Purchase order', plural: 'Purchase Orders', prefix: 'PO', module: 'purchase', icon: 'ShoppingCart', title: 'subject', read: 'purchase pm accounts store', write: 'purchase', dateField: 'deliveryDate',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Sent', 'Partially Received', 'Received', 'Closed', 'Rejected', 'Superseded', 'Cancelled'], editable: ['Draft', 'Returned'], approval: poFlow.config, list: ['subject', 'vendor', 'project', 'total', 'deliveryDate'], search: ['subject'], print: { title: 'Purchase Order', party: 'vendor' },
    fields: [
      ...sec('Order', [text('subject', 'Subject*'), ref('vendor', 'Vendor*', 'vendors', { filter: true, where: { status: 'Approved' } }), ref('materialRequest', 'Material request*', 'materialRequests'), ref('rfq', 'RFQ', 'rfqs', { readOnly: true }), ref('project', 'Project', 'projects', { filter: true }), ref('store', 'Deliver to store*', 'stores', { where: { status: 'Active' } }), date('date', 'PO date*'), date('deliveryDate', 'Delivery date*')]),
      ...sec('Items', [table('lines', 'Items', [ref('item', 'Item*', 'items', { where: { status: 'Active' } }), num('qty', 'Qty*', { min: 0.001 }), money('rate', 'Rate*', { min: 0 }), pct('gst', 'GST %', { default: 18 }), money('amount', 'Amount', { readOnly: true }), num('receivedQty', 'Received', { readOnly: true }), num('billedQty', 'Billed', { readOnly: true })], { required: true, minRows: 1 }), money('freight', 'Freight & other', { default: 0, min: 0 }), ...totals]),
      area('terms', 'Terms & conditions', { section: 'Order' }), text('paymentTerms', 'Payment terms', { section: 'Order' }), area('justification', 'Purchase justification', { section: 'Order', readOnly: true }),
    ],
    actions: [...poFlow.actions, act('send', 'Mark sent to vendor', ['Approved'], 'Sent', 'purchase director', { tone: 'primary' }), act('receive', 'Create goods receipt', ['Sent', 'Partially Received'], undefined, 'store purchase director', { tone: 'primary', transient: true, fields: [text('challan', 'Vendor challan no.*'), date('date', 'Receipt date*')] }), act('bill', 'Create vendor bill', ['Partially Received', 'Received', 'Closed'], undefined, 'accounts purchase director', { transient: true, fields: [text('billNo', 'Vendor bill no.*'), date('date', 'Bill date*')] }), revise(['Approved', 'Sent'], 'purchase director'), act('close', 'Close order', ['Partially Received', 'Received'], 'Closed', 'purchase accounts director', { remarks: 'required' }), cancel(['Draft', 'Returned', 'Approved', 'Sent'], 'purchase director')],
  }),
  entity({
    key: 'grns', label: 'Goods receipt', plural: 'Goods Receipts (GRN)', prefix: 'GRN', module: 'purchase', icon: 'PackageCheck', title: 'challan', read: 'purchase store accounts pm', write: 'store purchase', stores: ['store'], dateField: 'date',
    statuses: ['Draft', 'Posted', 'Reversed', 'Cancelled'], editable: ['Draft'], list: ['challan', 'purchaseOrder', 'vendor', 'store', 'date'], search: ['challan', 'vehicle'], print: { title: 'Goods Receipt Note', party: 'vendor' },
    fields: [ref('purchaseOrder', 'Purchase order*', 'purchaseOrders', { where: { status: ['Sent', 'Partially Received'] } }), ref('store', 'Store*', 'stores', { filter: true, where: { status: 'Active' } }), text('challan', 'Vendor challan no.*'), date('date', 'Receipt date*'), text('vehicle', 'Vehicle no.'), table('lines', 'Received items', [ref('item', 'Item*', 'items'), num('received', 'Received*', { min: 0 }), num('rejected', 'Rejected', { min: 0, default: 0 }), num('accepted', 'Accepted', { readOnly: true }), text('remark', 'Quality remark')], { required: true, minRows: 1 }), ref('vendor', 'Vendor', 'vendors', { readOnly: true }), ref('project', 'Project', 'projects', { readOnly: true }), files('files', 'Challan / photos')],
    actions: [act('post', 'Post to stock', ['Draft'], 'Posted', '', { tone: 'primary', confirm: 'Accepted quantities are added to stock. A posted GRN can only be reversed.' }), act('reverse', 'Reverse', ['Posted'], 'Reversed', 'store accounts director', { tone: 'danger', remarks: 'required' }), cancel(['Draft'])],
  }),
  entity({
    key: 'stockTxns', label: 'Stock transaction', plural: 'Issue / Return / Transfer', prefix: 'STK', module: 'purchase', icon: 'ArrowLeftRight', title: 'txnType', read: 'store purchase pm site accounts amc', write: 'store', stores: ['store', 'toStore'], dateField: 'date',
    statuses: ['Draft', 'Posted', 'Reversed', 'Cancelled'], editable: ['Draft'], list: ['txnType', 'store', 'toStore', 'project', 'workOrder', 'date'], search: ['issuedTo', 'instruction'], print: { title: 'Material Slip' },
    fields: [select('txnType', 'Type*', ['Issue', 'Return', 'Transfer'], { filter: true, default: 'Issue' }), date('date', 'Date*'), ref('store', 'Store*', 'stores', { filter: true, where: { status: 'Active' } }), ref('toStore', 'Transfer to', 'stores', { where: { status: 'Active' } }), ref('materialRequest', 'Material request', 'materialRequests'), ref('project', 'Project', 'projects', { filter: true }), ref('workOrder', 'Work order', 'workOrders'), ref('ticket', 'Service ticket', 'tickets'), text('instruction', 'Approved instruction ref.'), text('issuedTo', 'Issued to / returned by'), table('lines', 'Items', [ref('item', 'Item*', 'items'), num('qty', 'Qty*', { min: 0.001 }), text('remark', 'Remark')], { required: true, minRows: 1 })],
    actions: [act('post', 'Post', ['Draft'], 'Posted', '', { tone: 'primary' }), act('reverse', 'Reverse', ['Posted'], 'Reversed', 'store accounts director', { tone: 'danger', remarks: 'required' }), cancel(['Draft'])],
  }),
  entity({
    key: 'stockCounts', label: 'Stock count', plural: 'Stock Counts', prefix: 'CNT', module: 'purchase', icon: 'ScanBarcode', title: 'reference', read: 'store purchase accounts pm', write: 'store', stores: ['store'], dateField: 'date',
    statuses: ['Draft', 'Submitted', 'Returned', 'Posted', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: countFlow.config, list: ['reference', 'store', 'date', 'countedBy'], search: ['reference'],
    fields: [text('reference', 'Reference*'), ref('store', 'Store*', 'stores', { filter: true, where: { status: 'Active' } }), date('date', 'Count date*'), text('countedBy', 'Counted by*'), table('lines', 'Counted items', [ref('item', 'Item*', 'items'), num('counted', 'Counted qty*', { min: 0 }), num('system', 'System qty', { readOnly: true }), num('variance', 'Variance', { readOnly: true }), text('reason', 'Reason for variance')], { required: true, minRows: 1 })],
    actions: [...countFlow.actions, cancel(['Draft', 'Returned'])],
  }),
];

const subOrderFlow = approval([step('QS review', 'estimator'), step('Project Manager review', 'pm'), step('Director approval', 'director')], { amount: 'total', approved: 'Active' });
const subMbFlow = approval([step('QS verification', 'estimator')], { approved: 'Verified', approveLabel: 'Verify' });
const subBillFlow = approval([step('Site verification', 'site'), step('QS verification', 'estimator'), step('Project Manager verification', 'pm'), step('Accounts verification', 'accounts')], { amount: 'net', approveLabel: 'Verify / certify' });

export const subcontract = [
  entity({
    key: 'workPackages', label: 'Work package', plural: 'Work Packages', prefix: 'PKG', module: 'subcontract', icon: 'Boxes', title: 'title', read: 'estimator pm purchase', write: 'pm estimator',
    statuses: ['Planned', 'Awarded', 'Cancelled'], editable: ['Planned'], list: ['title', 'project', 'category', 'estimatedValue'], search: ['title', 'scope'],
    fields: [text('title', 'Title*'), ref('project', 'Project*', 'projects', { filter: true }), master('category', 'Work category*', 'workCategories', { filter: true }), area('scope', 'Scope*'), table('lines', 'Package BOQ', [line2('boqLine', 'Project BOQ item'), text('description', 'Description*'), text('unit', 'Unit*'), num('qty', 'Qty*', { min: 0 }), money('rate', 'Budget rate', { min: 0 }), money('amount', 'Amount', { readOnly: true })], { required: true, minRows: 1 }), money('estimatedValue', 'Estimated value', { readOnly: true }), date('startDate', 'Start'), date('endDate', 'Finish'), ref('subcontract', 'Subcontract order', 'subcontracts', { readOnly: true })],
    actions: [act('award', 'Award → subcontract order', ['Planned'], 'Awarded', 'pm estimator director', { tone: 'primary', transient: true, fields: [ref('vendor', 'Subcontractor*', 'vendors', { where: { status: 'Approved', vendorType: ['Subcontractor', 'Both'] } })] }), cancel(['Planned'])],
  }),
  entity({
    key: 'subcontracts', label: 'Subcontract order', plural: 'Subcontract Orders', prefix: 'SC', module: 'subcontract', icon: 'FileSignature', title: 'title', read: 'estimator pm purchase accounts site', write: 'pm estimator', dateField: 'endDate',
    statuses: ['Draft', 'Submitted', 'Returned', 'Active', 'Completed', 'Rejected', 'Terminated', 'Cancelled'], editable: ['Draft', 'Returned'], approval: subOrderFlow.config, list: ['title', 'vendor', 'project', 'total', 'endDate'], search: ['title', 'scope'], print: { title: 'Subcontract Work Order', party: 'vendor' },
    fields: [
      ...sec('Order', [text('title', 'Title*'), ref('project', 'Project*', 'projects', { filter: true }), ref('vendor', 'Subcontractor*', 'vendors', { filter: true, where: { status: 'Approved', vendorType: ['Subcontractor', 'Both'] } }), ref('package', 'Work package', 'workPackages', { readOnly: true }), area('scope', 'Scope*'), date('startDate', 'Start date*'), date('endDate', 'Finish date*')]),
      ...sec('BOQ', [table('lines', 'BOQ', [line2('boqLine', 'Project BOQ item'), text('description', 'Description*'), text('unit', 'Unit*'), num('qty', 'Qty*', { min: 0 }), money('rate', 'Rate*', { min: 0, commercial: true }), money('amount', 'Amount', { readOnly: true, commercial: true }), num('measuredQty', 'Measured', { readOnly: true }), num('billedQty', 'Billed', { readOnly: true })], { required: true, minRows: 1 }), money('total', 'Order value (excl. tax)', { readOnly: true, commercial: true })]),
      ...sec('Milestones & requirements', [table('milestones', 'Milestones', [text('name', 'Milestone*'), date('dueDate', 'Due date'), text('remark', 'Remark')]), area('safetyReq', 'Safety requirements*'), area('insuranceReq', 'Insurance requirements*')]),
      ...sec('Commercial terms', commercial([pct('retention', 'Retention %', { default: 5 }), money('advance', 'Advance payable', { min: 0, default: 0 }), pct('advanceRecovery', 'Advance recovery % per bill', { default: 0 }), pct('gst', 'GST %', { default: 18 }), pct('tds', 'TDS %', { default: 1 }), money('advanceRecovered', 'Advance recovered', { readOnly: true }), text('paymentTerms', 'Payment terms')])),
    ],
    actions: [...subOrderFlow.actions, act('complete', 'Complete & rate', ['Active'], 'Completed', 'pm director', { tone: 'primary', transient: true, remarks: 'optional', fields: [num('rating', 'Performance rating (1–5)*', { min: 1, max: 5 })] }), act('terminate', 'Terminate', ['Active'], 'Terminated', 'director', { tone: 'danger', remarks: 'required' }), cancel(['Draft', 'Returned'])],
  }),
  entity({
    key: 'subMeasurements', label: 'Subcontract measurement', plural: 'Subcontract Progress', prefix: 'SMB', module: 'subcontract', icon: 'Ruler', title: 'reference', read: 'estimator pm site accounts', write: 'site pm estimator', dateField: 'date',
    statuses: ['Draft', 'Submitted', 'Returned', 'Verified', 'Billed', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: subMbFlow.config, list: ['reference', 'subcontract', 'line', 'date', 'qty'], search: ['reference', 'location'],
    fields: [ref('subcontract', 'Subcontract order*', 'subcontracts', { filter: true, where: { status: 'Active' } }), { key: 'line', label: 'Order item', type: 'line', required: true, lineOf: { field: 'subcontract', path: 'lines' } }, date('date', 'Date*'), text('reference', 'Reference*'), text('location', 'Location*'), num('qty', 'Measured quantity*', { min: 0.001 }), files('photos', 'Supporting documents / photos'), ref('project', 'Project', 'projects', { readOnly: true }), ref('subBill', 'Running bill', 'subBills', { readOnly: true })],
    actions: [...subMbFlow.actions, cancel(['Draft', 'Returned'])],
  }),
  entity({
    key: 'subBills', label: 'Subcontractor bill', plural: 'Subcontractor Running Bills', prefix: 'SRB', module: 'subcontract', icon: 'Receipt', title: 'billNo', read: 'estimator pm site accounts', write: 'pm estimator accounts', dateField: 'date',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Partially Paid', 'Paid', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: subBillFlow.config, list: ['billNo', 'vendor', 'project', 'gross', 'net', 'balance'], search: ['billNo'], print: { title: 'Subcontractor Running Bill', party: 'vendor' },
    help: 'All verified, unbilled measurements of the order are pulled in automatically.',
    fields: [
      ...sec('Bill', [ref('subcontract', 'Subcontract order*', 'subcontracts', { filter: true, where: { status: ['Active', 'Completed'] } }), text('billNo', 'Subcontractor bill no.*'), date('date', 'Bill date*'), ref('vendor', 'Subcontractor', 'vendors', { readOnly: true, filter: true }), ref('project', 'Project', 'projects', { readOnly: true, filter: true })]),
      ...sec('Measured work', [table('lines', 'Work measured', [text('description', 'Description'), text('unit', 'Unit'), num('qty', 'Qty'), money('rate', 'Rate', { commercial: true }), money('amount', 'Amount', { commercial: true })], { readOnly: true })]),
      ...sec('Deductions & taxes', commercial([money('gross', 'Gross value', { readOnly: true }), money('retentionAmount', 'Retention', { readOnly: true }), money('advanceRecoveryAmount', 'Advance recovery', { readOnly: true }), money('otherRecovery', 'Other recoveries', { min: 0, default: 0 }), text('otherRecoveryReason', 'Reason for recovery'), money('gstAmount', 'GST', { readOnly: true }), money('tdsAmount', 'TDS', { readOnly: true }), money('net', 'Net payable', { readOnly: true }), money('paid', 'Paid', { readOnly: true }), money('balance', 'Balance', { readOnly: true })])),
      files('files', 'Supporting documents', { section: 'Bill' }),
    ],
    actions: [...subBillFlow.actions, cancel(['Draft', 'Returned'])],
  }),
];
function line2(key: string, label: string) { return { key, label, type: 'line' as const, lineOf: { field: 'project', path: 'boq' } }; }
void user; void bool;
