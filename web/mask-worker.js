import { computeMasks } from "../engine/skymask.js";

onmessage = ({ data: { around, pts } }) => {
  const m = computeMasks(around, pts);
  postMessage(m, [m.buffer]);
};
