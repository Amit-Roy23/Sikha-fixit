import { act, approval, area, bool, cancel, commercial, date, entity, files, line, money, num, pct, ref, refs, revise, ro, sec, select, step, table, text, user, master, datetime } from '../helpers';

const dprFlow = approval([step('Project Manager review', 'pm')]);
const mbFlow = approval([step('QS / commercial verification', 'estimator')], { approved: 'Verified', approveLabel: 'Verify' });
const varFlow = approval([step('Project Manager review', 'pm'), step('Director approval', 'director')], { amount: 'amount' });
const revFlow = approval([step('Director approval', 'director')]);
const hoFlow = approval([step('Project Manager certification', 'pm'), step('Director approval', 'director')]);
const docFlow = approval([step('Reviewer', 'pm accounts amc hr')]);

export const projects = [
  entity({
    key: 'projects', label: 'Project', plural: 'Projects', prefix: 'PRJ', module: 'projects', icon: 'HardHat', title: 'name', lookup: 'staff', read: 'bd estimator pm site purchase store accounts', write: 'pm', comms: true, noCreate: true, dateField: 'startDate',
    help: 'Projects are created from an awarded contract, quotation or tender so the BOQ baseline is always traceable.',
    statuses: ['Draft', 'Mobilisation', 'Active', 'On Hold', 'Practical Completion', 'Defect Liability', 'Closed'], editable: ['Draft', 'Mobilisation', 'Active', 'On Hold'],
    list: ['name', 'client', 'projectType', 'manager', 'progress', 'endDate'], search: ['name'],
    fields: [
      ...sec('Project', [text('name', 'Project name*'), master('projectType', 'Project type*', 'projectTypes', { filter: true }), ref('client', 'Client', 'clients', { readOnly: true, filter: true }), ref('property', 'Site / property', 'properties', { dep: { client: 'client' } }), ref('contract', 'Contract', 'contracts', { readOnly: true }), num('progress', 'Progress %', { readOnly: true })]),
      ...sec('Team & dates', [user('manager', 'Project manager*', 'pm', { filter: true }), refs('team', 'Site team', 'users', { where: { status: 'Active', role: ['site', 'pm', 'store', 'estimator'] } }), date('startDate', 'Start date*'), date('endDate', 'Planned completion*'), date('actualEnd', 'Actual completion', { readOnly: true }), date('dlpEnd', 'Defect liability ends', { readOnly: true })]),
      ...sec('Budget', commercial([money('contractValue', 'Contract value', { readOnly: true }), money('budget', 'Total budget', { readOnly: true }), table('costCodes', 'Cost codes', [text('code', 'Code*'), text('name', 'Name*'), select('head', 'Cost head*', ['Material', 'Labour', 'Subcontract', 'Equipment', 'Other']), money('budget', 'Budget*', { min: 0 })])])),
      ...sec('BOQ baseline (frozen)', [table('boq', 'Awarded BOQ', [text('itemNo', 'Item'), text('description', 'Description'), text('unit', 'Unit'), num('qty', 'Contract qty'), money('rate', 'Rate', { commercial: true }), money('amount', 'Amount', { commercial: true }), num('earnedQty', 'Progress qty'), num('certifiedQty', 'Verified qty'), num('billedQty', 'Billed qty')], { readOnly: true })]),
    ],
    actions: [
      act('mobilise', 'Start mobilisation', ['Draft'], 'Mobilisation', 'pm director', { tone: 'primary' }),
      act('activate', 'Activate project', ['Mobilisation', 'On Hold'], 'Active', 'pm director', { tone: 'primary' }),
      act('baseline', 'Set baseline schedule', ['Draft', 'Mobilisation', 'Active'], undefined, 'pm director', { unless: 'baselineAt', confirm: 'Freeze current planned dates as the baseline? Later changes need an approved schedule revision.' }),
      act('hold', 'Put on hold', ['Mobilisation', 'Active'], 'On Hold', 'pm director', { remarks: 'required' }),
      act('practicalCompletion', 'Practical completion', ['Active'], 'Practical Completion', 'pm director', { tone: 'primary', fields: [date('actualEnd', 'Completion date*')] }),
      act('defectLiability', 'Start defect liability', ['Practical Completion'], 'Defect Liability', 'pm director', { tone: 'primary', fields: [date('dlpEnd', 'Defect liability ends*')] }),
      act('close', 'Close project', ['Practical Completion', 'Defect Liability'], 'Closed', 'pm director', { tone: 'primary', remarks: 'required', confirm: 'Closure needs an approved handover, no open issues or NCRs, and no unbilled verified measurement.' }),
    ],
  }),
  entity({
    key: 'tasks', label: 'WBS activity', plural: 'WBS Activities', prefix: 'WBS', module: 'projects', icon: 'ListTree', title: 'title', read: 'estimator pm site', write: 'pm site', dateField: 'plannedFinish',
    statuses: ['Not Started', 'In Progress', 'On Hold', 'Completed', 'Cancelled'], editable: ['Not Started', 'In Progress', 'On Hold'], list: ['code', 'title', 'project', 'kind', 'owner', 'plannedStart', 'plannedFinish', 'progress'], search: ['title', 'code', 'deliverable'],
    fields: [
      ...sec('Activity', [ref('project', 'Project*', 'projects', { filter: true }), text('code', 'WBS code*', { help: 'e.g. 1, 1.1, 1.1.2' }), text('title', 'Title*'), select('kind', 'Type*', ['Work Package', 'Activity', 'Milestone'], { filter: true, default: 'Activity' }), ref('parent', 'Work package', 'tasks', { dep: { project: 'project' }, where: { kind: 'Work Package' } }), text('deliverable', 'Measurable deliverable'), user('owner', 'Owner*', '', { filter: true })]),
      ...sec('Schedule', [date('plannedStart', 'Planned start*'), date('plannedFinish', 'Planned finish*'), num('duration', 'Duration (days)', { readOnly: true }), refs('predecessors', 'Predecessors', 'tasks', { dep: { project: 'project' } }), date('baselineStart', 'Baseline start', { readOnly: true }), date('baselineFinish', 'Baseline finish', { readOnly: true }), area('resources', 'Resource plan')]),
      ...sec('BOQ & budget mapping', [line('boqLine', 'BOQ item', 'project', 'boq'), num('qty', 'Planned qty', { min: 0 }), num('doneQty', 'Completed qty', { readOnly: true }), line('costCode', 'Cost code', 'project', 'costCodes')]),
      ...sec('Progress', [num('progress', 'Progress %', { min: 0, max: 100, default: 0 }), date('actualStart', 'Actual start', { readOnly: true }), date('actualFinish', 'Actual finish', { readOnly: true }), date('forecastFinish', 'Forecast completion'), area('delayReason', 'Delay reason'), area('recovery', 'Recovery action')]),
    ],
    actions: [
      act('start', 'Start', ['Not Started', 'On Hold'], 'In Progress', '', { tone: 'primary' }),
      act('update', 'Update progress', ['Not Started', 'In Progress', 'On Hold'], undefined, '', { tone: 'primary', fields: [num('progress', 'Progress %*', { min: 0, max: 100 }), date('forecastFinish', 'Forecast completion'), area('delayReason', 'Delay reason'), area('recovery', 'Recovery action')] }),
      act('hold', 'Hold', ['Not Started', 'In Progress'], 'On Hold', '', { remarks: 'required' }), act('complete', 'Complete', ['In Progress'], 'Completed', '', { tone: 'primary' }),
      act('reopen', 'Reopen', ['Completed'], 'In Progress', 'pm director', { remarks: 'required' }), cancel(['Not Started'], 'pm director'),
    ],
  }),
  entity({
    key: 'scheduleRevisions', label: 'Schedule revision', plural: 'Schedule Revisions', prefix: 'SREV', module: 'projects', icon: 'History', title: 'reason', read: 'estimator pm site', write: 'pm',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: revFlow.config, list: ['project', 'reason', 'newEnd'], search: ['reason'],
    help: 'On approval the current planned dates become the new baseline and the project end date is updated. The previous baseline is kept here.',
    fields: [ref('project', 'Project*', 'projects', { filter: true }), area('reason', 'Reason for revision*'), date('newEnd', 'Revised completion date*'), date('previousEnd', 'Previous completion date', { readOnly: true }), table('changes', 'Baseline changes', [text('code', 'WBS'), text('title', 'Activity'), date('oldStart', 'Old start'), date('oldFinish', 'Old finish'), date('newStart', 'New start'), date('newFinish', 'New finish')], { readOnly: true }), files('files', 'Supporting documents')],
    actions: [...revFlow.actions, cancel(['Draft', 'Returned'])],
  }),
  entity({
    key: 'dprs', label: 'Daily progress report', plural: 'Daily Progress Reports', prefix: 'DPR', module: 'projects', icon: 'NotebookPen', title: 'date', read: 'estimator pm site', write: 'site pm', offline: true, dateField: 'date',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: dprFlow.config, list: ['project', 'date', 'weather', 'manpowerTotal'], search: ['constraints', 'instructions', 'issues'],
    fields: [
      ...sec('Site diary', [ref('project', 'Project*', 'projects', { filter: true }), date('date', 'Date*'), select('weather', 'Weather*', ['Clear', 'Cloudy', 'Light rain', 'Heavy rain', 'Extreme heat', 'Storm'], { default: 'Clear' })]),
      ...sec('Manpower present', [table('manpower', 'Manpower', [master('trade', 'Trade*', 'trades'), num('count', 'Count*', { min: 0 }), text('agency', 'Agency')]), num('manpowerTotal', 'Total manpower', { readOnly: true })]),
      ...sec('Work completed', [table('work', 'Work done', [ref('task', 'WBS activity', 'tasks', { dep: { project: 'project' } }), line('boqLine', 'BOQ item', 'project', 'boq'), text('description', 'Work done*'), text('location', 'Location / area*'), num('qty', 'Quantity*', { min: 0 }), text('unit', 'Unit')])]),
      ...sec('Site photos', [files('photos', 'Photos (geo & time stamped)')]),
      ...sec('Observations', [area('constraints', 'Weather / site constraints'), area('instructions', 'Instructions received'), area('hindrances', 'Hindrances'), area('safety', 'Safety observations'), area('issues', 'Issues')]),
    ],
    actions: [...dprFlow.actions, cancel(['Draft', 'Returned'])],
  }),
  entity({
    key: 'measurements', label: 'Measurement', plural: 'Measurement Book', prefix: 'MB', module: 'projects', icon: 'Ruler', title: 'reference', read: 'estimator pm site accounts', write: 'site pm estimator', offline: true, dateField: 'date',
    statuses: ['Draft', 'Submitted', 'Returned', 'Verified', 'Billed', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: mbFlow.config, list: ['reference', 'project', 'boqLine', 'date', 'qty', 'billable'], search: ['reference', 'location'],
    help: 'Only commercially verified, billable measurements feed the client RA bill.',
    fields: [
      ...sec('Measurement', [ref('project', 'Project*', 'projects', { filter: true }), line('boqLine', 'BOQ item*', 'project', 'boq'), date('date', 'Date*'), text('reference', 'MB reference / drawing*'), text('location', 'Location / area*'), bool('billable', 'Billable to client', { default: true })]),
      ...sec('Dimensions', [table('dims', 'Calculation', [text('description', 'Description*'), num('nos', 'Nos*', { default: 1 }), num('length', 'Length', { min: 0 }), num('breadth', 'Breadth', { min: 0 }), num('height', 'Height / depth', { min: 0 }), bool('deduct', 'Deduct'), num('qty', 'Qty', { readOnly: true })], { required: true, minRows: 1 }), num('qty', 'Total quantity', { readOnly: true })]),
      files('photos', 'Supporting photo / sketch', { section: 'Dimensions' }), ref('raBill', 'RA bill', 'raBills', { readOnly: true, commercial: true, section: 'Measurement' }),
    ],
    actions: [...mbFlow.actions, act('unverify', 'Withdraw verification', ['Verified'], 'Returned', 'estimator director', { remarks: 'required', unless: 'raBill' }), cancel(['Draft', 'Returned'])],
  }),
  entity({
    key: 'variations', label: 'Variation', plural: 'Variations', prefix: 'VAR', module: 'projects', icon: 'GitBranch', title: 'title', read: 'bd estimator pm accounts', write: 'estimator pm',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: varFlow.config, list: ['title', 'project', 'amount', 'clientRef'], search: ['title', 'clientRef'],
    help: 'The awarded baseline stays frozen. An approved variation adds its lines and value to the project BOQ with full history.',
    fields: [ref('project', 'Project*', 'projects', { filter: true }), text('title', 'Title*'), area('reason', 'Reason*'), text('clientRef', 'Client instruction / approval ref.*'), table('lines', 'Variation lines', [line('boqLine', 'Changes BOQ item', 'project', 'boq', { help: 'Leave empty for a new item' }), text('description', 'Description*'), text('unit', 'Unit*'), num('qty', 'Qty (+/-)*'), money('rate', 'Rate*', { min: 0 }), money('amount', 'Amount', { readOnly: true })], { required: true, minRows: 1 }), money('amount', 'Variation value', { readOnly: true }), files('files', 'Client approval')],
    actions: [...varFlow.actions, cancel(['Draft', 'Returned'])],
  }),
  entity({
    key: 'issues', label: 'Issue', plural: 'Issues', prefix: 'ISS', module: 'projects', icon: 'CircleAlert', title: 'title', read: 'estimator pm site', write: 'pm site', dateField: 'dueDate',
    statuses: ['Open', 'In Progress', 'Resolved', 'Closed'], editable: ['Open', 'In Progress'], list: ['title', 'project', 'priority', 'owner', 'dueDate'], search: ['title', 'description'],
    fields: [ref('project', 'Project*', 'projects', { filter: true }), text('title', 'Title*'), area('description', 'Description*'), select('priority', 'Priority*', ['Low', 'Medium', 'High', 'Critical'], { filter: true, default: 'Medium' }), select('kind', 'Type', ['Design', 'Material', 'Labour', 'Client', 'Site access', 'Quality', 'Safety', 'Other']), user('owner', 'Owner*', '', { filter: true }), date('dueDate', 'Due date*'), ref('task', 'WBS activity', 'tasks', { dep: { project: 'project' } }), files('photos', 'Photos')],
    actions: [act('start', 'Start work', ['Open'], 'In Progress', '', { tone: 'primary' }), act('resolve', 'Resolve', ['Open', 'In Progress'], 'Resolved', '', { tone: 'primary', remarks: 'required' }), act('close', 'Close', ['Resolved'], 'Closed', 'pm director', { tone: 'primary', remarks: 'optional' }), act('reopen', 'Reopen', ['Resolved', 'Closed'], 'Open', '', { remarks: 'required' })],
  }),
  entity({
    key: 'handovers', label: 'Handover', plural: 'Handovers', prefix: 'HO', module: 'projects', icon: 'KeyRound', title: 'title', read: 'bd estimator pm site accounts', write: 'pm site',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: hoFlow.config, list: ['title', 'project', 'date', 'receivedBy'], search: ['title', 'receivedBy'], print: { title: 'Handover Certificate', party: 'client' },
    fields: [ref('project', 'Project*', 'projects', { filter: true }), text('title', 'Title*'), date('date', 'Handover date*'), text('receivedBy', 'Received by (client representative)*'), table('checklist', 'Handover checklist', [text('item', 'Item*'), bool('done', 'Done'), text('remark', 'Remark')], { required: true, minRows: 1 }), table('snags', 'Snag list', [text('description', 'Snag*'), text('location', 'Location'), date('due', 'Due'), bool('rectified', 'Rectified')]), files('files', 'As-built drawings, manuals, signed certificate')],
    actions: [...hoFlow.actions, cancel(['Draft', 'Returned'])],
  }),
  entity({
    key: 'documents', label: 'Document', plural: 'Documents', prefix: 'DOC', module: 'documents', icon: 'FolderOpen', title: 'title', read: 'bd estimator pm site purchase accounts amc hr', write: 'bd estimator pm site purchase accounts amc hr', dateField: 'validUntil',
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Rejected', 'Superseded', 'Cancelled'], editable: ['Draft', 'Returned'], approval: docFlow.config, list: ['title', 'category', 'project', 'client', 'validUntil'], search: ['title', 'category', 'folder'],
    portal: { client: 'client', property: 'property', fields: ['title', 'category', 'property', 'validUntil', 'files'], where: { clientVisible: true, status: 'Approved' } },
    fields: [
      ...sec('Document', [text('title', 'Title*'), master('category', 'Category*', 'documentCategories', { filter: true }), text('folder', 'Folder'), date('validUntil', 'Valid until'), files('files', 'Files*'), bool('clientVisible', 'Visible in client portal')]),
      ...sec('Linked to', [ref('client', 'Client', 'clients', { filter: true }), ref('property', 'Property', 'properties', { dep: { client: 'client' } }), ref('project', 'Project', 'projects', { filter: true }), ref('tender', 'Tender', 'tenders'), ref('contract', 'Contract', 'contracts'), ref('amc', 'AMC', 'amcs'), ref('vendor', 'Vendor', 'vendors')]),
      area('notes', 'Notes', { section: 'Document' }),
    ],
    actions: [...docFlow.actions, revise(['Approved']), cancel(['Draft', 'Returned'])],
  }),
];
void pct; void datetime;
