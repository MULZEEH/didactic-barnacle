import React from "react";

interface Props {
  growthRate: number;   // h⁻¹
  maxRate?: number;     // h⁻¹  (iJO1366 theoretical max ≈ 1.2)
  status: string;
  transitioning?: boolean;
}

/**
 * Animated SVG radial gauge displaying the current growth rate (μ, h⁻¹).
 *
 * The arc sweeps from 225° to −45° (270° range) and colour-shifts from
 * green → amber → red as the rate approaches the theoretical maximum.
 */
export const GrowthGauge: React.FC<Props> = ({
  growthRate,
  maxRate = 1.2,
  status,
  transitioning = false,
}) => {
  const fraction = Math.min(growthRate / maxRate, 1);
  const cx = 120, cy = 120, r = 90;

  // Arc geometry
  const startAngle = 225; // degrees
  const sweepRange = 270;
  const endAngle = startAngle + sweepRange * fraction;

  function polarToXY(deg: number, radius: number) {
    const rad = ((deg - 90) * Math.PI) / 180;
    return {
      x: cx + radius * Math.cos(rad),
      y: cy + radius * Math.sin(rad),
    };
  }

  function describeArc(from: number, to: number, radius: number) {
    const s = polarToXY(from, radius);
    const e = polarToXY(to, radius);
    const large = to - from > 180 ? 1 : 0;
    return `M ${s.x} ${s.y} A ${radius} ${radius} 0 ${large} 1 ${e.x} ${e.y}`;
  }

  // Colour interpolation: green → amber → red
  function arcColor(f: number) {
    if (f < 0.5) {
      const t = f / 0.5;
      return `hsl(${120 - t * 60}, 80%, 55%)`;   // green → amber
    } else {
      const t = (f - 0.5) / 0.5;
      return `hsl(${60 - t * 60}, 85%, 55%)`;    // amber → red
    }
  }

  const trackPath = describeArc(startAngle, startAngle + sweepRange, r);
  const valuePath = fraction > 0.005
    ? describeArc(startAngle, endAngle, r)
    : null;

  const infeasible = status === "infeasible" || status === "error";

  return (
    <div style={{ position: "relative", display: "inline-block" }}>
      <svg
        width={240}
        height={220}
        viewBox="0 0 240 240"
        style={{ filter: infeasible ? "grayscale(0.8)" : "none", transition: "filter 0.5s" }}
      >
        <defs>
          <filter id="glow">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Track arc */}
        <path
          d={trackPath}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth={14}
          strokeLinecap="round"
        />

        {/* Value arc */}
        {valuePath && (
          <path
            d={valuePath}
            fill="none"
            stroke={arcColor(fraction)}
            strokeWidth={14}
            strokeLinecap="round"
            filter="url(#glow)"
            style={{ transition: "stroke 0.6s ease, d 0.3s ease" }}
          />
        )}

        {/* Tick marks */}
        {[0, 0.25, 0.5, 0.75, 1.0].map((f) => {
          const angle = startAngle + sweepRange * f;
          const inner = polarToXY(angle, r - 12);
          const outer = polarToXY(angle, r + 2);
          return (
            <line
              key={f}
              x1={inner.x} y1={inner.y}
              x2={outer.x} y2={outer.y}
              stroke="rgba(255,255,255,0.25)"
              strokeWidth={f === 0 || f === 1 ? 2 : 1}
            />
          );
        })}

        {/* Central readout */}
        <text
          x={cx} y={cy - 10}
          textAnchor="middle"
          fill={infeasible ? "#888" : arcColor(fraction)}
          fontSize={36}
          fontWeight={700}
          fontFamily="'JetBrains Mono', monospace"
          style={{ transition: "fill 0.6s" }}
        >
          {infeasible ? "—" : growthRate.toFixed(3)}
        </text>
        <text
          x={cx} y={cy + 18}
          textAnchor="middle"
          fill="rgba(255,255,255,0.4)"
          fontSize={11}
          fontFamily="'JetBrains Mono', monospace"
        >
          h⁻¹ (μ)
        </text>
        <text
          x={cx} y={cy + 36}
          textAnchor="middle"
          fill="rgba(255,255,255,0.25)"
          fontSize={9}
          fontFamily="ui-sans-serif, system-ui"
        >
          Growth rate
        </text>

        {/* Status badge */}
        <rect x={cx - 35} y={cy + 52} width={70} height={18} rx={9}
          fill={infeasible ? "rgba(239,68,68,0.2)" : transitioning ? "rgba(251,191,36,0.2)" : "rgba(34,197,94,0.15)"}
        />
        <text
          x={cx} y={cy + 64}
          textAnchor="middle"
          fill={infeasible ? "#ef4444" : transitioning ? "#fbbf24" : "#22c55e"}
          fontSize={9}
          fontFamily="ui-sans-serif, system-ui"
          fontWeight={600}
        >
          {infeasible ? status.toUpperCase() : transitioning ? "ADAPTING…" : "OPTIMAL"}
        </text>

        {/* Scale labels */}
        {[0, 0.5, 1.0].map((f) => {
          const angle = startAngle + sweepRange * f;
          const pos = polarToXY(angle, r - 26);
          return (
            <text key={f} x={pos.x} y={pos.y + 4}
              textAnchor="middle"
              fill="rgba(255,255,255,0.3)"
              fontSize={8}
              fontFamily="'JetBrains Mono', monospace"
            >
              {(f * maxRate).toFixed(1)}
            </text>
          );
        })}
      </svg>
    </div>
  );
};