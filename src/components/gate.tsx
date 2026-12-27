import { Logo, cx } from './ui';

/** A front elevation with its dimension lines, drawn like the blueprint it stands for. */
function Elevation() {
  const floors = [0, 1, 2, 3, 4], bays = [0, 1, 2, 3, 4, 5], X = 90, Y = 84, W = 52, F = 56;
  const right = X + W * 6, base = Y + F * 5 + 34;
  return (
    <svg viewBox="0 0 520 470" aria-hidden className="w-full max-w-[560px]" fill="none" stroke="#fff" strokeWidth="1.4">
      <g strokeOpacity=".9">
        <rect x={X} y={Y} width={W * 6} height={base - Y} /><path d={`M${X - 8} ${Y}H${right + 8}M${X - 8} ${Y - 9}H${right + 8}M${X - 8} ${Y - 9}v9M${right + 8} ${Y - 9}v9`} />
        <rect x={X + W * 4.4} y={Y - 37} width={W * 1.1} height="28" />
        <path strokeWidth="2.4" d={`M30 ${base}H490`} />
      </g>
      <g strokeOpacity=".62">
        {floors.slice(1).map((f) => <path key={f} d={`M${X} ${Y + F * f}H${right}`} />)}
        {floors.slice(0, 4).map((f) => bays.map((b) => <g key={`${f}${b}`}><rect x={X + W * b + 11} y={Y + F * f + 13} width={W - 22} height="30" /><path d={`M${X + W * b + W / 2} ${Y + F * f + 13}v30`} /></g>))}
        <rect x={X + W * 2.35} y={base - 64} width={W * 1.3} height="64" /><path d={`M${X + W * 3} ${base - 64}v64`} />
        {[0.2, 1.2, 3.95, 4.95].map((b) => <rect key={b} x={X + W * b} y={base - 58} width={W * 0.85} height="36" />)}
      </g>
      <g stroke="#ffb06a" strokeWidth="1.2">
        <path d={`M${X} ${base + 14}v22M${right} ${base + 14}v22M${X} ${base + 27}H${right}M${X - 4} ${base + 31}l8-8M${right - 4} ${base + 31}l8-8`} />
        <path d={`M${right + 18} ${Y}h22M${right + 18} ${base}h22M${right + 31} ${Y}V${base}M${right + 27} ${Y + 4}l8-8M${right + 27} ${base + 4}l8-8`} />
      </g>
    </svg>
  );
}
/** Split layout shared by sign-in and first setup. */
export function Gate({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={cx('grid min-h-dvh max-lg:grid-rows-[auto_1fr]', wide ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]' : 'lg:grid-cols-2')}>
      <div className="flex flex-col bg-rail px-6 py-6 text-rail-ink sm:px-10 lg:sticky lg:top-0 lg:h-dvh lg:py-10">
        <Logo className="self-start text-[clamp(23px,2.7vw,42px)]" />
        <div className="flex min-h-0 flex-1 items-center justify-center py-6 max-lg:hidden"><Elevation /></div>
        <p className="max-w-md text-[19px] leading-snug font-semibold max-lg:hidden">One system for sites, service contracts, stores and accounts.</p>
      </div>
      <main className="flex items-start justify-center px-5 py-8 lg:items-center"><div className={cx('w-full', wide ? 'max-w-2xl' : 'max-w-md')}>{children}</div></main>
    </div>
  );
}
