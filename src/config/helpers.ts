import type { Action, ApprovalStep, Entity, Field, FieldType } from './types';
import type { Role } from './roles';
import { R } from './roles';

type O = Partial<Field>;
/** A label ending in * marks the field as required. */
const mk = (type: FieldType) => (key: string, label: string, o: O = {}): Field => {
  const required = label.endsWith('*');
  return { key, label: required ? label.slice(0, -1) : label, type, ...(required ? { required } : {}), ...o };
};
export const text = mk('text');
export const area = mk('textarea');
export const num = mk('number');
export const money = mk('money');
export const pct = mk('percent');
export const date = mk('date');
export const datetime = mk('datetime');
export const month = mk('month');
export const time = mk('time');
export const bool = mk('bool');
export const email = mk('email');
export const phone = mk('phone');
export const files = mk('files');
export const select = (key: string, label: string, options: string[], o: O = {}) => mk('select')(key, label, { options, ...o });
export const master = (key: string, label: string, name: string, o: O = {}) => mk('select')(key, label, { master: name, ...o });
export const ref = (key: string, label: string, entity: string, o: O = {}) => mk('ref')(key, label, { ref: entity, ...o });
export const refs = (key: string, label: string, entity: string, o: O = {}) => mk('refs')(key, label, { ref: entity, ...o });
export const line = (key: string, label: string, field: string, path: string, o: O = {}) => mk('line')(key, label, { lineOf: { field, path }, ...o });
export const table = (key: string, label: string, columns: Field[], o: O = {}) => mk('table')(key, label, { columns, ...o });
export const user = (key: string, label: string, roles = '', o: O = {}) =>
  mk('ref')(key, label, { ref: 'users', where: { status: 'Active', ...(roles ? { role: R(roles) } : {}) }, ...o });

export const sec = (section: string, fields: Field[]): Field[] => fields.map((f) => ({ ...f, section }));
export const commercial = (fields: Field[]): Field[] => fields.map((f) => ({ ...f, commercial: true }));
export const ro = (fields: Field[]): Field[] => fields.map((f) => ({ ...f, readOnly: true }));

export const act = (key: string, label: string, from: string[] | '*', to: string | undefined, roles = '', o: Partial<Action> = {}): Action => ({
  key, label, from, ...(to ? { to } : {}), ...(roles ? { roles: R(roles) } : {}), ...o,
});

export const step = (label: string, roles: string): ApprovalStep => ({ label, roles: R(roles) as Role[] });

/** Standard Draft → Submitted → Approved flow with return, reject and remarks. */
export function approval(steps: ApprovalStep[], o: { amount?: string; approved?: string; from?: string[]; approveLabel?: string; submit?: string } = {}) {
  const approved = o.approved ?? 'Approved';
  const from = o.from ?? ['Draft', 'Returned'];
  const actions: Action[] = [
    { key: 'submit', label: 'Submit for approval', from, to: 'Submitted', kind: 'submit', tone: 'primary', remarks: 'optional', ...(o.submit ? { roles: R(o.submit) } : {}) },
    { key: 'approve', label: o.approveLabel ?? 'Approve', from: ['Submitted'], to: approved, kind: 'approve', tone: 'primary', remarks: 'optional' },
    { key: 'return', label: 'Return for correction', from: ['Submitted'], to: 'Returned', kind: 'return', remarks: 'required' },
    { key: 'reject', label: 'Reject', from: ['Submitted'], to: 'Rejected', kind: 'reject', tone: 'danger', remarks: 'required' },
  ];
  return { actions, config: { steps, amount: o.amount, pending: 'Submitted', approved } };
}
export const cancel = (from: string[], roles = '', o: Partial<Action> = {}) => act('cancel', 'Cancel', from, 'Cancelled', roles, { tone: 'danger', remarks: 'required', ...o });
export const revise = (from: string[], roles = '') => act('revise', 'Create revision', from, undefined, roles, { kind: 'revise', remarks: 'required' });

/** Active / Inactive master record. */
export const masterActions = (roles = ''): Action[] => [
  act('deactivate', 'Deactivate', ['Active'], 'Inactive', roles, { tone: 'danger', remarks: 'required' }),
  act('activate', 'Reactivate', ['Inactive'], 'Active', roles, { tone: 'primary', remarks: 'optional' }),
];

export const entity = (e: Omit<Entity, 'read' | 'write' | 'approval'> & { read: string; write: string; approval?: ReturnType<typeof approval>['config'] }): Entity =>
  ({ ...e, read: R(e.read), write: R(e.write) }) as Entity;
