import React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { GrowthHistoryPoint } from "../types";

interface Props {
  history: GrowthHistoryPoint[];
}

export const GrowthChart: React.FC<Props> = ({ history }) => {
  const max = Math.max(...history.map((h) => h.growth_rate), 1.2);

  return (
    <div style={{ width: "100%", height: 160 }}>
      <ResponsiveContainer>
        <AreaChart data={history} margin={{ top: 4, right: 8, bottom: 0, left: -20 }}>
          <defs>
            <linearGradient id="growthGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%"  stopColor="#22c55e" stopOpacity={0.35} />
              <stop offset="95%" stopColor="#22c55e" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="rgba(255,255,255,0.05)"
            vertical={false}
          />
          <XAxis
            dataKey="t"
            tickFormatter={(v: number) => `${v.toFixed(0)}s`}
            stroke="rgba(255,255,255,0.2)"
            tick={{ fill: "rgba(255,255,255,0.3)", fontSize: 10 }}
            tickLine={false}
          />
          <YAxis
            domain={[0, max * 1.1]}
            tickFormatter={(v: number) => v.toFixed(2)}
            stroke="rgba(255,255,255,0.2)"
            tick={{ fill: "rgba(255,255,255,0.3)", fontSize: 10 }}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{
              background: "rgba(10,15,28,0.95)",
              border: "1px solid rgba(34,197,94,0.25)",
              borderRadius: 8,
              fontSize: 12,
              color: "#e2e8f0",
            }}
            formatter={(v: number) => [`${v.toFixed(4)} h⁻¹`, "μ"]}
            labelFormatter={(t: number) => `t = ${t.toFixed(1)} s`}
          />
          <Area
            type="monotone"
            dataKey="growth_rate"
            stroke="#22c55e"
            strokeWidth={2}
            fill="url(#growthGrad)"
            dot={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
};