"use client";

import * as React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatINR } from "@/lib/finance/money";

const CHART_COLORS = [
  "#0f766e",
  "#0284c7",
  "#d97706",
  "#7c3aed",
  "#db2777",
  "#059669",
  "#dc2626",
  "#475569",
];

export function ProfitGrowthChart({
  data,
}: {
  data: Array<{ date: string; netProfit: number; accumulatedProfit: number }>;
}) {
  if (data.length === 0) {
    return (
      <div className="h-64 flex items-center justify-center text-sm text-muted-foreground">
        Finalize your first daily report to see profit growth trends.
      </div>
    );
  }

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="profitGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#0f766e" stopOpacity={0.35} />
              <stop offset="95%" stopColor="#0f766e" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.5} />
          <XAxis dataKey="date" tick={{ fontSize: 12 }} />
          <YAxis
            tick={{ fontSize: 11 }}
            tickFormatter={(v) => `₹${Number(v).toLocaleString("en-IN")}`}
          />
          <Tooltip
            formatter={(value: unknown, name: unknown) => [
              formatINR(Number(value)),
              name === "accumulatedProfit" ? "Accumulated Profit" : "Daily Net Profit",
            ]}
          />
          <Area
            type="monotone"
            dataKey="accumulatedProfit"
            stroke="#0f766e"
            strokeWidth={2.5}
            fill="url(#profitGradient)"
          />
          <Area
            type="monotone"
            dataKey="netProfit"
            stroke="#0284c7"
            strokeWidth={2}
            fillOpacity={0}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ExpenseCategoryChart({
  data,
}: {
  data: Array<{ category: string; amount: number }>;
}) {
  if (data.length === 0) {
    return (
      <div className="h-64 flex items-center justify-center text-sm text-muted-foreground">
        No expenses recorded this month yet.
      </div>
    );
  }

  return (
    <div className="h-64 w-full flex flex-col sm:flex-row items-center gap-4">
      <div className="h-52 w-full sm:w-1/2">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="amount"
              nameKey="category"
              cx="50%"
              cy="50%"
              innerRadius={45}
              outerRadius={78}
              paddingAngle={3}
            >
              {data.map((entry, idx) => (
                <Cell
                  key={entry.category}
                  fill={CHART_COLORS[idx % CHART_COLORS.length]}
                />
              ))}
            </Pie>
            <Tooltip formatter={(value: unknown) => formatINR(Number(value))} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="w-full sm:w-1/2 space-y-1.5 max-h-56 overflow-y-auto pr-1">
        {data.map((item, idx) => (
          <div key={item.category} className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
              />
              <span className="truncate text-foreground font-medium">{item.category}</span>
            </div>
            <span className="tabular-nums font-semibold ml-2">{formatINR(item.amount)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

