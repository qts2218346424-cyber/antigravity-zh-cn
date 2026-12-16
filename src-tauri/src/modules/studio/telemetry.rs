use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use super::atomic_write_text;
use super::skin_manager::{compiled_dir, load_studio_config};

static TELEMETRY_LOOP_STARTED: AtomicBool = AtomicBool::new(false);
static LAST_CAPSULE_JSON: Mutex<Option<String>> = Mutex::new(None);
static LAST_CAPSULE_JS_WRITTEN: AtomicBool = AtomicBool::new(false);

const COMPACT_LINE_RATIO: f64 = 0.97;
const CACHE_TTL_SECONDS: i64 = 300;
const MAX_SESSIONS_SCAN_FOR_SPEED: usize = 15;
const MAX_SPEED_RECORDS: usize = 5000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalSessionSummary {
    pub conversation_id: String,
    pub title: String,
    pub model: String,
    pub current_context_tokens: u64,
    pub context_limit: u64,
    pub context_usage_pct: f64,
    pub turn_count: usize,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContextComposition {
    pub cached_tokens: u64,
    pub uncached_input_tokens: u64,
    pub thinking_est_tokens: u64,
    pub output_tokens: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContextTurnPoint {
    pub step_index: u64,
    pub model: String,
    pub created_at_ms: i64,
    pub input_tokens: u64,
    pub cache_read_tokens: u64,
    pub uncached_input_tokens: u64,
    pub output_tokens: u64,
    pub thinking_chars: usize,
    pub content_chars: usize,
    pub duration_ms: Option<u64>,
    pub est_tps: Option<f64>,
    pub context_usage_pct: f64,
    pub cache_hit_rate_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionContextDetail {
    pub conversation_id: String,
    pub title: String,
    pub model: String,
    pub current_context_tokens: u64,
    pub context_limit: u64,
    pub context_usage_pct: f64,
    pub compact_line_tokens: u64,
    pub remaining_before_compact: u64,
    pub cache_read_tokens: u64,
    pub cache_hit_rate_pct: f64,
    pub cache_countdown_sec: i64,
    pub last_output_tokens: u64,
    pub last_est_tps: Option<f64>,
    pub total_input_tokens: u64,
    pub total_cache_read_tokens: u64,
    pub total_output_tokens: u64,
    pub turn_count: usize,
    pub updated_at_ms: i64,
    pub composition: ContextComposition,
    pub turns: Vec<ContextTurnPoint>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContextBucketSpeed {
    pub bucket: String,
    pub sample_count: usize,
    pub avg_tps: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelSpeedEntry {
    pub model: String,
    pub display_name: String,
    pub family: String,
    pub source: String,
    pub sample_count: usize,
    pub total_calls: usize,
    pub ttft_p50_ms: Option<f64>,
    pub ttft_mean_ms: Option<f64>,
    pub ttft_p90_ms: Option<f64>,
    pub streaming_tps_p50: Option<f64>,
    pub streaming_tps_mean: Option<f64>,
    pub streaming_tps_p90: Option<f64>,
    pub e2e_tps_p50: Option<f64>,
    pub e2e_tps_mean: Option<f64>,
    pub e2e_tps_p90: Option<f64>,
    pub itl_ms: Option<f64>,
    pub t500_sec: Option<f64>,
    pub stability: String,
    pub composite_score: f64,
    pub ctx_buckets: Vec<ContextBucketSpeed>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelSpeedReport {
    pub days: u32,
    pub total_samples: usize,
    pub proxy_samples: usize,
    pub desktop_samples: usize,
    pub entries: Vec<ModelSpeedEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QuotaWindowRunway {
    pub window: String,
    pub window_label: String,
    pub group_name: String,
    pub remaining_pct: f64,
    pub reset_time: String,
    pub seconds_until_reset: i64,
    pub cycle_tokens: Option<u64>,
    pub tokens_per_hour: f64,
    pub estimated_remaining_tokens: Option<u64>,
    pub estimated_exhaust_seconds: Option<i64>,
    pub runway_status: String,
    pub advice: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AccountQuotaRunwaySummary {
    pub account_id: String,
    pub email: String,
    pub subscription_tier: Option<String>,
    pub is_current: bool,
    pub burn_tokens_1h: u64,
    pub burn_tokens_5h: u64,
    pub burn_tokens_24h: u64,
    pub window_5h: Option<QuotaWindowRunway>,
    pub window_7d: Option<QuotaWindowRunway>,
    pub overall_status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QuotaRunwayReport {
    pub current_account_id: Option<String>,
    pub current_account_email: Option<String>,
    pub current: Option<AccountQuotaRunwaySummary>,
    pub recommended_backups: Vec<AccountQuotaRunwaySummary>,
    pub accounts: Vec<AccountQuotaRunwaySummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TelemetryOverview {
    pub generated_at_ms: i64,
    pub capsule_enabled: bool,
    pub agent_status: String,
    pub sessions: Vec<LocalSessionSummary>,
    pub active_session: Option<SessionContextDetail>,
    pub speed_report: ModelSpeedReport,
    pub quota_runway: QuotaRunwayReport,
}

#[derive(Debug, Clone)]
struct SpeedSample {
    model: String,
    source: &'static str,
    input_tokens: u64,
    ttft_ms: Option<f64>,
    streaming_tps: Option<f64>,
    e2e_tps: Option<f64>,
}

/// 解析 Antigravity 本地会话根目录（支持 `AGY_BRAIN_DIR` 测试覆盖）
pub fn resolve_brain_dir() -> PathBuf {
    if let Ok(custom) = std::env::var("AGY_BRAIN_DIR") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".gemini")
        .join("antigravity")
        .join("brain")
}

/// 按模型名称推断上下文窗口上限（Tokens）
pub fn infer_context_limit(model: &str) -> u64 {
    let lower = model.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return 200_000;
    }
    if lower.contains("200k") {
        return 200_000;
    }
    if lower.contains("claude") || lower.contains("fable") {
        return 200_000;
    }
    if lower.contains("gemini")
        || lower.contains("neon")
        || lower.contains("argon")
        || lower.contains("hydrogen")
        || lower.contains("carbon")
        || lower.contains("orchestrator")
    {
        return 1_000_000;
    }
    if lower.contains("gpt-5") || lower.contains("o1") || lower.contains("o3") {
        return 200_000;
    }
    if lower.contains("gpt-4") {
        return 128_000;
    }
    200_000
}

fn clean_user_title(raw: &str) -> String {
    let mut text = raw.to_string();
    for tag in [
        "<USER_REQUEST>",
        "</USER_REQUEST>",
        "<ADDITIONAL_METADATA>",
        "</ADDITIONAL_METADATA>",
    ] {
        text = text.replace(tag, " ");
    }
    if let Some(pos) = text.find("The current local time is:") {
        text.truncate(pos);
    }
    let collapsed = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut out = String::new();
    for (idx, ch) in collapsed.chars().enumerate() {
        if idx >= 60 {
            out.push('…');
            break;
        }
        out.push(ch);
    }
    if out.is_empty() {
        "未命名会话".to_string()
    } else {
        out
    }
}

fn parse_rfc3339_ms(raw: &str) -> Option<i64> {
    DateTime::parse_from_rfc3339(raw.trim())
        .ok()
        .map(|dt| dt.timestamp_millis())
}

fn file_mtime_ms(path: &Path) -> i64 {
    std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn collect_transcript_files(brain_dir: &Path) -> Vec<(String, PathBuf, i64)> {
    let Ok(entries) = std::fs::read_dir(brain_dir) else {
        return Vec::new();
    };
    let mut list = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let conv_id = entry.file_name().to_string_lossy().to_string();
        if conv_id.starts_with('.') {
            continue;
        }
        let transcript_path = path.join(".system_generated").join("logs").join("transcript.jsonl");
        if transcript_path.is_file() {
            let mtime = file_mtime_ms(&transcript_path);
            list.push((conv_id, transcript_path, mtime));
        }
    }
    list.sort_by(|a, b| b.2.cmp(&a.2));
    list
}

fn parse_transcript_file(
    conv_id: &str,
    path: &Path,
    mtime_ms: i64,
    now_ms: i64,
) -> Option<SessionContextDetail> {
    let file = File::open(path).ok()?;
    let reader = BufReader::new(file);

    let mut title: Option<String> = None;
    let mut turns: Vec<ContextTurnPoint> = Vec::new();
    let mut last_event_ms: Option<i64> = None;
    let mut total_input_tokens: u64 = 0;
    let mut total_cache_read_tokens: u64 = 0;
    let mut total_output_tokens: u64 = 0;
    let mut last_thinking_chars: usize = 0;

    for line in reader.lines().map_while(Result::ok) {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };
        let step_type = val.get("type").and_then(|v| v.as_str()).unwrap_or("");
        let created_ms = val
            .get("created_at")
            .and_then(|v| v.as_str())
            .and_then(parse_rfc3339_ms);
        if let Some(ms) = created_ms {
            last_event_ms = Some(ms);
        }

        if step_type == "USER_INPUT" && title.is_none() {
            if let Some(content) = val.get("content").and_then(|v| v.as_str()) {
                let cleaned = clean_user_title(content);
                if !cleaned.is_empty() {
                    title = Some(cleaned);
                }
            }
            continue;
        }

        if step_type != "PLANNER_RESPONSE" {
            continue;
        }

        let input_tokens = val
            .get("input_tokens")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        let cache_read_tokens = val
            .get("cache_read_tokens")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        let output_tokens = val
            .get("output_tokens")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);

        if input_tokens == 0 && output_tokens == 0 {
            continue;
        }

        let model = val
            .get("model")
            .and_then(|v| v.as_str())
            .unwrap_or("unknown")
            .to_string();
        let step_index = val
            .get("step_index")
            .and_then(|v| v.as_u64())
            .unwrap_or(turns.len() as u64);
        let thinking_chars = val
            .get("thinking")
            .and_then(|v| v.as_str())
            .map(|s| s.chars().count())
            .unwrap_or(0);
        let content_chars = val
            .get("content")
            .and_then(|v| v.as_str())
            .map(|s| s.chars().count())
            .unwrap_or(0);

        let step_ms = created_ms.unwrap_or(mtime_ms);
        let duration_ms = last_event_ms.and_then(|prev| {
            // 若前一步不是当前步且时间差合理（200ms ~ 180s），用于估算流式参考速度
            if let Some(prev_turn) = turns.last() {
                let delta = step_ms - prev_turn.created_at_ms;
                if (300..=180_000).contains(&delta) {
                    return Some(delta as u64);
                }
            } else if prev > 0 {
                let delta = step_ms - prev;
                if (300..=180_000).contains(&delta) {
                    return Some(delta as u64);
                }
            }
            None
        });

        let est_tps = duration_ms.and_then(|d| {
            if output_tokens >= 8 && d >= 300 {
                let tps = (output_tokens as f64) / (d as f64 / 1000.0);
                if (0.5..=500.0).contains(&tps) {
                    Some((tps * 10.0).round() / 10.0)
                } else {
                    None
                }
            } else {
                None
            }
        });

        let limit = infer_context_limit(&model).max(1);
        let usage_pct = ((input_tokens as f64) / (limit as f64) * 100.0).min(100.0);
        let hit_pct = if input_tokens > 0 {
            ((cache_read_tokens.min(input_tokens) as f64) / (input_tokens as f64) * 100.0)
                .min(100.0)
        } else {
            0.0
        };
        let uncached = input_tokens.saturating_sub(cache_read_tokens);

        total_input_tokens = total_input_tokens.saturating_add(input_tokens);
        total_cache_read_tokens = total_cache_read_tokens.saturating_add(cache_read_tokens);
        total_output_tokens = total_output_tokens.saturating_add(output_tokens);
        last_thinking_chars = thinking_chars;

        turns.push(ContextTurnPoint {
            step_index,
            model,
            created_at_ms: step_ms,
            input_tokens,
            cache_read_tokens,
            uncached_input_tokens: uncached,
            output_tokens,
            thinking_chars,
            content_chars,
            duration_ms,
            est_tps,
            context_usage_pct: (usage_pct * 10.0).round() / 10.0,
            cache_hit_rate_pct: (hit_pct * 10.0).round() / 10.0,
        });
    }

    let last = turns.last().cloned()?;
    let limit = infer_context_limit(&last.model);
    let compact_line_tokens = (limit as f64 * COMPACT_LINE_RATIO).round() as u64;
    let remaining_before_compact = compact_line_tokens.saturating_sub(last.input_tokens);
    let updated_at_ms = last.created_at_ms.max(mtime_ms);
    let elapsed_sec = ((now_ms - updated_at_ms) / 1000).max(0);
    let cache_countdown_sec = (CACHE_TTL_SECONDS - elapsed_sec).max(0);

    // 粗略估算当前轮次思考文本折合 token（中英混合按 ~2.5 字符/token）
    let thinking_est = ((last_thinking_chars as f64) / 2.5).round() as u64;
    let composition = ContextComposition {
        cached_tokens: last.cache_read_tokens.min(last.input_tokens),
        uncached_input_tokens: last.uncached_input_tokens,
        thinking_est_tokens: thinking_est.min(last.output_tokens.saturating_add(4096)),
        output_tokens: last.output_tokens,
    };

    Some(SessionContextDetail {
        conversation_id: conv_id.to_string(),
        title: title.unwrap_or_else(|| format!("会话 {}", &conv_id.chars().take(8).collect::<String>())),
        model: last.model,
        current_context_tokens: last.input_tokens,
        context_limit: limit,
        context_usage_pct: last.context_usage_pct,
        compact_line_tokens,
        remaining_before_compact,
        cache_read_tokens: last.cache_read_tokens,
        cache_hit_rate_pct: last.cache_hit_rate_pct,
        cache_countdown_sec,
        last_output_tokens: last.output_tokens,
        last_est_tps: last.est_tps,
        total_input_tokens,
        total_cache_read_tokens,
        total_output_tokens,
        turn_count: turns.len(),
        updated_at_ms,
        composition,
        turns,
    })
}

/// 列出本地最近活跃的 Antigravity 会话摘要
pub fn list_local_sessions(limit: usize) -> Vec<LocalSessionSummary> {
    let brain_dir = resolve_brain_dir();
    let files = collect_transcript_files(&brain_dir);
    let now_ms = Utc::now().timestamp_millis();
    let cap = limit.clamp(1, 50);
    let mut result = Vec::new();

    for (conv_id, path, mtime_ms) in files.into_iter().take(cap) {
        if let Some(detail) = parse_transcript_file(&conv_id, &path, mtime_ms, now_ms) {
            result.push(LocalSessionSummary {
                conversation_id: detail.conversation_id,
                title: detail.title,
                model: detail.model,
                current_context_tokens: detail.current_context_tokens,
                context_limit: detail.context_limit,
                context_usage_pct: detail.context_usage_pct,
                turn_count: detail.turn_count,
                updated_at_ms: detail.updated_at_ms,
            });
        }
    }
    result
}

/// 解剖指定（或最新活跃）会话的实时上下文明细
pub fn inspect_session_context(conversation_id: Option<&str>) -> Option<SessionContextDetail> {
    let brain_dir = resolve_brain_dir();
    let files = collect_transcript_files(&brain_dir);
    let now_ms = Utc::now().timestamp_millis();

    if let Some(target_id) = conversation_id.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some((conv_id, path, mtime)) = files.iter().find(|(id, _, _)| id == target_id) {
            return parse_transcript_file(conv_id, path, *mtime, now_ms);
        }
    }

    for (conv_id, path, mtime) in files.into_iter().take(5) {
        if let Some(detail) = parse_transcript_file(&conv_id, &path, mtime, now_ms) {
            return Some(detail);
        }
    }
    None
}

fn normalize_model_key(raw: &str) -> String {
    raw.trim().to_ascii_lowercase()
}

fn infer_model_family(model: &str) -> &'static str {
    let lower = model.to_ascii_lowercase();
    if lower.contains("claude") || lower.contains("fable") {
        "Claude"
    } else if lower.contains("gpt") || lower.starts_with("o1") || lower.starts_with("o3") {
        "OpenAI"
    } else if lower.contains("gemini")
        || lower.contains("neon")
        || lower.contains("argon")
        || lower.contains("hydrogen")
        || lower.contains("carbon")
        || lower.contains("orchestrator")
    {
        "Gemini"
    } else {
        "Other"
    }
}

fn format_model_display(raw: &str) -> String {
    raw.trim().to_string()
}

fn percentile(sorted: &[f64], p: f64) -> Option<f64> {
    if sorted.is_empty() {
        return None;
    }
    if sorted.len() == 1 {
        return Some(sorted[0]);
    }
    let idx = (p * (sorted.len() - 1) as f64).clamp(0.0, (sorted.len() - 1) as f64);
    let lo = idx.floor() as usize;
    let hi = idx.ceil() as usize;
    if lo == hi {
        Some(sorted[lo])
    } else {
        let frac = idx - lo as f64;
        Some(sorted[lo] * (1.0 - frac) + sorted[hi] * frac)
    }
}

fn mean(values: &[f64]) -> Option<f64> {
    if values.is_empty() {
        None
    } else {
        Some(values.iter().sum::<f64>() / values.len() as f64)
    }
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

fn ctx_bucket_name(input_tokens: u64) -> &'static str {
    let k = input_tokens / 1000;
    if k < 16 {
        "0-16K"
    } else if k < 32 {
        "16-32K"
    } else if k < 64 {
        "32-64K"
    } else if k < 128 {
        "64-128K"
    } else {
        "128K+"
    }
}

fn aggregate_speed_samples(days: u32, samples: Vec<SpeedSample>) -> ModelSpeedReport {
    let mut proxy_samples = 0usize;
    let mut desktop_samples = 0usize;
    let mut grouped: HashMap<String, Vec<SpeedSample>> = HashMap::new();

    for s in samples {
        if s.source == "proxy" {
            proxy_samples += 1;
        } else {
            desktop_samples += 1;
        }
        grouped.entry(normalize_model_key(&s.model)).or_default().push(s);
    }

    let total_samples = proxy_samples + desktop_samples;
    let mut entries: Vec<ModelSpeedEntry> = Vec::new();
    const BUCKET_ORDER: [&str; 5] = ["0-16K", "16-32K", "32-64K", "64-128K", "128K+"];

    for (key, group) in grouped {
        if key.is_empty() || key == "unknown" {
            continue;
        }
        let total_calls = group.len();
        let display_name = format_model_display(&group[0].model);
        let family = infer_model_family(&key).to_string();

        let src_set: HashSet<&'static str> = group.iter().map(|g| g.source).collect();
        let source = if src_set.contains("proxy") && src_set.contains("desktop") {
            "mixed"
        } else if src_set.contains("proxy") {
            "proxy"
        } else {
            "desktop"
        }
        .to_string();

        let mut ttfts: Vec<f64> = group.iter().filter_map(|g| g.ttft_ms).collect();
        ttfts.sort_by(|a, b| a.total_cmp(b));

        let mut stps: Vec<f64> = group.iter().filter_map(|g| g.streaming_tps).collect();
        stps.sort_by(|a, b| a.total_cmp(b));

        let mut etps: Vec<f64> = group.iter().filter_map(|g| g.e2e_tps).collect();
        etps.sort_by(|a, b| a.total_cmp(b));

        let primary_tps = if !stps.is_empty() { &stps } else { &etps };
        let sample_count = primary_tps.len().max(ttfts.len());
        if sample_count == 0 {
            continue;
        }

        let ttft_p50 = percentile(&ttfts, 0.50).map(round1);
        let ttft_mean = mean(&ttfts).map(round1);
        let ttft_p90 = percentile(&ttfts, 0.90).map(round1);

        let stps_p50 = percentile(&stps, 0.50).map(round1);
        let stps_mean = mean(&stps).map(round1);
        let stps_p90 = percentile(&stps, 0.90).map(round1);

        let etps_p50 = percentile(&etps, 0.50).map(round1);
        let etps_mean = mean(&etps).map(round1);
        let etps_p90 = percentile(&etps, 0.90).map(round1);

        let ref_tps = stps_p50.or(etps_p50);
        let itl_ms = ref_tps.and_then(|t| if t > 0.0 { Some(round1(1000.0 / t)) } else { None });
        let t500_sec = match (ttft_p50, ref_tps) {
            (Some(ttft), Some(tps)) if tps > 0.0 => Some(round2(ttft / 1000.0 + 500.0 / tps)),
            (None, Some(tps)) if tps > 0.0 => Some(round2(500.0 / tps)),
            _ => None,
        };

        // 稳定性判定（四分位距相对 P50 比值）
        let stability = if primary_tps.len() < 3 {
            "sparse"
        } else {
            let q25 = percentile(primary_tps, 0.25).unwrap_or(0.0);
            let q75 = percentile(primary_tps, 0.75).unwrap_or(0.0);
            let p50 = percentile(primary_tps, 0.50).unwrap_or(1.0).max(0.1);
            let ratio = (q75 - q25) / p50;
            if ratio < 0.18 {
                "tight"
            } else if ratio < 0.42 {
                "steady"
            } else {
                "volatile"
            }
        }
        .to_string();

        // 综合速度指数（0-100）：流速占 70 分（120 tok/s 满分），首字延迟占 30 分（<=300ms 满分，>=4000ms 0 分）
        let speed_part = ref_tps.map(|t| (t / 120.0).min(1.0) * 70.0).unwrap_or(30.0);
        let ttft_part = ttft_p50
            .map(|ms| ((4000.0 - ms).max(0.0) / 3700.0).min(1.0) * 30.0)
            .unwrap_or(15.0);
        let composite_score = round1((speed_part + ttft_part).clamp(0.0, 100.0));

        // 长文上下文分桶速度
        let mut bucket_map: HashMap<&'static str, Vec<f64>> = HashMap::new();
        for g in &group {
            if let Some(t) = g.streaming_tps.or(g.e2e_tps) {
                bucket_map
                    .entry(ctx_bucket_name(g.input_tokens))
                    .or_default()
                    .push(t);
            }
        }
        let mut ctx_buckets = Vec::new();
        for b in BUCKET_ORDER {
            if let Some(vals) = bucket_map.get(b) {
                if !vals.is_empty() {
                    ctx_buckets.push(ContextBucketSpeed {
                        bucket: b.to_string(),
                        sample_count: vals.len(),
                        avg_tps: round1(vals.iter().sum::<f64>() / vals.len() as f64),
                    });
                }
            }
        }

        entries.push(ModelSpeedEntry {
            model: key,
            display_name,
            family,
            source,
            sample_count,
            total_calls,
            ttft_p50_ms: ttft_p50,
            ttft_mean_ms: ttft_mean,
            ttft_p90_ms: ttft_p90,
            streaming_tps_p50: stps_p50,
            streaming_tps_mean: stps_mean,
            streaming_tps_p90: stps_p90,
            e2e_tps_p50: etps_p50,
            e2e_tps_mean: etps_mean,
            e2e_tps_p90: etps_p90,
            itl_ms,
            t500_sec,
            stability,
            composite_score,
            ctx_buckets,
        });
    }

    entries.sort_by(|a, b| b.composite_score.total_cmp(&a.composite_score));

    ModelSpeedReport {
        days,
        total_samples,
        proxy_samples,
        desktop_samples,
        entries,
    }
}

/// 聚合多模型速度排行榜（合并本地反代 SQLite 与桌面原生会话样本）
pub fn compute_model_speed_leaderboard(days: u32) -> ModelSpeedReport {
    let now_sec = Utc::now().timestamp();
    let since_sec = if days == 0 {
        0
    } else {
        now_sec.saturating_sub(i64::from(days) * 86_400)
    };
    let since_ms = since_sec.saturating_mul(1000);

    let mut samples: Vec<SpeedSample> = Vec::new();

    // 1. 从本地反代 token_usage 读取真实耗时与 TTFT
    if let Ok(rows) =
        crate::modules::token_stats::query_recent_usage_records(since_sec, MAX_SPEED_RECORDS)
    {
        for row in rows {
            let ttft_ms = row.ttft_ms.filter(|&v| v > 0.0 && v < 120_000.0);
            let dur_ms = row.duration_ms.filter(|&d| d >= 100 && d <= 300_000);
            let e2e_tps = dur_ms.and_then(|d| {
                if row.output_tokens >= 4 {
                    let tps = (row.output_tokens as f64) / (d as f64 / 1000.0);
                    (0.5..=500.0).contains(&tps).then_some(tps)
                } else {
                    None
                }
            });
            let streaming_tps = match (dur_ms, ttft_ms) {
                (Some(d), Some(ttft)) if (d as f64) > ttft + 50.0 && row.output_tokens >= 4 => {
                    let stream_sec = ((d as f64) - ttft) / 1000.0;
                    let tps = (row.output_tokens as f64) / stream_sec;
                    (0.5..=500.0).contains(&tps).then_some(tps)
                }
                _ => None,
            };

            if ttft_ms.is_some() || e2e_tps.is_some() || streaming_tps.is_some() {
                samples.push(SpeedSample {
                    model: row.model,
                    source: "proxy",
                    input_tokens: row.input_tokens,
                    ttft_ms,
                    streaming_tps,
                    e2e_tps,
                });
            }
        }
    }

    // 2. 补充从最近本地桌面客户端会话推导的参考速度样本
    let brain_dir = resolve_brain_dir();
    let files = collect_transcript_files(&brain_dir);
    let now_ms = Utc::now().timestamp_millis();
    for (conv_id, path, mtime_ms) in files.into_iter().take(MAX_SESSIONS_SCAN_FOR_SPEED) {
        if days > 0 && mtime_ms < since_ms {
            continue;
        }
        if let Some(detail) = parse_transcript_file(&conv_id, &path, mtime_ms, now_ms) {
            for turn in detail.turns {
                if days > 0 && turn.created_at_ms < since_ms {
                    continue;
                }
                if let Some(tps) = turn.est_tps {
                    samples.push(SpeedSample {
                        model: turn.model,
                        source: "desktop",
                        input_tokens: turn.input_tokens,
                        ttft_ms: None,
                        streaming_tps: None,
                        e2e_tps: Some(tps),
                    });
                }
            }
        }
    }

    aggregate_speed_samples(days, samples)
}

fn evaluate_quota_window(
    window_type: &str,
    group_name: &str,
    remaining_fraction: f64,
    reset_time: &str,
    cycle_tokens: Option<u64>,
    tokens_per_hour: f64,
    now_sec: i64,
) -> QuotaWindowRunway {
    let remaining_pct = round1((remaining_fraction * 100.0).clamp(0.0, 100.0));
    let reset_ts = DateTime::parse_from_rfc3339(reset_time.trim())
        .ok()
        .map(|dt| dt.timestamp())
        .unwrap_or(now_sec);
    let seconds_until_reset = (reset_ts - now_sec).max(0);

    let used_fraction = (1.0 - remaining_fraction).clamp(0.0, 1.0);
    let estimated_remaining_tokens = cycle_tokens.and_then(|used| {
        if used > 0 && used_fraction >= 0.02 {
            let est_total = (used as f64) / used_fraction;
            Some((est_total * remaining_fraction).round() as u64)
        } else {
            None
        }
    });

    let estimated_exhaust_seconds = match (estimated_remaining_tokens, tokens_per_hour) {
        (Some(rem), rate) if rate > 100.0 => Some(((rem as f64 / rate) * 3600.0).round() as i64),
        _ => None,
    };

    let (runway_status, advice) = if remaining_pct <= 0.1 {
        (
            "exhausted".to_string(),
            "当前窗口额度已耗尽，建议切换至健康备用账号。".to_string(),
        )
    } else if remaining_pct < 15.0
        || estimated_exhaust_seconds.is_some_and(|sec| sec < 3600 && seconds_until_reset > 3600)
    {
        (
            "critical".to_string(),
            "高危预警：余量低于 15% 或按当前增速不足 1 小时，建议准备切号。".to_string(),
        )
    } else if estimated_exhaust_seconds
        .is_some_and(|sec| seconds_until_reset > 600 && sec < seconds_until_reset)
    {
        (
            "tight".to_string(),
            "偏紧预警：按近期消耗速度预计将在窗口重置前耗尽。".to_string(),
        )
    } else {
        (
            "safe".to_string(),
            "余量充足：按当前节奏预计可平稳支撑至窗口重置。".to_string(),
        )
    };

    QuotaWindowRunway {
        window: window_type.to_string(),
        window_label: if window_type == "5h" {
            "5H 滚动窗口".to_string()
        } else {
            "7D 周周期窗口".to_string()
        },
        group_name: group_name.to_string(),
        remaining_pct,
        reset_time: reset_time.to_string(),
        seconds_until_reset,
        cycle_tokens,
        tokens_per_hour: tokens_per_hour.round(),
        estimated_remaining_tokens,
        estimated_exhaust_seconds,
        runway_status,
        advice,
    }
}

fn worse_runway_status(a: &str, b: &str) -> String {
    let rank = |s: &str| match s {
        "exhausted" => 3,
        "critical" => 2,
        "tight" => 1,
        _ => 0,
    };
    if rank(a) >= rank(b) {
        a.to_string()
    } else {
        b.to_string()
    }
}

/// 计算全部账号的 5H / 7D 双窗口配额续航预测
pub fn compute_quota_runway() -> QuotaRunwayReport {
    let accounts = crate::modules::list_accounts().unwrap_or_default();
    let current_id = crate::modules::get_current_account_id().ok().flatten();
    let now_sec = Utc::now().timestamp();

    let burn_1h = crate::modules::token_stats::query_account_burn_tokens(now_sec - 3600)
        .unwrap_or_default();
    let burn_5h = crate::modules::token_stats::query_account_burn_tokens(now_sec - 5 * 3600)
        .unwrap_or_default();
    let burn_24h = crate::modules::token_stats::query_account_burn_tokens(now_sec - 24 * 3600)
        .unwrap_or_default();

    let mut summaries: Vec<AccountQuotaRunwaySummary> = Vec::new();

    for acc in accounts {
        if acc.disabled {
            continue;
        }
        let Some(ref quota) = acc.quota else {
            continue;
        };
        if quota.is_forbidden {
            continue;
        }

        let email_key = acc.email.to_ascii_lowercase();
        let b1 = *burn_1h.get(&email_key).unwrap_or(&0);
        let b5 = *burn_5h.get(&email_key).unwrap_or(&0);
        let b24 = *burn_24h.get(&email_key).unwrap_or(&0);

        let rate_5h = if b1 > 0 {
            b1 as f64
        } else {
            (b5 as f64) / 5.0
        };
        let rate_7d = if b5 > 0 {
            (b5 as f64) / 5.0
        } else {
            (b24 as f64) / 24.0
        };

        let mut win_5h: Option<QuotaWindowRunway> = None;
        let mut win_7d: Option<QuotaWindowRunway> = None;

        if let Some(ref groups) = quota.quota_groups {
            for group in groups {
                for bucket in &group.buckets {
                    let w_lower = format!("{} {}", bucket.window, bucket.bucket_id).to_ascii_lowercase();
                    if w_lower.contains("5h") || w_lower.contains("five") {
                        let cand = evaluate_quota_window(
                            "5h",
                            &group.display_name,
                            bucket.remaining_fraction,
                            &bucket.reset_time,
                            bucket.cycle_tokens,
                            rate_5h,
                            now_sec,
                        );
                        if win_5h
                            .as_ref()
                            .map_or(true, |prev| cand.remaining_pct < prev.remaining_pct)
                        {
                            win_5h = Some(cand);
                        }
                    } else if w_lower.contains("week") || w_lower.contains("7d") {
                        let cand = evaluate_quota_window(
                            "weekly",
                            &group.display_name,
                            bucket.remaining_fraction,
                            &bucket.reset_time,
                            bucket.cycle_tokens,
                            rate_7d,
                            now_sec,
                        );
                        if win_7d
                            .as_ref()
                            .map_or(true, |prev| cand.remaining_pct < prev.remaining_pct)
                        {
                            win_7d = Some(cand);
                        }
                    }
                }
            }
        }

        // 若无 quota_groups（老快照），从 models 聚合兜底
        if win_5h.is_none() && win_7d.is_none() && !quota.models.is_empty() {
            let min_pct = quota
                .models
                .iter()
                .map(|m| m.percentage.clamp(0, 100))
                .min()
                .unwrap_or(100);
            let reset = quota
                .models
                .first()
                .map(|m| m.reset_time.as_str())
                .unwrap_or("");
            win_5h = Some(evaluate_quota_window(
                "5h",
                "模型聚合配额",
                f64::from(min_pct) / 100.0,
                reset,
                None,
                rate_5h,
                now_sec,
            ));
        }

        let overall_status = worse_runway_status(
            win_5h.as_ref().map(|w| w.runway_status.as_str()).unwrap_or("safe"),
            win_7d.as_ref().map(|w| w.runway_status.as_str()).unwrap_or("safe"),
        );

        summaries.push(AccountQuotaRunwaySummary {
            account_id: acc.id.clone(),
            email: acc.email.clone(),
            subscription_tier: quota.subscription_tier.clone(),
            is_current: current_id.as_deref() == Some(acc.id.as_str()),
            burn_tokens_1h: b1,
            burn_tokens_5h: b5,
            burn_tokens_24h: b24,
            window_5h: win_5h,
            window_7d: win_7d,
            overall_status,
        });
    }

    let current = summaries.iter().find(|s| s.is_current).cloned();
    let current_account_email = current.as_ref().map(|c| c.email.clone());

    let mut backups: Vec<AccountQuotaRunwaySummary> = summaries
        .iter()
        .filter(|s| !s.is_current && s.overall_status != "exhausted")
        .cloned()
        .collect();
    backups.sort_by(|a, b| {
        let score = |s: &AccountQuotaRunwaySummary| {
            let p5 = s.window_5h.as_ref().map(|w| w.remaining_pct).unwrap_or(100.0);
            let p7 = s.window_7d.as_ref().map(|w| w.remaining_pct).unwrap_or(100.0);
            p5.min(p7)
        };
        score(b).total_cmp(&score(a))
    });
    backups.truncate(3);

    QuotaRunwayReport {
        current_account_id: current_id,
        current_account_email,
        current,
        recommended_backups: backups,
        accounts: summaries,
    }
}

/// 生成聚合遥测总览（供前端一次拉取）
pub fn get_telemetry_overview(
    conversation_id: Option<&str>,
    days: u32,
) -> TelemetryOverview {
    let cfg = load_studio_config();
    let agent_status = super::auto_reapply::agent_status(cfg.install_dir.as_deref());
    let sessions = list_local_sessions(20);
    let active_session = inspect_session_context(conversation_id);
    let speed_report = compute_model_speed_leaderboard(days);
    let quota_runway = compute_quota_runway();

    TelemetryOverview {
        generated_at_ms: Utc::now().timestamp_millis(),
        capsule_enabled: cfg.telemetry_capsule_enabled,
        agent_status,
        sessions,
        active_session,
        speed_report,
        quota_runway,
    }
}

const CAPSULE_RENDERER_JS: &str = r#"(function(){
  if (window.__AGZH_TELEMETRY_CAPSULE_LOADED__) {
    if (typeof window.__AGZH_TELEMETRY_REFRESH__ === 'function') {
      window.__AGZH_TELEMETRY_REFRESH__();
    }
    return;
  }
  window.__AGZH_TELEMETRY_CAPSULE_LOADED__ = true;

  var ROOT_ID = 'agzh-telemetry-capsule-root';
  var STYLE_ID = 'agzh-telemetry-capsule-style';
  var state = {
    payload: null,
    expanded: false,
    collapsedDot: false,
    timer: null
  };

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '#' + ROOT_ID + '{position:fixed;top:6px;right:152px;z-index:2147483000;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;-webkit-app-region:no-drag;user-select:none;transition:opacity .2s ease,transform .2s ease;}',
      '#' + ROOT_ID + '.agzh-hidden-hole{opacity:0.18;pointer-events:auto;}',
      '#' + ROOT_ID + ' .agzh-pill{display:inline-flex;align-items:center;gap:8px;height:24px;padding:0 10px;border-radius:999px;font-size:11px;font-weight:600;line-height:1;cursor:pointer;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid rgba(148,163,184,0.28);box-shadow:0 4px 16px rgba(0,0,0,0.18);transition:all .18s ease;}',
      '#' + ROOT_ID + ' .agzh-pill:hover{transform:translateY(-1px);box-shadow:0 6px 20px rgba(0,0,0,0.25);}',
      '#' + ROOT_ID + '[data-theme="dark"] .agzh-pill{background:rgba(17,24,39,0.78);color:#e2e8f0;border-color:rgba(148,163,184,0.24);}',
      '#' + ROOT_ID + '[data-theme="light"] .agzh-pill{background:rgba(255,255,255,0.86);color:#1e293b;border-color:rgba(15,23,42,0.12);}',
      '#' + ROOT_ID + ' .agzh-dot{width:7px;height:7px;border-radius:50%;flex-shrink:0;}',
      '#' + ROOT_ID + ' .agzh-sep{opacity:0.35;}',
      '#' + ROOT_ID + ' .agzh-pop{position:absolute;top:30px;right:0;width:296px;padding:12px;border-radius:14px;backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);border:1px solid rgba(148,163,184,0.26);box-shadow:0 16px 40px rgba(0,0,0,0.32);font-size:12px;display:none;}',
      '#' + ROOT_ID + '[data-theme="dark"] .agzh-pop{background:rgba(15,23,42,0.92);color:#e2e8f0;}',
      '#' + ROOT_ID + '[data-theme="light"] .agzh-pop{background:rgba(255,255,255,0.95);color:#0f172a;}',
      '#' + ROOT_ID + ' .agzh-pop.open{display:block;}',
      '#' + ROOT_ID + ' .agzh-row{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:8px;}',
      '#' + ROOT_ID + ' .agzh-lbl{opacity:0.7;font-size:11px;}',
      '#' + ROOT_ID + ' .agzh-val{font-weight:600;font-variant-numeric:tabular-nums;}',
      '#' + ROOT_ID + ' .agzh-bar{height:5px;border-radius:999px;background:rgba(148,163,184,0.22);overflow:hidden;margin:4px 0 10px;}',
      '#' + ROOT_ID + ' .agzh-bar-fill{height:100%;border-radius:999px;transition:width .25s ease;}',
      '#' + ROOT_ID + ' .agzh-head{display:flex;justify-content:space-between;align-items:center;padding-bottom:8px;margin-bottom:8px;border-bottom:1px solid rgba(148,163,184,0.18);font-weight:700;font-size:12px;}',
      '#' + ROOT_ID + ' .agzh-btn{background:transparent;border:none;color:inherit;opacity:0.65;cursor:pointer;font-size:11px;padding:2px 6px;border-radius:6px;}',
      '#' + ROOT_ID + ' .agzh-btn:hover{opacity:1;background:rgba(148,163,184,0.16);}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);
  }

  function detectTheme() {
    try {
      var bg = window.getComputedStyle(document.body).backgroundColor || '';
      var m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (m) {
        var lum = (Number(m[1]) * 0.299 + Number(m[2]) * 0.587 + Number(m[3]) * 0.114);
        return lum > 150 ? 'light' : 'dark';
      }
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) return 'light';
    } catch (_e) {}
    return 'dark';
  }

  function fmtTokens(n) {
    n = Number(n || 0);
    if (n >= 1000000) return (n / 1000000).toFixed(2) + 'M';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'K';
    return String(Math.round(n));
  }

  function fmtClock(sec) {
    sec = Math.max(0, Math.round(Number(sec || 0)));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return m + ':' + (s < 10 ? '0' + s : s);
  }

  function ensureRoot() {
    if (!document.body) return null;
    ensureStyle();
    var root = document.getElementById(ROOT_ID);
    if (!root) {
      root = document.createElement('div');
      root.id = ROOT_ID;
      root.innerHTML = '<div class="agzh-pill" title="点击展开遥测详单 · 双击折叠"></div><div class="agzh-pop"></div>';
      document.body.appendChild(root);

      var pill = root.querySelector('.agzh-pill');
      pill.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (state.collapsedDot) {
          state.collapsedDot = false;
          render();
          return;
        }
        state.expanded = !state.expanded;
        render();
      });
      pill.addEventListener('dblclick', function (ev) {
        ev.stopPropagation();
        state.expanded = false;
        state.collapsedDot = !state.collapsedDot;
        render();
      });
      document.addEventListener('click', function (ev) {
        if (state.expanded && root && !root.contains(ev.target)) {
          state.expanded = false;
          render();
        }
      });
    }
    root.setAttribute('data-theme', detectTheme());
    var hasHole = document.body.getAttribute('data-has-browser-hole') === 'true';
    root.classList.toggle('agzh-hidden-hole', hasHole);
    return root;
  }

  function computeLiveCacheSec(p) {
    if (!p || !p.updated_at_ms) return 0;
    var elapsed = Math.max(0, Math.floor((Date.now() - Number(p.updated_at_ms)) / 1000));
    return Math.max(0, 300 - elapsed);
  }

  function render() {
    var p = state.payload;
    var root = document.getElementById(ROOT_ID);
    if (!p || p.enabled === false) {
      if (root) root.remove();
      return;
    }
    root = ensureRoot();
    if (!root) return;

    var pill = root.querySelector('.agzh-pill');
    var pop = root.querySelector('.agzh-pop');

    var ctxPct = Number(p.ctx_pct || 0);
    var dotColor = ctxPct >= 90 ? '#ef4444' : (ctxPct >= 75 ? '#f59e0b' : '#10b981');
    var cacheSec = computeLiveCacheSec(p);
    var tpsText = p.tps ? (Number(p.tps).toFixed(1) + ' tok/s') : '-- tok/s';
    var q5 = (p.quota_5h_pct !== null && p.quota_5h_pct !== undefined) ? (Math.round(p.quota_5h_pct) + '%') : '--';
    var q7 = (p.quota_7d_pct !== null && p.quota_7d_pct !== undefined) ? (Math.round(p.quota_7d_pct) + '%') : '--';

    if (state.collapsedDot) {
      pill.innerHTML = '<span class="agzh-dot" style="background:' + dotColor + '"></span><span>遥测</span>';
      pop.classList.remove('open');
      return;
    }

    pill.innerHTML =
      '<span class="agzh-dot" style="background:' + dotColor + '"></span>' +
      '<span>CTX ' + ctxPct.toFixed(0) + '%</span>' +
      '<span class="agzh-sep">·</span>' +
      '<span>缓存 ' + fmtClock(cacheSec) + '</span>' +
      '<span class="agzh-sep">·</span>' +
      '<span>' + tpsText + '</span>' +
      '<span class="agzh-sep">·</span>' +
      '<span>5H ' + q5 + ' / 7D ' + q7 + '</span>';

    if (state.expanded) {
      var remainCompact = fmtTokens(p.remaining_before_compact || 0);
      var hitRate = Number(p.cache_hit_pct || 0).toFixed(1) + '%';
      var ttftText = p.ttft_ms ? (Math.round(p.ttft_ms) + ' ms') : '--';
      var modelLabel = String(p.model || '未知模型');
      var adviceText = String(p.runway_advice || '正在采集实时配额与上下文数据');

      pop.innerHTML =
        '<div class="agzh-head">' +
          '<span>Antigravity 实时遥测</span>' +
          '<button class="agzh-btn" data-act="fold">折叠</button>' +
        '</div>' +
        '<div class="agzh-row"><span class="agzh-lbl">当前模型</span><span class="agzh-val">' + modelLabel + '</span></div>' +
        '<div class="agzh-row"><span class="agzh-lbl">上下文占用</span><span class="agzh-val">' + fmtTokens(p.ctx_tokens) + ' / ' + fmtTokens(p.ctx_limit) + ' (' + ctxPct.toFixed(1) + '%)</span></div>' +
        '<div class="agzh-bar"><div class="agzh-bar-fill" style="width:' + Math.min(100, ctxPct) + '%;background:' + dotColor + '"></div></div>' +
        '<div class="agzh-row"><span class="agzh-lbl">距 97% 压缩线余量</span><span class="agzh-val">' + remainCompact + ' tokens</span></div>' +
        '<div class="agzh-row"><span class="agzh-lbl">缓存命中 / 保活</span><span class="agzh-val">' + hitRate + ' · ' + fmtClock(cacheSec) + '</span></div>' +
        '<div class="agzh-row"><span class="agzh-lbl">输出速率 / 首字延迟</span><span class="agzh-val">' + tpsText + ' · ' + ttftText + '</span></div>' +
        '<div class="agzh-row"><span class="agzh-lbl">双窗口配额</span><span class="agzh-val">5H ' + q5 + ' / 7D ' + q7 + '</span></div>' +
        '<div style="margin-top:8px;padding:7px 9px;border-radius:8px;background:rgba(148,163,184,0.12);font-size:11px;line-height:1.45;opacity:0.9;">' + adviceText + '</div>';

      var foldBtn = pop.querySelector('[data-act="fold"]');
      if (foldBtn) {
        foldBtn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          state.expanded = false;
          state.collapsedDot = true;
          render();
        });
      }
      pop.classList.add('open');
    } else {
      pop.classList.remove('open');
    }
  }

  window.__AGZH_TELEMETRY_UPDATE__ = function (payload) {
    state.payload = payload || null;
    render();
  };
  window.__AGZH_TELEMETRY_REFRESH__ = render;
  window.__AGZH_TELEMETRY_DISPOSE__ = function () {
    if (state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
    var root = document.getElementById(ROOT_ID);
    if (root) root.remove();
    var st = document.getElementById(STYLE_ID);
    if (st) st.remove();
    delete window.__AGZH_TELEMETRY_CAPSULE_LOADED__;
  };

  if (!state.timer) {
    state.timer = setInterval(function () {
      if (state.payload && state.payload.enabled !== false) {
        render();
      }
    }, 1000);
  }
})();
"#;

