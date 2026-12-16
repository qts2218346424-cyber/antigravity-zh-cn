import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  Clock,
  Cpu,
  Database,
  Layers,
  Sparkles,
  Zap,
} from 'lucide-react';
import type {
  ContextTurnPoint,
  LocalSessionSummary,
  SessionContextDetail,
} from '../../types/telemetry';
import {
  formatCompactTokens,
  formatCountdown,
  getCompactWarningLevel,
} from '../../utils/telemetryFormat';

interface ContextInspectorPanelProps {
  sessions: LocalSessionSummary[];
  activeSession?: SessionContextDetail | null;
  selectedConversationId: string | null;
  onSelectConversation: (id: string) => void;
}

export const ContextInspectorPanel: React.FC<ContextInspectorPanelProps> = ({
  sessions,
  activeSession,
  selectedConversationId,
  onSelectConversation,
}) => {
  const [liveCacheSec, setLiveCacheSec] = useState<number>(0);
  const [selectedStep, setSelectedStep] = useState<number | null>(null);

  useEffect(() => {
    if (!activeSession) {
      setLiveCacheSec(0);
      return;
    }
    const computeRemain = () => {
      const elapsed = Math.max(0, Math.floor((Date.now() - activeSession.updated_at_ms) / 1000));
      return Math.max(0, 300 - elapsed);
    };
    setLiveCacheSec(computeRemain());
    const timer = window.setInterval(() => {
      setLiveCacheSec(computeRemain());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeSession?.conversation_id, activeSession?.updated_at_ms]);

  useEffect(() => {
    if (activeSession && activeSession.turns.length > 0) {
      setSelectedStep(activeSession.turns[activeSession.turns.length - 1].step_index);
    } else {
      setSelectedStep(null);
    }
  }, [activeSession?.conversation_id, activeSession?.turns.length]);

  const selectedTurn: ContextTurnPoint | null = useMemo(() => {
    if (!activeSession || activeSession.turns.length === 0) return null;
    return (
      activeSession.turns.find((t) => t.step_index === selectedStep) ||
      activeSession.turns[activeSession.turns.length - 1]
    );
  }, [activeSession, selectedStep]);

  const chartData = useMemo(() => {
    if (!activeSession) return [];
    return activeSession.turns.map((t, idx) => ({
      name: `#${t.step_index || idx + 1}`,
      step_index: t.step_index,
      input_tokens: t.input_tokens,
      cache_read_tokens: t.cache_read_tokens,
      output_tokens: t.output_tokens,
      est_tps: t.est_tps ?? null,
    }));
  }, [activeSession]);

  const compositionSegments = useMemo(() => {
    if (!activeSession) return [];
    const { cached_tokens, uncached_input_tokens, thinking_est_tokens, output_tokens } =
      activeSession.composition;
    const total = Math.max(
      1,
      cached_tokens + uncached_input_tokens + thinking_est_tokens + output_tokens,
    );
    return [
      {
        key: 'cached',
        label: '缓存命中上下文',
        value: cached_tokens,
        pct: (cached_tokens / total) * 100,
        colorClass: 'bg-emerald-500',
        dotClass: 'bg-emerald-500',
      },
      {
        key: 'uncached',
        label: '新增/未缓存输入',
        value: uncached_input_tokens,
        pct: (uncached_input_tokens / total) * 100,
        colorClass: 'bg-sky-500',
        dotClass: 'bg-sky-500',
      },
      {
        key: 'thinking',
        label: '深度思考推演（估算）',
        value: thinking_est_tokens,
        pct: (thinking_est_tokens / total) * 100,
        colorClass: 'bg-amber-500',
        dotClass: 'bg-amber-500',
      },
      {
        key: 'output',
        label: '模型正文输出',
        value: output_tokens,
        pct: (output_tokens / total) * 100,
        colorClass: 'bg-indigo-500',
        dotClass: 'bg-indigo-500',
      },
    ];
  }, [activeSession]);

  if (!activeSession) {
    return (
      <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/75 dark:bg-slate-900/60 backdrop-blur-md p-8 text-center">
        <Database className="w-10 h-10 mx-auto text-slate-400 mb-3" />
        <h3 className="text-base font-semibold text-gray-800 dark:text-gray-100">
          暂未发现本地 Antigravity 会话记录
        </h3>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1.5 max-w-md mx-auto leading-relaxed">
          在 Antigravity 客户端发起任意对话后，此处将自动读取本地 transcript 日志并展示实时上下文水位、97% 压缩警戒线、5 分钟缓存倒计时与逐轮流谱解剖。
        </p>
      </div>
    );
  }

  const warnMeta = getCompactWarningLevel(activeSession.context_usage_pct);
  const cacheActive = liveCacheSec > 0;

  return (
    <div className="space-y-4">
      {/* 会话选择器与基本信息栏 */}
      <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-9 h-9 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
              当前解剖会话
            </div>
            <select
              aria-label="选择本地会话"
              value={selectedConversationId || activeSession.conversation_id}
              onChange={(e) => onSelectConversation(e.target.value)}
              className="mt-0.5 w-full max-w-xl bg-transparent text-sm font-semibold text-gray-900 dark:text-gray-100 border border-gray-200/80 dark:border-white/10 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
            >
              {sessions.length > 0 ? (
                sessions.map((s) => (
                  <option
                    key={s.conversation_id}
                    value={s.conversation_id}
                    className="bg-white dark:bg-slate-900 text-gray-900 dark:text-gray-100"
                  >
                    {s.title} · {s.context_usage_pct.toFixed(1)}% ({s.turn_count} 轮)
                  </option>
                ))
              ) : (
                <option value={activeSession.conversation_id}>
                  {activeSession.title}
                </option>
              )}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-white/5 text-gray-700 dark:text-gray-200 font-medium border border-gray-200/60 dark:border-white/10">
            <Cpu className="w-3.5 h-3.5 text-sky-500" />
            {activeSession.model}
          </span>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-white/5 text-gray-600 dark:text-gray-300 border border-gray-200/60 dark:border-white/10">
            窗口上限 {formatCompactTokens(activeSession.context_limit)}
          </span>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-white/5 text-gray-600 dark:text-gray-300 border border-gray-200/60 dark:border-white/10">
            有效轮次 {activeSession.turn_count}
          </span>
        </div>
      </div>

      {/* 四大核心遥测指标卡片 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
            <span>上下文窗口占用</span>
            <span className={`font-semibold ${warnMeta.textClass}`}>{warnMeta.label}</span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-gray-900 dark:text-white tabular-nums">
              {activeSession.context_usage_pct.toFixed(1)}%
            </span>
            <span className="text-xs text-gray-500 dark:text-gray-400 tabular-nums">
              {formatCompactTokens(activeSession.current_context_tokens)} /{' '}
              {formatCompactTokens(activeSession.context_limit)}
            </span>
          </div>
          <div className="mt-2.5 h-2 rounded-full bg-gray-100 dark:bg-white/10 overflow-hidden relative">
            <div
              className={`h-full rounded-full transition-all duration-300 ${warnMeta.barClass}`}
              style={{ width: `${Math.min(100, activeSession.context_usage_pct)}%` }}
            />
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-rose-500/70"
              style={{ left: '97%' }}
              title="97% 自动压缩线"
            />
          </div>
          <div className="mt-2 text-[11px] text-gray-500 dark:text-gray-400 flex items-center justify-between">
            <span>距 97% 压缩线余量</span>
            <span className="font-semibold text-gray-700 dark:text-gray-200 tabular-nums">
              {formatCompactTokens(activeSession.remaining_before_compact)} tokens
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
            <span>5 分钟缓存保活倒计时</span>
            <Clock className={`w-3.5 h-3.5 ${cacheActive ? 'text-emerald-500' : 'text-gray-400'}`} />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold tabular-nums ${
                cacheActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400'
              }`}
            >
              {formatCountdown(liveCacheSec)}
            </span>
            <span className="text-xs text-gray-500 dark:text-gray-400">
              {cacheActive ? '缓存热保持中' : '缓存已冷却'}
            </span>
          </div>
          <p className="mt-3 text-[11px] text-gray-500 dark:text-gray-400 leading-relaxed">
            {cacheActive
              ? '在此倒计时归零前继续提问可高概率命中提示词缓存，显著降低 TTFT 与开销。'
              : '已超过 5 分钟静默期，下一轮请求可能需要重建 KV 缓存前缀。'}
          </p>
        </div>

        <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
            <span>本轮缓存命中率</span>
            <Sparkles className="w-3.5 h-3.5 text-teal-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-gray-900 dark:text-white tabular-nums">
              {activeSession.cache_hit_rate_pct.toFixed(1)}%
            </span>
            <span className="text-xs text-gray-500 dark:text-gray-400 tabular-nums">
              命中 {formatCompactTokens(activeSession.cache_read_tokens)}
            </span>
          </div>
          <div className="mt-3 text-[11px] text-gray-500 dark:text-gray-400 flex items-center justify-between">
            <span>累计命中缓存</span>
            <span className="font-medium text-gray-700 dark:text-gray-200 tabular-nums">
              {formatCompactTokens(activeSession.total_cache_read_tokens)}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
            <span>最近输出与估算流速</span>
            <Zap className="w-3.5 h-3.5 text-amber-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-gray-900 dark:text-white tabular-nums">
              {activeSession.last_est_tps ? `${activeSession.last_est_tps.toFixed(1)}` : '--'}
            </span>
            <span className="text-xs text-gray-500 dark:text-gray-400">tok/s</span>
          </div>
          <div className="mt-3 text-[11px] text-gray-500 dark:text-gray-400 flex items-center justify-between">
            <span>最新单步输出 / 会话总输出</span>
            <span className="font-medium text-gray-700 dark:text-gray-200 tabular-nums">
              {formatCompactTokens(activeSession.last_output_tokens)} /{' '}
              {formatCompactTokens(activeSession.total_output_tokens)}
            </span>
          </div>
        </div>
      </div>

      {/* 上下文构成解剖占比条 */}
      <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md p-4 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-sky-500" />
            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              最新轮次上下文构成解剖
            </h3>
          </div>
          {activeSession.context_usage_pct >= 85 && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400">
              <AlertTriangle className="w-3.5 h-3.5" />
              建议适时新建会话或整理交接上下文
            </span>
          )}
        </div>

        <div className="h-3.5 rounded-full overflow-hidden bg-gray-100 dark:bg-white/10 flex">
          {compositionSegments.map((seg) => (
            <div
              key={seg.key}
              className={`${seg.colorClass} h-full transition-all duration-300`}
              style={{ width: `${Math.max(seg.value > 0 ? 1.5 : 0, seg.pct)}%` }}
              title={`${seg.label}: ${formatCompactTokens(seg.value)} (${seg.pct.toFixed(1)}%)`}
            />
          ))}
        </div>

        <div className="mt-3 grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {compositionSegments.map((seg) => (
            <div
              key={seg.key}
              className="rounded-xl bg-gray-50/90 dark:bg-white/5 px-3 py-2 border border-gray-200/50 dark:border-white/5 flex items-center justify-between"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${seg.dotClass}`} />
                <span className="text-xs text-gray-600 dark:text-gray-300 truncate">{seg.label}</span>
              </div>
              <span className="text-xs font-semibold text-gray-900 dark:text-gray-100 tabular-nums ml-2">
                {formatCompactTokens(seg.value)}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 请求流谱曲线与轮次明细 */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-7 rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md p-4 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                逐轮上下文增长流谱
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                红色虚线为 97% 自动压缩线（{formatCompactTokens(activeSession.compact_line_tokens)}）
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="agzhCtxInput" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0ea5e9" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="agzhCtxCache" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                  tickFormatter={(v) => formatCompactTokens(Number(v))}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'rgba(15, 23, 42, 0.92)',
                    borderColor: 'rgba(148, 163, 184, 0.25)',
                    borderRadius: '10px',
                    fontSize: '12px',
                    color: '#f8fafc',
                  }}
                  formatter={(value: unknown, name?: string) => [
                    formatCompactTokens(Number(value)),
                    name === 'input_tokens' ? '总上下文输入' : '缓存命中部分',
                  ]}
                />
                <ReferenceLine
                  y={activeSession.compact_line_tokens}
                  stroke="#f43f5e"
                  strokeDasharray="4 4"
                />
                <Area
                  type="monotone"
                  dataKey="input_tokens"
                  stroke="#0ea5e9"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#agzhCtxInput)"
                />
                <Area
                  type="monotone"
                  dataKey="cache_read_tokens"
                  stroke="#10b981"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#agzhCtxCache)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-5 rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md p-4 shadow-sm flex flex-col">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              步进明细（点击单步聚焦）
            </h3>
            {selectedTurn && (
              <span className="text-[11px] text-sky-600 dark:text-sky-400 font-medium">
                已选步骤 #{selectedTurn.step_index}
              </span>
            )}
          </div>
          <div className="flex-1 max-h-56 overflow-y-auto space-y-1.5 pr-1">
            {[...activeSession.turns].reverse().map((turn) => {
              const active = selectedTurn?.step_index === turn.step_index;
              return (
                <button
                  key={`${turn.step_index}-${turn.created_at_ms}`}
                  type="button"
                  onClick={() => setSelectedStep(turn.step_index)}
                  className={`w-full text-left px-3 py-2 rounded-xl border transition-all text-xs flex items-center justify-between gap-2 ${
                    active
                      ? 'border-sky-500/60 bg-sky-500/10 text-gray-900 dark:text-white'
                      : 'border-gray-200/60 dark:border-white/5 bg-gray-50/70 dark:bg-white/[0.03] text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono font-semibold text-sky-600 dark:text-sky-400">
                      #{turn.step_index}
                    </span>
                    <span className="truncate">{turn.model}</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 tabular-nums">
                    <span>输入 {formatCompactTokens(turn.input_tokens)}</span>
                    <span className="text-emerald-600 dark:text-emerald-400">
                      命中 {turn.cache_hit_rate_pct.toFixed(0)}%
                    </span>
                    <span className="text-gray-500 dark:text-gray-400">
                      {turn.est_tps ? `${turn.est_tps.toFixed(1)} t/s` : `出 ${turn.output_tokens}`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
