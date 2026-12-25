import type { Entity, Field } from './types';
import { crm } from './entities/crm';
import { tender } from './entities/tender';
import { projects } from './entities/projects';
import { maintenance } from './entities/maintenance';
import { purchase, subcontract } from './entities/purchase';
import { hr, equipment, quality } from './entities/ops';
import { finance, admin } from './entities/finance';

export const ENTITY_LIST: Entity[] = [...crm, ...tender, ...projects, ...maintenance, ...purchase, ...subcontract, ...hr, ...equipment, ...quality, ...finance, ...admin];
export const ENTITIES: Record<string, Entity> = Object.fromEntries(ENTITY_LIST.map((e) => [e.key, e]));

export const getEntity = (key: string): Entity | undefined => (Object.hasOwn(ENTITIES, key) ? ENTITIES[key] : undefined);
export const fieldOf = (e: Entity, key: string): Field | undefined => e.fields.find((f) => f.key === key);

/** Entities that can go through approval, for the approval-rule master. */
export const APPROVAL_ENTITIES = ENTITY_LIST.filter((e) => e.approval).map((e) => e.key);

/** entity -> [{ entity, field }] that reference it (top level fields only). */
export const BACKREFS: Record<string, { entity: Entity; field: Field }[]> = {};
for (const e of ENTITY_LIST) {
  for (const f of e.fields) {
    if ((f.type === 'ref' || f.type === 'refs') && f.ref && f.ref !== 'users') (BACKREFS[f.ref] ??= []).push({ entity: e, field: f });
  }
}
