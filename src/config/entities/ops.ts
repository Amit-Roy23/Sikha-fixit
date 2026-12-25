import { act, approval, area, bool, cancel, commercial, date, datetime, email, entity, files, masterActions, money, month, num, pct, phone, ref, revise, ro, sec, select, step, table, text, time, user, master } from '../helpers';

const corrFlow = approval([step('HR / manager approval', 'hr pm')]);
const leaveFlow = approval([step('HR / manager approval', 'hr pm amc')]);
const tsFlow = approval([step('Project / service manager', 'pm amc hr')]);
const payFlow = approval([step('Accounts review', 'accounts'), step('Director approval', 'director')], { amount: 'netTotal', from: ['Calculated', 'Returned'] });
const p = { payroll: true } as const;
const ALL = 'bd estimator pm site purchase store hr accounts amc tech';
const selfExcept = ['hr', 'director', 'super_admin', 'auditor'] as any;

export const hr = [
  entity({
    key: 'employees', label: 'Employee', plural: 'Employees', prefix: 'EMP', module: 'hr', icon: 'IdCard', title: 'name', lookup: 'staff', read: 'hr accounts pm', write: 'hr',
    statuses: ['Onboarding', 'Active', 'On Notice', 'Left'], editable: ['Onboarding', 'Active', 'On Notice'], list: ['name', 'designation', 'department', 'phone', 'joinDate'], search: ['name', 'phone', 'designation'],
    fields: [
      ...sec('Employee', [text('name', 'Full name*'), master('designation', 'Designation*', 'designations', { filter: true }), master('department', 'Department*', 'departments', { filter: true }), date('joinDate', 'Joining date*'), date('leaveDate', 'Leaving date', { readOnly: true }), phone('phone', 'Phone*'), email('email', 'Email'), area('address', 'Address'), text('emergency', 'Emergency contact'), ref('manager', 'Reporting manager', 'employees')]),
      ...sec('Salary structure (monthly)', [money('basic', 'Basic*', { ...p, min: 0 }), money('hra', 'HRA', { ...p, min: 0, default: 0 }), money('allowance', 'Other allowance', { ...p, min: 0, default: 0 }), money('grossSalary', 'Gross salary', { ...p, readOnly: true }), money('hourlyRate', 'Costing rate per hour', { ...p, min: 0, help: 'Used to charge timesheets to projects.' })]),
      ...sec('Statutory & bank', [bool('pfApplicable', 'PF applicable', { ...p, default: true }), text('uan', 'UAN', p), bool('esiApplicable', 'ESI applicable', { ...p, default: true }), text('esiNo', 'ESI number', p), { key: 'pan', label: 'PAN', type: 'pan', ...p }, text('bankName', 'Bank', p), text('bankAccount', 'Account number', p), text('ifsc', 'IFSC', p)]),
      ...sec('Leave entitlement (per year)', [num('casualLeave', 'Casual leave', { default: 10, min: 0 }), num('sickLeave', 'Sick leave', { default: 7, min: 0 }), num('earnedLeave', 'Earned leave', { default: 15, min: 0 })]),
      ...sec('Onboarding', [table('onboarding', 'Onboarding checklist', [text('item', 'Item*'), bool('done', 'Done')]), files('files', 'Documents', p)]),
    ],
    actions: [act('activate', 'Complete onboarding', ['Onboarding'], 'Active', 'hr', { tone: 'primary' }), act('notice', 'Record notice', ['Active'], 'On Notice', 'hr', { remarks: 'required' }), act('exit', 'Record exit', ['Active', 'On Notice'], 'Left', 'hr', { tone: 'danger', remarks: 'required', fields: [date('leaveDate', 'Last working day*')] })],
  }),
  entity({
    key: 'attendance', label: 'Attendance', plural: 'Attendance', prefix: 'ATT', module: 'hr', icon: 'Fingerprint', title: 'date', read: ALL, write: 'hr', self: { field: 'employee', except: selfExcept }, dateField: 'date',
    statuses: ['Present', 'Half Day', 'Absent'], editable: [], list: ['employee', 'date', 'inTime', 'outTime', 'hours', 'project'], search: ['note'], noEdit: true,
    help: 'Use Check in / out for daily attendance. Corrections go through an approved attendance correction.',
    fields: [ref('employee', 'Employee*', 'employees', { filter: true }), date('date', 'Date*'), time('inTime', 'In'), time('outTime', 'Out'), num('hours', 'Hours', { readOnly: true }), ref('project', 'Project', 'projects', { filter: true }), ref('workOrder', 'Work order', 'workOrders'), text('inGeo', 'Check-in location', { readOnly: true }), text('outGeo', 'Check-out location', { readOnly: true }), text('note', 'Note')],
    actions: [],
  }),
  entity({
    key: 'attendanceCorrections', label: 'Attendance correction', plural: 'Attendance Corrections', prefix: 'ATC', module: 'hr', icon: 'ClockAlert', title: 'reason', read: ALL, write: ALL, self: { field: 'employee', except: [...selfExcept, 'pm'] }, dateField: 'date',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: corrFlow.config, list: ['employee', 'date', 'inTime', 'outTime', 'reason'], search: ['reason'],
    fields: [ref('employee', 'Employee', 'employees', { filter: true, help: 'Leave empty for yourself.' }), date('date', 'Date*'), select('result', 'Correct to*', ['Present', 'Half Day', 'Absent'], { default: 'Present' }), time('inTime', 'In time'), time('outTime', 'Out time'), area('reason', 'Reason*')],
    actions: [...corrFlow.actions, cancel(['Draft', 'Returned'])],
  }),
  entity({
    key: 'leaves', label: 'Leave request', plural: 'Leave', prefix: 'LV', module: 'hr', icon: 'Palmtree', title: 'leaveType', read: ALL, write: ALL, self: { field: 'employee', except: [...selfExcept, 'pm', 'amc'] }, dateField: 'from',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: leaveFlow.config, list: ['employee', 'leaveType', 'from', 'to', 'days'], search: ['reason'],
    fields: [ref('employee', 'Employee', 'employees', { filter: true, help: 'Leave empty for yourself.' }), select('leaveType', 'Leave type*', ['Casual', 'Sick', 'Earned', 'Unpaid'], { filter: true, default: 'Casual' }), date('from', 'From*'), date('to', 'To*'), bool('halfDay', 'Half day'), num('days', 'Days', { readOnly: true }), area('reason', 'Reason*'), files('files', 'Supporting document')],
    actions: [...leaveFlow.actions, cancel(['Draft', 'Returned', 'Approved'])],
  }),
  entity({
    key: 'timesheets', label: 'Timesheet', plural: 'Timesheets', prefix: 'TS', module: 'hr', icon: 'Timer', title: 'date', read: ALL, write: ALL, self: { field: 'employee', except: [...selfExcept, 'pm', 'amc', 'accounts'] }, dateField: 'date',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: tsFlow.config, list: ['employee', 'date', 'project', 'workOrder', 'hours'], search: ['work'],
    fields: [ref('employee', 'Employee', 'employees', { filter: true, help: 'Leave empty for yourself.' }), date('date', 'Date*'), ref('project', 'Project', 'projects', { filter: true }), ref('workOrder', 'Work order', 'workOrders'), ref('task', 'WBS activity', 'tasks', { dep: { project: 'project' } }), num('hours', 'Hours*', { min: 0.25, max: 24 }), area('work', 'Work done*'), money('cost', 'Labour cost', { readOnly: true, ...p })],
    actions: [...tsFlow.actions, cancel(['Draft', 'Returned'])],
  }),
  entity({
    key: 'payrolls', label: 'Payroll run', plural: 'Payroll', prefix: 'PAY', module: 'hr', icon: 'Banknote', title: 'month', read: 'hr accounts', write: 'hr', dateField: 'payDate',
    statuses: ['Draft', 'Calculated', 'Submitted', 'Returned', 'Approved', 'Posted', 'Partially Paid', 'Paid', 'Rejected', 'Cancelled'], editable: ['Draft', 'Calculated', 'Returned'], approval: payFlow.config, list: ['month', 'employeesCount', 'grossTotal', 'netTotal'], search: ['month'],
    help: 'Statutory rates come from Administration → Settings and need your accountant’s sign-off before live use.',
    fields: [
      month('month', 'Month*'), date('payDate', 'Pay date*'),
      table('lines', 'Payroll', [ref('employee', 'Employee', 'employees', { readOnly: true }), num('payable', 'Payable days', { readOnly: true }), num('lop', 'LOP days', { readOnly: true }), ...ro([money('basic', 'Basic'), money('hra', 'HRA'), money('allowance', 'Allowance'), money('gross', 'Gross'), money('pf', 'PF'), money('esi', 'ESI'), money('pt', 'Prof. tax')]), money('advance', 'Advance / other deduction', { min: 0, default: 0 }), money('net', 'Net pay', { readOnly: true }), money('employerPf', 'Employer PF', { readOnly: true }), money('employerEsi', 'Employer ESI', { readOnly: true })], p),
      ...ro([num('employeesCount', 'Employees'), money('grossTotal', 'Gross', p), money('deductionTotal', 'Deductions', p), money('employerTotal', 'Employer contribution', p), money('netTotal', 'Net pay', p), money('paid', 'Paid', p), money('balance', 'Balance', p)]),
    ],
    actions: [act('calculate', 'Calculate payroll', ['Draft', 'Calculated', 'Returned'], 'Calculated', 'hr', { tone: 'primary' }), ...payFlow.actions, act('post', 'Post & issue payslips', ['Approved'], 'Posted', 'accounts hr', { tone: 'primary', confirm: 'Posts salary to the ledger and issues payslips.' }), cancel(['Draft', 'Calculated', 'Returned'])],
  }),
  entity({
    key: 'payslips', label: 'Payslip', plural: 'Payslips', prefix: 'PSL', module: 'hr', icon: 'FileBadge', title: 'month', read: ALL, write: '', self: { field: 'employee', except: ['hr', 'accounts', 'director', 'super_admin'] as any }, noCreate: true, noEdit: true, print: { title: 'Payslip', party: 'employee' },
    statuses: ['Issued'], editable: [], list: ['month', 'employee', 'gross', 'net'], search: ['month'],
    fields: ro([month('month', 'Month', { filter: true }), ref('employee', 'Employee', 'employees', { filter: true }), num('payable', 'Payable days'), num('lop', 'LOP days'), money('basic', 'Basic'), money('hra', 'HRA'), money('allowance', 'Allowance'), money('gross', 'Gross'), money('pf', 'PF'), money('esi', 'ESI'), money('pt', 'Professional tax'), money('advance', 'Advance / other deduction'), money('net', 'Net pay'), ref('payroll', 'Payroll run', 'payrolls', { hidden: true })]),
    actions: [],
  }),
];

