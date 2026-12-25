import { act, approval, area, bool, cancel, commercial, date, datetime, email, entity, files, masterActions, money, num, pct, phone, ref, refs, ro, sec, select, step, table, text, user, master } from '../helpers';

export const PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];
export const FREQ = ['Monthly', 'Bi-monthly', 'Quarterly', 'Half-yearly', 'Yearly'];
const amcFlow = approval([step('Service review', 'amc accounts'), step('Director approval', 'director')], { amount: 'price' });
const agrFlow = approval([step('Director approval', 'director')], { approved: 'Active' });
const schedule = table('billing', 'Billing schedule', [text('period', 'Period'), date('dueDate', 'Due date'), money('amount', 'Amount (excl. tax)'), ref('invoice', 'Invoice', 'invoices')], { readOnly: true, commercial: true });

export const maintenance = [
  entity({
    key: 'properties', label: 'Property', plural: 'Properties', prefix: 'PROP', module: 'maintenance', icon: 'MapPin', title: 'name', lookup: 'staff', read: 'bd estimator pm site amc accounts tech', write: 'bd amc pm',
    portal: { client: 'client', property: '_id', fields: ['name', 'address', 'propertyType'] },
    statuses: ['Active', 'Inactive'], editable: ['Active'], list: ['name', 'client', 'propertyType', 'address'], search: ['name', 'address'],
    fields: [
      ...sec('Property / site', [text('name', 'Name*'), ref('client', 'Client*', 'clients', { filter: true }), select('propertyType', 'Type', ['Office', 'Factory', 'Residential', 'Hospital', 'School', 'Retail', 'Construction Site', 'Other'], { filter: true }), area('address', 'Address*'), master('state', 'State', 'states', { default: 'West Bengal' }), text('mapUrl', 'Map link / coordinates')]),
      ...sec('Contacts & access', [table('contacts', 'Site contacts', [text('name', 'Name*'), text('role', 'Role'), phone('phone', 'Phone*'), email('email', 'Email')]), area('accessRules', 'Access rules'), table('emergency', 'Emergency contacts', [text('name', 'Name*'), text('role', 'Role'), phone('phone', 'Phone*')])]),
    ],
    actions: masterActions(),
  }),
  entity({
    key: 'assets', label: 'Client asset', plural: 'Client Assets', prefix: 'AST', module: 'maintenance', icon: 'AirVent', title: 'name', read: 'bd amc tech accounts', write: 'amc',
    portal: { client: 'client', property: 'property', fields: ['name', 'category', 'make', 'model', 'serial', 'location', 'property', 'warrantyUntil', 'condition'] },
    statuses: ['Active', 'Down', 'Retired'], editable: ['Active', 'Down'], list: ['name', 'tag', 'category', 'client', 'property', 'condition'], search: ['name', 'tag', 'serial', 'make', 'model'],
    fields: [
      ...sec('Asset', [text('name', 'Asset name*'), text('tag', 'Asset tag*'), master('category', 'Category*', 'assetCategories', { filter: true }), text('make', 'Make'), text('model', 'Model'), text('serial', 'Serial number')]),
      ...sec('Location & cover', [ref('client', 'Client*', 'clients', { filter: true }), ref('property', 'Property*', 'properties', { dep: { client: 'client' } }), text('location', 'Location in property*'), date('installedOn', 'Installed on'), date('warrantyUntil', 'Warranty until'), ref('amc', 'AMC contract', 'amcs', { readOnly: true }), select('condition', 'Condition', ['Good', 'Fair', 'Poor', 'Critical'], { default: 'Good', filter: true })]),
      ...ro(sec('Location & cover', [datetime('downSince', 'Down since'), num('downtimeHours', 'Total downtime (hours)')])),
    ],
    actions: [act('down', 'Mark down', ['Active'], 'Down', 'amc director', { tone: 'danger', remarks: 'required' }), act('up', 'Back in service', ['Down'], 'Active', 'amc director', { tone: 'primary' }), act('retire', 'Retire', ['Active', 'Down'], 'Retired', 'amc director', { tone: 'danger', remarks: 'required' })],
  }),
  entity({
    key: 'agreements', label: 'Service agreement', plural: 'Service Agreements', prefix: 'AGR', module: 'maintenance', icon: 'Handshake', title: 'title', read: 'bd amc accounts', write: 'bd amc', dateField: 'endDate',
    statuses: ['Draft', 'Submitted', 'Returned', 'Active', 'Expired', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: agrFlow.config, list: ['title', 'client', 'property', 'billingMode', 'endDate'], search: ['title', 'scope'],
    help: 'Regular maintenance: rate card, visit frequency and SLA for jobs outside an AMC.',
    fields: [
      ...sec('Agreement', [text('title', 'Title*'), ref('client', 'Client*', 'clients', { filter: true }), ref('property', 'Property*', 'properties', { dep: { client: 'client' } }), area('scope', 'Service scope*'), date('startDate', 'Start date*'), date('endDate', 'End date*'), select('visitFrequency', 'Planned visits', ['On call', ...FREQ], { default: 'On call' }), text('serviceContact', 'Service contact*'), phone('servicePhone', 'Contact phone')]),
      ...sec('Rate card', [table('rateCard', 'Rate card', [text('service', 'Service*'), text('unit', 'Unit*', { default: 'Visit' }), money('rate', 'Rate*', { min: 0 }), pct('gst', 'GST %', { default: 18 })], { required: true, minRows: 1 })]),
      ...sec('Billing & SLA', [select('billingMode', 'Billing*', ['Per job', ...FREQ], { default: 'Per job', filter: true }), money('periodicAmount', 'Periodic amount (excl. tax)', { min: 0, help: 'Required for periodic billing.' }), pct('gst', 'GST %', { default: 18 }), num('responseHours', 'Response SLA (hours)*', { default: 8, min: 0 }), num('resolutionHours', 'Resolution SLA (hours)*', { default: 48, min: 0 }), schedule]),
    ],
    actions: [...agrFlow.actions, act('bill', 'Generate next periodic invoice', ['Active'], undefined, 'amc accounts director'), act('expire', 'Mark expired', ['Active'], 'Expired', 'amc director', { remarks: 'optional' }), cancel(['Draft', 'Returned', 'Active'], 'amc director')],
  }),
  entity({
    key: 'amcs', label: 'AMC contract', plural: 'AMC Register', prefix: 'AMC', module: 'maintenance', icon: 'ShieldCheck', title: 'title', read: 'bd amc accounts', write: 'bd amc', comms: true, dateField: 'endDate',
    portal: { client: 'client', property: 'property', fields: ['title', 'property', 'assets', 'inclusions', 'exclusions', 'startDate', 'endDate', 'visitFrequency', 'responseHours', 'resolutionHours'], where: { status: { $in: ['Active', 'Expired', 'Renewed'] } } },
    statuses: ['Draft', 'Submitted', 'Returned', 'Approved', 'Active', 'Expired', 'Renewed', 'Rejected', 'Cancelled'], editable: ['Draft', 'Returned'], approval: amcFlow.config, list: ['title', 'client', 'property', 'price', 'startDate', 'endDate'], search: ['title', 'inclusions'], print: { title: 'AMC Proposal', party: 'client' },
    fields: [
      ...sec('Proposal', [text('title', 'Title*'), ref('client', 'Client*', 'clients', { filter: true }), ref('property', 'Property*', 'properties', { dep: { client: 'client' } }), refs('assets', 'Covered assets', 'assets', { dep: { property: 'property' }, required: true }), area('inclusions', 'Inclusions*'), area('exclusions', 'Exclusions*')]),
      ...sec('Service & SLA', [select('visitFrequency', 'PM visit frequency*', FREQ, { default: 'Quarterly' }), num('responseHours', 'Response SLA (hours)*', { default: 4, min: 0 }), num('resolutionHours', 'Resolution SLA (hours)*', { default: 24, min: 0 }), user('coordinator', 'Service responsibility*', 'amc'), user('technician', 'Default technician', 'tech')]),
      ...sec('Price & term', [date('startDate', 'Start date*'), date('endDate', 'End date*'), money('price', 'Contract price (excl. tax)*', { min: 0, commercial: true }), pct('gst', 'GST %', { default: 18 }), select('billingFrequency', 'Billing frequency*', FREQ, { default: 'Quarterly' }), schedule]),
      ...ro(sec('Renewal', [ref('previous', 'Renewal of', 'amcs'), ref('renewedBy', 'Renewed by', 'amcs'), date('renewalDate', 'Renewal date'), ref('opportunity', 'Opportunity', 'opportunities')])),
    ],
    actions: [
      ...amcFlow.actions,
      act('activate', 'Activate contract', ['Approved'], 'Active', 'amc director', { tone: 'primary', confirm: 'Creates the billing schedule and the preventive maintenance calendar for every covered asset.' }),
      act('bill', 'Generate next periodic invoice', ['Active', 'Expired'], undefined, 'amc accounts director'),
      act('renew', 'Create renewal proposal', ['Active', 'Expired'], undefined, 'bd amc director', { tone: 'primary', unless: 'renewedBy', transient: true, fields: [money('price', 'New price (excl. tax)*', { min: 0 }), date('startDate', 'New start date*'), date('endDate', 'New end date*')] }),
      cancel(['Draft', 'Returned', 'Approved', 'Active'], 'amc director'),
    ],
  }),
  entity({
    key: 'checklists', label: 'Checklist template', plural: 'Checklist Templates', prefix: 'CHK', module: 'maintenance', icon: 'ClipboardCheck', title: 'name', lookup: 'staff', read: 'amc pm site tech estimator', write: 'amc pm',
    statuses: ['Active', 'Inactive'], editable: ['Active'], list: ['name', 'use', 'assetCategory'], search: ['name'],
    fields: [text('name', 'Name*'), select('use', 'Used for*', ['Preventive maintenance', 'Service', 'Quality', 'Safety'], { filter: true }), master('assetCategory', 'Asset category', 'assetCategories', { help: 'Used automatically for preventive work orders of this category.' }), table('items', 'Checklist items', [text('item', 'Check*'), text('criteria', 'Acceptance criteria'), bool('reading', 'Needs reading')], { required: true, minRows: 1 })],
    actions: masterActions(),
  }),
  entity({
    key: 'pmSchedules', label: 'PM visit', plural: 'PM Schedule', prefix: 'PMS', module: 'maintenance', icon: 'CalendarCheck', title: 'title', read: 'amc accounts', write: 'amc', noCreate: true, dateField: 'dueDate',
    statuses: ['Planned', 'Work Order Created', 'Completed', 'Missed', 'Cancelled'], editable: ['Planned'], list: ['title', 'client', 'asset', 'dueDate', 'workOrder'], search: ['title'],
    fields: [text('title', 'Title', { readOnly: true }), ref('client', 'Client', 'clients', { readOnly: true, filter: true }), ref('property', 'Property', 'properties', { readOnly: true }), ref('asset', 'Asset', 'assets', { readOnly: true }), ref('amc', 'AMC', 'amcs', { readOnly: true, filter: true }), ref('agreement', 'Service agreement', 'agreements', { readOnly: true }), date('dueDate', 'Due date*'), user('technician', 'Technician', 'tech'), ref('workOrder', 'Work order', 'workOrders', { readOnly: true }), date('completedOn', 'Completed on', { readOnly: true })],
    actions: [act('createWo', 'Create work order', ['Planned', 'Missed'], undefined, 'amc director', { tone: 'primary' }), cancel(['Planned', 'Missed'], 'amc director')],
  }),
  entity({
    key: 'workOrders', label: 'Work order', plural: 'Work Orders', prefix: 'WO', module: 'maintenance', icon: 'Wrench', title: 'title', read: 'amc tech accounts store', write: 'amc', tech: 'technician', comms: true, dateField: 'scheduledDate', offline: true,
    portal: { client: 'client', property: 'property', fields: ['title', 'woType', 'property', 'asset', 'priority', 'scheduledDate', 'diagnosis', 'workDone', 'recommendations', 'beforePhotos', 'afterPhotos', 'scopeDescription', 'scopeAmount', 'scopeStatus', 'ticket'] },
    statuses: ['Open', 'Assigned', 'In Progress', 'Awaiting Approval', 'Completed', 'Rework', 'Closed', 'Cancelled'], editable: ['Open', 'Assigned'], list: ['title', 'woType', 'client', 'property', 'priority', 'technician', 'scheduledDate', 'slaDue'], search: ['title', 'description', 'location'], print: { title: 'Service Report', party: 'client' },
    fields: [
      ...sec('Work order', [text('title', 'Title*'), select('woType', 'Type*', ['Service', 'Planned', 'Preventive', 'Corrective'], { filter: true, default: 'Service' }), master('category', 'Category*', 'serviceCategories', { filter: true }), select('priority', 'Priority*', PRIORITIES, { filter: true, default: 'Medium' }), area('description', 'Description')]),
      ...sec('Where', [ref('client', 'Client*', 'clients', { filter: true }), ref('property', 'Property*', 'properties', { dep: { client: 'client' } }), ref('asset', 'Asset', 'assets', { dep: { property: 'property' } }), text('location', 'Location'), ref('amc', 'AMC', 'amcs', { dep: { client: 'client' } }), ref('agreement', 'Service agreement', 'agreements', { dep: { client: 'client' } }), ref('ticket', 'Complaint ticket', 'tickets', { readOnly: true }), ref('pmSchedule', 'PM visit', 'pmSchedules', { readOnly: true })]),
      ...sec('Dispatch', [user('technician', 'Technician', 'tech', { filter: true }), date('scheduledDate', 'Scheduled date*'), datetime('slaDue', 'SLA due', { readOnly: true }), ref('checklistTemplate', 'Checklist', 'checklists', { where: { status: 'Active' } })]),
      ...ro(sec('Visit report', [datetime('checkIn', 'Checked in'), text('checkInGeo', 'Check-in location'), datetime('checkOut', 'Checked out'), area('diagnosis', 'Diagnosis'), table('checklist', 'Checklist', [text('item', 'Check', { readOnly: true }), text('criteria', 'Criteria', { readOnly: true }), select('result', 'Result', ['OK', 'Defect', 'N/A']), text('reading', 'Reading'), text('remark', 'Remark')]), area('workDone', 'Work done'), select('condition', 'Asset condition', ['Good', 'Fair', 'Poor', 'Critical']), area('defects', 'Defects found'), area('recommendations', 'Recommendations'), datetime('expectedCompletion', 'Expected completion'), table('parts', 'Parts used', [ref('item', 'Item*', 'items'), ref('store', 'From store*', 'stores'), num('qty', 'Qty*', { min: 0.001 }), bool('chargeable', 'Chargeable'), money('rate', 'Charge rate', { commercial: true })]), files('beforePhotos', 'Before photos'), files('afterPhotos', 'After photos')])),
      ...ro(sec('Additional scope', [area('scopeDescription', 'Additional work'), money('scopeAmount', 'Estimated charge'), select('scopeStatus', 'Approval', ['Pending', 'Approved', 'Declined']), text('scopeDecision', 'Decision by')])),
      ...ro(sec('Closure & billing', [text('confirmedBy', 'Confirmed by'), datetime('confirmedAt', 'Confirmed at'), num('rating', 'Client rating'), ref('invoice', 'Invoice', 'invoices'), num('reworkCount', 'Rework count')])),
    ],
    actions: [
      act('assign', 'Assign technician', ['Open', 'Assigned', 'Rework'], 'Assigned', 'amc director', { tone: 'primary', fields: [user('technician', 'Technician*', 'tech'), date('scheduledDate', 'Scheduled date*')] }),
      act('checkIn', 'Check in at site', ['Assigned', 'Rework'], 'In Progress', 'tech amc', { tone: 'primary', offline: true, fields: [text('checkInGeo', 'Location', { hidden: true })] }),
      act('report', 'Save visit report', ['In Progress'], undefined, 'tech amc', {
        tone: 'primary', offline: true,
        fields: [area('diagnosis', 'Diagnosis*'), table('checklist', 'Checklist', [text('item', 'Check', { readOnly: true }), text('criteria', 'Criteria', { readOnly: true }), select('result', 'Result', ['OK', 'Defect', 'N/A']), text('reading', 'Reading'), text('remark', 'Remark')]), area('workDone', 'Work done'), select('condition', 'Asset condition', ['Good', 'Fair', 'Poor', 'Critical']), area('defects', 'Defects found'), area('recommendations', 'Recommendations'), datetime('expectedCompletion', 'Expected completion'), table('parts', 'Parts used', [ref('item', 'Item*', 'items', { where: { status: 'Active' } }), ref('store', 'From store*', 'stores', { where: { status: 'Active' } }), num('qty', 'Qty*', { min: 0.001 }), bool('chargeable', 'Chargeable')]), files('beforePhotos', 'Before photos'), files('afterPhotos', 'After photos')],
      }),
      act('requestScope', 'Request additional work approval', ['In Progress'], 'Awaiting Approval', 'tech amc', { fields: [area('scopeDescription', 'Additional work needed*'), money('scopeAmount', 'Estimated charge (excl. tax)*', { min: 0 })] }),
      act('approveScope', 'Approve additional work', ['Awaiting Approval'], 'In Progress', 'amc director client', { tone: 'primary', portal: true, remarks: 'optional' }),
      act('declineScope', 'Decline additional work', ['Awaiting Approval'], 'In Progress', 'amc director client', { portal: true, remarks: 'required' }),
      act('complete', 'Complete work & check out', ['In Progress'], 'Completed', 'tech amc', { tone: 'primary', offline: true, confirm: 'Needs diagnosis, work done and a result for every checklist item. Parts used are issued from stock.' }),
      act('confirm', 'Confirm completion', ['Completed'], 'Closed', 'amc director client', { tone: 'primary', portal: true, unless: 'ticket', fields: [text('confirmedBy', 'Client / site representative*'), num('rating', 'Rating (1–5)', { min: 1, max: 5 })], remarks: 'optional' }),
      act('rework', 'Not resolved → rework', ['Completed'], 'Rework', 'amc director client', { portal: true, tone: 'danger', unless: 'ticket', remarks: 'required' }),
      act('corrective', 'Create corrective ticket', ['In Progress', 'Completed', 'Closed'], undefined, 'amc director tech', { when: 'defects', unless: 'correctiveTicket', transient: true, fields: [select('priority', 'Priority*', PRIORITIES, { default: 'High' })] }),
      act('invoice', 'Create invoice', ['Closed'], undefined, 'amc accounts director', { tone: 'primary', unless: 'invoice', fields: [table('charges', 'Service charges', [text('description', 'Description*'), num('qty', 'Qty*', { default: 1, min: 0 }), money('rate', 'Rate*', { min: 0 }), pct('gst', 'GST %', { default: 18 })], { help: 'Chargeable parts and approved additional work are added automatically.' })] }),
      cancel(['Open', 'Assigned', 'Rework'], 'amc director'),
    ],
  }),
  entity({
    key: 'tickets', label: 'Complaint', plural: 'Complaint Tickets', prefix: 'TKT', module: 'complaints', icon: 'TicketCheck', title: 'title', read: 'bd amc tech', write: 'amc', tech: 'technician', comms: true, offline: true, dateField: 'receivedAt',
    portal: { client: 'client', property: 'property', fields: ['title', 'category', 'property', 'asset', 'priority', 'location', 'description', 'photos', 'receivedAt', 'responseDue', 'resolutionDue', 'expectedCompletion', 'resolution', 'rating', 'feedback', 'reopenCount'], create: ['title', 'category', 'property', 'asset', 'priority', 'location', 'description', 'photos'] },
    statuses: ['New', 'Validated', 'Assigned', 'In Progress', 'Resolved', 'Awaiting Client', 'Reopened', 'Closed', 'Cancelled'], editable: ['New', 'Validated'], list: ['title', 'client', 'property', 'category', 'priority', 'technician', 'resolutionDue'], search: ['title', 'description', 'location'],
    fields: [
      ...sec('Complaint', [text('title', 'Subject*'), ref('client', 'Client*', 'clients', { filter: true }), ref('property', 'Property*', 'properties', { dep: { client: 'client' } }), ref('asset', 'Asset', 'assets', { dep: { property: 'property' } }), master('category', 'Service category*', 'serviceCategories', { filter: true }), select('priority', 'Priority*', PRIORITIES, { filter: true, default: 'Medium' }), text('location', 'Location*'), area('description', 'Description*'), files('photos', 'Photos / video')]),
      ...ro(sec('SLA', [datetime('receivedAt', 'Received at'), datetime('responseDue', 'Response due'), datetime('respondedAt', 'Responded at'), datetime('resolutionDue', 'Resolution due'), datetime('resolvedAt', 'Resolved at'), bool('repeat', 'Repeat complaint', { filter: true })])),
      ...ro(sec('Resolution', [user('technician', 'Technician', 'tech', { filter: true }), ref('workOrder', 'Work order', 'workOrders'), ref('sourceWorkOrder', 'Raised from PM visit', 'workOrders'), ref('amc', 'AMC', 'amcs'), ref('agreement', 'Service agreement', 'agreements'), datetime('expectedCompletion', 'Expected completion'), area('resolution', 'Action taken')])),
      ...ro(sec('Client feedback', [num('rating', 'Rating'), area('feedback', 'Feedback'), num('reopenCount', 'Times reopened')])),
    ],
    actions: [
      act('validate', 'Validate & categorise', ['New', 'Reopened'], 'Validated', 'amc director', { tone: 'primary', fields: [master('category', 'Service category*', 'serviceCategories'), select('priority', 'Priority*', PRIORITIES)] }),
      act('assign', 'Assign & create work order', ['Validated', 'Reopened'], 'Assigned', 'amc director', { tone: 'primary', fields: [user('technician', 'Technician*', 'tech'), date('scheduledDate', 'Visit date*')] }),
      act('verify', 'Supervisor check passed', ['Resolved'], 'Awaiting Client', 'amc director', { tone: 'primary', remarks: 'optional' }),
      act('sendBack', 'Send back for rework', ['Resolved'], 'Reopened', 'amc director', { remarks: 'required' }),
      act('confirm', 'Confirm resolved', ['Awaiting Client'], 'Closed', 'client amc director', { tone: 'primary', portal: true, fields: [num('rating', 'Rating (1–5)*', { min: 1, max: 5, default: 5 }), area('feedback', 'Feedback')] }),
      act('notResolved', 'Not resolved', ['Awaiting Client'], 'Reopened', 'client amc director', { tone: 'danger', portal: true, remarks: 'required' }),
      cancel(['New', 'Validated'], 'amc director'),
    ],
  }),
];
void commercial;
