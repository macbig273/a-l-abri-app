// Petite fenêtre d'attente : ce que fait l'app, pourquoi c'est long, et une estimation à la louche.
import { t } from "./i18n.js";

/** Blagues par durée restante, en secondes. Les textes sont dans lang/ : wait.<durée>.<n> */
export const JOKES = { long: 3, medium: 3, short: 3, late: 3 };
const SHOW_AFTER = 700, KEEP = 6000; // ms : rien pour un trajet déjà en mémoire, et le temps de lire

/** Secondes restantes, à la louche. Les rues prennent surtout le temps du serveur, le reste avance à vue. */
export function remaining({ stage, elapsed, inStage, done, total }) {
  if (stage === "streets") return Math.max(20, 45 - elapsed);
  if (done < 3) return 20;
  return (inStage / done) * (total - done);
}
export const mood = (seconds, elapsed) => (elapsed > 90 ? "late" : seconds > 35 ? "long" : seconds > 10 ? "medium" : "short");

export function createWaiting(box) {
  const $ = (name) => box.querySelector(`[data-wait="${name}"]`);
  let start = 0, since = 0, now = null, timer = null, joke = null, jokeAt = 0, turn = 0;

  function draw() {
    const at = performance.now(), elapsed = (at - start) / 1000;
    if (at - start < SHOW_AFTER) return;
    const kind = mood(remaining({ ...now, elapsed, inStage: (at - since) / 1000 }), elapsed);
    // Une blague reste assez longtemps pour être lue, même si l'estimation change.
    if (!joke || at - jokeAt > KEEP) { joke = `wait.${kind}.${1 + (turn++ % JOKES[kind])}`; jokeAt = at; }
    const streets = now.stage === "streets";
    $("step").textContent = streets ? t("wait.streets") : t("wait.shade", now);
    $("why").textContent = t(streets ? "wait.whyStreets" : "wait.whyShade");
    $("joke").textContent = t(joke);
    if (streets) $("bar").removeAttribute("value"); else $("bar").value = now.done / now.total;
    box.hidden = false;
  }
  return {
    start() {
      this.stop();
      start = since = performance.now();
      now = { stage: "streets", done: 0, total: 0 };
      turn = Math.floor(Math.random() * 6);
      timer = setInterval(draw, 250);
    },
    progress(stage, done, total) {
      if (stage !== now?.stage) since = performance.now();
      now = { stage, done, total };
    },
    stop() {
      clearInterval(timer);
      box.hidden = true;
      joke = null;
    },
  };
}
