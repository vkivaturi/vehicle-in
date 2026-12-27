import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { COLORS, MainTab, RADII } from '../theme/colourBlock';

/**
 * Custom Colour Block pill switch matching Subframe (52x32, #ff7a2f active / #e9d3c6 off).
 */
export function PillSwitch({
  value,
  onValueChange,
  disabled = false,
}: {
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <TouchableOpacity
      activeOpacity={0.8}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      style={[
        styles.switchTrack,
        value ? styles.switchTrackOn : styles.switchTrackOff,
        disabled ? styles.disabled : null,
      ]}
    >
      <View style={styles.switchThumb} />
    </TouchableOpacity>
  );
}

/**
 * Circular Eco Score ring built with pure React Native views (no native SVG dependency).
 */
export function ScoreRing({
  score,
  size = 104,
  strokeWidth = 10,
  showLabelInside = false,
}: {
  score: number;
  size?: number;
  strokeWidth?: number;
  showLabelInside?: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const radius = size / 2;
  const ringColor =
    clamped >= 75 ? COLORS.metricCoolant : clamped >= 50 ? COLORS.metricSpeed : COLORS.metricRpm;

  return (
    <View
      style={[
        styles.ringOuter,
        {
          width: size,
          height: size,
          borderRadius: radius,
          borderWidth: strokeWidth,
          borderColor: COLORS.coachPlumTrack,
        },
      ]}
    >
      <View
        style={[
          styles.ringAccent,
          {
            width: size,
            height: size,
            borderRadius: radius,
            borderWidth: strokeWidth,
            top: -strokeWidth,
            left: -strokeWidth,
            borderTopColor: ringColor,
            borderRightColor: clamped >= 25 ? ringColor : 'transparent',
            borderBottomColor: clamped >= 50 ? ringColor : 'transparent',
            borderLeftColor: clamped >= 75 ? ringColor : 'transparent',
            transform: [{ rotate: '-45deg' }],
          },
        ]}
      />
      <View style={styles.ringCenter}>
        <Text
          style={[
            styles.ringNumber,
            { fontSize: size >= 150 ? 52 : 34, lineHeight: size >= 150 ? 54 : 38 },
          ]}
        >
          {clamped}
        </Text>
        {showLabelInside ? <Text style={styles.ringSubLabel}>Eco score</Text> : null}
      </View>
    </View>
  );
}

const RULER_PRESETS = [1, 15, 30, 45, 60] as const;

/**
 * Interactive 5-stop tick ruler for the "Log every Xs" card on Drive.
 */
export function IntervalRuler({
  valueSec,
  onSelectSec,
}: {
  valueSec: number;
  onSelectSec: (sec: number) => void;
}) {
  // Snap highlight to nearest preset
  let activeIndex = 2;
  let bestDiff = Infinity;
  RULER_PRESETS.forEach((p, idx) => {
    const d = Math.abs(p - valueSec);
    if (d < bestDiff) {
      bestDiff = d;
      activeIndex = idx;
    }
  });

  return (
    <View style={styles.rulerWrap}>
      <View style={styles.rulerTrackRow}>
        {RULER_PRESETS.map((sec, idx) => {
          const isActive = idx === activeIndex;
          return (
            <TouchableOpacity
              key={sec}
              activeOpacity={0.75}
              onPress={() => onSelectSec(sec)}
              style={styles.rulerStopTouch}
            >
              {isActive ? (
                <View style={styles.rulerKnob}>
                  <View style={styles.rulerKnobBar} />
                </View>
              ) : (
                <View style={styles.rulerTick} />
              )}
            </TouchableOpacity>
          );
        })}
      </View>
      <View style={styles.rulerLabelsRow}>
        {RULER_PRESETS.map((sec, idx) => {
          const isActive = idx === activeIndex;
          return (
            <TouchableOpacity
              key={sec}
              onPress={() => onSelectSec(sec)}
              style={styles.rulerLabelTouch}
            >
              <Text style={[styles.rulerLabel, isActive ? styles.rulerLabelActive : null]}>
                {sec}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

/**
 * Uniform 22x22 geometric tab icons (pure RN Views — exact vertical alignment on iOS & Android).
 */
function NavTabIcon({ tab, active }: { tab: MainTab; active: boolean }) {
  const color = active ? COLORS.ink : COLORS.subtext;
  const stroke = active ? 2.4 : 2;

  if (tab === 'drive') {
    return (
      <View style={styles.iconBox}>
        <View
          style={[
            styles.driveOuter,
            { borderColor: color, borderWidth: stroke },
          ]}
        >
          <View style={[styles.driveNeedle, { backgroundColor: color }]} />
          <View style={[styles.driveCenterDot, { backgroundColor: color }]} />
        </View>
      </View>
    );
  }

  if (tab === 'map') {
    return (
      <View style={styles.iconBox}>
        <View style={[styles.mapPinHead, { borderColor: color, borderWidth: stroke }]}>
          <View style={[styles.mapPinInnerDot, { backgroundColor: color }]} />
        </View>
        <View style={[styles.mapPinTip, { backgroundColor: color }]} />
      </View>
    );
  }

  if (tab === 'readings') {
    return (
      <View style={styles.iconBox}>
        <View style={styles.readingsStack}>
          <View style={[styles.readingsBar, { width: 16, height: stroke, backgroundColor: color }]} />
          <View style={[styles.readingsBar, { width: 16, height: stroke, backgroundColor: color }]} />
          <View style={[styles.readingsBar, { width: 11, height: stroke, backgroundColor: color }]} />
        </View>
      </View>
    );
  }

  if (tab === 'coach') {
    return (
      <View style={styles.iconBox}>
        <View style={styles.coachBarsRow}>
          <View style={[styles.coachBar, { height: 8, width: stroke + 0.5, backgroundColor: color }]} />
          <View style={[styles.coachBar, { height: 15, width: stroke + 0.5, backgroundColor: color }]} />
          <View style={[styles.coachBar, { height: 11, width: stroke + 0.5, backgroundColor: color }]} />
          <View style={[styles.coachBar, { height: 6, width: stroke + 0.5, backgroundColor: color }]} />
        </View>
      </View>
    );
  }

  // settings: two horizontal slider tracks with knobs
  return (
    <View style={styles.iconBox}>
      <View style={styles.settingsStack}>
        <View style={styles.settingsLineWrap}>
          <View style={[styles.settingsLine, { height: stroke, backgroundColor: color }]} />
          <View
            style={[
              styles.settingsKnob,
              { left: 3, backgroundColor: active ? COLORS.canvasBg : COLORS.white, borderColor: color, borderWidth: stroke },
            ]}
          />
        </View>
        <View style={styles.settingsLineWrap}>
          <View style={[styles.settingsLine, { height: stroke, backgroundColor: color }]} />
          <View
            style={[
              styles.settingsKnob,
              { right: 3, backgroundColor: active ? COLORS.canvasBg : COLORS.white, borderColor: color, borderWidth: stroke },
            ]}
          />
        </View>
      </View>
    </View>
  );
}

/**
 * 4-tab Colour Block bottom navigation bar (Drive, Readings, Coach, Settings).
 */
export function BottomTabBar({
  activeTab,
  onSelectTab,
  readingsBadge,
}: {
  activeTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
  readingsBadge?: number;
}) {
  const tabs: { id: MainTab; label: string }[] = [
    { id: 'drive', label: 'Drive' },
    { id: 'map', label: 'Map' },
    { id: 'readings', label: 'Readings' },
    { id: 'coach', label: 'Coach' },
    { id: 'settings', label: 'Settings' },
  ];

  return (
    <View style={styles.navBar}>
      {tabs.map((tab) => {
        const active = tab.id === activeTab;
        return (
          <TouchableOpacity
            key={tab.id}
            activeOpacity={0.75}
            style={styles.navItem}
            onPress={() => onSelectTab(tab.id)}
          >
            <View style={[styles.navIconPill, active ? styles.navIconPillActive : null]}>
              <NavTabIcon tab={tab.id} active={active} />
              {tab.id === 'readings' && readingsBadge && readingsBadge > 0 ? (
                <View style={styles.navDot} />
              ) : null}
            </View>
            <Text style={[styles.navLabel, active ? styles.navLabelActive : null]}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  switchTrack: {
    width: 52,
    height: 32,
    borderRadius: RADII.pill,
    padding: 4,
    justifyContent: 'center',
  },
  switchTrackOn: {
    backgroundColor: COLORS.brand,
    alignItems: 'flex-end',
  },
  switchTrackOff: {
    backgroundColor: COLORS.toggleOff,
    alignItems: 'flex-start',
  },
  switchThumb: {
    width: 24,
    height: 24,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.white,
  },
  disabled: {
    opacity: 0.45,
  },

  ringOuter: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  ringAccent: {
    position: 'absolute',
    top: -10,
    left: -10,
  },
  ringCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringNumber: {
    fontWeight: '800',
    color: COLORS.white,
  },
  ringSubLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.white,
    marginTop: 2,
  },

  rulerWrap: {
    flex: 1,
    marginLeft: 12,
  },
  rulerTrackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 44,
  },
  rulerStopTouch: {
    width: 40,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rulerTick: {
    width: 2.5,
    height: 14,
    borderRadius: 2,
    backgroundColor: COLORS.ink,
    opacity: 0.55,
  },
  rulerKnob: {
    width: 40,
    height: 40,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rulerKnobBar: {
    width: 4,
    height: 18,
    borderRadius: 2,
    backgroundColor: COLORS.ink,
  },
  rulerLabelsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  rulerLabelTouch: {
    width: 40,
    alignItems: 'center',
  },
  rulerLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.subtext,
  },
  rulerLabelActive: {
    fontWeight: '800',
    color: COLORS.ink,
  },

  navBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.white,
    paddingTop: 8,
    paddingBottom: 18,
    paddingHorizontal: 8,
    justifyContent: 'space-around',
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSoft,
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  navIconPill: {
    width: 48,
    height: 30,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  navIconPillActive: {
    backgroundColor: COLORS.canvasBg,
  },
  iconBox: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  driveOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  driveNeedle: {
    position: 'absolute',
    width: 2,
    height: 6,
    borderRadius: 1,
    top: 2,
    right: 4,
    transform: [{ rotate: '35deg' }],
  },
  driveCenterDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  mapPinHead: {
    width: 14,
    height: 14,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapPinInnerDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  mapPinTip: {
    width: 3,
    height: 4,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
    marginTop: -1,
  },
  readingsStack: {
    width: 16,
    gap: 3.5,
    alignItems: 'flex-start',
  },
  readingsBar: {
    borderRadius: 2,
  },
  coachBarsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2.5,
  },
  coachBar: {
    borderRadius: 2,
  },
  settingsStack: {
    width: 18,
    gap: 5,
  },
  settingsLineWrap: {
    width: 18,
    height: 7,
    justifyContent: 'center',
    position: 'relative',
  },
  settingsLine: {
    width: 18,
    borderRadius: 2,
  },
  settingsKnob: {
    position: 'absolute',
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  navDot: {
    position: 'absolute',
    top: 4,
    right: 9,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.brand,
  },
  navLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.subtext,
  },
  navLabelActive: {
    fontWeight: '800',
    color: COLORS.ink,
  },
});
