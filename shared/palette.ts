/**
 * Colours for the magics, in the Understory palette's woodland tones. Each is a hue with its own lighter step for light
 * surfaces and its own step for dark ones. A magic stores the light hex; on a dark theme a known hue is swapped for its
 * dark step, and a custom colour is used as chosen.
 *
 * Validated with the dataviz skill's validate_palette.js against the app's real surfaces (light #fafaf4, dark #17211c):
 * every check passes in both themes, on adjacent pairs for all six and on ALL pairs for the first three (which is why
 * those are the defaults — three magics are always on screen together). The one exception is ochre's contrast on the
 * light surface (2.5:1), which the chart covers with a legend, direct labels and a table view. The order matters:
 * violet and berry, or berry and red, would sit side by side too close for some colour-blind readers.
 */

export type ThemeName = 'dark' | 'light';

export const REFERENCE_COLORS = [
  { name: 'Lake blue', light: '#2f6fb0', dark: '#4a88cc' },
  { name: 'Terracotta', light: '#d2693f', dark: '#cf6a42' },
  { name: 'Pine', light: '#2f9a78', dark: '#35a283' },
  { name: 'Heather', light: '#7b62b8', dark: '#9a84d6' },
  { name: 'Ochre', light: '#c9962b', dark: '#b78620' },
  { name: 'Berry', light: '#b8508c', dark: '#c85d97' },
] as const;

/** The previous default hues, and the woodland hue that replaces each. Used once, to move saved magics across. */
export const LEGACY_COLORS: Record<string, string> = {
  '#2a78d6': '#2f6fb0', // blue
  '#eb6834': '#d2693f', // orange
  '#1baf7a': '#2f9a78', // aqua
  '#eda100': '#c9962b', // yellow
  '#e87ba4': '#b8508c', // magenta
  '#6250d6': '#7b62b8', // violet
};

export const DEFAULT_MAGIC_COLORS: string[] = REFERENCE_COLORS.slice(0, 3).map((c) => c.light);

export function forTheme(hex: string, theme: ThemeName): string {
  if (theme === 'light') return hex;
  const match = REFERENCE_COLORS.find((c) => c.light.toLowerCase() === hex.toLowerCase());
  return match ? match.dark : hex;
}

/** The reverse: a dark step goes back to the light hex that is stored. Anything else is already what was stored. */
export function toLight(hex: string): string {
  const match = REFERENCE_COLORS.find((c) => c.dark.toLowerCase() === hex.toLowerCase());
  return match ? match.light : hex;
}

/** A second cue beyond colour, so two magics never rely on hue alone. */
export const MARKER_SHAPES = ['circle', 'square', 'diamond'] as const;
export type MarkerShape = (typeof MARKER_SHAPES)[number];
export const markerFor = (index: number): MarkerShape => MARKER_SHAPES[((index % 3) + 3) % 3]!;