/// 写入（或在变更时更新）官方客户端顶栏遥测胶囊脚本
pub fn ensure_telemetry_capsule_assets() -> Result<(), String> {
    let dir = compiled_dir();
    let js_path = dir.join("telemetry-capsule.js");
    let need_write = if !LAST_CAPSULE_JS_WRITTEN.load(Ordering::Relaxed) || !js_path.is_file() {
        true
    } else {
        std::fs::read_to_string(&js_path)
            .map(|existing| existing != CAPSULE_RENDERER_JS)
            .unwrap_or(true)
    };

    if need_write {
        atomic_write_text(&js_path, CAPSULE_RENDERER_JS)?;
        LAST_CAPSULE_JS_WRITTEN.store(true, Ordering::Relaxed);
    }
    Ok(())
}

/// 生成并同步轻量顶栏遥测胶囊快照到 `compiled/telemetry-capsule.json`
pub fn sync_telemetry_capsule_snapshot() -> Result<(), String> {
    let cfg = load_studio_config();
    let dir = compiled_dir();
    let json_path = dir.join("telemetry-capsule.json");

    if !cfg.telemetry_capsule_enabled {
        let disabled_payload = json!({
            "enabled": false
        })
        .to_string();
        let unchanged = LAST_CAPSULE_JSON
            .lock()
            .ok()
            .and_then(|g| g.clone())
            .as_deref()
            == Some(disabled_payload.as_str())
            && json_path.is_file();
        if !unchanged {
            atomic_write_text(&json_path, &disabled_payload)?;
            if let Ok(mut g) = LAST_CAPSULE_JSON.lock() {
                *g = Some(disabled_payload);
            }
        }
        return Ok(());
    }

    ensure_telemetry_capsule_assets()?;

    let active = inspect_session_context(None);
    let speed = compute_model_speed_leaderboard(7);
    let runway = compute_quota_runway();

    let model_name = active
        .as_ref()
        .map(|s| s.model.clone())
        .or_else(|| speed.entries.first().map(|e| e.display_name.clone()))
        .unwrap_or_else(|| "Antigravity".to_string());

    let matched_speed = speed.entries.iter().find(|e| e.model == model_name.to_ascii_lowercase());
    let tps = active
        .as_ref()
        .and_then(|s| s.last_est_tps)
        .or_else(|| {
            matched_speed.and_then(|e| e.streaming_tps_p50.or(e.e2e_tps_p50))
        })
        .or_else(|| {
            speed
                .entries
                .first()
                .and_then(|e| e.streaming_tps_p50.or(e.e2e_tps_p50))
        });
    let ttft_ms = matched_speed
        .and_then(|e| e.ttft_p50_ms)
        .or_else(|| speed.entries.first().and_then(|e| e.ttft_p50_ms));

    let q5 = runway
        .current
        .as_ref()
        .and_then(|c| c.window_5h.as_ref().map(|w| w.remaining_pct));
    let q7 = runway
        .current
        .as_ref()
        .and_then(|c| c.window_7d.as_ref().map(|w| w.remaining_pct));
    let advice = runway
        .current
        .as_ref()
        .and_then(|c| {
            c.window_5h
                .as_ref()
                .or(c.window_7d.as_ref())
                .map(|w| w.advice.clone())
        })
        .unwrap_or_else(|| "实时监控本地会话与配额状态".to_string());

    let payload = json!({
        "enabled": true,
        "model": model_name,
        "ctx_tokens": active.as_ref().map(|s| s.current_context_tokens).unwrap_or(0),
        "ctx_limit": active.as_ref().map(|s| s.context_limit).unwrap_or(200_000),
        "ctx_pct": active.as_ref().map(|s| s.context_usage_pct).unwrap_or(0.0),
        "remaining_before_compact": active.as_ref().map(|s| s.remaining_before_compact).unwrap_or(194_000),
        "cache_hit_pct": active.as_ref().map(|s| s.cache_hit_rate_pct).unwrap_or(0.0),
        "updated_at_ms": active.as_ref().map(|s| s.updated_at_ms).unwrap_or(0),
        "tps": tps,
        "ttft_ms": ttft_ms,
        "quota_5h_pct": q5,
        "quota_7d_pct": q7,
        "runway_advice": advice
    })
    .to_string();

    let unchanged = LAST_CAPSULE_JSON
        .lock()
        .ok()
        .and_then(|g| g.clone())
        .as_deref()
        == Some(payload.as_str())
        && json_path.is_file();
    if !unchanged {
        atomic_write_text(&json_path, &payload)?;
        if let Ok(mut g) = LAST_CAPSULE_JSON.lock() {
            *g = Some(payload);
        }
    }
    Ok(())
}

