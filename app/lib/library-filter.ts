/** Lower-cases and strips accents so "resume" matches "Résumé". */
export function normalizeSearch(value: string) {
  return value
    .toLocaleLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .trim();
}

/**
 * True when every word in the query appears somewhere in the given fields.
 * An empty query matches everything.
 */
export function matchesQuery(query: string, fields: string[]) {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = normalizeSearch(fields.join(" "));
  return terms.every((term) => haystack.includes(term));
}

/** Natural, case-insensitive text comparison for sorting. */
export function compareText(a: string, b: string) {
  return a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });
}