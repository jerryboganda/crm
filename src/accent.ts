type Rgb = [number, number, number];
const grounds = {
  light: ['#f6f3ec', '#fffdf9', '#ece7dc'],
  dark: ['#0d0a1c', '#181430', '#120e26'],
};
/** The page colours a preview needs when it shows the theme that is not in use. */
export const pageOf = {
  light: { '--canvas': grounds.light[0], '--ink': '#1a1533' },
  dark: { '--canvas': grounds.dark[0], '--ink': '#efebfa' },
};
/** What a new label starts with, in turn. The person who makes one may choose any other colour. */
export const labelColours = [
  '#1f6f8b',
  '#b5651d',
  '#6a4c93',
  '#2e7d32',
  '#c2185b',
  '#33691e',
  '#5d4037',
  '#3949ab',
];
/** The first colour that the fewest labels have. */
export const nextColour = (taken: string[]) => {
  const uses = (colour: string) => taken.filter((one) => one === colour).length;
  return labelColours.reduce((best, colour) => (uses(colour) < uses(best) ? colour : best));
};
const wash = { light: 0.14, dark: 0.22 };
const quietText = { light: '#5a5470', dark: '#aaa3c4' };
const readable = 4.5;

const parse = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;
const print = (color: Rgb) =>
  `#${color.map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`;
const mix = (over: string, under: string, share: number) => {
  const [a, b] = [parse(over), parse(under)];
  return print(a.map((part, at) => part * share + b[at] * (1 - share)) as Rgb);
};

function luminance(hex: string) {
  const [r, g, b] = parse(hex).map((part) => {
    const value = part / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(first: string, second: string) {
  const [low, high] = [luminance(first), luminance(second)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
}

/** Moves a colour towards black or white, which keeps its hue recognisable. */
const shade = (hex: string, amount: number) => mix(amount < 0 ? '#000000' : '#ffffff', hex, Math.abs(amount));

/** The tint behind selected rows, thinned until quiet text on it stays readable. */
function washOf(color: string, theme: 'light' | 'dark') {
  for (let share = wash[theme]; share > 0.02; share -= 0.01) {
    const tint = mix(color, grounds[theme][0], share);
    if (contrast(quietText[theme], tint) >= readable) return tint;
  }
  return grounds[theme][0];
}

function fit(accent: string, theme: 'light' | 'dark') {
  const passes = (color: string) =>
    [...grounds[theme], washOf(color, theme)].every((ground) => contrast(color, ground) >= readable);
  for (let step = 0; step <= 100; step++) {
    const color = step ? shade(accent, (theme === 'light' ? -step : step) / 100) : accent;
    if (passes(color)) return color;
  }
  return theme === 'light' ? '#000000' : '#ffffff';
}

/** Turns one brand colour into the readable set each theme needs. */
export function accentTokens(accent: string) {
  const light = fit(accent, 'light');
  const dark = fit(accent, 'dark');
  return {
    light,
    dark,
    tokens: {
      '--brand': `light-dark(${light}, ${dark})`,
      '--brand-strong': `light-dark(${shade(light, -0.22)}, ${shade(dark, 0.3)})`,
      '--on-brand': 'light-dark(#ffffff, #170c38)',
      '--brand-wash': `light-dark(${washOf(light, 'light')}, ${washOf(dark, 'dark')})`,
    } as Record<string, string>,
  };
}
