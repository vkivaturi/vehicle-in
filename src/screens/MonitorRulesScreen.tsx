import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ConfigurableRuleId, MonitorRuleConfig } from '../coach';
import { PillSwitch } from '../components/ColourBlockPrimitives';
import { COLORS, RADII } from '../theme/colourBlock';

export interface MonitorRulesScreenProps {
  rules: MonitorRuleConfig[];
  tipFrequencyLabel: string;
  onBack: () => void;
  onUpdateRule: (
    id: ConfigurableRuleId,
    patch: Partial<Pick<MonitorRuleConfig, 'enabled' | 'threshold'>>
  ) => void;
  onResetDefaults: () => void;
}

export function MonitorRulesScreen({
  rules,
  tipFrequencyLabel,
  onBack,
  onUpdateRule,
  onResetDefaults,
}: MonitorRulesScreenProps) {
  const activeCount = rules.filter((r) => r.enabled).length;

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
        <TouchableOpacity activeOpacity={0.8} onPress={onResetDefaults} style={styles.resetPill}>
          <Text style={styles.resetPillText}>Reset defaults</Text>
        </TouchableOpacity>
      </View>

      {/* Title Block */}
      <View style={styles.titleBlock}>
        <Text style={styles.pageTitle}>Monitor rules</Text>
        <Text style={styles.subTitle}>
          {activeCount} of {rules.length} active · Evaluated every {tipFrequencyLabel} over the past
          5 minutes of OBD readings
        </Text>
      </View>

      {/* Info Callout */}
      <View style={styles.infoBanner}>
        <Text style={styles.infoBannerText}>
          Enabled rules shape the automatic voice tips spoken while driving. Turn off any rule or
          adjust its threshold to match your vehicle.
        </Text>
      </View>

      {/* Rule Cards */}
      {rules.map((rule) => {
        const atMin = rule.threshold <= rule.min;
        const atMax = rule.threshold >= rule.max;
        const formattedValue =
          rule.unit === 'rpm' ? rule.threshold.toLocaleString() : String(rule.threshold);

        return (
          <View
            key={rule.id}
            style={[styles.ruleCard, !rule.enabled ? styles.ruleCardDisabled : null]}
          >
            <View style={styles.ruleHeaderRow}>
              <View style={[styles.accentDot, { backgroundColor: rule.accentColor }]} />
              <Text style={styles.ruleTitle}>{rule.name}</Text>
              <PillSwitch
                value={rule.enabled}
                onValueChange={(enabled) => onUpdateRule(rule.id, { enabled })}
              />
            </View>

            <Text style={styles.ruleDesc}>{rule.description}</Text>

            <View style={styles.thresholdRow}>
              <Text style={styles.thresholdLabel}>Threshold</Text>

              <View style={styles.stepperGroup}>
                <TouchableOpacity
                  activeOpacity={0.75}
                  disabled={!rule.enabled || atMin}
                  onPress={() =>
                    onUpdateRule(rule.id, { threshold: rule.threshold - rule.step })
                  }
                  style={[
                    styles.stepperBtn,
                    (!rule.enabled || atMin) && styles.stepperBtnDisabled,
                  ]}
                >
                  <Text style={styles.stepperBtnText}>−</Text>
                </TouchableOpacity>

                <View style={[styles.valuePill, { backgroundColor: rule.accentColor }]}>
                  <Text style={styles.valuePillText}>
                    {formattedValue} {rule.unit}
                  </Text>
                </View>

                <TouchableOpacity
                  activeOpacity={0.75}
                  disabled={!rule.enabled || atMax}
                  onPress={() =>
                    onUpdateRule(rule.id, { threshold: rule.threshold + rule.step })
                  }
                  style={[
                    styles.stepperBtn,
                    (!rule.enabled || atMax) && styles.stepperBtnDisabled,
                  ]}
                >
                  <Text style={styles.stepperBtnText}>+</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        );
      })}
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
  resetPill: {
    height: 40,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.white,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetPillText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  titleBlock: {
    paddingHorizontal: 4,
    paddingVertical: 4,
    gap: 4,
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
    lineHeight: 20,
  },
  infoBanner: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.infoBanner,
    padding: 16,
  },
  infoBannerText: {
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.ink,
    lineHeight: 19,
  },
  ruleCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.white,
    padding: 18,
    gap: 12,
  },
  ruleCardDisabled: {
    opacity: 0.65,
  },
  ruleHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  accentDot: {
    width: 14,
    height: 14,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  ruleTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.ink,
  },
  ruleDesc: {
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.subtext,
    lineHeight: 19,
  },
  thresholdRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSoft,
    paddingTop: 12,
  },
  thresholdLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  stepperGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepperBtn: {
    width: 36,
    height: 36,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.canvasBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperBtnDisabled: {
    opacity: 0.35,
  },
  stepperBtnText: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.ink,
    lineHeight: 22,
  },
  valuePill: {
    minWidth: 92,
    height: 36,
    borderRadius: RADII.pill,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  valuePillText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.ink,
  },
});
