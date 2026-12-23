/** Mémoïse une fonction asynchrone par clé, avec oubli des plus anciennes. */
export function memo(f, max) {
  const m = new Map();
  return (k) => {
    if (!m.has(k)) {
      const p = f(k);
      p.catch(() => m.delete(k));
      m.set(k, p);
      if (m.size > max) m.delete(m.keys().next().value);
    }
    return m.get(k);
  };
}
