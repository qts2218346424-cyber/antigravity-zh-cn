import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Award, Gauge, Timer, TrendingUp } from 'lucide-react';
import type { ModelSpeedEntry, ModelSpeedReport } from '../../types/telemetry';
import { getStabilityMeta } from '../../utils/telemetryFormat';

interface ModelSpeedPanelProps {
  report: ModelSpeedReport;
  days: number;
  onChangeDays: (days: number) => void;
}

type RateMode = 'streaming' | 'e2e';
type StatMode = 'p50' | 'mean' | 'p90';

const LINE_COLORS = ['#10b981', '#0ea5e9', '#f59e0b', '#f43f5e', '#14b8a6'];

function pickTps(entry: ModelSpeedEntry, rateMode: RateMode, statMode: StatMode): number | null {
  const raw =
    rateMode === 'streaming'
      ? statMode === 'p50'
        ? entry.streaming_tps_p50
        : statMode === 'mean'
          ? entry.streaming_tps_mean
          : entry.streaming_tps_p90
      : statMode === 'p50'
        ? entry.e2e_tps_p50
        : statMode === 'mean'
          ? entry.e2e_tps_mean
          : entry.e2e_tps_p90;
  if (raw !== null && raw !== undefined) return raw;
  // 若纯流式尚未采集到 TTFT 差分，自动回退到端到端
  return statMode === 'p50'
    ? entry.e2e_tps_p50 ?? null
    : statMode === 'mean'
      ? entry.e2e_tps_mean ?? null
      : entry.e2e_tps_p90 ?? null;
}

function pickTtft(entry: ModelSpeedEntry, statMode: StatMode): number | null {
  if (statMode === 'p50') return entry.ttft_p50_ms ?? null;
  if (statMode === 'mean') return entry.ttft_mean_ms ?? null;
  return entry.ttft_p90_ms ?? null;
}

function formatSourceLabel(source: string): string {
  if (source === 'mixed') return '反代 + 桌面';
  if (source === 'proxy') return '本地反代';
  return '本机桌面';
}

