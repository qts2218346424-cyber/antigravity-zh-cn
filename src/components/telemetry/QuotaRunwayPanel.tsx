import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRightLeft,
  BatteryCharging,
  Clock,
  Flame,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type {
  AccountQuotaRunwaySummary,
  QuotaRunwayReport,
  QuotaWindowRunway,
} from '../../types/telemetry';
import {
  formatCompactTokens,
  formatDurationSec,
  getRunwayBadgeMeta,
} from '../../utils/telemetryFormat';

interface QuotaRunwayPanelProps {
  report: QuotaRunwayReport;
}

const WindowCard: React.FC<{ title: string; win?: QuotaWindowRunway | null }> = ({
  title,
  win,
}) => {
  if (!win) {
    return (
      <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 p-5">
        <div className="text-sm font-semibold text-gray-800 dark:text-gray-100">{title}</div>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
          当前账号尚未拉取到此窗口的配额快照，请在账号管理页刷新配额后查看。
        </p>
      </div>
    );
  }

  const badge = getRunwayBadgeMeta(win.runway_status);

  return (
    <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md p-5 shadow-sm space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-xs text-gray-500 dark:text-gray-400">{win.group_name}</div>
          <h3 className="text-base font-bold text-gray-900 dark:text-white mt-0.5">{title}</h3>
        </div>
        <span
          className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${badge.badgeClass}`}
        >
          {badge.label}
        </span>
      </div>

      <div>
        <div className="flex items-baseline justify-between text-xs mb-1.5">
          <span className="text-gray-500 dark:text-gray-400">剩余配额比例</span>
          <span className="text-xl font-bold text-gray-900 dark:text-white tabular-nums">
            {win.remaining_pct.toFixed(1)}%
          </span>
        </div>
        <div className="h-2.5 rounded-full bg-gray-100 dark:bg-white/10 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${badge.barClass}`}
            style={{ width: `${Math.min(100, Math.max(0, win.remaining_pct))}%` }}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 text-xs">
        <div className="rounded-xl bg-gray-50/90 dark:bg-white/5 px-3 py-2">
          <div className="text-[11px] text-gray-500 dark:text-gray-400">距离官方重置</div>
          <div className="font-semibold text-gray-900 dark:text-gray-100 mt-0.5 tabular-nums">
            {formatDurationSec(win.seconds_until_reset)}
          </div>
        </div>
        <div className="rounded-xl bg-gray-50/90 dark:bg-white/5 px-3 py-2">
          <div className="text-[11px] text-gray-500 dark:text-gray-400">预计可撑耗时</div>
          <div className="font-semibold text-gray-900 dark:text-gray-100 mt-0.5 tabular-nums">
            {win.estimated_exhaust_seconds !== null && win.estimated_exhaust_seconds !== undefined
              ? formatDurationSec(win.estimated_exhaust_seconds)
              : '样本累积中'}
          </div>
        </div>
        <div className="rounded-xl bg-gray-50/90 dark:bg-white/5 px-3 py-2">
          <div className="text-[11px] text-gray-500 dark:text-gray-400">近期消耗速率</div>
          <div className="font-semibold text-gray-900 dark:text-gray-100 mt-0.5 tabular-nums">
            {win.tokens_per_hour > 0 ? `${formatCompactTokens(win.tokens_per_hour)}/h` : '--'}
          </div>
        </div>
        <div className="rounded-xl bg-gray-50/90 dark:bg-white/5 px-3 py-2">
          <div className="text-[11px] text-gray-500 dark:text-gray-400">估算剩余 Token</div>
          <div className="font-semibold text-gray-900 dark:text-gray-100 mt-0.5 tabular-nums">
            {win.estimated_remaining_tokens !== null && win.estimated_remaining_tokens !== undefined
              ? formatCompactTokens(win.estimated_remaining_tokens)
              : '--'}
          </div>
        </div>
      </div>

      <div className="rounded-xl bg-slate-100/80 dark:bg-white/[0.04] px-3 py-2 text-xs text-gray-700 dark:text-gray-300 leading-relaxed">
        {win.advice}
      </div>
    </div>
  );
};