/// 启动后台遥测胶囊增量同步任务（每 3 秒检查一次，无变更零写盘）
pub fn start_telemetry_sync_loop() {
    if TELEMETRY_LOOP_STARTED
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }

    tauri::async_runtime::spawn(async {
        loop {
            let _ = tokio::task::spawn_blocking(sync_telemetry_capsule_snapshot).await;
            tokio::time::sleep(std::time::Duration::from_secs(3)).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_infer_context_limit_variants() {
        assert_eq!(infer_context_limit("gemini-4-neon-medium"), 1_000_000);
        assert_eq!(infer_context_limit("claude-opus-4-6"), 200_000);
        assert_eq!(infer_context_limit("gpt-4o"), 128_000);
        assert_eq!(infer_context_limit("gemini-200k-custom"), 200_000);
    }

    #[test]
    fn test_parse_transcript_compact_line_and_cache() {
        let dir = tempfile::tempdir().unwrap();
        let log_path = dir.path().join("transcript.jsonl");
        let content = [
            r#"{"step_index":0,"type":"USER_INPUT","created_at":"2026-12-16T02:00:00Z","content":"<USER_REQUEST>\n帮我优化上下文压缩\n</USER_REQUEST>"}"#,
            r#"{"step_index":1,"type":"PLANNER_RESPONSE","created_at":"2026-12-16T02:00:04Z","model":"claude-sonnet-4-5","input_tokens":100000,"cache_read_tokens":80000,"output_tokens":400,"thinking":"思考中...","content":"完成"}"#,
            r#"{"step_index":2,"type":"PLANNER_RESPONSE","created_at":"2026-12-16T02:00:14Z","model":"claude-sonnet-4-5","input_tokens":150000,"cache_read_tokens":120000,"output_tokens":500,"thinking":"继续思考","content":"结果"}"#,
        ]
        .join("\n");
        std::fs::write(&log_path, content).unwrap();

        let now_ms = parse_rfc3339_ms("2026-12-16T02:01:14Z").unwrap();
        let detail = parse_transcript_file("conv-1234", &log_path, now_ms, now_ms).unwrap();

        assert_eq!(detail.title, "帮我优化上下文压缩");
        assert_eq!(detail.context_limit, 200_000);
        assert_eq!(detail.compact_line_tokens, 194_000);
        assert_eq!(detail.current_context_tokens, 150_000);
        assert_eq!(detail.remaining_before_compact, 44_000);
        assert_eq!(detail.context_usage_pct, 75.0);
        assert_eq!(detail.cache_hit_rate_pct, 80.0);
        assert_eq!(detail.cache_countdown_sec, 240);
        assert_eq!(detail.turns.len(), 2);
        assert_eq!(detail.turns[1].duration_ms, Some(10_000));
        assert_eq!(detail.turns[1].est_tps, Some(50.0));
    }

    #[test]
    fn test_aggregate_speed_samples_percentiles() {
        let samples = vec![
            SpeedSample {
                model: "gemini-4-neon".into(),
                source: "proxy",
                input_tokens: 10_000,
                ttft_ms: Some(400.0),
                streaming_tps: Some(80.0),
                e2e_tps: Some(60.0),
            },
            SpeedSample {
                model: "gemini-4-neon".into(),
                source: "proxy",
                input_tokens: 40_000,
                ttft_ms: Some(600.0),
                streaming_tps: Some(100.0),
                e2e_tps: Some(70.0),
            },
            SpeedSample {
                model: "gemini-4-neon".into(),
                source: "desktop",
                input_tokens: 80_000,
                ttft_ms: None,
                streaming_tps: None,
                e2e_tps: Some(90.0),
            },
        ];

        let report = aggregate_speed_samples(7, samples);
        assert_eq!(report.total_samples, 3);
        assert_eq!(report.proxy_samples, 2);
        assert_eq!(report.desktop_samples, 1);
        assert_eq!(report.entries.len(), 1);
        let entry = &report.entries[0];
        assert_eq!(entry.source, "mixed");
        assert_eq!(entry.streaming_tps_p50, Some(90.0));
        assert_eq!(entry.ttft_p50_ms, Some(500.0));
        assert_eq!(entry.e2e_tps_p50, Some(70.0));
        assert_eq!(entry.ctx_buckets.len(), 3);
    }

    #[test]
    fn test_evaluate_quota_window_runway_statuses() {
        let now = 1_700_000_000;
        let reset_far = DateTime::<Utc>::from_timestamp(now + 10_000, 0)
            .unwrap()
            .to_rfc3339();

        let exhausted = evaluate_quota_window("5h", "Gemini", 0.0, &reset_far, Some(100_000), 10_000.0, now);
        assert_eq!(exhausted.runway_status, "exhausted");

        let critical = evaluate_quota_window("5h", "Gemini", 0.10, &reset_far, Some(90_000), 10_000.0, now);
        assert_eq!(critical.runway_status, "critical");

        // 剩余 50%，cycle_tokens=50000 => 估算剩余 50000，若每小时烧 36000 => ~5000 秒耗尽 < 10000 秒重置
        let tight = evaluate_quota_window("5h", "Gemini", 0.50, &reset_far, Some(50_000), 36_000.0, now);
        assert_eq!(tight.runway_status, "tight");

        // 剩余 80%，每小时烧 2000 => 可撑很久
        let safe = evaluate_quota_window("5h", "Gemini", 0.80, &reset_far, Some(20_000), 2_000.0, now);
        assert_eq!(safe.runway_status, "safe");
    }
}