export const ModelSpeedPanel: React.FC<ModelSpeedPanelProps> = ({
  report,
  days,
  onChangeDays,
}) => {
  const [rateMode, setRateMode] = useState<RateMode>('streaming');
  const [statMode, setStatMode] = useState<StatMode>('p50');

  const topBarData = useMemo(() => {
    return report.entries.slice(0, 8).map((entry) => ({
      name: entry.display_name.length > 20 ? `${entry.display_name.slice(0, 18)}…` : entry.display_name,
      tps: pickTps(entry, rateMode, statMode) ?? 0,
      ttft: pickTtft(entry, statMode) ?? 0,
    }));
  }, [report.entries, rateMode, statMode]);

  const ctxCurveData = useMemo(() => {
    const buckets = ['0-16K', '16-32K', '32-64K', '64-128K', '128K+'];
    const topModels = report.entries.slice(0, 4);
    return buckets.map((bucket) => {
      const row: Record<string, string | number | null> = { bucket };
      for (const m of topModels) {
        const hit = m.ctx_buckets.find((b) => b.bucket === bucket);
        row[m.display_name] = hit ? hit.avg_tps : null;
      }
      return row;
    });
  }, [report.entries]);

  const topModelsForCurve = useMemo(() => report.entries.slice(0, 4), [report.entries]);

  return (
    <div className="space-y-4">
      {/* 筛选控制条 */}
      <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-gray-500 dark:text-gray-400 mr-1">
            统计周期：
          </span>
          {[
            { value: 1, label: '今天' },
            { value: 7, label: '近 7 天' },
            { value: 14, label: '近 14 天' },
            { value: 0, label: '使用至今' },
          ].map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChangeDays(opt.value)}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                days === opt.value
                  ? 'bg-sky-500 text-white shadow-sm'
                  : 'bg-gray-100 dark:bg-white/5 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-white/10'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg bg-gray-100 dark:bg-white/5 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setRateMode('streaming')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                rateMode === 'streaming'
                  ? 'bg-white dark:bg-slate-800 text-gray-900 dark:text-white shadow-sm'
                  : 'text-gray-500 dark:text-gray-400'
              }`}
            >
              纯流式 tok/s
            </button>
            <button
              type="button"
              onClick={() => setRateMode('e2e')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                rateMode === 'e2e'
                  ? 'bg-white dark:bg-slate-800 text-gray-900 dark:text-white shadow-sm'
                  : 'text-gray-500 dark:text-gray-400'
              }`}
            >
              端到端 tok/s
            </button>
          </div>

          <div className="inline-flex rounded-lg bg-gray-100 dark:bg-white/5 p-0.5 text-xs">
            {[
              { id: 'p50' as StatMode, label: '中位数 P50' },
              { id: 'mean' as StatMode, label: '均值' },
              { id: 'p90' as StatMode, label: '慢尾 P90' },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStatMode(s.id)}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                  statMode === s.id
                    ? 'bg-white dark:bg-slate-800 text-gray-900 dark:text-white shadow-sm'
                    : 'text-gray-500 dark:text-gray-400'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 样本概览横幅 */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md p-4">
          <div className="text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between">
            <span>有效速度样本总数</span>
            <Gauge className="w-4 h-4 text-sky-500" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-gray-900 dark:text-white tabular-nums">
            {report.total_samples}
          </div>
          <div className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">
            反代实测 {report.proxy_samples} · 本机桌面推导 {report.desktop_samples}
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md p-4">
          <div className="text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between">
            <span>当前综合榜首模型</span>
            <Award className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-1.5 text-base font-bold text-gray-900 dark:text-white truncate">
            {report.entries[0]?.display_name || '暂无数据'}
          </div>
          <div className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-400">
            {report.entries[0]
              ? `综合指数 ${report.entries[0].composite_score.toFixed(1)} · ${
                  pickTps(report.entries[0], rateMode, statMode)?.toFixed(1) ?? '--'
                } tok/s`
              : '发起请求后自动录入'}
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md p-4">
          <div className="text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between">
            <span>口径说明</span>
            <Timer className="w-4 h-4 text-teal-500" />
          </div>
          <p className="mt-1.5 text-[11px] text-gray-600 dark:text-gray-300 leading-relaxed">
            纯流式速率剔除 TTFT 首字延迟后计算；500 字交卷耗时 = TTFT + 500 / 速率；ITL 为单 Token 间隔延迟。
          </p>
        </div>
      </div>

      {report.entries.length === 0 ? (
        <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 p-8 text-center">
          <TrendingUp className="w-9 h-9 mx-auto text-slate-400 mb-2" />
          <p className="text-sm font-medium text-gray-800 dark:text-gray-100">
            当前时间范围内暂无有效速度记录
          </p>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            通过本地 API 反代发起调用或在桌面客户端进行对话后，系统会自动收集 TTFT 与生成速度。
          </p>
        </div>
      ) : (
        <>
          {/* 速度排行榜表格 */}
          <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-gray-200/70 dark:border-white/10 bg-gray-50/70 dark:bg-white/[0.03] text-gray-500 dark:text-gray-400">
                    <th className="py-3 px-4 font-semibold">排名</th>
                    <th className="py-3 px-4 font-semibold">模型规格</th>
                    <th className="py-3 px-4 font-semibold">来源</th>
                    <th className="py-3 px-4 font-semibold text-right">综合指数</th>
                    <th className="py-3 px-4 font-semibold text-right">速率 tok/s</th>
                    <th className="py-3 px-4 font-semibold text-right">首字 TTFT</th>
                    <th className="py-3 px-4 font-semibold text-right">ITL 间隔</th>
                    <th className="py-3 px-4 font-semibold text-right">500 字交卷</th>
                    <th className="py-3 px-4 font-semibold text-center">稳定性</th>
                    <th className="py-3 px-4 font-semibold text-right">样本</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200/50 dark:divide-white/5">
                  {report.entries.map((entry, idx) => {
                    const tps = pickTps(entry, rateMode, statMode);
                    const ttft = pickTtft(entry, statMode);
                    const stab = getStabilityMeta(entry.stability);
                    return (
                      <tr
                        key={entry.model}
                        className="hover:bg-gray-50/80 dark:hover:bg-white/[0.03] transition-colors"
                      >
                        <td className="py-3 px-4 font-mono font-bold text-gray-700 dark:text-gray-200">
                          #{idx + 1}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-gray-900 dark:text-white">
                            {entry.display_name}
                          </div>
                          <div className="text-[11px] text-gray-400">{entry.family}</div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded-full text-[11px] bg-slate-100 dark:bg-white/10 text-gray-600 dark:text-gray-300">
                            {formatSourceLabel(entry.source)}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-sky-600 dark:text-sky-400 tabular-nums">
                          {entry.composite_score.toFixed(1)}
                        </td>
                        <td className="py-3 px-4 text-right font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {tps !== null ? tps.toFixed(1) : '--'}
                        </td>
                        <td className="py-3 px-4 text-right text-gray-700 dark:text-gray-200 tabular-nums">
                          {ttft !== null ? `${Math.round(ttft)} ms` : '--'}
                        </td>
                        <td className="py-3 px-4 text-right text-gray-600 dark:text-gray-300 tabular-nums">
                          {entry.itl_ms !== null && entry.itl_ms !== undefined
                            ? `${entry.itl_ms.toFixed(1)} ms`
                            : '--'}
                        </td>
                        <td className="py-3 px-4 text-right text-gray-700 dark:text-gray-200 tabular-nums">
                          {entry.t500_sec !== null && entry.t500_sec !== undefined
                            ? `${entry.t500_sec.toFixed(2)} s`
                            : '--'}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${stab.badgeClass}`}>
                            {stab.label}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right text-gray-500 dark:text-gray-400 tabular-nums">
                          {entry.sample_count}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* 图表双栏：模型速度柱状对比 + 长文保持率曲线 */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md p-4 shadow-sm">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-3">
                各模型生成速率横向对比（tok/s）
              </h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={topBarData} margin={{ top: 8, right: 16, left: 0, bottom: 16 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 10, fill: '#94a3b8' }}
                      interval={0}
                      angle={-15}
                      textAnchor="end"
                    />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'rgba(15, 23, 42, 0.92)',
                        borderColor: 'rgba(148, 163, 184, 0.25)',
                        borderRadius: '10px',
                        fontSize: '12px',
                        color: '#f8fafc',
                      }}
                    />
                    <Bar dataKey="tps" name="速率 tok/s" fill="#10b981" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md p-4 shadow-sm">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-3">
                不同上下文长度下的速度保持率（tok/s）
              </h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={ctxCurveData} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                    <XAxis dataKey="bucket" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'rgba(15, 23, 42, 0.92)',
                        borderColor: 'rgba(148, 163, 184, 0.25)',
                        borderRadius: '10px',
                        fontSize: '12px',
                        color: '#f8fafc',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    {topModelsForCurve.map((m, idx) => (
                      <Line
                        key={m.model}
                        type="monotone"
                        dataKey={m.display_name}
                        stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                        strokeWidth={2}
                        connectNulls
                        dot={{ r: 3 }}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
