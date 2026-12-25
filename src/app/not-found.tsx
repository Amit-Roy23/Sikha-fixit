import Link from 'next/link';
export default function NotFound() { return <main className="mx-auto max-w-md px-6 py-24 text-center"><h1 className="text-2xl font-bold">Page not found</h1><p className="mt-2 text-ink-2">The address may be wrong, or the page was moved.</p><Link className="btn btn-primary mt-6" href="/dashboard">Go to dashboard</Link></main>; }
