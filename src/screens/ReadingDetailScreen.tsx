import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { COLORS, RADII } from '../theme/colourBlock';
import { ObdReadingDump } from '../types/obd';

export interface ReadingDetailScreenProps {
  reading: ObdReadingDump;
  onBack: () => void;
  onExport: () => void;
}

export function ReadingDetailScreen({ reading, onBack, onExport }: ReadingDetailScreenProps) {
  const dateObj = new Date(reading.epochMs);
  const timeTitle = dateObj.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const dateSub = dateObj.toLocaleDateString([], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const speedVal = reading.pids['0D']?.value ?? '--';
  const rpmRaw = reading.pids['0C']?.value;
  const rpmVal = typeof rpmRaw === 'number' ? Math.round(rpmRaw).toLocaleString() : rpmRaw ?? '--';
  const batteryVal =
    reading.pids['42']?.value !== null && reading.pids['42']?.value !== undefined
      ? `${reading.pids['42'].value} V`
      : reading.adapterInfo.batteryVoltage ?? '--';
  const coolantVal =
    reading.pids['05']?.value !== null && reading.pids['05']?.value !== undefined
      ? `${reading.pids['05'].value} °C`
      : '--';
  const throttleVal =
    reading.pids['11']?.value !== null && reading.pids['11']?.value !== undefined
      ? `${reading.pids['11'].value}%`
      : '--';

  const hasFaults = reading.activeDtcs.length > 0 || reading.pendingDtcs.length > 0;
  const pidEntries = Object.values(reading.pids);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Top Action Bar */}
      <View style={styles.topBar}>
        <TouchableOpacity activeOpacity={0.8} onPress={onBack} style={styles.circleBtn}>
          <Text style={styles.circleBtnIcon}>‹</Text>
        </TouchableOpacity>
        <TouchableOpacity activeOpacity={0.8} onPress={onExport} style={styles.circleBtn}>
          <Text style={styles.shareIcon}>↑</Text>
        </TouchableOpacity>
      </View>

      {/* Timestamp Header */}
      <View style={styles.titleBlock}>
        <Text style={styles.pageTitle}>{timeTitle}</Text>
        <Text style={styles.subTitle}>
          {dateSub} · captured in {reading.durationMs} ms
        </Text>
      </View>

      {/* 2 Large Metric Blocks */}
      <View style={styles.rowGap}>
        <View style={[styles.bigTile, { backgroundColor: COLORS.metricSpeed }]}>
          <Text style={styles.tileLabel}>Speed</Text>
          <View style={styles.bigValueRow}>
            <Text style={styles.bigNumber} numberOfLines={1} adjustsFontSizeToFit>
              {String(speedVal)}
            </Text>
            <Text style={styles.bigUnit}>km/h</Text>
          </View>
        </View>

        <View style={[styles.bigTile, { backgroundColor: COLORS.metricRpm }]}>
          <Text style={styles.tileLabel}>Engine rpm</Text>
          <Text style={styles.bigNumber} numberOfLines={1} adjustsFontSizeToFit>
            {String(rpmVal)}
          </Text>
        </View>
      </View>

      {/* 3 Compact Metric Blocks */}
      <View style={styles.rowGap}>
        <View style={[styles.smallTile, { backgroundColor: COLORS.metricBattery }]}>
          <Text style={styles.tileLabel}>Battery</Text>
          <Text style={styles.smallNumber} numberOfLines={1} adjustsFontSizeToFit>
            {batteryVal}
          </Text>
        </View>

        <View style={[styles.smallTile, { backgroundColor: COLORS.metricCoolant }]}>
          <Text style={styles.tileLabel}>Coolant</Text>
          <Text style={styles.smallNumber} numberOfLines={1} adjustsFontSizeToFit>
            {coolantVal}
          </Text>
        </View>

        <View style={[styles.smallTile, { backgroundColor: COLORS.white }]}>
          <Text style={styles.tileLabel}>Throttle</Text>
          <Text style={styles.smallNumber} numberOfLines={1} adjustsFontSizeToFit>
            {throttleVal}
          </Text>
        </View>
      </View>

      {/* Fault Codes Banner */}
      <View
        style={[
          styles.bannerCard,
          { backgroundColor: hasFaults ? COLORS.dangerBg : COLORS.metricCoolant },
        ]}
      >
        <View style={styles.bannerIconCircle}>
          <Text style={[styles.bannerIconText, { color: hasFaults ? COLORS.dangerBg : COLORS.metricCoolant }]}>
            {hasFaults ? '!' : '✓'}
          </Text>
        </View>
        <View style={styles.flex1}>
          <Text style={styles.bannerTitle}>
            {hasFaults ? 'Fault codes detected' : 'No fault codes'}
          </Text>
          <Text style={styles.bannerSub}>
            Active: {reading.activeDtcs.length > 0 ? reading.activeDtcs.join(', ') : 'none'} ·
            Pending: {reading.pendingDtcs.length > 0 ? reading.pendingDtcs.join(', ') : 'none'}
          </Text>
        </View>
      </View>

      {/* GPS Card */}
      <View style={[styles.bannerCard, { backgroundColor: COLORS.white }]}>
        <View style={[styles.bannerIconCircle, { backgroundColor: COLORS.metricBattery }]}>
          <Text style={[styles.bannerIconText, { color: COLORS.ink }]}>◎</Text>
        </View>
        <View style={styles.flex1}>
          <Text style={styles.bannerTitle}>
            {reading.location
              ? `${reading.location.latitude.toFixed(5)}, ${reading.location.longitude.toFixed(5)}`
              : 'GPS unavailable'}
          </Text>
          <Text style={styles.bannerSubMuted}>
            {reading.location?.altitude !== null && reading.location?.altitude !== undefined
              ? `Altitude ${reading.location.altitude} m`
              : 'No altitude fix'}
            {reading.location?.accuracy !== null && reading.location?.accuracy !== undefined
              ? ` · ±${reading.location.accuracy} m`
              : ''}
          </Text>
        </View>
      </View>

      {/* All PIDs Card */}
      <View style={styles.allPidsCard}>
        <View style={styles.allPidsHeader}>
          <Text style={styles.allPidsTitle}>All readings</Text>
          <Text style={styles.allPidsCount}>{pidEntries.length}</Text>
        </View>

        {pidEntries.map((item) => (
          <View key={item.pid} style={styles.pidRow}>
            <Text style={styles.pidCode}>{item.pid}</Text>
            <Text style={styles.pidName} numberOfLines={1}>
              {item.name}
            </Text>
            <Text style={styles.pidValue}>
              {item.value !== null && item.value !== undefined
                ? `${item.value}${item.unit ? ` ${item.unit}` : ''}`
                : item.raw || '--'}
            </Text>
          </View>
        ))}
      </View>

      {/* Adapter Card */}
      <View style={styles.adapterCard}>
        <Text style={styles.adapterLabel}>Adapter</Text>
        <Text style={styles.adapterProtocol}>
          {reading.adapterInfo.protocol ?? 'AUTO Protocol'}
        </Text>
        <Text style={styles.adapterMeta}>
          {reading.adapterInfo.elmVersion ?? 'ELM327'} · {reading.deviceName}
        </Text>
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
  circleBtnIcon: {
    fontSize: 28,
    fontWeight: '700',
    color: COLORS.ink,
    marginTop: -3,
  },
  shareIcon: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.ink,
  },
  titleBlock: {
    paddingHorizontal: 4,
    paddingVertical: 6,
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
  rowGap: {
    flexDirection: 'row',
    gap: 10,
  },
  bigTile: {
    flex: 1,
    height: 132,
    borderRadius: RADII.card,
    padding: 16,
    justifyContent: 'space-between',
  },
  tileLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
  },
  bigValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  bigNumber: {
    fontSize: 48,
    fontWeight: '800',
    color: COLORS.ink,
    lineHeight: 52,
    letterSpacing: -1,
    flexShrink: 1,
  },
  bigUnit: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
  },
  smallTile: {
    flex: 1,
    height: 92,
    borderRadius: RADII.card,
    paddingHorizontal: 14,
    paddingVertical: 12,
    justifyContent: 'space-between',
  },
  smallNumber: {
    fontSize: 21,
    fontWeight: '800',
    color: COLORS.ink,
  },
  bannerCard: {
    borderRadius: RADII.card,
    padding: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  bannerIconCircle: {
    width: 48,
    height: 48,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerIconText: {
    fontSize: 22,
    fontWeight: '800',
  },
  flex1: {
    flex: 1,
  },
  bannerTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.ink,
  },
  bannerSub: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.ink,
    marginTop: 2,
  },
  bannerSubMuted: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.subtext,
    marginTop: 2,
  },
  allPidsCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.white,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 8,
  },
  allPidsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    paddingBottom: 10,
  },
  allPidsTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.ink,
  },
  allPidsCount: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.subtext,
  },
  pidRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingVertical: 12,
  },
  pidCode: {
    width: 28,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.subtext,
  },
  pidName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '500',
    color: COLORS.ink,
  },
  pidValue: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.ink,
  },
  adapterCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.white,
    padding: 20,
    gap: 4,
  },
  adapterLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.subtext,
  },
  adapterProtocol: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.ink,
  },
  adapterMeta: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.ink,
  },
});
