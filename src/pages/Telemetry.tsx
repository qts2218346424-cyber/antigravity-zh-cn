import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BatteryCharging,
  Gauge,
  Layers,
  Radio,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { showToast } from '../components/common/ToastContainer';
import { ContextInspectorPanel } from '../components/telemetry/ContextInspectorPanel';
import { ModelSpeedPanel } from '../components/telemetry/ModelSpeedPanel';
import { QuotaRunwayPanel } from '../components/telemetry/QuotaRunwayPanel';
import { telemetryService } from '../services/telemetryService';
import type { TelemetryOverview } from '../types/telemetry';

type TelemetryTab = 'context' | 'speed' | 'quota';

const Telemetry: React.FC = () => {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<TelemetryTab>('context');
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [days, setDays] = useState<number>(7);
  const [overview, setOverview] = useState<TelemetryOverview | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [togglingCapsule, setTogglingCapsule] = useState<boolean>(false);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const data = await telemetryService.getTelemetryOverview(selectedConvId, days);
        setOverview(data);
        if (!selectedConvId && data.active_session?.conversation_id) {
          setSelectedConvId(data.active_session.conversation_id);
        }
      } catch (err) {
        if (!silent) {
          showToast(`读取遥测数据失败: ${err}`, 'error');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedConvId, days],
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  // 页面可见时每 8 秒轻量自动刷新一次
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void loadData(true);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [loadData]);

  const handleToggleCapsule = async () => {
    if (!overview || togglingCapsule) return;
    const next = !overview.capsule_enabled;
    setTogglingCapsule(true);
    try {
      const saved = await telemetryService.setTelemetryCapsule(next);
      setOverview((prev) => (prev ? { ...prev, capsule_enabled: saved } : prev));
      if (saved && overview.agent_status !== 'patched') {
        showToast(
          '已开启顶栏胶囊，请前往「汉化与美化 → 全量汉化引擎」重注 V5 补丁后在官方客户端生效',
          'info',
        );
      } else {
        showToast(saved ? '已开启客户端顶栏实时遥测胶囊' : '已关闭客户端顶栏实时遥测胶囊', 'success');
      }
    } catch (err) {
      showToast(`切换遥测胶囊失败: ${err}`, 'error');
    } finally {
      setTogglingCapsule(false);
    }
  };

  const tabs: Array<{
    key: TelemetryTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: 'context', label: '上下文解剖', icon: Layers },
    { key: 'speed', label: '模型速度对比', icon: Gauge },
    { key: 'quota', label: '5H / 7D 配额续航', icon: BatteryCharging },
  ];

  const needPatchUpgrade =
    overview && overview.capsule_enabled && overview.agent_status !== 'patched';

  return (
    <div className="h-full w-full overflow-y-auto px-4 md:px-6 py-5">
      <div className="max-w-7xl mx-auto space-y-4 pb-8">
        {/* 页头控制区 */}
        <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/80 dark:bg-slate-900/70 backdrop-blur-md p-4 md:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-sm">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-sky-500/20 to-emerald-500/20 border border-sky-500/25 flex items-center justify-center shrink-0">
              <Radio className="w-5 h-5 text-sky-600 dark:text-sky-400" />
            </div>
            <div>
              <h1 className="text-lg md:text-xl font-bold text-gray-900 dark:text-white tracking-tight">
                上下文与遥测中心
              </h1>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                透视本地会话上下文水位与 97% 压缩线、多模型实测速度榜与 5H/7D 双窗口配额续航预测
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={togglingCapsule || !overview}
              onClick={handleToggleCapsule}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all ${
                overview?.capsule_enabled
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                  : 'bg-gray-100 dark:bg-white/5 border-gray-200 dark:border-white/10 text-gray-600 dark:text-gray-300'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  overview?.capsule_enabled ? 'bg-emerald-500 animate-pulse' : 'bg-gray-400'
                }`}
              />
              客户端顶栏胶囊：{overview?.capsule_enabled ? '已开启' : '已关闭'}
            </button>

            <button
              type="button"
              onClick={() => void loadData(false)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-sky-500 hover:bg-sky-600 text-white shadow-sm transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              刷新数据
            </button>
          </div>
        </div>

        {/* 若开启胶囊但客户端尚未打入 V5 补丁，给出友好升级入口 */}
        {needPatchUpgrade && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 shrink-0 text-amber-500" />
              <span>
                检测到官方客户端主进程钩子尚未更新至 V5 版本（当前状态：{overview.agent_status}），重注后即可在官方客户端顶栏实时显示遥测胶囊。
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                localStorage.setItem('studio:resume-tab', 'l10n');
                navigate('/studio');
              }}
              className="shrink-0 px-3 py-1 rounded-lg bg-amber-500 text-white font-semibold hover:bg-amber-600 transition-colors"
            >
              前往全量汉化引擎重注
            </button>
          </div>
        )}

        {/* 标签页导航 */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border transition-all whitespace-nowrap ${
                  active
                    ? 'bg-sky-500 text-white border-sky-500 shadow-sm'
                    : 'bg-white/75 dark:bg-slate-900/60 text-gray-600 dark:text-gray-300 border-gray-200/70 dark:border-white/10 hover:bg-white dark:hover:bg-slate-800/80'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* 面板主内容 */}
        {loading && !overview ? (
          <div className="rounded-2xl border border-gray-200/70 dark:border-white/10 bg-white/75 dark:bg-slate-900/60 p-12 text-center text-xs text-gray-500 dark:text-gray-400">
            正在聚合本地会话、速度指标与账号配额续航数据…
          </div>
        ) : overview ? (
          <>
            {activeTab === 'context' && (
              <ContextInspectorPanel
                sessions={overview.sessions}
                activeSession={overview.active_session}
                selectedConversationId={selectedConvId}
                onSelectConversation={(id) => setSelectedConvId(id)}
              />
            )}
            {activeTab === 'speed' && (
              <ModelSpeedPanel
                report={overview.speed_report}
                days={days}
                onChangeDays={(d) => setDays(d)}
              />
            )}
            {activeTab === 'quota' && <QuotaRunwayPanel report={overview.quota_runway} />}
          </>
        ) : null}
      </div>
    </div>
  );
};

export default Telemetry;