export const QuotaRunwayPanel: React.FC<QuotaRunwayPanelProps> = ({ report }) => {
  const navigate = useNavigate();
  const current: AccountQuotaRunwaySummary | null | undefined = report.current;

  return (
    <div className="space-y-4">
      {/* 当前账号头部概览 */}
      <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <BatteryCharging className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-gray-500 dark:text-gray-400">当前激活账号</div>
            <div className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <span>{current?.email || report.current_account_email || '未检测到激活账号'}</span>
              {current?.subscription_tier && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-500/15 text-sky-600 dark:text-sky-300">
                  {current.subscription_tier}
                </span>
              )}
            </div>
          </div>
        </div>

        {current && (
          <div className="flex flex-wrap items-center gap-3 text-xs text-gray-600 dark:text-gray-300">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-white/5 tabular-nums">
              <Flame className="w-3.5 h-3.5 text-amber-500" />1 小时消耗 {formatCompactTokens(current.burn_tokens_1h)}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-white/5 tabular-nums">
              <Clock className="w-3.5 h-3.5 text-sky-500" />5 小时消耗 {formatCompactTokens(current.burn_tokens_5h)}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-white/5 tabular-nums">
              24 小时消耗 {formatCompactTokens(current.burn_tokens_24h)}
            </span>
          </div>
        )}
      </div>

      {/* 5H + 7D 双窗口续航卡片 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <WindowCard title="5H 滚动短窗续航" win={current?.window_5h} />
        <WindowCard title="7D 周周期配额续航" win={current?.window_7d} />
      </div>

      {/* 推荐备用健康账号 */}
      <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md p-4 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              高余量健康备用账号推荐
            </h3>
          </div>
          <button
            type="button"
            onClick={() => navigate('/accounts')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            前往账号管理切换
          </button>
        </div>

        {report.recommended_backups.length === 0 ? (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            暂无其他可用备用账号，当前账号池仅包含此账号或尚未导入其他账号。
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {report.recommended_backups.map((acc) => {
              const badge = getRunwayBadgeMeta(acc.overall_status);
              return (
                <div
                  key={acc.account_id}
                  className="rounded-xl border border-gray-200/60 dark:border-white/10 bg-gray-50/70 dark:bg-white/[0.03] p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-gray-900 dark:text-white truncate">
                      {acc.email}
                    </span>
                    {acc.subscription_tier && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-500/15 text-sky-600 dark:text-sky-300">
                        {acc.subscription_tier}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between text-xs text-gray-600 dark:text-gray-300 tabular-nums">
                    <span>
                      5H: {acc.window_5h ? `${acc.window_5h.remaining_pct.toFixed(0)}%` : '--'}
                    </span>
                    <span>
                      7D: {acc.window_7d ? `${acc.window_7d.remaining_pct.toFixed(0)}%` : '--'}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] border ${badge.badgeClass}`}>
                      {badge.label}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 全池账号健康总览 */}
      {report.accounts.length > 0 && (
        <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md p-4 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
            <Users className="w-4 h-4 text-sky-500" />
            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              账号池双窗口配额总览（共 {report.accounts.length} 个正常账号）
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-gray-200/70 dark:border-white/10 text-gray-500 dark:text-gray-400">
                  <th className="py-2.5 px-3 font-semibold">账号</th>
                  <th className="py-2.5 px-3 font-semibold">等级</th>
                  <th className="py-2.5 px-3 font-semibold text-right">5H 剩余</th>
                  <th className="py-2.5 px-3 font-semibold text-right">7D 剩余</th>
                  <th className="py-2.5 px-3 font-semibold text-right">24H 消耗</th>
                  <th className="py-2.5 px-3 font-semibold text-center">综合状态</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200/50 dark:divide-white/5">
                {report.accounts.map((acc) => {
                  const badge = getRunwayBadgeMeta(acc.overall_status);
                  return (
                    <tr key={acc.account_id} className="hover:bg-gray-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-2.5 px-3 font-medium text-gray-900 dark:text-gray-100">
                        {acc.email}
                        {acc.is_current && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 text-[10px]">
                            当前
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-gray-500 dark:text-gray-400">
                        {acc.subscription_tier || '--'}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {acc.window_5h ? `${acc.window_5h.remaining_pct.toFixed(1)}%` : '--'}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {acc.window_7d ? `${acc.window_7d.remaining_pct.toFixed(1)}%` : '--'}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {formatCompactTokens(acc.burn_tokens_24h)}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] border ${badge.badgeClass}`}>
                          {badge.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
