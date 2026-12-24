// Les trajets trouvés : tracés sur la carte, cartes « Confort » et « Direct », légende.
import { clock, number, t } from "./i18n.js";
import { COLORS, EMPTY, kindOf, pathFeatures, runs } from "./kinds.js";

export function createRoutesView({ box, setData }) {
  let routes = null, shown = "comfort";

  function summary(r) {
    const bits = ["glare", "sun", "wet"].filter((k) => r.exposed[k] >= 0.3 && (k !== "sun" || routes.sun))
      .map((k) => t(`route.${k}`, { min: number(r.exposed[k], 1) }));
    return bits.length ? bits.join(", ") : t("route.fine");
  }
  function card(key, title) {
    const r = routes[key], b = document.createElement("button");
    b.type = "button";
    b.className = "route";
    b.setAttribute("aria-pressed", shown === key);
    b.innerHTML = `<b></b><span class="time"></span><span class="why"></span><span class="bar" aria-hidden="true"></span>`;
    b.children[0].textContent = title;
    b.children[1].textContent = t("route.size", { min: Math.round(r.minutes), m: number(Math.round(r.length / 10) * 10) });
    b.children[2].textContent = t("route.times", { from: clock(r.departure), to: clock(r.departure + r.minutes * 60000), summary: summary(r) });
    for (const f of runs(r.points)) {
      const i = document.createElement("i");
      i.style.cssText = `flex:${f.n};background:${COLORS[f.kind]}`;
      b.children[3].append(i);
    }
    b.onclick = () => { shown = key; draw(); };
    return b;
  }
  function draw() {
    const r = routes;
    box.hidden = !r;
    if (!r) return;
    const same = r.comfort.points.every((p, i) => p.edge === r.direct.points[i]?.edge);
    if (same) shown = "comfort";
    const other = shown === "comfort" ? "direct" : "comfort";
    setData("path", pathFeatures(r[shown].points));
    setData("other", same ? EMPTY : pathFeatures(r[other].points));
    const legend = document.createElement("p");
    legend.className = "legend";
    for (const k of new Set([...r.comfort.points, ...r.direct.points].map(kindOf))) {
      const s = document.createElement("span"), i = document.createElement("i");
      i.style.background = COLORS[k];
      s.append(i, t(`legend.${k}`));
      legend.append(s);
    }
    box.replaceChildren(...(same ? [card("comfort", t("route.same"))]
      : [card("comfort", t("route.comfort")), card("direct", t("route.direct"))]), legend);
  }

  return {
    get current() { return routes?.[shown]; },
    /** next : { comfort, direct, sun } ; sun : poids du soleil, 0 si on ne l'évite pas. */
    show(next) { routes = next; draw(); },
    draw,
  };
}
