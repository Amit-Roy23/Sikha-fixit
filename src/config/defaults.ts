/** Default company settings. Stored in MongoDB on first setup and editable under Administration → Settings. */
export const DEFAULT_SETTINGS = {
  company: {
    name: 'SHIKHA FIXIT PRIVATE LIMITED', cin: 'U20220WB2024PTC273458', gstin: '19ABOCS2982D1ZW', state: 'West Bengal',
    address: '9 No, Suryasen Pally, Sasreiji Road, Nabapally, Barasat - I, North 24 Parganas, Kolkata 700126',
    phone: '+91 8336020809', email: 'purchase@shikhafixit.com', website: 'www.shikhafixit.com',
    bankDetails: '', invoiceTerms: 'Payment due as per agreed credit terms. Subject to Kolkata jurisdiction.',
  },
  sla: { Low: { response: 24, resolution: 120 }, Medium: { response: 12, resolution: 72 }, High: { response: 4, resolution: 24 }, Critical: { response: 1, resolution: 8 } } as Record<string, { response: number; resolution: number }>,
  maintenance: { pmLeadDays: 7, renewalAlertDays: 60, repeatDays: 30, documentAlertDays: 30 },
  payroll: {
    pfRate: 12, pfWageCeiling: 15000, esiRate: 0.75, esiEmployerRate: 3.25, esiWageCeiling: 21000,
    ptSlabs: [{ upTo: 10000, amount: 0 }, { upTo: 15000, amount: 110 }, { upTo: 25000, amount: 130 }, { upTo: 40000, amount: 150 }, { upTo: 0, amount: 200 }],
    weeklyOff: [0], fullDayHours: 8, halfDayHours: 4,
  },
  holidays: [] as { date: string; name: string }[],
  masters: {
    leadSources: ['Website', 'Reference', 'Walk-in', 'Cold call', 'Tender portal', 'IndiaMART', 'Social media', 'Existing client'],
    units: ['Nos', 'Sqm', 'Sqft', 'Cum', 'Cft', 'Rmt', 'Rft', 'Kg', 'MT', 'Bag', 'Litre', 'Box', 'Set', 'Job', 'Day', 'Hour', 'Visit', 'LS'],
    workCategories: ['Civil', 'Plastering', 'Painting', 'Waterproofing', 'Flooring', 'Electrical', 'Plumbing', 'HVAC', 'Fire fighting', 'Carpentry', 'Fabrication', 'Manpower', 'Material supply', 'General'],
    itemCategories: ['Cement', 'Steel', 'Aggregate', 'Bricks & blocks', 'Electrical', 'Plumbing', 'Paint', 'HVAC spares', 'Hardware', 'Safety', 'Consumables', 'General'],
    assetCategories: ['AC', 'Chiller', 'DG Set', 'Lift', 'Pump', 'Fire System', 'Electrical Panel', 'UPS', 'Plumbing System', 'CCTV', 'Building', 'Other'],
    serviceCategories: ['HVAC', 'Electrical', 'Plumbing', 'Civil', 'Carpentry', 'Painting', 'Fire & Safety', 'Lift', 'Housekeeping', 'Other'],
    equipmentCategories: ['Concrete mixer', 'Excavator', 'Vibrator', 'Scaffolding', 'Vehicle', 'Generator', 'Power tool', 'Survey instrument', 'Lifting gear', 'Other'],
    projectTypes: ['Building construction', 'Renovation', 'Interior', 'MEP', 'Civil repair', 'Infrastructure', 'Waterproofing'],
    trades: ['Mason', 'Helper', 'Carpenter', 'Bar bender', 'Electrician', 'Plumber', 'Painter', 'Welder', 'Operator', 'Supervisor'],
    designations: ['Director', 'Project Manager', 'Site Engineer', 'Supervisor', 'Estimator', 'Purchase Officer', 'Storekeeper', 'HR Executive', 'Accountant', 'Service Coordinator', 'Technician', 'Helper'],
    departments: ['Management', 'Projects', 'Maintenance', 'Commercial', 'Purchase & Stores', 'HR', 'Accounts'],
    expenseCategories: ['Travel', 'Fuel', 'Food & lodging', 'Site expense', 'Tools & hire', 'Labour payment', 'Office', 'Rent', 'Utilities', 'Professional fees', 'Other'],
    documentCategories: ['Bid', 'Contract', 'Drawing', 'Specification', 'Method statement', 'Test report', 'As-built', 'Warranty', 'Insurance', 'Licence', 'Invoice support', 'Correspondence', 'Other'],
    states: ['Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'],
  } as Record<string, string[]>,
  /** Permission matrix overrides: { role: { entity: { view, create, edit, act, export } } } */
  permissions: {} as Record<string, Record<string, Partial<Record<'view' | 'create' | 'edit' | 'act' | 'export', boolean>>>>,
};
export type Settings = typeof DEFAULT_SETTINGS;
