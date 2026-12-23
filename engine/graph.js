// Graphe piéton depuis OSM, avec un côté gauche et un côté droit pour les rues.
const HALF = { primary: 5.5, secondary: 5, tertiary: 4.5, unclassified: 3.5, residential: 3.5 };
const SINGLE = new Set(["footway", "path", "steps", "pedestrian", "service", "living_street", "track", "cycleway", "bridleway"]);
const CROSS_ROAD = 8, CROSS_MARKED = 2; // gêne d'une traversée, en mètres équivalents
const TURN = 2 * Math.PI;

function walkable(t) {
  const foot = t.foot, hw = t.highway.replace("_link", ""), allowed = foot === "yes" || foot === "designated";
  if (foot === "no" || foot === "private" || (["no", "private"].includes(t.access) && !allowed)) return null;
  if (hw === "cycleway" && !allowed) return null;
  return HALF[hw] || SINGLE.has(hw) ? hw : null;
}
const unit = (a, b) => { const x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y) || 1; return [x / l, y / l]; };

/** Décale une polyligne vers sa gauche (w > 0). */
function offset(pts, w) {
  const nrm = pts.slice(1).map((p, i) => { const [x, y] = unit(pts[i], p); return [-y, x]; });
  return pts.map((p, i) => {
    const a = nrm[Math.max(i - 1, 0)], b = nrm[Math.min(i, nrm.length - 1)], s = [a[0] + b[0], a[1] + b[1]];
    const l = Math.hypot(...s) || 1, m = [s[0] / l, s[1] / l], k = w / Math.max(0.5, m[0] * b[0] + m[1] * b[1]);
    return [p[0] + m[0] * k, p[1] + m[1] * k];
  });
}

/** Coin entre le bord gauche du bras 1 et le bord droit du bras 2 (sens trigonométrique). */
function corner(j, d1, w1, d2, w2) {
  const p1 = [j[0] - w1 * d1[1], j[1] + w1 * d1[0]], p2 = [j[0] + w2 * d2[1], j[1] - w2 * d2[0]];
  const det = -d1[0] * d2[1] + d2[0] * d1[1];
  if (Math.abs(det) > 0.3) {
    const t = (-(p2[0] - p1[0]) * d2[1] + d2[0] * (p2[1] - p1[1])) / det, c = [p1[0] + d1[0] * t, p1[1] + d1[1] * t];
    if (Math.hypot(c[0] - j[0], c[1] - j[1]) < 15) return c;
  }
  return [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
}

/** Points de trottoirs déjà dessinés dans OSM, pour ne pas les doubler. */
function sidewalkIndex(ways) {
  const grid = new Map(), key = (x, y) => `${Math.floor(x / 5)},${Math.floor(y / 5)}`;
  for (const { tags, pts } of ways) if (tags.footway === "sidewalk")
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2) || 1;
      for (let k = 0; k <= n; k++) {
        const p = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], id = key(...p);
        if (!grid.has(id)) grid.set(id, []);
        grid.get(id).push(p);
      }
    }
  return ([x, y]) => {
    for (const dx of [-5, 0, 5]) for (const dy of [-5, 0, 5])
      if (grid.get(key(x + dx, y + dy))?.some((p) => Math.hypot(p[0] - x, p[1] - y) <= 5)) return true;
    return false;
  };
}
function middle(line) {
  const len = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1]));
  let rest = len.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < len.length; i++) {
    if (rest <= len[i]) { const f = rest / (len[i] || 1); return [line[i][0] + (line[i + 1][0] - line[i][0]) * f, line[i][1] + (line[i + 1][1] - line[i][1]) * f]; }
    rest -= len[i];
  }
  return line[0];
}

/**
 * ways : [{ id, tags, nodes, pts (LV95), marked: [noeuds avec passage piéton] }], sans doublon.
 * Arêtes : [a, b, type, facteur, gêne fixe, drapeaux (1 couvert, 2 pont), points en dm depuis l'origine].
 */
