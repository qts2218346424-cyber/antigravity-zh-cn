import {
  formatCompactTokens,
  formatCountdown,
  formatDurationSec,
  getCompactWarningLevel,
  getRunwayBadgeMeta,
  getStabilityMeta,
} from '../telemetryFormat.ts';

function assertEqual<T>(actual: T, expected: T, label: string): void {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

function runTests(): void {
  assertEqual(formatCompactTokens(0), '0', '0 tokens');
  assertEqual(formatCompactTokens(850), '850', '850 tokens');
  assertEqual(formatCompactTokens(15_400), '15.4K', '15.4K tokens');
  assertEqual(formatCompactTokens(1_250_000), '1.25M', '1.25M tokens');

  assertEqual(formatCountdown(0), '0:00', 'countdown 0');
  assertEqual(formatCountdown(65), '1:05', 'countdown 65');
  assertEqual(formatCountdown(300), '5:00', 'countdown 300');

  assertEqual(formatDurationSec(null), '--', 'duration null');
  assertEqual(formatDurationSec(45), '45 秒', 'duration 45s');
  assertEqual(formatDurationSec(180), '3 分钟', 'duration 3m');
  assertEqual(formatDurationSec(5400), '1 小时 30 分', 'duration 90m');
  assertEqual(formatDurationSec(90000), '1 天 1 小时', 'duration 25h');

  assertEqual(getCompactWarningLevel(35).level, 'normal', 'ctx normal');
  assertEqual(getCompactWarningLevel(80).level, 'warning', 'ctx warning');
  assertEqual(getCompactWarningLevel(92).level, 'danger', 'ctx danger');

  assertEqual(getRunwayBadgeMeta('safe').label, '可撑到重置', 'runway safe');
  assertEqual(getRunwayBadgeMeta('tight').label, '偏紧 · 可能提前耗尽', 'runway tight');
  assertEqual(getRunwayBadgeMeta('critical').label, '高危预警', 'runway critical');
  assertEqual(getRunwayBadgeMeta('exhausted').label, '已耗尽', 'runway exhausted');

  assertEqual(getStabilityMeta('tight').label, '极稳', 'stability tight');
  assertEqual(getStabilityMeta('volatile').label, '波动', 'stability volatile');

  console.log('telemetryFormat.test.ts: 全部断言通过');
}

runTests();
