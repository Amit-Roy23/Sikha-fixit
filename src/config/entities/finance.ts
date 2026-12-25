import { act, approval, area, bool, cancel, commercial, date, email, entity, files, line, masterActions, money, num, pct, phone, ref, refs, ro, sec, select, step, table, text, user, master } from '../helpers';
import { ROLE_KEYS } from '../roles';

const raFlow = approval([step('QS verification', 'estimator'), step('Project Manager certification', 'pm'), step('Accounts verification', 'accounts')], { amount: 'net', approveLabel: 'Verify / certify' });
const invFlow = approval([step('Accounts approval', 'accounts director')], { amount: 'total' });
const expFlow = approval([step('Manager approval', 'pm amc hr'), step('Accounts verification', 'accounts')], { amount: 'total' });
const vbFlow = approval([step('Accounts verification', 'accounts'), step('Director approval', 'director')], { amount: 'total' });
const payFlow = approval([step('Director approval', 'director')], { amount: 'amount' });
const totals = ro([money('subTotal', 'Sub-total'), money('gstAmount', 'GST'), money('total', 'Total')]);
export const MODES = ['Bank transfer', 'Cheque', 'UPI', 'Cash'];
const ALL = 'bd estimator pm site purchase store hr accounts amc tech';

export const finance = [
  entity({
    key: 'raBills', label: 'RA bill', plural: 'RA / Final Bills', prefix: 'RA', module: 'finance', icon: 'ReceiptIndianRupee', title: 'title', read: 'estimator pm accounts', write: 'estimator pm accounts', dateField: 'date',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: raFlow.config, list: ['title', 'project', 'billType', 'gross', 'net', 'date'], search: ['title'], print: { title: 'Running Account Bill', party: 'client' },
    help: 'All verified, billable measurements not yet billed are pulled in automatically. Approval creates the customer invoice.',
    fields: [
      ...sec('Bill', [ref('project', 'Project*', 'projects', { filter: true }), text('title', 'Title*'), select('billType', 'Type*', ['Running', 'Final'], { default: 'Running', filter: true }), date('date', 'Bill date*'), ref('client', 'Client', 'clients', { readOnly: true }), ref('contract', 'Contract', 'contracts', { readOnly: true }), ref('invoice', 'Invoice', 'invoices', { readOnly: true })]),
      ...sec('Certified work', [table('lines', 'Measured work', [text('itemNo', 'Item'), text('description', 'Description'), text('unit', 'Unit'), num('previousQty', 'Previous'), num('qty', 'This bill'), num('cumulativeQty', 'Cumulative'), money('rate', 'Rate'), money('amount', 'Amount')], { readOnly: true })]),
      ...sec('Deductions & tax', [money('gross', 'Gross value', { readOnly: true }), pct('retention', 'Retention %', { readOnly: true }), money('retentionAmount', 'Retention', { readOnly: true }), money('advanceRecoveryAmount', 'Advance recovery', { readOnly: true }), pct('gst', 'GST %', { readOnly: true }), money('gstAmount', 'GST', { readOnly: true }), money('net', 'Net receivable', { readOnly: true })]),
    ],
    actions: [...raFlow.actions, cancel(['Draft', 'Returned'])],
  }),
  entity({
    key: 'invoices', label: 'Invoice', plural: 'Customer Invoices', prefix: 'INV', module: 'finance', icon: 'FileText', title: 'subject', read: 'bd pm accounts amc', write: 'accounts amc', comms: true, dateField: 'dueDate',
    portal: { client: 'client', property: 'property', fields: ['subject', 'date', 'dueDate', 'property', 'lines', 'subTotal', 'gstAmount', 'total', 'paid', 'balance', 'retentionAmount', 'advanceAdjusted'], where: { status: { $in: ['Posted', 'Partially Paid', 'Paid'] } } },
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Posted', 'Partially Paid', 'Paid', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: invFlow.config, list: ['subject', 'client', 'source', 'date', 'dueDate', 'total', 'balance'], search: ['subject'], print: { title: 'Tax Invoice', party: 'client' },
    fields: [
      ...sec('Invoice', [text('subject', 'Subject*'), select('source', 'Business*', ['Construction', 'Regular Maintenance', 'AMC'], { filter: true }), ref('client', 'Client*', 'clients', { filter: true }), ref('property', 'Property', 'properties', { dep: { client: 'client' } }), date('date', 'Invoice date*'), date('dueDate', 'Due date*'), ref('project', 'Project', 'projects', { filter: true }), ref('amc', 'AMC', 'amcs', { dep: { client: 'client' } }), ref('agreement', 'Service agreement', 'agreements', { dep: { client: 'client' } }), ref('workOrder', 'Work order', 'workOrders', { dep: { client: 'client' } }), ref('raBill', 'RA bill', 'raBills', { readOnly: true })]),
      ...sec('Items', [table('lines', 'Items', [text('description', 'Description*'), text('hsn', 'HSN / SAC'), text('unit', 'Unit'), num('qty', 'Qty*', { default: 1, min: 0 }), money('rate', 'Rate*', { min: 0 }), pct('gst', 'GST %', { default: 18 }), money('amount', 'Amount', { readOnly: true })], { required: true, minRows: 1 }), ...totals, ...ro([money('retentionAmount', 'Retention held'), money('advanceAdjusted', 'Advance adjusted'), money('receivable', 'Net receivable'), money('paid', 'Received'), money('balance', 'Balance')])]),
      area('terms', 'Terms', { section: 'Invoice' }),
    ],
    actions: [
      ...invFlow.actions, act('post', 'Post to ledger', ['Approved'], 'Posted', 'accounts director', { tone: 'primary', confirm: 'A posted invoice is locked and visible to the client. It can only be cancelled with a reversal.' }),
      cancel(['Draft', 'Returned', 'Approved', 'Posted'], 'accounts director', { label: 'Cancel / reverse' }),
    ],
  }),
  entity({
    key: 'receipts', label: 'Receipt', plural: 'Receipts', prefix: 'RCT', module: 'finance', icon: 'HandCoins', title: 'reference', read: 'accounts', write: 'accounts', dateField: 'date',
    statuses: ['Draft', 'Posted', 'Reversed', 'Cancelled'], editable: ['Draft'], list: ['reference', 'client', 'receiptType', 'mode', 'date', 'amount', 'reconciled'], search: ['reference'], print: { title: 'Payment Receipt', party: 'client' },
    fields: [ref('client', 'Client*', 'clients', { filter: true }), select('receiptType', 'Type*', ['Against invoice', 'Advance', 'Retention release'], { default: 'Against invoice', filter: true }), ref('project', 'Project', 'projects', { filter: true }), date('date', 'Date*'), select('mode', 'Mode*', MODES, { default: 'Bank transfer', filter: true }), text('reference', 'Bank / cheque reference*'), money('amount', 'Amount received*', { min: 0.01 }), money('tds', 'TDS deducted by client', { min: 0, default: 0 }), table('allocations', 'Allocate to invoices', [ref('invoice', 'Invoice*', 'invoices', { dep: { client: 'client' }, where: { status: ['Posted', 'Partially Paid'] } }), money('amount', 'Amount*', { min: 0.01 })], { help: 'Total must equal amount received + TDS for “Against invoice”.' }), bool('reconciled', 'Bank reconciled', { readOnly: true, filter: true }), text('notes', 'Notes')],
    actions: [act('post', 'Post', ['Draft'], 'Posted', 'accounts director', { tone: 'primary' }), act('reverse', 'Reverse', ['Posted'], 'Reversed', 'accounts director', { tone: 'danger', remarks: 'required' }), cancel(['Draft'])],
  }),
  entity({
    key: 'expenses', label: 'Expense', plural: 'Expenses', prefix: 'EXP', module: 'finance', icon: 'WalletCards', title: 'description', read: ALL, write: ALL, dateField: 'date', owner: 'claimedBy',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Paid', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: expFlow.config, list: ['description', 'category', 'project', 'claimedBy', 'date', 'total'], search: ['description', 'billNo'],
    help: 'Site and field roles see only their own claims. Approval posts the expense to the ledger and the job.',
    fields: [text('description', 'Description*'), master('category', 'Category*', 'expenseCategories', { filter: true }), date('date', 'Date*'), ref('project', 'Project', 'projects', { filter: true }), ref('workOrder', 'Work order', 'workOrders'), select('paidBy', 'Paid by*', ['Employee (reimburse)', 'Company bank', 'Company cash'], { default: 'Employee (reimburse)' }), user('claimedBy', 'Claimed by', '', { readOnly: true, filter: true }), money('amount', 'Amount (excl. GST)*', { min: 0.01 }), money('gstAmount', 'GST (claimable)', { min: 0, default: 0 }), money('total', 'Total', { readOnly: true }), text('billNo', 'Bill number'), files('files', 'Bills')],
    actions: [...expFlow.actions, cancel(['Draft', 'Returned'])],
  }),
  entity({
    key: 'vendorBills', label: 'Vendor bill', plural: 'Vendor Bills', prefix: 'VB', module: 'finance', icon: 'FileInput', title: 'billNo', read: 'accounts purchase', write: 'accounts purchase', dateField: 'dueDate',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Partially Paid', 'Paid', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: vbFlow.config, list: ['billNo', 'vendor', 'purchaseOrder', 'date', 'dueDate', 'total', 'balance'], search: ['billNo'],
    help: 'Bills against a PO are matched with ordered rate and received quantity (3-way match) before approval.',
    fields: [
      ref('vendor', 'Vendor*', 'vendors', { filter: true }), ref('purchaseOrder', 'Purchase order', 'purchaseOrders', { dep: { vendor: 'vendor' }, where: { status: ['Partially Received', 'Received', 'Closed'] } }), text('billNo', 'Vendor bill no.*'), date('date', 'Bill date*'), date('dueDate', 'Due date*'), ref('project', 'Project', 'projects', { filter: true }),
      table('lines', 'Items', [ref('item', 'Item', 'items'), text('description', 'Description'), num('qty', 'Qty*', { min: 0.001, default: 1 }), money('rate', 'Rate*', { min: 0 }), pct('gst', 'GST %', { default: 18 }), money('amount', 'Amount', { readOnly: true })], { required: true, minRows: 1 }), money('freight', 'Freight & other', { default: 0, min: 0 }), ...totals, pct('tds', 'TDS %', { default: 0 }), money('advanceAdjusted', 'Adjust vendor advance', { min: 0, default: 0 }), ...ro([money('tdsAmount', 'TDS'), money('net', 'Net payable'), money('paid', 'Paid'), money('balance', 'Balance')]), text('expenseHead', 'Expense head (no PO)'), files('files', 'Bill copy'),
    ],
    actions: [...vbFlow.actions, cancel(['Draft', 'Returned'])],
  }),
  entity({
    key: 'payments', label: 'Payment', plural: 'Payments', prefix: 'PMT', module: 'finance', icon: 'Send', title: 'reference', read: 'accounts', write: 'accounts', dateField: 'date',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Posted', 'Reversed', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: payFlow.config, list: ['payType', 'vendor', 'employee', 'date', 'mode', 'amount', 'reconciled'], search: ['reference'], print: { title: 'Payment Voucher' },
    fields: [select('payType', 'Pay*', ['Vendor bill', 'Subcontractor bill', 'Expense reimbursement', 'Salary', 'Vendor advance', 'Retention release', 'Statutory dues'], { filter: true }), ref('vendor', 'Vendor', 'vendors', { filter: true }), ref('subcontract', 'Subcontract order', 'subcontracts', { dep: { vendor: 'vendor' }, help: 'For subcontract advance or retention release.' }), user('employee', 'Employee', ''), date('date', 'Date*'), select('mode', 'Mode*', MODES, { default: 'Bank transfer' }), text('reference', 'Reference / UTR'), table('allocations', 'Allocate', [ref('vendorBill', 'Vendor bill', 'vendorBills', { dep: { vendor: 'vendor' }, where: { status: ['Approved', 'Partially Paid'] } }), ref('subBill', 'Subcontractor bill', 'subBills', { dep: { vendor: 'vendor' }, where: { status: ['Approved', 'Partially Paid'] } }), ref('expense', 'Expense', 'expenses', { where: { status: 'Approved', paidBy: 'Employee (reimburse)' } }), ref('payroll', 'Payroll', 'payrolls', { where: { status: ['Posted', 'Partially Paid'] } }), money('amount', 'Amount*', { min: 0.01 })]), money('amount', 'Payment amount', { min: 0, help: 'Calculated from allocations when present.' }), bool('reconciled', 'Bank reconciled', { readOnly: true, filter: true }), text('notes', 'Notes')],
    actions: [...payFlow.actions, act('post', 'Post payment', ['Approved'], 'Posted', 'accounts director', { tone: 'primary', fields: [text('reference', 'Reference / UTR*')] }), act('reverse', 'Reverse', ['Posted'], 'Reversed', 'accounts director', { tone: 'danger', remarks: 'required' }), cancel(['Draft', 'Returned', 'Approved'])],
  }),
];

