import React, { useCallback, useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import {
  Film,
  FlaskConical,
  Heart,
  Languages,
  Palette,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { showToast } from '../../components/common/ToastContainer';
import { studioService } from '../../services/studioService';
import type { ReapplyCheckResult, SkinInfo, StudioStatus } from '../../types/studio';
import { isTauri } from '../../utils/env';
import { CustomizerTab } from './CustomizerTab';
import { DiagnosticsTab } from './DiagnosticsTab';
import { L10nTab } from './L10nTab';
import { OptimizerTab } from './OptimizerTab';
import { PetCenterTab, WatchdogTab } from './PetAndWatchdogTab';
import { SkinGalleryTab } from './SkinGalleryTab';
import { SplashTab } from './SplashTab';

type StudioTabKey =
  | 'skins'
  | 'splash'
  | 'customizer'
  | 'l10n'
  | 'pet'
  | 'optimizer'
  | 'watchdog'
  | 'diagnostics';

const EMPTY_STATUS: StudioStatus = {
  install_dir: null,
  agent_status: 'not_found',
  app_running: false,
  active_skin: null,
  skin_enabled: false,
  auto_reapply: true,
  autostart_enabled: false,
  updates_disabled: false,
  splash_character: 'nezuko',
  pet_character: 'nezuko',
  pet_roaming: true,
  pet_always_on_top: true,
  pet_scale_idx: 1,
  pet_muted: false,
  custom_pet_avatar: null,
  lang: 'zh-cn',
  enable_pet: false,
  enable_skin: true,
  pet_window_open: false,
  has_legacy_pet: false,
  telemetry_capsule_enabled: true,
  config_dir: '',
  resource_dir: '',
  reapply_logs: [],
};

const Studio: React.FC = () => {
  const [activeTab, setActiveTab] = useState<StudioTabKey>('skins');
  const [status, setStatus] = useState<StudioStatus>(EMPTY_STATUS);
  const [skins, setSkins] = useState<SkinInfo[]>([]);
  const [customizeSkinId, setCustomizeSkinId] = useState<string>('obsidian-glass');
  const [loading, setLoading] = useState(true);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const refreshAll = useCallback(async () => {
    try {
      const [st, skList] = await Promise.all([
        studioService.getStatus(),
        studioService.listSkins(),
      ]);
      setStatus(st);
      setSkins(skList);
      if (st.active_skin && skList.some((s) => s.id === st.active_skin)) {
        setCustomizeSkinId((prev) => prev || st.active_skin || skList[0]?.id || 'obsidian-glass');
      } else if (skList.length > 0) {
        setCustomizeSkinId((prev) => (skList.some((s) => s.id === prev) ? prev : skList[0].id));
      }
    } catch (err) {
      console.error('刷新 Studio 工作台状态失败:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAll();
    const unlisteners: Array<() => void> = [];
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const initialTab = params?.get('tab') as StudioTabKey | null;
    if (
      initialTab &&
      ['skins', 'splash', 'customizer', 'l10n', 'pet', 'optimizer', 'watchdog', 'diagnostics'].includes(
        initialTab,
      )
    ) {
      setActiveTab(initialTab);
    } else {
      const resumeTab = typeof window !== 'undefined' ? (localStorage.getItem('studio:resume-tab') as StudioTabKey | null) : null;
      if (
        resumeTab &&
        ['skins', 'splash', 'customizer', 'l10n', 'pet', 'optimizer', 'watchdog', 'diagnostics'].includes(resumeTab)
      ) {
        setActiveTab(resumeTab);
        localStorage.removeItem('studio:resume-tab');
      }
    }

    const handleBrowserTabEvent = (ev: Event) => {
      const target = (ev as CustomEvent<string>).detail as StudioTabKey | undefined;
      if (target) setActiveTab(target);
    };
    window.addEventListener('studio:open-tab', handleBrowserTabEvent);

    if (isTauri()) {
      listen<ReapplyCheckResult>('studio:reapplied', (ev) => {
        if (ev.payload?.actions?.length) {
          showToast(`后台看门狗：${ev.payload.actions.join('；')}`, 'info');
        }
        refreshAll();
      })
        .then((fn) => unlisteners.push(fn))
        .catch(() => {});

      listen('studio:pet-state-changed', () => {
        refreshAll();
      })
        .then((fn) => unlisteners.push(fn))
        .catch(() => {});

      listen<string>('studio:open-tab', (ev) => {
        if (ev.payload) {
          setActiveTab(ev.payload as StudioTabKey);
        }
      })
        .then((fn) => unlisteners.push(fn))
        .catch(() => {});
    }
    return () => {
      window.removeEventListener('studio:open-tab', handleBrowserTabEvent);
      unlisteners.forEach((fn) => fn());
    };
  }, [refreshAll]);

  const tabs: Array<{
    key: StudioTabKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: 'skins', label: '光学材质画廊', icon: Sparkles },
    { key: 'splash', label: '启动动画剧场', icon: Film },
    { key: 'customizer', label: '色彩与材质实验室', icon: Palette },
    { key: 'l10n', label: '全量汉化引擎', icon: Languages },
    { key: 'pet', label: '全明星桌面伴侣', icon: Heart },
    { key: 'optimizer', label: '极速压榨与治理', icon: Zap },
    { key: 'watchdog', label: '自动维护哨兵', icon: ShieldCheck },
    { key: 'diagnostics', label: '全链路测试台', icon: FlaskConical },
  ];

  const handleSelectTab = (nextKey: StudioTabKey, focusBtn = false) => {
    setActiveTab(nextKey);
    const btn = tabRefs.current[nextKey];
    if (btn) {
      if (focusBtn) btn.focus();
      btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = tabs.findIndex((t) => t.key === activeTab);
    if (idx < 0) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = tabs[(idx + 1) % tabs.length];
      handleSelectTab(next.key, true);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = tabs[(idx - 1 + tabs.length) % tabs.length];
      handleSelectTab(prev.key, true);
    } else if (e.key === 'Home') {
      e.preventDefault();
      handleSelectTab(tabs[0].key, true);
    } else if (e.key === 'End') {
      e.preventDefault();
      handleSelectTab(tabs[tabs.length - 1].key, true);
    }
  };

  const quickTogglePet = async () => {
    try {
      if (status.pet_window_open) {
        await studioService.closePet();
      } else {
        await studioService.launchPet(status.pet_character);
      }
      await refreshAll();
    } catch (err) {
      showToast(`切换桌面伴侣失败: ${String(err)}`, 'error');
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6 max-w-7xl 2xl:max-w-[1600px] w-full mx-auto space-y-6">
      {/* 顶部工作台横幅（黑曜石磨玻璃高定风格） */}
      <div className="relative overflow-hidden rounded-2xl border border-gray-200/80 dark:border-white/10 bg-white/80 dark:bg-[#0B0F17]/80 backdrop-blur-xl p-5 shadow-sm">
        <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-indigo-500/10 blur-3xl" />
        <div className="pointer-events-none absolute left-1/3 -bottom-20 h-44 w-44 rounded-full bg-emerald-500/10 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-slate-800 via-indigo-900 to-indigo-600 text-white shadow-md ring-1 ring-white/15">
                <Sparkles className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <h1 className="text-xl font-bold tracking-tight text-gray-900 dark:text-base-content break-words">
                    Antigravity Studio · 光学美化与伴侣工坊
                  </h1>
                  {status.active_skin && (
                    <span className="inline-flex items-center gap-1 shrink-0 whitespace-nowrap rounded-full border border-indigo-500/25 bg-indigo-500/10 px-2.5 py-0.5 text-[10px] font-medium text-indigo-600 dark:text-indigo-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 animate-pulse" />
                      当前材质：{status.active_skin}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400 break-words">
                  融合高定光学材质引擎、色彩表面实验室、客户端全量中文化、7 角色动漫原声伴侣、防更新哨兵与全链路交互测试台。
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {status.has_legacy_pet && (
              <button
                type="button"
                onClick={() => handleSelectTab('l10n')}
                className="inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap rounded-xl border border-amber-400/60 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-600 dark:text-amber-300 hover:bg-amber-500/25 transition-colors"
              >
                <Languages className="h-3.5 w-3.5 shrink-0" />
                检测到客户端旧版老宠物残留 · 点此清理
              </button>
            )}
            {!isTauri() && (
              <span className="shrink-0 whitespace-nowrap rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-1.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                Web 预览态（系统级注入需运行桌面端）
              </span>
            )}
            <button
              type="button"
              onClick={quickTogglePet}
              className={`inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-medium border backdrop-blur-md transition-all ${
                status.pet_window_open
                  ? 'border-pink-400/50 bg-pink-500/15 text-pink-600 dark:text-pink-300 shadow-sm shadow-pink-500/10'
                  : 'border-gray-200 dark:border-white/10 bg-white/70 dark:bg-white/5 hover:bg-gray-100 dark:hover:bg-white/10'
              }`}
            >
              <Heart className={`h-3.5 w-3.5 shrink-0 ${status.pet_window_open ? 'fill-pink-500 text-pink-500' : ''}`} />
              {status.pet_window_open ? '伴侣视窗运行中' : '召出灵动伴侣'}
            </button>
            <button
              type="button"
              onClick={refreshAll}
              className="inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap rounded-xl border border-gray-200 dark:border-white/10 bg-white/70 dark:bg-white/5 px-3 py-2 text-xs font-medium hover:bg-gray-100 dark:hover:bg-white/10 transition-colors"
              title="刷新全部探测状态"
            >
              <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
              刷新探测
            </button>
          </div>
        </div>
      </div>

      {/* 六大功能区自适应无障碍导航栏（支持响应式换行排布，杜绝缩放截断丢失） */}
      <div
        role="tablist"
        aria-label="Studio 功能模块导航"
        onKeyDown={handleTabKeyDown}
        className="flex flex-wrap gap-1.5 rounded-2xl border border-gray-200/80 dark:border-white/10 bg-gray-100/70 dark:bg-[#0B0F17]/60 p-1.5 backdrop-blur-md max-w-full"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              ref={(el) => {
                tabRefs.current[tab.key] = el;
              }}
              id={`studio-tab-${tab.key}`}
              role="tab"
              type="button"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={() => handleSelectTab(tab.key)}
              className={`relative flex-none inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white dark:bg-white/15 text-gray-900 dark:text-white shadow-sm ring-1 ring-black/5 dark:ring-white/15'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 hover:bg-white/50 dark:hover:bg-white/5'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-indigo-500 dark:text-indigo-400' : ''}`} />
              <span>{tab.label}</span>
              {/* 非纯色几何底线指示器（兼容高对比强制色彩模式 WCAG 1.4.1） */}
              {active && (
                <span className="pointer-events-none absolute inset-x-3 bottom-0.5 border-b-2 border-indigo-500 dark:border-indigo-400 rounded-full" />
              )}
            </button>
          );
        })}
      </div>

      {/* 标签内容面板 */}
      <div role="tabpanel" aria-labelledby={`studio-tab-${activeTab}`}>
        {activeTab === 'skins' && (
          <SkinGalleryTab
            skins={skins}
            status={status}
            onRefresh={refreshAll}
            onNavigateL10n={() => handleSelectTab('l10n')}
            onSelectForCustomize={(id) => {
              setCustomizeSkinId(id);
              handleSelectTab('customizer');
            }}
          />
        )}
        {activeTab === 'splash' && <SplashTab status={status} onRefresh={refreshAll} />}
        {activeTab === 'customizer' && (
          <CustomizerTab
            skins={skins}
            selectedSkinId={customizeSkinId}
            onSelectSkinId={setCustomizeSkinId}
            onRefresh={refreshAll}
          />
        )}
        {activeTab === 'l10n' && <L10nTab status={status} onRefresh={refreshAll} />}
        {activeTab === 'pet' && <PetCenterTab status={status} onRefresh={refreshAll} />}
        {activeTab === 'optimizer' && <OptimizerTab />}
        {activeTab === 'watchdog' && <WatchdogTab status={status} onRefresh={refreshAll} />}
        {activeTab === 'diagnostics' && <DiagnosticsTab status={status} onRefresh={refreshAll} />}
      </div>
    </div>
  );
};

export default Studio;
