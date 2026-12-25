'use client';
import type { ReactNode } from 'react';
import { useApp } from './app-context';
import { NoAccess } from './entity-guard';
import type { Role } from '@/config/roles';
export const Only = ({ roles = [], children }: { roles?: Role[]; children: ReactNode }) => (useApp().is(...roles) ? children : <NoAccess />);
