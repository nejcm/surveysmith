function compareKeys(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function sortValue(value: unknown, stripRootSchema = false): unknown {
  if (Array.isArray(value)) return value.map((item) => sortValue(item));
  if (typeof value === 'object' && value !== null) {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = Object.create(null);
    for (const key of Object.keys(source).toSorted(compareKeys)) {
      if (stripRootSchema && key === '$schema') continue;
      const entry = source[key];
      if (entry !== undefined) sorted[key] = sortValue(entry);
    }
    return sorted;
  }
  return value;
}

// Pretty-printed JSON with trailing newline for CLI output; differs from core's compact canonicalJson hash input.
export function stableJson(value: unknown): string {
  return `${JSON.stringify(sortValue(value, true), null, 2)}\n`;
}
