import React, { useEffect, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  ComponentHealth,
  DebugCategory,
  debugLogger,
  DebugSnapshot,
  HealthStatus,
} from '../debug/debugLogger';
import { formatBytes } from '../storage/readingsStorage';
import { COLORS, RADII } from '../theme/colourBlock';

type LogFilter = 'all' | 'errors' | DebugCategory;

const FILTER_OPTIONS: { id: LogFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'errors', label: 'Errors' },
  { id: 'ble', label: 'BLE' },
  { id: 'obd', label: 'OBD' },
  { id: 'sarvam', label: 'Sarvam' },
  { id: 'sqlite', label: 'SQLite' },
];

function statusStyle(status: HealthStatus): { bg: string; fg: string; label: string } {
  switch (status) {
    case 'healthy':
      return { bg: COLORS.metricCoolant, fg: COLORS.ink, label: 'OK' };
    case 'degraded':
      return { bg: COLORS.metricSpeed, fg: COLORS.ink, label: 'SLOW' };
    case 'error':
      return { bg: COLORS.dangerBg, fg: COLORS.dangerText, label: 'ERR' };
    default:
      return { bg: COLORS.canvasBg, fg: COLORS.subtext, label: 'IDLE' };
  }
}

function formatClock(epochMs: number | null): string {
  if (!epochMs) return '--';
  return new Date(epochMs).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export interface DebuggerScreenProps {
  onBack: () => void;
}

export function DebuggerScreen({ onBack }: DebuggerScreenProps) {
  const [snapshot, setSnapshot] = useState<DebugSnapshot>(() => debugLogger.getSnapshot());
  const [filter, setFilter] = useState<LogFilter>('all');
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    debugLogger.init().catch(() => {});
    return debugLogger.subscribe(setSnapshot);
  }, []);

  const handleClearLogs = () => {
    Alert.alert(
      'Clear debug logs?',
      'This deletes all stored debug statements from the device.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear Logs',
          style: 'destructive',
          onPress: () => {
            debugLogger.clearLogs().catch(() => {});
          },
        },
      ]
    );
  };

  const handleExportLogs = async () => {
    setIsExporting(true);
    try {
      await debugLogger.exportLogsFile();
    } catch (err) {
      Alert.alert(
        'Export failed',
        err instanceof Error ? err.message : 'Could not export debug logs.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const { health, recentLogs, storage } = snapshot;
  const storagePct = Math.min(100, (storage.sizeBytes / storage.maxBytes) * 100);

  const filteredLogs = recentLogs.filter((entry) => {
    if (filter === 'all') return true;
    if (filter === 'errors') return entry.level === 'error' || entry.level === 'warn';
    return entry.category === filter;
  });

  const errorComponents = health.filter((h) => h.status === 'error').length;
  const degradedComponents = health.filter((h) => h.status === 'degraded').length;

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Top Bar */}
      <View style={styles.topBar}>
        <TouchableOpacity activeOpacity={0.8} onPress={onBack} style={styles.circleBtn}>
          <Text style={styles.backGlyph}>‹</Text>
        </TouchableOpacity>
        <TouchableOpacity
          activeOpacity={0.8}
          disabled={storage.entryCount === 0 || isExporting}
          onPress={handleExportLogs}
          style={[
            styles.circleBtn,
            (storage.entryCount === 0 || isExporting) && styles.disabled,
          ]}
        >
          <Text style={styles.exportGlyph}>↑</Text>
        </TouchableOpacity>
      </View>

      {/* Title */}
      <View style={styles.titleBlock}>
        <Text style={styles.pageTitle}>Debugger & health</Text>
        <Text style={styles.subTitle}>
          {errorComponents > 0
            ? `${errorComponents} connection issue(s) detected`
            : degradedComponents > 0
              ? `${degradedComponents} slow/degraded component(s)`
              : 'Live health of Bluetooth, OBD-II, SQLite & Sarvam AI'}
        </Text>
      </View>

      {/* Component Health Card */}
      <Text style={styles.sectionTitle}>Connection & model health</Text>
      <View style={styles.healthCard}>
        {health.map((item: ComponentHealth, idx: number) => {
          const badge = statusStyle(item.status);
          return (
            <View
              key={item.id}
              style={[styles.healthRow, idx > 0 ? styles.rowBorderTop : null]}
            >
              <View style={styles.flex1}>
                <View style={styles.healthTopLine}>
                  <Text style={styles.healthLabel}>{item.label}</Text>
                  <View style={[styles.statusBadge, { backgroundColor: badge.bg }]}>
                    <Text style={[styles.statusBadgeText, { color: badge.fg }]}>
                      {badge.label}
                    </Text>
                  </View>
                </View>

                <Text style={styles.healthSummary} numberOfLines={2}>
                  {item.summary}
                </Text>

                <Text style={styles.healthMeta}>
                  OK {item.successCount} · ERR {item.errorCount}
                  {item.lastLatencyMs !== null ? ` · ${item.lastLatencyMs} ms` : ''}
                  {item.lastSuccessAtMs ? ` · Last OK ${formatClock(item.lastSuccessAtMs)}` : ''}
                </Text>

                {item.lastError && item.status === 'error' ? (
                  <Text style={styles.healthErrorText} numberOfLines={2}>
                    Last error ({formatClock(item.lastErrorAtMs)}): {item.lastError}
                  </Text>
                ) : null}
              </View>
            </View>
          );
        })}
      </View>

      {/* Debug Log Storage Card (10 MB cap, prunes 1 MB on rollover) */}
      <Text style={styles.sectionTitle}>Debug log storage</Text>
      <View style={styles.storageCard}>
        <View style={styles.storageHeader}>
          <Text style={styles.storageHeadline}>
            {formatBytes(storage.sizeBytes)} of {formatBytes(storage.maxBytes)}
          </Text>
          <Text style={styles.storageSub}>
            {storage.entryCount} entries · trims 1 MB automatically when exceeding 10 MB
            {storage.rolloverCount > 0 ? ` (${storage.rolloverCount} rollover)` : ''}
          </Text>
        </View>

        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${Math.max(storagePct, 2)}%` }]} />
        </View>

        <View style={styles.actionsRow}>
          <TouchableOpacity
            activeOpacity={0.85}
            disabled={storage.entryCount === 0 || isExporting}
            onPress={handleExportLogs}
            style={[
              styles.exportBtn,
              (storage.entryCount === 0 || isExporting) && styles.disabled,
            ]}
          >
            <Text style={styles.exportBtnText}>
              {isExporting ? 'Preparing...' : '↑  Export logs'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.85}
            disabled={storage.entryCount === 0}
            onPress={handleClearLogs}
            style={[styles.clearBtn, storage.entryCount === 0 && styles.disabled]}
          >
            <Text style={styles.clearBtnText}>Clear</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Recent Debug Statements */}
      <View style={styles.logsHeaderRow}>
        <Text style={styles.sectionTitleInline}>Recent debug logs</Text>
        <Text style={styles.logsCount}>{filteredLogs.length} shown</Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
      >
        {FILTER_OPTIONS.map((opt) => {
          const active = opt.id === filter;
          return (
            <TouchableOpacity
              key={opt.id}
              activeOpacity={0.8}
              onPress={() => setFilter(opt.id)}
              style={[styles.filterChip, active ? styles.filterChipActive : null]}
            >
              <Text style={[styles.filterChipText, active ? styles.filterChipTextActive : null]}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <View style={styles.logsCard}>
        {filteredLogs.length === 0 ? (
          <Text style={styles.emptyLogsText}>
            No debug logs match this filter yet. Connect OBD-II, run Demo Mode, or ask Sarvam AI to
            see live diagnostics here.
          </Text>
        ) : (
          filteredLogs.slice(0, 60).map((entry, idx) => (
            <View
              key={entry.id}
              style={[styles.logRow, idx > 0 ? styles.rowBorderTop : null]}
            >
              <View style={styles.logTopLine}>
                <Text style={styles.logTime}>{formatClock(entry.epochMs)}</Text>
                <View
                  style={[
                    styles.levelPill,
                    entry.level === 'error'
                      ? styles.levelError
                      : entry.level === 'warn'
                        ? styles.levelWarn
                        : styles.levelInfo,
                  ]}
                >
                  <Text
                    style={[
                      styles.levelPillText,
                      entry.level === 'error' ? styles.levelErrorText : null,
                    ]}
                  >
                    {entry.category.toUpperCase()} · {entry.level.toUpperCase()}
                  </Text>
                </View>
              </View>
              <Text style={styles.logMessage}>{entry.message}</Text>
              {entry.detail ? (
                <Text style={styles.logDetail} numberOfLines={3}>
                  {entry.detail}
                </Text>
              ) : null}
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: COLORS.canvasBg,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 32,
    gap: 10,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  circleBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backGlyph: {
    fontSize: 28,
    fontWeight: '700',
    color: COLORS.ink,
    marginTop: -3,
  },
  exportGlyph: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.ink,
  },
  titleBlock: {
    paddingHorizontal: 4,
    paddingVertical: 4,
    gap: 2,
  },
  pageTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: -0.5,
  },
  subTitle: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.subtext,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.ink,
    paddingHorizontal: 4,
    paddingTop: 8,
  },
  logsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingTop: 8,
  },
  sectionTitleInline: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.ink,
  },
  logsCount: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.subtext,
  },
  healthCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.white,
    paddingHorizontal: 18,
    paddingVertical: 6,
  },
  healthRow: {
    paddingVertical: 12,
  },
  rowBorderTop: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  flex1: {
    flex: 1,
  },
  healthTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  healthLabel: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.ink,
    flex: 1,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  healthSummary: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
    marginTop: 4,
  },
  healthMeta: {
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.subtext,
    marginTop: 2,
  },
  healthErrorText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.dangerText,
    marginTop: 4,
  },
  storageCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.white,
    padding: 18,
    gap: 14,
  },
  storageHeader: {
    gap: 4,
  },
  storageHeadline: {
    fontSize: 24,
    fontWeight: '800',
    color: COLORS.ink,
  },
  storageSub: {
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.subtext,
  },
  progressTrack: {
    height: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.trackMuted,
    overflow: 'hidden',
  },
  progressFill: {
    height: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.brand,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  exportBtn: {
    flex: 1,
    height: 48,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exportBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.ink,
  },
  clearBtn: {
    height: 48,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.canvasBg,
    paddingHorizontal: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
  },
  disabled: {
    opacity: 0.45,
  },
  filterRow: {
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    height: 36,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.white,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterChipActive: {
    backgroundColor: COLORS.ink,
  },
  filterChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  filterChipTextActive: {
    color: COLORS.white,
  },
  logsCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.white,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  emptyLogsText: {
    fontSize: 13,
    color: COLORS.subtext,
    paddingVertical: 14,
    lineHeight: 19,
  },
  logRow: {
    paddingVertical: 10,
    gap: 3,
  },
  logTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  logTime: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.subtext,
  },
  levelPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
  },
  levelInfo: {
    backgroundColor: COLORS.surfaceSubtle,
  },
  levelWarn: {
    backgroundColor: COLORS.metricSpeed,
  },
  levelError: {
    backgroundColor: COLORS.dangerBg,
  },
  levelPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: COLORS.ink,
  },
  levelErrorText: {
    color: COLORS.dangerText,
  },
  logMessage: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  logDetail: {
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.subtext,
  },
});
