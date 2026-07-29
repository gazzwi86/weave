import type { JSX } from "react";

import type { ConnectorMeta } from "./model";

/**
 * Per-kind canvas glyphs + typed-edge marker defs + the legend's connector
 * notation samples — ported 1:1 from refit-mock.html (`shapeSVG`, `GRAPH_DEFS`,
 * `connSampleSVG`). All paths are the mock's exact geometry.
 */

type GlyphRenderer = (c: string) => JSX.Element;

const GLYPHS: Readonly<Record<string, GlyphRenderer>> = {
  diamond: (c) => <path className="gc-shape" d="M0 -24 24 0 0 24 -24 0Z" fill={c} />,
  roundrect: (c) => (
    <rect className="gc-shape" x="-30" y="-19" width="60" height="38" rx="10" fill={c} />
  ),
  subproc: (c) => (
    <g className="gc-shape">
      <rect x="-32" y="-20" width="64" height="40" rx="9" fill={c} />
      <rect x="-7" y="6" width="14" height="11" rx="2" fill="rgba(0,0,0,.28)" />
      <path d="M0 8.5v6M-3 11.5h6" stroke="#fff" strokeWidth="1.4" />
    </g>
  ),
  ring: (c) => (
    <g className="gc-shape">
      <circle r="18" fill={c} />
      <circle r="24" fill="none" stroke={c} strokeWidth="2" opacity=".45" />
    </g>
  ),
  circle: (c) => (
    <g className="gc-shape">
      <circle r="20" fill={c} />
      <circle cx="12" cy="-14" r="5" fill={c} stroke="rgba(0,0,0,.3)" strokeWidth="1.4" />
    </g>
  ),
  shield: (c) => (
    <path
      className="gc-shape"
      d="M0 -24 20 -16v14c0 12-8.5 21-20 26-11.5-5-20-14-20-26v-14Z"
      fill={c}
    />
  ),
  hexagon: (c) => (
    <path className="gc-shape" d="M-13 -22h26l13 22-13 22h-26l-13-22Z" fill={c} />
  ),
  roundsquare: (c) => (
    <rect className="gc-shape" x="-21" y="-21" width="42" height="42" rx="12" fill={c} />
  ),
  component: (c) => (
    <g className="gc-shape">
      <rect x="-22" y="-20" width="46" height="40" rx="4" fill={c} />
      <rect
        x="-29"
        y="-13"
        width="14"
        height="8"
        rx="2"
        fill={c}
        stroke="rgba(0,0,0,.32)"
        strokeWidth="1.4"
      />
      <rect
        x="-29"
        y="3"
        width="14"
        height="8"
        rx="2"
        fill={c}
        stroke="rgba(0,0,0,.32)"
        strokeWidth="1.4"
      />
    </g>
  ),
  chevron: (c) => (
    <path className="gc-shape" d="M-24 -17h30l15 17-15 17h-30l10-17Z" fill={c} />
  ),
  pill: (c) => (
    <rect className="gc-shape" x="-27" y="-14" width="54" height="28" rx="14" fill={c} />
  ),
  box3d: (c) => (
    <g className="gc-shape">
      <path d="M-20 -12 -12 -20H20V12L12 20H-20Z" fill={c} />
      <path
        d="M-20 -12H12V20M12 -12 20 -20M-20 -12 -12 -20"
        fill="none"
        stroke="rgba(0,0,0,.3)"
        strokeWidth="1.4"
      />
    </g>
  ),
  doc: (c) => (
    <g className="gc-shape">
      <path d="M-15 -21h20l11 11v31h-31Z" fill={c} />
      <path d="M5 -21v11h11" fill="none" stroke="rgba(0,0,0,.3)" strokeWidth="1.4" />
    </g>
  ),
  cylinder: (c) => (
    <g className="gc-shape">
      <path d="M-19 -13v26c0 5 8.5 8.5 19 8.5s19-3.5 19-8.5v-26" fill={c} />
      <ellipse cy="-13" rx="19" ry="7.5" fill={c} stroke="rgba(0,0,0,.25)" />
    </g>
  ),
  parallelogram: (c) => (
    <path className="gc-shape" d="M-16 -13h38l-10 26h-38Z" fill={c} />
  ),
  cube: (c) => (
    <g className="gc-shape">
      <path d="M-16 -8 0 -18 16 -8v16L0 18 -16 8Z" fill={c} />
      <path
        d="M-16 -8 0 2l16 -10M0 2v16"
        fill="none"
        stroke="rgba(0,0,0,.3)"
        strokeWidth="1.4"
      />
    </g>
  ),
  tag: (c) => (
    <g className="gc-shape">
      <path d="M-24 -12h32l14 12-14 12h-32Z" fill={c} />
      <circle cx="-16" cy="0" r="3" fill="rgba(0,0,0,.35)" />
    </g>
  ),
};