export function buildGraph(ways, origin) {
  const use = new Map(), xy = new Map(), marked = new Set(), list = [];
  for (const w of ways) {
    const hw = walkable(w.tags);
    if (!hw) continue;
    list.push({ ...w, hw });
    w.nodes.forEach((n, i) => { use.set(n, (use.get(n) ?? 0) + 1); xy.set(n, w.pts[i]); });
    for (const n of [w.nodes[0], w.nodes.at(-1)]) use.set(n, use.get(n) + 1); // une extrémité est toujours un noeud
    w.marked.forEach((n) => marked.add(n));
  }
  const hasSidewalk = sidewalkIndex(list), arcs = [], arms = new Map();
  const arm = (n, a) => { if (!arms.has(n)) arms.set(n, []); arms.get(n).push(a); };
  for (const w of list) for (let i = 1, start = 0; i < w.nodes.length; i++) {
    if (use.get(w.nodes[i]) < 2) continue;
    const pts = w.pts.slice(start, i + 1).filter((p, k, a) => !k || Math.hypot(p[0] - a[k - 1][0], p[1] - a[k - 1][1]) > 0.05);
    if (pts.length > 1) {
      arm(w.nodes[start], [arcs.length, 0, unit(pts[0], pts[1])]);
      arm(w.nodes[i], [arcs.length, 1, unit(pts.at(-1), pts.at(-2))]);
      arcs.push({ pts, tags: w.tags, hw: w.hw });
    }
    start = i;
  }

  const nodes = [], edges = [], ends = new Map();
  const node = (p) => nodes.push(p) - 1;
  const edge = (a, b, pts, factor, extra, flags, kind) => {
    if (a !== b) edges.push([a, b, kind, factor, extra, flags, [nodes[a], ...pts.slice(1, -1), nodes[b]]]);
  };
  // Bouts des arcs : L = à gauche en s'éloignant du carrefour, R = à droite, C = chemin simple.
  for (const [j, all] of arms) {
    const p = xy.get(j), wide = [], thin = [];
    for (const [k, e, d] of all) {
      const w = HALF[arcs[k].hw];
      (w ? wide : thin).push({ k, e, d, w, t: Math.atan2(d[1], d[0]) });
    }
    if (!wide.length) {
      const c = node(p);
      for (const { k, e } of thin) ends.set(`${k}/${e}/C`, c);
      continue;
    }
    wide.sort((a, b) => a.t - b.t);
    const pairs = new Map(), pair = (a, b) => pairs.set(`${Math.min(a, b)}/${Math.max(a, b)}`, [a, b]);
    if (wide.length === 1) {
      const { k, e, d, w } = wide[0];
      const left = node([p[0] - w * d[1], p[1] + w * d[0]]), right = node([p[0] + w * d[1], p[1] - w * d[0]]);
      ends.set(`${k}/${e}/L`, left).set(`${k}/${e}/R`, right);
      pair(left, right);
      for (const f of thin) ends.set(`${f.k}/${f.e}/C`, d[0] * f.d[1] - d[1] * f.d[0] >= 0 ? left : right);
    } else {
      const m = wide.length, cs = wide.map((a, i) => { const b = wide[(i + 1) % m]; return node(corner(p, a.d, a.w, b.d, b.w)); });
      wide.forEach(({ k, e }, i) => {
        const prev = cs[(i + m - 1) % m];
        ends.set(`${k}/${e}/L`, cs[i]).set(`${k}/${e}/R`, prev);
        pair(cs[i], prev);
      });
      for (const f of thin) {
        let best = 0, gap = Infinity;
        wide.forEach((a, i) => { const g = (((f.t - a.t) % TURN) + TURN) % TURN; if (g < gap) { gap = g; best = i; } });
        ends.set(`${f.k}/${f.e}/C`, cs[best]);
      }
    }
    for (const [a, b] of pairs.values()) edge(a, b, [nodes[a], nodes[b]], 1, marked.has(j) ? CROSS_MARKED : CROSS_ROAD, 0, "crossing");
  }
  arcs.forEach(({ pts, tags, hw }, k) => {
    const covered = ["yes", "arcade", "colonnade"].includes(tags.covered) || ["yes", "building_passage"].includes(tags.tunnel);
    const flags = (covered ? 1 : 0) | (tags.bridge && tags.bridge !== "no" ? 2 : 0), end = (e, s) => ends.get(`${k}/${e}/${s}`);
    if (!HALF[hw]) {
      edge(end(0, "C"), end(1, "C"), pts, ["steps", "service", "track", "cycleway"].includes(hw) ? 1.15 : 1, 0, flags, hw);
      return;
    }
    for (const [side, other, w, s0, s1] of [["left", "right", HALF[hw], "L", "R"], ["right", "left", -HALF[hw], "R", "L"]]) {
      const line = offset(pts, w), tag = tags[`sidewalk:${side}`] ?? tags["sidewalk:both"] ?? tags.sidewalk;
      // Trottoir absent, ou déjà dessiné à part : on garde le bord de rue, mais on préfère le vrai trottoir.
      const poor = ["no", "none", "separate", other].includes(tag) || hasSidewalk(middle(line));
      edge(end(0, s0), end(1, s1), line, poor ? 1.3 : 1, 0, flags, side);
    }
  });
  return largest(nodes.length, edges, origin);
}

/** Garde le plus grand morceau d'un seul tenant. */
function largest(count, edges, origin) {
  const parent = Array.from({ length: count }, (_, i) => i), size = new Map();
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (const [a, b] of edges) parent[find(a)] = find(b);
  for (const [a] of edges) size.set(find(a), (size.get(find(a)) ?? 0) + 1);
  const root = [...size].sort((a, b) => b[1] - a[1])[0]?.[0], id = new Map();
  const num = (i) => { if (!id.has(i)) id.set(i, id.size); return id.get(i); };
  const kept = edges.filter(([a]) => find(a) === root).map(([a, b, kind, f, x, flags, pts]) => [num(a), num(b), kind, f, x, flags,
    pts.flatMap((p) => [Math.round((p[0] - origin[0]) * 10), Math.round((p[1] - origin[1]) * 10)])]);
  return { nodes: id.size, edges: kept };
}
