/** Fills `{name}` style gaps, so each language decides its own word order. */
export const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (gap, key: string) => values[key] ?? gap);
