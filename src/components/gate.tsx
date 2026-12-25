import { Logo } from './ui';
/** Split layout shared by sign-in and first setup. */
export function Gate({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh max-lg:grid-rows-[auto_1fr] lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <div className="flex flex-col justify-between bg-rail px-6 py-7 text-rail-ink sm:px-10 lg:py-12">
        <Logo className="self-start text-[clamp(25px,3.5vw,56px)]" />
        <div className="max-lg:hidden"><p className="max-w-md text-[21px] leading-snug font-semibold">One system for sites, service contracts, stores and accounts.</p><p className="mt-6 text-rail-ink-2">Building Trust | Ensuring Quality | Delivering Excellence</p></div>
      </div>
      <main className="flex items-start justify-center px-5 py-10 lg:items-center"><div className="w-full max-w-md">{children}</div></main>
    </div>
  );
}