export const equipment = [
  entity({
    key: 'equipment', label: 'Equipment', plural: 'Asset Register', prefix: 'EQP', module: 'equipment', icon: 'Forklift', title: 'name', lookup: 'staff', read: 'pm site purchase store accounts', write: 'purchase store',
    statuses: ['Available', 'Assigned', 'Under Maintenance', 'Retired'], editable: ['Available', 'Assigned', 'Under Maintenance'], list: ['name', 'category', 'project', 'custodian', 'nextServiceDue', 'insuranceUntil'], search: ['name', 'serial', 'registration', 'make'],
    fields: [
      ...sec('Equipment', [text('name', 'Name*'), master('category', 'Category*', 'equipmentCategories', { filter: true }), text('make', 'Make / model'), text('serial', 'Serial number*'), text('registration', 'Registration no.'), select('ownership', 'Ownership*', ['Owned', 'Hired'], { default: 'Owned', filter: true }), date('purchaseDate', 'Purchase date'), money('purchaseValue', 'Purchase value', { min: 0, commercial: true })]),
      ...sec('Current assignment', ro([ref('project', 'Project', 'projects', { filter: true }), ref('custodian', 'Custodian', 'employees'), num('meter', 'Meter reading')])),
      ...sec('Validity', [date('nextServiceDue', 'Next service due'), date('calibrationDue', 'Calibration due'), date('insuranceUntil', 'Insurance until'), table('certificates', 'Certificates', [text('name', 'Certificate*'), text('number', 'Number'), date('validUntil', 'Valid until*')]), files('files', 'Documents')]),
    ],
    actions: [
      act('assign', 'Assign / transfer', ['Available', 'Assigned'], 'Assigned', 'purchase store pm director', { tone: 'primary', fields: [ref('project', 'Project*', 'projects'), ref('custodian', 'Custodian', 'employees')], remarks: 'optional' }),
      act('release', 'Return to yard', ['Assigned'], 'Available', 'purchase store pm director', { remarks: 'optional' }), act('maintain', 'Send for maintenance', ['Available', 'Assigned'], 'Under Maintenance', 'purchase store pm director', { remarks: 'required' }),
      act('ready', 'Back from maintenance', ['Under Maintenance'], 'Available', 'purchase store pm director', { tone: 'primary' }), act('retire', 'Retire', ['Available', 'Under Maintenance'], 'Retired', 'director', { tone: 'danger', remarks: 'required' }),
    ],
  }),
  entity({
    key: 'equipmentLogs', label: 'Equipment log', plural: 'Maintenance, Fuel & Calibration', prefix: 'EQL', module: 'equipment', icon: 'Fuel', title: 'logType', read: 'pm site purchase store accounts', write: 'site store purchase pm', dateField: 'date',
    statuses: ['Draft', 'Posted', 'Cancelled'], editable: ['Draft'], list: ['logType', 'equipment', 'project', 'date', 'cost'], search: ['details', 'vendorName'],
    fields: [ref('equipment', 'Equipment*', 'equipment', { filter: true }), select('logType', 'Type*', ['Maintenance', 'Fuel', 'Calibration', 'Inspection', 'Insurance / Certificate'], { filter: true }), date('date', 'Date*'), ref('project', 'Charge to project', 'projects', { filter: true }), num('meter', 'Meter reading', { min: 0 }), num('fuelQty', 'Fuel (litres)', { min: 0 }), money('cost', 'Cost', { min: 0, default: 0 }), select('paidVia', 'Paid through', ['Bank', 'Cash'], { default: 'Bank' }), text('vendorName', 'Service provider'), area('details', 'Details*'), date('nextDue', 'Next due / valid until'), files('files', 'Bills & certificates')],
    actions: [act('post', 'Post', ['Draft'], 'Posted', 'store purchase pm accounts director', { tone: 'primary' }), cancel(['Draft'])],
  }),
];

