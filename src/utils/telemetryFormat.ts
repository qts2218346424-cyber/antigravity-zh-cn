import type { RunwayStatus } from '../types/telemetry';

export function formatCompactTokens(tokens?: number | null): string {
  const n = Number(tokens ?? 0);
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

export function formatCountdown(seconds?: number | null): string {
  const sec = Math.max(0, Math.floor(Number(seconds ?? 0)));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? `0${s}` : s}`;
}

export function formatDurationSec(seconds?: number | null): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '--';
  const sec = Math.max(0, Math.floor(seconds));
  if (sec < 60) return `${sec} 秒`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins} 分钟`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) {
    return remMins > 0 ? `${hours} 小时 ${remMins} 分` : `${hours} 小时`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days} 天 ${remHours} 小时` : `${days} 天`;
}

export function getCompactWarningLevel(usagePct: number): {
  level: 'normal' | 'warning' | 'danger';
  label: string;
  barClass: string;
  textClass: string;
} {
  if (usagePct >= 90) {
    return {
      level: 'danger',
      label: '临近 97% 自动压缩线',
      barClass: 'bg-rose-500',
      textClass: 'text-rose-600 dark:text-rose-400',
    };
  }
  if (usagePct >= 75) {
    return {
      level: 'warning',
      label: '上下文水位偏高',
      barClass: 'bg-amber-500',
      textClass: 'text-amber-600 dark:text-amber-400',
    };
  }
  return {
    level: 'normal',
    label: '窗口余量健康',
    barClass: 'bg-emerald-500',
    textClass: 'text-emerald-600 dark:text-emerald-400',
  };
}

export function getRunwayBadgeMeta(status: RunwayStatus): {
  label: string;
  badgeClass: string;
  barClass: string;
} {
  switch (status) {
    case 'exhausted':
      return {
        label: '已耗尽',
        badgeClass: 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30',
        barClass: 'bg-rose-500',
      };
    case 'critical':
      return {
        label: '高危预警',
        badgeClass: 'bg-orange-500/15 text-orange-600 dark:text-orange-300 border-orange-500/30',
        barClass: 'bg-orange-500',
      };
    case 'tight':
      return {
        label: '偏紧 · 可能提前耗尽',
        badgeClass: 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30',
        barClass: 'bg-amber-500',
      };
    default:
      return {
        label: '可撑到重置',
        badgeClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30',
        barClass: 'bg-emerald-500',
      };
  }
}

export function getStabilityMeta(stability: string): {
  label: string;
  badgeClass: string;
} {
  switch (stability) {
    case 'tight':
      return { label: '极稳', badgeClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' };
    case 'steady':
      return { label: '平稳', badgeClass: 'bg-sky-500/15 text-sky-600 dark:text-sky-300' };
    case 'volatile':
      return { label: '波动', badgeClass: 'bg-amber-500/15 text-amber-600 dark:text-amber-300' };
    default:
      return { label: '稀疏', badgeClass: 'bg-slate-500/15 text-slate-600 dark:text-slate-300' };
  }
}
