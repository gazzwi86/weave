import { useId } from "react";

/**
 * WeaveMark — the brand "W" zigzag from the mock's `.rail-logo` / sign-out
 * card. Gradient ids are instance-unique (useId) so multiple marks can render
 * on one page without SVG id collisions.
 */
export interface WeaveMarkProps {
  /** Square size in px (mock: 26 in the rail, 44 on the sign-out card). */
  size?: number;
  className?: string;
}

const SEGMENTS = [
  { x1: 6, y1: 14, x2: 16, y2: 50, from: "#22D3EE", to: "#E879F9" },
  { x1: 16, y1: 50, x2: 32, y2: 22, from: "#E879F9", to: "#FBBF24" },
  { x1: 32, y1: 22, x2: 48, y2: 50, from: "#FBBF24", to: "#2DD4BF" },
  { x1: 48, y1: 50, x2: 58, y2: 14, from: "#2DD4BF", to: "#A3E635" },
] as const;

const NODES = [
  { cx: 6, cy: 14, fill: "#22D3EE" },
  { cx: 16, cy: 50, fill: "#E879F9" },
  { cx: 32, cy: 22, fill: "#FBBF24" },
  { cx: 48, cy: 50, fill: "#2DD4BF" },
  { cx: 58, cy: 14, fill: "#A3E635" },
] as const;

export function WeaveMark({ size = 26, className }: Readonly<WeaveMarkProps>) {
  const id = useId();
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      role="img"
      aria-label="Weave"
      className={className}
    >
      <defs>
        {SEGMENTS.map((s, i) => (
          <linearGradient
            key={s.from}
            id={`${id}-${String(i)}`}
            x1={s.x1}
            y1={s.y1}
            x2={s.x2}
            y2={s.y2}
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0" stopColor={s.from} />
            <stop offset="1" stopColor={s.to} />
          </linearGradient>
        ))}
      </defs>
      <g strokeWidth={5} strokeLinecap="round">
        {SEGMENTS.map((s, i) => (
          <line
            key={s.from}
            x1={s.x1}
            y1={s.y1}
            x2={s.x2}
            y2={s.y2}
            stroke={`url(#${id}-${String(i)})`}
          />
        ))}
      </g>
      <g>
        {NODES.map((n) => (
          <circle key={n.fill} cx={n.cx} cy={n.cy} r={5.5} fill={n.fill} />
        ))}
      </g>
    </svg>
  );
}
