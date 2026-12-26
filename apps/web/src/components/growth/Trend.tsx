import { Table } from "./ReadinessReport";

export type TrendPoint = { label: string; value: number | null };

/** One series, one axis, with the same numbers as a table. A missing value leaves a gap. */
export function Trend({
  title,
  unit,
  points,
  max,
}: {
  title: string;
  unit: string;
  points: TrendPoint[];
  max?: number;
}) {
  if (points.length < 2) return null;
  const top = max ?? Math.max(1, ...points.map((p) => p.value ?? 0));
  const x = (i: number) => 8 + (i * 584) / (points.length - 1);
  const y = (v: number) => 112 - (v / top) * 104;
  const segments: string[] = [];
  let run: string[] = [];
  points.forEach((p, i) => {
    if (p.value === null) {
      if (run.length) segments.push(run.join(" "));
      run = [];
    } else run.push(`${x(i)},${y(p.value)}`);
  });
  if (run.length) segments.push(run.join(" "));
  const known = points.filter((p) => p.value !== null);
  return (
    <figure>
      <figcaption className="text-supporting font-medium text-neutral-800">
        {title} ({unit}), {points[0]!.label} to {points.at(-1)!.label}
      </figcaption>
      <div className="mt-2 flex gap-2">
        <div
          aria-hidden="true"
          className="flex flex-col justify-between text-right text-metadata text-neutral-500"
        >
          <span>{top.toLocaleString("en-US")}</span>
          <span>0</span>
        </div>
        <svg
          viewBox="0 0 600 120"
          preserveAspectRatio="none"
          role="img"
          aria-label={`${title}. Latest: ${known.at(-1) ? `${known.at(-1)!.value} on ${known.at(-1)!.label}` : "no value"}.`}
          className="h-32 w-full text-brand-600"
        >
          <line x1="0" x2="600" y1="112" y2="112" className="stroke-neutral-300" strokeWidth="1" />
          <line x1="0" x2="600" y1="8" y2="8" className="stroke-neutral-200" strokeWidth="1" />
          {segments.map((s) => (
            <polyline
              key={s}
              points={s}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {points.map((p, i) =>
            p.value === null ? null : (
              <g key={`${p.label}-${i}`}>
                <line
                  x1={x(i)}
                  x2={x(i)}
                  y1={y(p.value)}
                  y2={y(p.value)}
                  stroke="currentColor"
                  strokeWidth="9"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
                <rect x={x(i) - 12} width="24" y="0" height="120" fill="transparent">
                  <title>{`${p.label}: ${p.value.toLocaleString("en-US")} ${unit}`}</title>
                </rect>
              </g>
            ),
          )}
        </svg>
      </div>
      <details className="mt-2">
        <summary className="cursor-pointer text-supporting font-medium text-brand-700">
          Show the numbers
        </summary>
        <Table
          label={title}
          head={["Date", unit[0]!.toUpperCase() + unit.slice(1)]}
          rows={points.map((p) => [p.label, p.value ?? "No value"])}
        />
      </details>
    </figure>
  );
}
