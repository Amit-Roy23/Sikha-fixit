import type { Role } from './roles';

export type Doc = Record<string, any>;
export type Option = string;

export type FieldType =
  | 'text' | 'textarea' | 'number' | 'money' | 'percent' | 'date' | 'datetime' | 'month' | 'time'
  | 'select' | 'multi' | 'bool' | 'email' | 'phone' | 'gstin' | 'pan' | 'password'
  | 'ref' | 'refs' | 'line' | 'files' | 'table';

export interface Field {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  readOnly?: boolean; // set by the system only
  options?: Option[];
  /** Options come from the company masters (settings.masters[key]). */
  master?: string;
  ref?: string;
  /** Restrict reference choices by record values. */
  where?: Record<string, string | string[]>;
  /** Restrict reference choices by another field of the same form: { client: 'client' }. */
  dep?: Record<string, string>;
  /** For `line`: pick a row of table `path` in the record referenced by `field`. */
  lineOf?: { field: string; path: string };
  columns?: Field[];
  default?: any;
  section?: string;
  help?: string;
  filter?: boolean;
  /** Hidden from roles with limited commercial visibility. */
  commercial?: boolean;
  /** Only HR, Accounts, Director and Super Admin. */
  payroll?: boolean;
  min?: number;
  max?: number;
  hidden?: boolean; // never shown in forms / details
  minRows?: number;
}

export interface Action {
  key: string;
  label: string;
  from: string[] | '*';
  to?: string;
  /** Undefined: anyone who may edit the record. */
  roles?: Role[];
  tone?: 'primary' | 'danger' | 'default';
  remarks?: 'required' | 'optional';
  fields?: Field[];
  confirm?: string;
  /** Show only when the field is truthy / falsy. */
  when?: string;
  unless?: string;
  kind?: 'submit' | 'approve' | 'return' | 'reject' | 'revise';
  /** The client portal may run this action. */
  portal?: boolean;
  /** Inputs go to the handler only and are not copied onto the record. */
  transient?: boolean;
  /** May be queued while offline. */
  offline?: boolean;
}

export interface ApprovalStep { label: string; roles: Role[] }

export interface Entity {
  key: string;
  label: string;
  plural: string;
  prefix: string;
  module: string;
  icon?: string;
  /** Field used as the headline of the record. */
  title: string;
  fields: Field[];
  statuses: string[];
  /** Statuses in which the form can still be edited. */
  editable?: string[];
  actions: Action[];
  list: string[];
  search?: string[];
  read: Role[];
  write: Role[];
  approval?: { steps: ApprovalStep[]; amount?: string; pending: string; approved: string };
  /** All staff may pick this record in forms, even without list access. */
  lookup?: 'staff';
  /** Row-level scopes. */
  tech?: string;
  self?: { field: string; except: Role[] };
  stores?: string[];
  owner?: string;
  portal?: { client: string; property?: string; fields: string[]; where?: Record<string, any>; create?: string[] };
  noCreate?: boolean;
  noEdit?: boolean;
  /** Offer communication logging on the record. */
  comms?: boolean;
  print?: { title: string; party?: 'client' | 'vendor' | 'employee' };
  dateField?: string;
  help?: string;
  offline?: boolean;
}
