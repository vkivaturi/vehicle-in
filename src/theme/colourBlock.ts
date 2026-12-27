/**
 * Colour Block Design System tokens imported from Subframe
 * Canvas: "Vehicle OBD Redesign" (1f626627-74a6-44d0-83e8-732b4fd913cb)
 */
export const COLORS = {
  // Canvas & Surfaces
  canvasBg: '#FFE3D1', // Neutral 100 — signature warm peach canvas
  surface: '#FFFFFF', // Neutral 0 — crisp white cards & bottom nav
  surfaceSubtle: '#FFF4EC', // Neutral 50
  border: '#F3D9C9', // Neutral 200 — warm divider
  borderSoft: '#F1DDD0',
  trackMuted: '#F6E1D3',
  toggleOff: '#E9D3C6',
  infoBanner: '#FFC9A6', // Brand 200

  // Brand & Accent
  brand: '#FF7A2F', // Brand 500 — hero orange
  brandDark: '#E85F14', // Brand 600

  // Typography / Ink
  ink: '#2B1430', // Neutral 900 — deep plum-black
  subtext: '#67465F', // Neutral 600 — muted plum
  white: '#FFFFFF',

  // Colour Block Metric Tiles
  metricSpeed: '#FFD66B', // Sunflower yellow
  metricRpm: '#FFC2D4', // Soft blush pink
  metricBattery: '#BFE0FF', // Sky blue
  metricCoolant: '#BFE8CF', // Mint green

  // Coach Plum
  coachPlum: '#4A1D4F',
  coachPlumCard: '#5C2A62',
  coachPlumTrack: '#6B3D70',
  coachPlumText: '#E6CFE6',

  // Semantic
  dangerText: '#B3261E',
  dangerBg: '#FEE2E2',
  dangerBorder: '#FCA5A5',
  success: '#10B981',
} as const;

export const RADII = {
  sm: 8,
  md: 16,
  row: 22,
  card: 28,
  pill: 9999,
} as const;

export type MainTab = 'drive' | 'map' | 'readings' | 'coach' | 'settings';