const itpFlow = approval([step('Project Manager approval', 'pm')]);
const jsaFlow = approval([step('Project Manager approval', 'pm')]);
const permitFlow = approval([step('Permit authorisation', 'pm')], { approved: 'Active', approveLabel: 'Authorise permit' });
const SEV = ['Minor', 'Major', 'Critical'];
export const quality = [
  entity({
    key: 'itps', label: 'Inspection & test plan', plural: 'Inspection & Test Plans', prefix: 'ITP', module: 'quality', icon: 'FlaskConical', title: 'title', read: 'pm site estimator', write: 'pm site',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Rejected', 'Superseded', 'Cancelled'], editable: ['Draft', 'Returned'], approval: itpFlow.config, list: ['title', 'project', 'activity'], search: ['title', 'activity'],
    fields: [text('title', 'Title*'), ref('project', 'Project*', 'projects', { filter: true }), text('activity', 'Activity*'), table('lines', 'Inspections & tests', [text('check', 'Inspection / test*'), text('criteria', 'Acceptance criteria*'), text('standard', 'Standard / reference'), select('point', 'Point*', ['Hold', 'Witness', 'Review', 'Surveillance'], { default: 'Witness' }), text('frequency', 'Frequency')], { required: true, minRows: 1 }), files('files', 'Files')],
    actions: [...itpFlow.actions, revise(['Approved'], 'pm director'), cancel(['Draft', 'Returned'])],
  }),
  entity({
    key: 'inspections', label: 'Inspection', plural: 'Inspections & Checklists', prefix: 'INS', module: 'quality', icon: 'ClipboardCheck', title: 'title', read: 'pm site estimator', write: 'pm site', dateField: 'date',
    statuses: ['Scheduled', 'Passed', 'Failed', 'Cancelled'], editable: ['Scheduled'], list: ['title', 'kind', 'project', 'date', 'inspector'], search: ['title', 'location'],
    fields: [text('title', 'Title*'), select('kind', 'Kind*', ['Quality', 'Safety'], { filter: true, default: 'Quality' }), ref('project', 'Project*', 'projects', { filter: true }), ref('itp', 'ITP', 'itps', { dep: { project: 'project' }, where: { status: 'Approved' } }), ref('checklistTemplate', 'Checklist template', 'checklists', { where: { status: 'Active' } }), date('date', 'Inspection date*'), text('location', 'Location*'), user('inspector', 'Inspector*', '', { filter: true }), table('results', 'Results', [text('check', 'Check*'), text('criteria', 'Criteria'), select('result', 'Result', ['Pass', 'Fail', 'N/A']), text('remark', 'Remark')], { help: 'Filled from the ITP or checklist template when left empty.' }), files('photos', 'Photos'), ref('ncr', 'NCR raised', 'ncrs', { readOnly: true })],
    actions: [act('record', 'Record result', ['Scheduled'], undefined, 'pm site director', { tone: 'primary', fields: [table('results', 'Results', [text('check', 'Check', { readOnly: true }), text('criteria', 'Criteria', { readOnly: true }), select('result', 'Result*', ['Pass', 'Fail', 'N/A']), text('remark', 'Remark')])], remarks: 'optional', confirm: 'Any failed check raises an NCR automatically.' }), cancel(['Scheduled'])],
  }),
  entity({
    key: 'ncrs', label: 'Non-conformance', plural: 'NCR Register', prefix: 'NCR', module: 'quality', icon: 'OctagonAlert', title: 'title', read: 'pm site estimator', write: 'pm site', dateField: 'dueDate',
    statuses: ['Open', 'Rectified', 'Verified', 'Closed', 'Cancelled'], editable: ['Open'], list: ['title', 'project', 'severity', 'owner', 'dueDate'], search: ['title', 'description'],
    fields: [text('title', 'Title*'), ref('project', 'Project*', 'projects', { filter: true }), select('severity', 'Severity*', SEV, { filter: true, default: 'Major' }), area('description', 'Description*'), text('location', 'Location'), user('owner', 'Responsible*', '', { filter: true }), date('dueDate', 'Rectify by*'), ref('inspection', 'Inspection', 'inspections', { readOnly: true }), files('photos', 'Photos'), ...ro([area('rootCause', 'Root cause'), area('correction', 'Correction done'), files('rectifiedPhotos', 'Photos after correction')])],
    actions: [act('rectify', 'Record rectification', ['Open'], 'Rectified', '', { tone: 'primary', fields: [area('rootCause', 'Root cause*'), area('correction', 'Correction done*'), files('rectifiedPhotos', 'Photos after correction')] }), act('verify', 'Verify', ['Rectified'], 'Verified', 'pm director', { tone: 'primary', remarks: 'optional' }), act('reopen', 'Not acceptable', ['Rectified'], 'Open', 'pm director', { remarks: 'required' }), act('close', 'Close', ['Verified'], 'Closed', 'pm director', { tone: 'primary' }), cancel(['Open'], 'pm director')],
  }),
  entity({
    key: 'jsas', label: 'Job safety analysis', plural: 'Job Safety Analysis', prefix: 'JSA', module: 'quality', icon: 'ShieldAlert', title: 'activity', read: 'pm site', write: 'pm site',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: jsaFlow.config, list: ['activity', 'project', 'date'], search: ['activity'],
    fields: [text('activity', 'Activity*'), ref('project', 'Project*', 'projects', { filter: true }), date('date', 'Date*'), table('hazards', 'Hazards', [text('stepName', 'Job step*'), text('hazard', 'Hazard*'), select('risk', 'Risk*', ['Low', 'Medium', 'High']), text('control', 'Control measure*')], { required: true, minRows: 1 }), text('ppe', 'PPE required')],
    actions: [...jsaFlow.actions, cancel(['Draft', 'Returned'])],
  }),
  entity({
    key: 'permits', label: 'Permit to work', plural: 'Permits to Work', prefix: 'PTW', module: 'quality', icon: 'BadgeCheck', title: 'permitType', read: 'pm site', write: 'site pm', dateField: 'validTo',
    statuses: ['Draft', 'Submitted', 'Returned', 'Active', 'Closed', 'Rejected', 'Suspended', 'Cancelled'], editable: ['Draft', 'Returned'], approval: permitFlow.config, list: ['permitType', 'project', 'location', 'validFrom', 'validTo'], search: ['work', 'location'],
    fields: [select('permitType', 'Permit type*', ['Hot work', 'Work at height', 'Confined space', 'Excavation', 'Electrical isolation', 'Lifting'], { filter: true }), ref('project', 'Project*', 'projects', { filter: true }), ref('jsa', 'Approved JSA*', 'jsas', { dep: { project: 'project' }, where: { status: 'Approved' } }), area('work', 'Work description*'), text('location', 'Location*'), datetime('validFrom', 'Valid from*'), datetime('validTo', 'Valid to*'), text('holder', 'Permit holder*'), area('precautions', 'Precautions*')],
    actions: [...permitFlow.actions, act('suspend', 'Suspend', ['Active'], 'Suspended', 'pm site director', { tone: 'danger', remarks: 'required' }), act('close', 'Close permit', ['Active', 'Suspended'], 'Closed', 'pm site director', { tone: 'primary', remarks: 'required' }), cancel(['Draft', 'Returned'])],
  }),
  entity({
    key: 'incidents', label: 'Incident', plural: 'Incidents', prefix: 'INC', module: 'quality', icon: 'Siren', title: 'title', read: 'pm site hr', write: 'pm site hr', dateField: 'occurredAt',
    statuses: ['Reported', 'Investigating', 'Closed'], editable: ['Reported', 'Investigating'], list: ['title', 'project', 'kind', 'severity', 'occurredAt'], search: ['title', 'description'],
    fields: [text('title', 'Title*'), ref('project', 'Project*', 'projects', { filter: true }), select('kind', 'Type*', ['Near miss', 'First aid', 'Medical treatment', 'Lost time injury', 'Property damage', 'Environmental'], { filter: true }), select('severity', 'Severity*', SEV, { filter: true }), datetime('occurredAt', 'Occurred at*'), text('location', 'Location*'), area('description', 'What happened*'), text('people', 'People involved'), area('immediateAction', 'Immediate action*'), area('rootCause', 'Root cause'), files('photos', 'Photos')],
    actions: [act('investigate', 'Start investigation', ['Reported'], 'Investigating', '', { tone: 'primary' }), act('close', 'Close', ['Investigating'], 'Closed', 'pm director', { tone: 'primary', remarks: 'required' })],
  }),
  entity({
    key: 'correctiveActions', label: 'Corrective action', plural: 'Corrective Actions', prefix: 'CAPA', module: 'quality', icon: 'ListRestart', title: 'action', read: 'pm site', write: 'pm site', dateField: 'dueDate',
    statuses: ['Open', 'Done', 'Verified', 'Cancelled'], editable: ['Open'], list: ['action', 'project', 'owner', 'dueDate'], search: ['action'],
    fields: [area('action', 'Action*'), ref('project', 'Project*', 'projects', { filter: true }), ref('incident', 'Incident', 'incidents', { dep: { project: 'project' } }), ref('ncr', 'NCR', 'ncrs', { dep: { project: 'project' } }), user('owner', 'Owner*', '', { filter: true }), date('dueDate', 'Due date*'), files('files', 'Evidence')],
    actions: [act('done', 'Mark done', ['Open'], 'Done', '', { tone: 'primary', remarks: 'required' }), act('verify', 'Verify effectiveness', ['Done'], 'Verified', 'pm director', { tone: 'primary', remarks: 'optional' }), act('reopen', 'Reopen', ['Done'], 'Open', 'pm director', { remarks: 'required' }), cancel(['Open'], 'pm director')],
  }),
];
void pct; void commercial; void month;
