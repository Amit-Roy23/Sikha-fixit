'use client';
import Link from 'next/link';
import { Only } from '@/components/admin-only';
import { useApp } from '@/components/app-context';
import { PageHead, Table, Td, Th } from '@/components/ui';
import { ROLES, ROLE_KEYS } from '@/config/roles';

export default function Roles() {
  const { can } = useApp();
  return <Only><PageHead title="Roles" sub="The 14 access roles of the company. Give a role to a person under Users; fine-tune it in the permission matrix.">{can('users', 'create') && <Link className="btn btn-primary" href="/e/users/new">New user</Link>}</PageHead><div className="card"><Table head={<><Th>Role</Th><Th>Access</Th><Th /></>}>{ROLE_KEYS.map((r) => <tr key={r} className="border-b last:border-0"><Td className="min-w-48 font-semibold">{ROLES[r].label}</Td><Td className="max-w-2xl">{ROLES[r].desc}</Td><Td className="whitespace-nowrap"><Link className="link" href={`/e/users?f.role=${r}`}>Users</Link>{r !== 'super_admin' && <Link className="link ml-4" href={`/admin/permissions?role=${r}`}>Permissions</Link>}</Td></tr>)}</Table></div></Only>;
}
