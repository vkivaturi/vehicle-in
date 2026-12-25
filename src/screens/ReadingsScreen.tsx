import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { formatBytes } from '../storage/readingsStorage';
import { COLORS, RADII } from '../theme/colourBlock';
import { ObdReadingDump, StorageStats } from '../types/obd';

export interface ReadingsScreenProps {
  storageStats: StorageStats;
  recentReadings: ObdReadingDump[];
  pollIntervalSec: number;
  isExporting: boolean;
  onExport: () => void;
  onClear: () => void;
  onSelectReading: (reading: ObdReadingDump) => void;
}

export function ReadingsScreen({
  storageStats,
  recentReadings,
  pollIntervalSec,
  isExporting,
  onExport,
  onClear,
  onSelectReading,
}: ReadingsScreenProps) {
  const storagePct = Math.min(100, (storageStats.sizeBytes / storageStats.maxBytes) * 100);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View style={styles.headerRow}>
        <Text style={styles.pageTitle}>Readings</Text>
        <Text style={styles.headerCount}>{recentReadings.length} of 10</Text>
      </View>

      {/* Storage Card */}
      <View style={styles.storageCard}>
        <View style={styles.storageHeader}>
          <Text style={styles.storageHeadline}>
            {formatBytes(storageStats.sizeBytes)} of {formatBytes(storageStats.maxBytes)}
          </Text>
          <Text style={styles.storageSub}>
            {storageStats.readingCount} readings stored · oldest removed first
          </Text>
        </View>

        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${Math.max(storagePct, 2)}%` }]} />
        </View>

        <View style={styles.actionsRow}>
          <TouchableOpacity
            activeOpacity={0.85}
            disabled={storageStats.readingCount === 0 || isExporting}
            onPress={onExport}
            style={[
              styles.exportBtn,
              (storageStats.readingCount === 0 || isExporting) && styles.disabled,
            ]}
          >
            <Text style={styles.exportBtnText}>
              {isExporting ? 'Preparing...' : '↑  Export JSON'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.85}
            disabled={storageStats.readingCount === 0}
            onPress={onClear}
            style={[styles.clearBtn, storageStats.readingCount === 0 && styles.disabled]}
          >
            <Text style={styles.clearBtnText}>Clear</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Section Title */}
      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>Last 10 dumps</Text>
        <Text style={styles.sectionMeta}>Every {pollIntervalSec} s</Text>
      </View>

      {/* Dump List */}
      {recentReadings.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No readings yet</Text>
          <Text style={styles.emptySub}>
            Connect your Vgate iCar Pro or switch on Demo mode in the Drive tab to capture OBD-II
            readings.
          </Text>
        </View>
      ) : (
        recentReadings.map((reading, index) => {
          const isLatest = index === 0;
          const timeStr = new Date(reading.epochMs).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          });
          const pidCount = Object.keys(reading.pids).length;
          const speed = reading.pids['0D']?.value;
          const rpm = reading.pids['0C']?.value;
          const voltage =
            reading.pids['42']?.value !== null && reading.pids['42']?.value !== undefined
              ? `${reading.pids['42'].value} V`
              : reading.adapterInfo.batteryVoltage ?? '--';

          return (
            <TouchableOpacity
              key={reading.id}
              activeOpacity={0.85}
              onPress={() => onSelectReading(reading)}
              style={[styles.dumpRow, isLatest ? styles.dumpRowLatest : null]}
            >
              <View style={styles.dumpLeft}>
                <Text style={[styles.dumpTime, isLatest ? styles.dumpTimeLatest : null]}>
                  {timeStr}
                </Text>
                <Text style={[styles.dumpMeta, isLatest ? styles.dumpMetaLatest : null]}>
                  {isLatest ? `Latest · ${pidCount} PIDs` : `${pidCount} PIDs`}
                </Text>
              </View>

              <View style={styles.pillsRow}>
                <View style={[styles.metricPill, { backgroundColor: COLORS.metricSpeed }]}>
                  <Text style={styles.metricPillText}>
                    {speed !== null && speed !== undefined ? `${speed} km/h` : '--'}
                  </Text>
                </View>
                <View style={[styles.metricPill, { backgroundColor: COLORS.metricRpm }]}>
                  <Text style={styles.metricPillText}>
                    {typeof rpm === 'number' ? Math.round(rpm).toLocaleString() : rpm ?? '--'}
                  </Text>
                </View>
                <View style={[styles.metricPill, { backgroundColor: COLORS.metricBattery }]}>
                  <Text style={styles.metricPillText}>{voltage}</Text>
                </View>
              </View>
            </TouchableOpacity>
          );
        })
      )}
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
    paddingBottom: 24,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  pageTitle: {
    fontSize: 30,
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: -0.5,
  },
  headerCount: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.subtext,
  },
  storageCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.white,
    padding: 20,
    gap: 16,
  },
  storageHeader: {
    gap: 4,
  },
  storageHeadline: {
    fontSize: 28,
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: -0.5,
  },
  storageSub: {
    fontSize: 14,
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
    height: 54,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exportBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.ink,
  },
  clearBtn: {
    height: 54,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.canvasBg,
    paddingHorizontal: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.ink,
  },
  disabled: {
    opacity: 0.45,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingTop: 10,
    paddingBottom: 2,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.ink,
  },
  sectionMeta: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.subtext,
  },
  emptyCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.white,
    padding: 24,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.ink,
  },
  emptySub: {
    fontSize: 14,
    color: COLORS.subtext,
    textAlign: 'center',
    lineHeight: 20,
  },
  dumpRow: {
    minHeight: 72,
    borderRadius: RADII.row,
    backgroundColor: COLORS.white,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dumpRowLatest: {
    backgroundColor: COLORS.coachPlum,
  },
  dumpLeft: {
    flex: 1,
  },
  dumpTime: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.ink,
  },
  dumpTimeLatest: {
    color: COLORS.white,
  },
  dumpMeta: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.subtext,
    marginTop: 2,
  },
  dumpMetaLatest: {
    color: COLORS.coachPlumText,
  },
  pillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 0,
  },
  metricPill: {
    borderRadius: RADII.pill,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  metricPillText: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.ink,
  },
});
