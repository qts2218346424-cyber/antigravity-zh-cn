export interface LocalSessionSummary {
  conversation_id: string;
  title: string;
  model: string;
  current_context_tokens: number;
  context_limit: number;
  context_usage_pct: number;
  turn_count: number;
  updated_at_ms: number;
}

export interface ContextComposition {
  cached_tokens: number;
  uncached_input_tokens: number;
  thinking_est_tokens: number;
  output_tokens: number;
}

export interface ContextTurnPoint {
  step_index: number;
  model: string;
  created_at_ms: number;
  input_tokens: number;
  cache_read_tokens: number;
  uncached_input_tokens: number;
  output_tokens: number;
  thinking_chars: number;
  content_chars: number;
  duration_ms?: number | null;
  est_tps?: number | null;
  context_usage_pct: number;
  cache_hit_rate_pct: number;
}

export interface SessionContextDetail {
  conversation_id: string;
  title: string;
  model: string;
  current_context_tokens: number;
  context_limit: number;
  context_usage_pct: number;
  compact_line_tokens: number;
  remaining_before_compact: number;
  cache_read_tokens: number;
  cache_hit_rate_pct: number;
  cache_countdown_sec: number;
  last_output_tokens: number;
  last_est_tps?: number | null;
  total_input_tokens: number;
  total_cache_read_tokens: number;
  total_output_tokens: number;
  turn_count: number;
  updated_at_ms: number;
  composition: ContextComposition;
  turns: ContextTurnPoint[];
}

export interface ContextBucketSpeed {
  bucket: string;
  sample_count: number;
  avg_tps: number;
}

export interface ModelSpeedEntry {
  model: string;
  display_name: string;
  family: string;
  source: 'proxy' | 'desktop' | 'mixed' | string;
  sample_count: number;
  total_calls: number;
  ttft_p50_ms?: number | null;
  ttft_mean_ms?: number | null;
  ttft_p90_ms?: number | null;
  streaming_tps_p50?: number | null;
  streaming_tps_mean?: number | null;
  streaming_tps_p90?: number | null;
  e2e_tps_p50?: number | null;
  e2e_tps_mean?: number | null;
  e2e_tps_p90?: number | null;
  itl_ms?: number | null;
  t500_sec?: number | null;
  stability: 'tight' | 'steady' | 'volatile' | 'sparse' | string;
  composite_score: number;
  ctx_buckets: ContextBucketSpeed[];
}

export interface ModelSpeedReport {
  days: number;
  total_samples: number;
  proxy_samples: number;
  desktop_samples: number;
  entries: ModelSpeedEntry[];
}

export type RunwayStatus = 'safe' | 'tight' | 'critical' | 'exhausted' | string;

export interface QuotaWindowRunway {
  window: string;
  window_label: string;
  group_name: string;
  remaining_pct: number;
  reset_time: string;
  seconds_until_reset: number;
  cycle_tokens?: number | null;
  tokens_per_hour: number;
  estimated_remaining_tokens?: number | null;
  estimated_exhaust_seconds?: number | null;
  runway_status: RunwayStatus;
  advice: string;
}

export interface AccountQuotaRunwaySummary {
  account_id: string;
  email: string;
  subscription_tier?: string | null;
  is_current: boolean;
  burn_tokens_1h: number;
  burn_tokens_5h: number;
  burn_tokens_24h: number;
  window_5h?: QuotaWindowRunway | null;
  window_7d?: QuotaWindowRunway | null;
  overall_status: RunwayStatus;
}

export interface QuotaRunwayReport {
  current_account_id?: string | null;
  current_account_email?: string | null;
  current?: AccountQuotaRunwaySummary | null;
  recommended_backups: AccountQuotaRunwaySummary[];
  accounts: AccountQuotaRunwaySummary[];
}

export interface TelemetryOverview {
  generated_at_ms: number;
  capsule_enabled: boolean;
  agent_status: string;
  sessions: LocalSessionSummary[];
  active_session?: SessionContextDetail | null;
  speed_report: ModelSpeedReport;
  quota_runway: QuotaRunwayReport;
}
