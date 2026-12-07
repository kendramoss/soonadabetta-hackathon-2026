// Forgiving matching for machine and line names typed by people (or by an agent).
// "Moulder 7", "moulder-07" and "MOULDER07" are the same machine; "conveyor" means
// every conveyor; "L3", "3" and "line 3" all mean "Line 3".

/** Lowercase words, numbers without leading zeros, letters split from digits. */
export function tokens(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/^machine-/, '')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((t) => (/^\d+$/.test(t) ? String(Number(t)) : t));
}

/** True when the query names this machine, or a family it belongs to ("conveyor" → conveyor-2). */
export function machineMatches(query, machine) {
  const q = tokens(query);
  const m = tokens(machine);
  if (!q.length || q.length > m.length) return false;
  return q.every((t, i) => t === m[i]);
}

/** The distinct machines (as stored, e.g. "conveyor-2") that a query names. */
export function matchMachines(query, machines) {
  return [...new Set(machines.filter(Boolean))].filter((m) => machineMatches(query, m)).sort();
}

/** Canonical line name for a query, or null. "L3", "3", "line3" → "Line 3". */
export function resolveLine(query, lines) {
  const q = tokens(query);
  if (!q.length) return null;
  const want = q[0] === 'l' || q[0] === 'line' ? q.slice(1) : q;
  const known = [...new Set(lines.filter(Boolean))];
  return (
    known.find((l) => tokens(l).join(' ') === q.join(' ')) ??
    known.find((l) => {
      const t = tokens(l);
      const rest = t[0] === 'line' ? t.slice(1) : t;
      return rest.join(' ') === want.join(' ');
    }) ??
    null
  );
}