const FALLBACK_GLYPH: GlyphRenderer = (c) => (
  <circle className="gc-shape" r="18" fill={c} />
);

/** The glyph for one kind, centred on the origin of the surrounding <g>. */
export function NodeGlyph({
  shape,
  color,
}: Readonly<{ shape: string; color: string }>): JSX.Element {
  const render = GLYPHS[shape] as GlyphRenderer | undefined;
  return (render ?? FALLBACK_GLYPH)(color);
}

/** Typed-edge arrowheads/tails — referenced as `url(#gc-mk-*)` (mock GRAPH_DEFS). */
export function MarkerDefs(): JSX.Element {
  return (
    <defs>
      <marker
        id="gc-mk-arrow"
        viewBox="0 0 10 10"
        refX="8.5"
        refY="5"
        markerWidth="7"
        markerHeight="7"
        orient="auto-start-reverse"
      >
        <path d="M0 0 10 5 0 10Z" fill="#5A6B8C" />
      </marker>
      <marker
        id="gc-mk-open"
        viewBox="0 0 10 10"
        refX="8.5"
        refY="5"
        markerWidth="8"
        markerHeight="8"
        orient="auto-start-reverse"
      >
        <path d="M1 1 9 5 1 9" fill="none" stroke="#5A6B8C" strokeWidth="1.6" />
      </marker>
      <marker
        id="gc-mk-hollow"
        viewBox="0 0 10 10"
        refX="8.5"
        refY="5"
        markerWidth="8"
        markerHeight="8"
        orient="auto-start-reverse"
      >
        <path d="M1 1 9 5 1 9Z" fill="#101828" stroke="#5A6B8C" strokeWidth="1.2" />
      </marker>
      <marker
        id="gc-mk-dot"
        viewBox="0 0 10 10"
        refX="5"
        refY="5"
        markerWidth="6"
        markerHeight="6"
      >
        <circle cx="5" cy="5" r="3.4" fill="#5A6B8C" />
      </marker>
      <marker
        id="gc-mk-diamond"
        viewBox="0 0 12 10"
        refX="6"
        refY="5"
        markerWidth="9"
        markerHeight="8"
        orient="auto-start-reverse"
      >
        <path d="M0 5 6 1 12 5 6 9Z" fill="#5A6B8C" />
      </marker>
    </defs>
  );
}

const SAMPLE_INK = "#7E8CA8";

/** Legend notation sample for one connector — line style + marker forms. */
export function ConnectorSample({
  connector,
  width = 26,
}: Readonly<{ connector: ConnectorMeta; width?: number }>): JSX.Element {
  const y = 4;
  const x2 = width - (connector.markerEnd === "" ? 2 : 8);
  return (
    <svg
      className="shrink-0"
      width={width}
      height="9"
      viewBox={`0 0 ${String(width)} 9`}
      aria-hidden
    >
      <line
        x1={connector.markerStart === "" ? 1 : 8}
        y1={y}
        x2={x2}
        y2={y}
        stroke={SAMPLE_INK}
        strokeWidth="1.6"
        strokeDasharray={connector.dash === "" ? undefined : connector.dash}
      />
      {connector.markerStart === "dot" && (
        <circle cx="4" cy={y} r="2.6" fill={SAMPLE_INK} />
      )}
      {connector.markerStart === "diamond" && (
        <path
          d={`M0 ${String(y)} 4 ${String(y - 3)} 8 ${String(y)} 4 ${String(y + 3)}Z`}
          fill={SAMPLE_INK}
        />
      )}
      {connector.markerEnd === "arrow" && (
        <path
          d={`M${String(x2)} ${String(y - 3.4)} ${String(width - 1)} ${String(y)} ${String(x2)} ${String(y + 3.4)}Z`}
          fill={SAMPLE_INK}
        />
      )}
      {connector.markerEnd === "open" && (
        <path
          d={`M${String(x2)} ${String(y - 3.4)} ${String(width - 1)} ${String(y)} ${String(x2)} ${String(y + 3.4)}`}
          fill="none"
          stroke={SAMPLE_INK}
          strokeWidth="1.4"
        />
      )}
      {connector.markerEnd === "hollow" && (
        <path
          d={`M${String(x2)} ${String(y - 3.4)} ${String(width - 1)} ${String(y)} ${String(x2)} ${String(y + 3.4)}Z`}
          fill="none"
          stroke={SAMPLE_INK}
          strokeWidth="1.2"
        />
      )}
    </svg>
  );
}

/** The glossary book glyph drawn inside term badges (mock BOOK_GLYPH). */
export function BookGlyph(): JSX.Element {
  return (
    <path
      d="M-3.4 -2.6c1.2-1 2.4-1 3.4-.4 1-.6 2.2-.6 3.4.4v5.4c-1.2-.8-2.4-.8-3.4-.2-1-.6-2.2-.6-3.4.2Z M0 -3 v5.4"
      fill="none"
      strokeWidth="1.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}
