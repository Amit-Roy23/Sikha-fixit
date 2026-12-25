export type AccountType = 'Asset' | 'Liability' | 'Income' | 'Expense';
export const ACCOUNTS: Record<string, { name: string; type: AccountType }> = {
  1100: { name: 'Bank', type: 'Asset' }, 1110: { name: 'Cash', type: 'Asset' },
  1200: { name: 'Accounts Receivable', type: 'Asset' }, 1210: { name: 'Retention Receivable', type: 'Asset' }, 1220: { name: 'TDS Receivable', type: 'Asset' },
  1230: { name: 'Input GST', type: 'Asset' }, 1300: { name: 'Inventory', type: 'Asset' }, 1400: { name: 'Advances to Vendors', type: 'Asset' },
  2100: { name: 'Accounts Payable', type: 'Liability' }, 2110: { name: 'Retention Payable', type: 'Liability' }, 2120: { name: 'Output GST', type: 'Liability' }, 2130: { name: 'TDS Payable', type: 'Liability' },
  2140: { name: 'Salary Payable', type: 'Liability' }, 2150: { name: 'Statutory Dues Payable', type: 'Liability' }, 2160: { name: 'Goods Received Not Billed', type: 'Liability' }, 2170: { name: 'Advances from Clients', type: 'Liability' }, 2180: { name: 'Employee Reimbursements Payable', type: 'Liability' },
  4100: { name: 'Contract Revenue', type: 'Income' }, 4200: { name: 'Maintenance Revenue', type: 'Income' }, 4300: { name: 'AMC Revenue', type: 'Income' }, 4900: { name: 'Other Income', type: 'Income' },
  5100: { name: 'Material Cost', type: 'Expense' }, 5200: { name: 'Salaries & Wages', type: 'Expense' }, 5300: { name: 'Subcontract Cost', type: 'Expense' }, 5400: { name: 'Equipment Cost', type: 'Expense' }, 5500: { name: 'Other Expenses', type: 'Expense' }, 5900: { name: 'Stock Adjustments', type: 'Expense' },
};
export const REVENUE_ACCOUNT: Record<string, string> = { Construction: '4100', 'Regular Maintenance': '4200', AMC: '4300' };
