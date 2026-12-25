import { act, approval, area, bool, cancel, commercial, date, datetime, email, entity, files, masterActions, money, num, pct, phone, ref, ro, sec, select, step, table, text, user, master } from '../helpers';

const OPEN_LEAD = ['New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation'];
export const BUSINESS = ['Construction', 'Regular Maintenance', 'AMC'];

const contractFlow = approval([step('Commercial review', 'pm estimator accounts'), step('Director approval', 'director')], { amount: 'value', approved: 'Active' });

export const crm = [
  entity({
    key: 'leads', label: 'Lead', plural: 'Leads', prefix: 'LEAD', module: 'crm', icon: 'Target', title: 'clientName',
    read: 'bd estimator amc', write: 'bd amc', owner: 'owner', comms: true, dateField: 'followUpDate',
    statuses: ['New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost', 'On Hold'], editable: [...OPEN_LEAD, 'On Hold'],
    list: ['clientName', 'businessType', 'source', 'expectedValue', 'followUpDate', 'owner'], search: ['clientName', 'contactName', 'phone', 'requirement', 'location'],
    fields: [
      ...sec('Lead', [
        text('clientName', 'Client name*'),
        select('businessType', 'Business type*', BUSINESS, { filter: true }),
        master('source', 'Source*', 'leadSources', { filter: true }),
        text('location', 'Location*'),
        money('expectedValue', 'Expected value*', { min: 0 }),
        user('owner', 'Lead owner', '', { filter: true }),
      ]),
      ...sec('Contact', [text('contactName', 'Contact person*'), phone('phone', 'Phone*'), email('email', 'Email')]),
      ...sec('Requirement & next step', [area('requirement', 'Requirement*'), date('followUpDate', 'Follow-up date*'), text('nextAction', 'Next action')]),
      ...ro(sec('Conversion', [ref('client', 'Client', 'clients'), ref('property', 'Property', 'properties'), ref('opportunity', 'Opportunity', 'opportunities')])),
    ],
    actions: [
      act('contact', 'Mark contacted', ['New'], 'Contacted', '', { tone: 'primary' }),
      act('qualify', 'Qualify', ['New', 'Contacted', 'On Hold'], 'Qualified', '', { tone: 'primary' }),
      act('propose', 'Proposal sent', ['Qualified'], 'Proposal', '', { tone: 'primary' }),
      act('negotiate', 'Start negotiation', ['Proposal'], 'Negotiation', '', { tone: 'primary' }),
      act('win', 'Mark won', ['Qualified', 'Proposal', 'Negotiation'], 'Won', '', { tone: 'primary', remarks: 'optional' }),
      act('convert', 'Convert to client & opportunity', ['Won'], undefined, '', {
        tone: 'primary', unless: 'opportunity', remarks: 'optional',
        fields: [ref('existingClient', 'Link to existing client', 'clients', { help: 'Leave empty to create a new client from this lead.' }), text('propertyName', 'Property / site name', { help: 'Defaults to the lead location.' })],
      }),
      act('hold', 'Put on hold', OPEN_LEAD, 'On Hold', '', { remarks: 'required' }),
      act('reopen', 'Reopen', ['Lost', 'On Hold'], 'Contacted', '', { remarks: 'optional' }),
      act('lose', 'Mark lost', [...OPEN_LEAD, 'On Hold'], 'Lost', '', { tone: 'danger', remarks: 'required' }),
    ],
  }),
  entity({
    key: 'clients', label: 'Client', plural: 'Clients', prefix: 'CLI', module: 'crm', icon: 'Building2', title: 'name', lookup: 'staff',
    read: 'bd estimator pm accounts amc', write: 'bd accounts amc', comms: true,
    statuses: ['Unverified', 'Active', 'Inactive'], editable: ['Unverified', 'Active'],
    list: ['name', 'clientType', 'contactName', 'phone', 'gstin', 'state'], search: ['name', 'contactName', 'phone', 'email', 'gstin'],
    fields: [
      ...sec('Client', [text('name', 'Client name*'), select('clientType', 'Client type*', ['Company', 'Government', 'Housing Society', 'Institution', 'Individual'], { filter: true, default: 'Company' }), user('owner', 'Account owner')]),
      ...sec('Contact', [text('contactName', 'Primary contact*'), phone('phone', 'Phone*'), email('email', 'Email')]),
      ...sec('Billing & tax', [area('billingAddress', 'Billing address*'), master('state', 'State*', 'states', { default: 'West Bengal' }), { key: 'gstin', label: 'GSTIN', type: 'gstin' }, { key: 'pan', label: 'PAN', type: 'pan' }, num('creditDays', 'Credit days', { default: 30, min: 0 })]),
      ...ro([ref('lead', 'Source lead', 'leads', { section: 'Client' })]),
    ],
    actions: [
      act('verify', 'Verify billing & GST', ['Unverified'], 'Active', 'accounts director bd', { tone: 'primary', remarks: 'optional', confirm: 'Confirm that billing address, contact and GST/tax details have been checked.' }),
      ...masterActions('accounts director'),
    ],
  }),
  entity({
    key: 'contacts', label: 'Contact', plural: 'Contacts', prefix: 'CON', module: 'crm', icon: 'Contact', title: 'name', read: 'bd estimator pm amc accounts', write: 'bd amc', comms: true,
    statuses: ['Active', 'Inactive'], editable: ['Active'], list: ['name', 'client', 'designation', 'phone', 'email'], search: ['name', 'phone', 'email', 'designation'],
    fields: [text('name', 'Name*'), ref('client', 'Client*', 'clients', { filter: true }), ref('property', 'Property', 'properties', { dep: { client: 'client' } }), text('designation', 'Designation'), phone('phone', 'Phone*'), email('email', 'Email'), bool('decisionMaker', 'Decision maker'), area('notes', 'Notes')],
    actions: masterActions(),
  }),
  entity({
    key: 'followUps', label: 'Follow-up', plural: 'Follow-ups', prefix: 'FUP', module: 'crm', icon: 'CalendarClock', title: 'action', read: 'bd estimator amc', write: 'bd estimator amc', owner: 'owner', dateField: 'dueDate',
    statuses: ['Planned', 'Done', 'Cancelled'], editable: ['Planned'], list: ['action', 'channel', 'client', 'lead', 'dueDate', 'owner'], search: ['action', 'outcome'],
    fields: [
      text('action', 'Action*'), select('channel', 'Channel*', ['Call', 'Meeting', 'Email', 'Site Visit', 'WhatsApp'], { filter: true, default: 'Call' }), date('dueDate', 'Due date*'), user('owner', 'Owner*', '', { filter: true }),
      ref('lead', 'Lead', 'leads'), ref('client', 'Client', 'clients'), ref('opportunity', 'Opportunity', 'opportunities', { dep: { client: 'client' } }), ref('tender', 'Tender', 'tenders'), ref('quotation', 'Quotation', 'quotations'), area('outcome', 'Outcome', { readOnly: true }),
    ],
    actions: [act('done', 'Mark done', ['Planned'], 'Done', '', { tone: 'primary', fields: [area('outcome', 'Outcome*')] }), cancel(['Planned'])],
  }),
  entity({
    key: 'opportunities', label: 'Opportunity', plural: 'Opportunities', prefix: 'OPP', module: 'crm', icon: 'TrendingUp', title: 'title', read: 'bd estimator amc pm', write: 'bd estimator amc', owner: 'owner', comms: true,
    statuses: ['Open', 'In Progress', 'Won', 'Lost'], editable: ['Open', 'In Progress'], list: ['title', 'client', 'businessType', 'value', 'expectedClose', 'owner'], search: ['title', 'scope'],
    fields: [
      text('title', 'Title*'), select('businessType', 'Business type*', BUSINESS, { filter: true }), ref('client', 'Client*', 'clients', { filter: true }), ref('property', 'Property', 'properties', { dep: { client: 'client' } }),
      money('value', 'Expected value*', { min: 0 }), date('expectedClose', 'Expected close'), user('owner', 'Owner', '', { filter: true }), area('scope', 'Scope / requirement'), ref('lead', 'Source lead', 'leads', { readOnly: true }),
    ],
    actions: [
      act('toTender', 'Create tender', ['Open', 'In Progress'], 'In Progress', 'bd estimator director', { fields: [text('nit', 'NIT / reference*'), datetime('deadline', 'Submission deadline*')] }),
      act('toEstimate', 'Create BOQ / estimate', ['Open', 'In Progress'], 'In Progress', 'bd estimator director'),
      act('toAmc', 'Create AMC proposal', ['Open', 'In Progress'], 'In Progress', 'bd amc director'),
      act('toAgreement', 'Create service agreement', ['Open', 'In Progress'], 'In Progress', 'bd amc director'),
      act('win', 'Mark won', ['Open', 'In Progress'], 'Won', '', { tone: 'primary' }),
      act('lose', 'Mark lost', ['Open', 'In Progress'], 'Lost', '', { tone: 'danger', remarks: 'required' }),
    ],
  }),
  entity({
    key: 'contracts', label: 'Contract', plural: 'Contracts', prefix: 'CTR', module: 'crm', icon: 'FileSignature', title: 'title', lookup: 'staff', read: 'bd estimator pm accounts', write: 'bd estimator accounts',
    statuses: ['Draft', 'Submitted', 'Returned', 'Active', 'Completed', 'Rejected', 'Cancelled', 'Terminated'], editable: ['Draft', 'Returned'], approval: contractFlow.config,
    list: ['title', 'client', 'value', 'startDate', 'endDate'], search: ['title', 'scope', 'clientPo'], dateField: 'startDate',
    fields: [
      ...sec('Contract', [text('title', 'Title*'), ref('client', 'Client*', 'clients', { filter: true }), ref('property', 'Property / site', 'properties', { dep: { client: 'client' } }), area('scope', 'Scope*'), text('clientPo', 'Client PO / LOA no.'), date('poDate', 'PO date'), date('startDate', 'Start date*'), date('endDate', 'End date*')]),
      ...sec('Commercial terms', commercial([money('value', 'Contract value (excl. tax)*', { min: 0 }), pct('gst', 'GST %*', { default: 18 }), pct('retention', 'Retention %', { default: 5 }), money('advance', 'Mobilisation advance', { min: 0 }), pct('advanceRecovery', 'Advance recovery % per bill', { default: 0 }), area('paymentTerms', 'Payment terms*'), area('ld', 'Liquidated damages')])),
      ...sec('Insurance & warranty', [area('insurance', 'Insurance terms'), area('warranty', 'Warranty / defect liability terms'), num('dlpMonths', 'Defect liability (months)', { default: 12, min: 0 })]),
      ...sec('Awarded BOQ', [table('boq', 'BOQ', [text('itemNo', 'Item no.'), text('description', 'Description*'), text('spec', 'Specification'), text('unit', 'Unit*'), num('qty', 'Qty*', { min: 0 }), money('rate', 'Rate*', { commercial: true, min: 0 }), money('amount', 'Amount', { readOnly: true, commercial: true })])]),
      ...ro(sec('Source', [ref('tender', 'Tender', 'tenders'), ref('estimate', 'BOQ / estimate', 'boqs'), ref('quotation', 'Quotation', 'quotations'), ref('opportunity', 'Opportunity', 'opportunities')])),
      files('files', 'Signed documents', { section: 'Source' }),
    ],
    actions: [
      ...contractFlow.actions,
      act('createProject', 'Create project', ['Active'], undefined, 'bd estimator pm director', { tone: 'primary', unless: 'projectCreated', fields: [text('name', 'Project name*'), user('manager', 'Project manager*', 'pm'), master('projectType', 'Project type*', 'projectTypes')] }),
      act('complete', 'Mark completed', ['Active'], 'Completed', 'accounts director', { remarks: 'optional' }),
      act('terminate', 'Terminate', ['Active'], 'Terminated', 'director', { tone: 'danger', remarks: 'required' }),
      cancel(['Draft', 'Returned']),
    ],
  }),
  entity({
    key: 'communications', label: 'Communication', plural: 'Communications', prefix: 'COM', module: 'communication', icon: 'MessagesSquare', title: 'summary', read: 'bd estimator pm amc accounts purchase', write: 'bd estimator pm amc accounts purchase', owner: 'assignedTo', dateField: 'at',
    statuses: ['Open', 'Closed'], editable: ['Open'], list: ['summary', 'channel', 'direction', 'client', 'assignedTo', 'at'], search: ['summary', 'contact', 'phone'],
    fields: [
      select('channel', 'Channel*', ['Call', 'WhatsApp', 'Email', 'Meeting', 'Site Visit', 'Note'], { filter: true, default: 'Call' }), select('direction', 'Direction*', ['Outgoing', 'Incoming'], { default: 'Outgoing', filter: true }), datetime('at', 'Date & time'),
      ref('client', 'Client', 'clients', { filter: true }), text('contact', 'Contact person'), phone('phone', 'Phone'), area('summary', 'Summary*'), user('assignedTo', 'Conversation owner', '', { filter: true }),
      text('nextAction', 'Next action'), date('nextDate', 'Next follow-up date', { help: 'Creates a follow-up task automatically.' }), files('files', 'Attachments'),
      text('relatedEntity', 'Related type', { hidden: true }), text('relatedId', 'Related record', { hidden: true }), text('relatedNo', 'Related record no.', { readOnly: true }),
    ],
    actions: [
      act('assign', 'Assign conversation', ['Open'], undefined, '', { fields: [user('assignedTo', 'Assign to*')] }),
      act('close', 'Close', ['Open'], 'Closed', '', { tone: 'primary', remarks: 'optional' }), act('reopen', 'Reopen', ['Closed'], 'Open', '', { remarks: 'optional' }),
    ],
  }),
];