export const admin = [
  entity({
    key: 'users', label: 'User', plural: 'Users', prefix: 'USR', module: 'admin', icon: 'Users', title: 'name', lookup: 'staff', read: '', write: '',
    statuses: ['Active', 'Inactive'], editable: ['Active'], list: ['name', 'email', 'role', 'client', 'lastLogin'], search: ['name', 'email', 'phone'],
    fields: [
      ...sec('Account', [text('name', 'Full name*'), email('email', 'Email (login)*'), phone('phone', 'Phone'), select('role', 'Role*', ROLE_KEYS, { filter: true }), { key: 'password', label: 'Password', type: 'password', help: 'At least 8 characters. Leave empty when editing to keep the current password.' }]),
      ...sec('Scope', [ref('employee', 'Employee record', 'employees', { help: 'Needed for attendance, leave, timesheets and payslips.' }), ref('client', 'Client organisation', 'clients', { help: 'Required for client users.' }), refs('properties', 'Limit to properties', 'properties', { dep: { client: 'client' }, help: 'Client users: leave empty for all properties of the client.' }), refs('projects', 'Limit auditor to projects', 'projects', { help: 'Auditors: leave empty for company-wide read access.' })]),
      { key: 'lastLogin', label: 'Last login', type: 'datetime', readOnly: true, section: 'Account' },
    ],
    actions: [act('deactivate', 'Deactivate', ['Active'], 'Inactive', 'super_admin', { tone: 'danger', remarks: 'required' }), act('activate', 'Reactivate', ['Inactive'], 'Active', 'super_admin', { tone: 'primary' }), act('signOut', 'Sign out everywhere', ['Active'], undefined, 'super_admin', { confirm: 'End all sessions of this user?' })],
  }),
  entity({
    key: 'approvalRules', label: 'Approval rule', plural: 'Approval Rules', prefix: 'APR', module: 'admin', icon: 'Workflow', title: 'name', read: '', write: '',
    help: 'When active rules exist for a record type and amount, they replace the default approval steps. Rules run in step order.',
    statuses: ['Active', 'Inactive'], editable: ['Active'], list: ['name', 'entity', 'stepNo', 'roles', 'minAmount', 'maxAmount'], search: ['name', 'entity'],
    fields: [text('name', 'Step name*'), { key: 'entity', label: 'Record type', type: 'select', required: true, master: '@approvals', filter: true }, num('stepNo', 'Step order*', { min: 1, default: 1 }), { key: 'roles', label: 'Approving roles', type: 'multi', required: true, options: ROLE_KEYS.filter((r) => !['client', 'auditor', 'tech'].includes(r)) }, money('minAmount', 'From amount', { default: 0, min: 0 }), money('maxAmount', 'Up to amount', { min: 0, help: 'Empty = no limit' })],
    actions: masterActions('super_admin'),
  }),
];
void line; void commercial;
