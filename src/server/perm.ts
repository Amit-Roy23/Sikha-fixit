import type { Entity, Field } from '@/config/types';
import { NO_COMMERCIAL, PAYROLL_ROLES, type Role } from '@/config/roles';
import type { Settings } from '@/config/defaults';

export type Verb = 'view' | 'create' | 'edit' | 'act' | 'export';
const PAYROLL_ENTITIES = ['payrolls', 'payslips'];
const NO_EXPORT: Role[] = ['site', 'tech', 'client'];

/** Built-in permission before any override from the permission matrix. */
export function basePermission(role: Role, e: Entity, verb: Verb): boolean {
  if (role === 'super_admin') return verb === 'create' ? !e.noCreate : verb === 'edit' ? !e.noEdit : true;
  if (e.module === 'admin') return false;
  if (role === 'client') return !!e.portal && (verb === 'view' || (verb === 'create' && !!e.portal.create) || (verb === 'act' && e.actions.some((a) => a.portal)));
  if (role === 'auditor') return (verb === 'view' || verb === 'export') && !PAYROLL_ENTITIES.includes(e.key) && e.key !== 'employees';
  const reads = role === 'director' || e.read.includes(role) || e.write.includes(role);
  switch (verb) {
    case 'view': return reads;
    case 'create': return e.write.includes(role) && !e.noCreate;
    case 'edit': return e.write.includes(role) && !e.noEdit;
    case 'export': return reads && !NO_EXPORT.includes(role);
    case 'act': return reads && (e.write.includes(role) || role === 'director' || e.actions.some((a) => a.roles?.includes(role)) || !!e.approval?.steps.some((s) => s.roles.includes(role)));
  }
}
/** Overrides can never lift the hard limits: client isolation, auditor read-only, system-created records, administration. */
export function can(role: Role, settings: Settings, e: Entity, verb: Verb): boolean {
  const base = basePermission(role, e, verb);
  if (role === 'super_admin') return base;
  const o = settings.permissions?.[role]?.[e.key]?.[verb];
  if (o === undefined) return base;
  if (o === false) return false;
  return overridable(role, e, verb) ? true : base;
}
export function overridable(role: Role, e: Entity, verb: Verb) {
  if (role === 'super_admin' || role === 'client' || e.module === 'admin') return false;
  if (role === 'auditor' && verb !== 'view' && verb !== 'export') return false;
  if ((verb === 'create' && e.noCreate) || (verb === 'edit' && e.noEdit)) return false;
  if (PAYROLL_ENTITIES.includes(e.key) && !PAYROLL_ROLES.includes(role)) return false;
  return true;
}

export function fieldVisible(role: Role, e: Entity, f: Field): boolean {
  if (role === 'client') return !!e.portal && e.portal.fields.includes(f.key);
  if (f.commercial && NO_COMMERCIAL.includes(role)) return false;
  if (f.payroll && !PAYROLL_ROLES.includes(role)) return false;
  return true;
}
/** Fields (and table columns) the role may see. */
export function visibleFields(role: Role, e: Entity): Field[] {
  return stripColumns(role, e, e.fields.filter((f) => fieldVisible(role, e, f)));
}
export const stripColumns = (role: Role, e: Entity, fields: Field[]): Field[] =>
  fields.map((f) => (f.columns && role !== 'client' ? { ...f, columns: f.columns.filter((x) => fieldVisible(role, e, x)) } : f));
