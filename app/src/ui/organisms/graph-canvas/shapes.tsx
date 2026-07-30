import type { JSX } from "react";

import type { ConnectorMeta } from "./model";

/**
 * The legend's connector notation samples — ported 1:1 from refit-mock.html
 * (`connSampleSVG`). The per-kind node glyphs that used to live here went with
 * the 2D canvas; node shape is now the 3D solid vocabulary (solids3d.ts).
 */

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
