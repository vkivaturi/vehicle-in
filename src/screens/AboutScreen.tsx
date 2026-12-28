import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import appConfig from '../../app.json';
import { SUPPORTED_LANGUAGES } from '../coach';
import { COLORS, RADII } from '../theme/colourBlock';

export const APP_VERSION = appConfig.expo.version;
export const LAST_BUILD_DATE = process.env.EXPO_PUBLIC_BUILD_DATE || '28 Dec 2026';

export interface AboutScreenProps {
  onBack: () => void;
}

export function AboutScreen({ onBack }: AboutScreenProps) {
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
      </View>

      {/* Title Block */}
      <View style={styles.titleBlock}>
        <Text style={styles.pageTitle}>About</Text>
        <Text style={styles.subTitle}>Vehicle OBD · Eco-Driving Voice Coach</Text>
      </View>

      {/* Hero Summary Card */}
      <View style={styles.heroCard}>
        <View style={styles.heroHeaderRow}>
          <Text style={styles.heroTitle}>Vehicle OBD</Text>
          <View style={styles.poweredByPill}>
            <View style={styles.poweredByDot} />
            <Text style={styles.poweredByText}>Powered by Sarvam AI</Text>
          </View>
        </View>
        <Text style={styles.heroDescription}>
          Offline-first OBD-II BLE diagnostics with a 5-minute fuel-saving eco coach, hands-free
          multilingual voice Q&A over local SQLite, and OpenStreetMap fuel heatmaps with proactive
          hotspot alerts.
        </Text>
      </View>

      {/* Build & Version Card */}
      <Text style={styles.groupTitle}>Build info</Text>
      <View style={styles.groupCard}>
        <View style={[styles.row, styles.rowBorder]}>
          <Text style={styles.rowLabel}>App version</Text>
          <Text style={styles.rowValue}>v{APP_VERSION}</Text>
        </View>

        <View style={[styles.row, styles.rowBorder]}>
          <Text style={styles.rowLabel}>Last build date</Text>
          <Text style={styles.rowValue}>{LAST_BUILD_DATE}</Text>
        </View>

        <View style={[styles.row, styles.rowBorder]}>
          <Text style={styles.rowLabel}>Voice & AI</Text>
          <Text style={styles.rowValueRight}>Sarvam AI (Saaras · Chat · Mayura · Bulbul)</Text>
        </View>

        <View style={[styles.row, styles.rowBorder]}>
          <Text style={styles.rowLabel}>Languages</Text>
          <Text style={styles.rowValue}>{SUPPORTED_LANGUAGES.length} Indian languages</Text>
        </View>

        <View style={styles.row}>
          <Text style={styles.rowLabel}>OBD-II adapter</Text>
          <Text style={styles.rowValue}>ELM327 BLE</Text>
        </View>
      </View>

      {/* Footer Note */}
      <View style={styles.infoBanner}>
        <Text style={styles.infoBannerText}>
          Built for the Sarvam AI Year-End Hackathon under the "Save More Money" track. All vehicle
          telemetry stays stored locally on your device.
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
    paddingBottom: 28,
    gap: 12,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  circleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backGlyph: {
    fontSize: 28,
    fontWeight: '700',
    color: COLORS.ink,
    marginTop: -2,
  },
  titleBlock: {
    gap: 4,
    paddingHorizontal: 4,
  },
  pageTitle: {
    fontSize: 30,
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: -0.5,
  },
  subTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.subtext,
  },
  heroCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.coachPlum,
    padding: 20,
    gap: 12,
  },
  heroHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  heroTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: COLORS.white,
    letterSpacing: -0.4,
  },
  poweredByPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  poweredByDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.metricCoolant,
  },
  poweredByText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.white,
    letterSpacing: 0.2,
  },
  heroDescription: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.coachPlumText,
    lineHeight: 21,
  },
  groupTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.ink,
    paddingHorizontal: 4,
    paddingTop: 6,
  },
  groupCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.white,
    paddingHorizontal: 20,
  },
  row: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  rowLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
    flex: 1,
  },
  rowValue: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.subtext,
  },
  rowValueRight: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.subtext,
    textAlign: 'right',
    flex: 1.4,
  },
  infoBanner: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.infoBanner,
    padding: 18,
  },
  infoBannerText: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.ink,
    lineHeight: 20,
  },
});
