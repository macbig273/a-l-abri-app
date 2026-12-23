import { castShadows, shadowField } from "../engine/shadow.js";

let field;
onmessage = ({ data }) => {
  if (data.tiles) field = shadowField(data.tiles, data.side);
  if (!data.sun || !field) return;
  const cells = castShadows(field, data.sun, data.cell);
  postMessage({ id: data.id, cells }, [cells.buffer]);
};
