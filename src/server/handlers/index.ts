import type { Hooks } from '../engine';
import { commercialHooks } from './commercial';
import { projectHooks } from './projects';
import { maintenanceHooks } from './maintenance';
import { purchaseHooks } from './purchase';
import { subcontractHooks } from './subcontract';
import { opsHooks } from './ops';
import { financeHooks } from './finance';

export const HOOKS: Record<string, Hooks> = { ...commercialHooks, ...projectHooks, ...maintenanceHooks, ...purchaseHooks, ...subcontractHooks, ...opsHooks, ...financeHooks };
