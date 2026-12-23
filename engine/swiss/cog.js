// Lecteur minimal des GeoTIFF « cloud optimized » de swisstopo : float32, LZW, tuilés.
// On ne télécharge que les blocs utiles, par requêtes partielles.

function lzw(src, size) {
  const out = new Uint8Array(size), prefix = new Uint16Array(4097), last = new Uint8Array(4097), len = new Uint16Array(4097);
  for (let i = 0; i < 256; i++) { last[i] = i; len[i] = 1; }
  let bits = 9, next = 258, prev = -1, acc = 0, have = 0, pos = 0;
  const emit = (code) => {
    const n = len[code];
    let p = pos + n - 1, c = code;
    for (let k = 0; k < n; k++) { if (p < size) out[p] = last[c]; p--; c = prefix[c]; }
    pos += n;
    return out[pos - n];
  };
  for (let i = 0; pos < size;) {
    while (have < bits && i < src.length) { acc = ((acc << 8) | src[i++]) >>> 0; have += 8; }
    if (have < bits) break;
    const code = (acc >>> (have - bits)) & ((1 << bits) - 1);
    have -= bits;
    acc &= (1 << have) - 1;
    if (code === 257) break;
    if (code === 256) { bits = 9; next = 258; prev = -1; continue; }
    if (prev < 0) emit(code);
    else {
      // Le code peut désigner l'entrée en cours de création (cas KwKwK).
      let c = prev;
      if (code < next) { c = code; while (len[c] > 1) c = prefix[c]; } else while (len[c] > 1) c = prefix[c];
      prefix[next] = prev;
      last[next] = last[c];
      len[next] = len[prev] + 1;
      next++;
      emit(code);
    }
    prev = code;
    if (next + 1 >= 1 << bits && bits < 12) bits++;
  }
  return out;
}

/** Décode un bloc en Float32Array, selon le prédicteur TIFF (1 : aucun, 2 : entier, 3 : flottant). */
function decodeBlock(raw, w, h, predictor) {
  const b = lzw(raw, w * h * 4);
  if (predictor === 1) return new Float32Array(b.buffer);
  if (predictor === 2) {
    const v = new Uint32Array(b.buffer);
    for (let r = 0; r < h; r++) for (let c = 1; c < w; c++) v[r * w + c] += v[r * w + c - 1];
    return new Float32Array(b.buffer);
  }
  const out = new Uint8Array(b.length);
  for (let r = 0; r < h; r++) {
    const o = r * w * 4;
    for (let c = 1; c < w * 4; c++) b[o + c] += b[o + c - 1];
    for (let c = 0; c < w; c++) for (let k = 0; k < 4; k++) out[o + c * 4 + 3 - k] = b[o + k * w + c];
  }
  return new Float32Array(out.buffer);
}

const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 12: 8 };

function parse(buf) {
  const v = new DataView(buf);
  if (v.getUint16(0, true) !== 0x4949 || v.getUint16(2, true) !== 42) throw new Error("GeoTIFF non reconnu");
  const levels = [];
  for (let at = v.getUint32(4, true); at;) {
    const n = v.getUint16(at, true), tag = {};
    for (let i = 0; i < n; i++) {
      const e = at + 2 + i * 12, type = v.getUint16(e + 2, true), count = v.getUint32(e + 4, true), size = SIZE[type];
      if (!size) continue;
      const p = size * count > 4 ? v.getUint32(e + 8, true) : e + 8;
      if (p + size * count > buf.byteLength) throw new RangeError("en-tête incomplet");
      tag[v.getUint16(e, true)] = Array.from({ length: count }, (_, k) => {
        const o = p + k * size;
        return size === 1 ? v.getUint8(o) : size === 2 ? v.getUint16(o, true) : size === 4 ? v.getUint32(o, true) : v.getFloat64(o, true);
      });
    }
    if (tag[324]) levels.push({ w: tag[256][0], h: tag[257][0], bw: tag[322][0], bh: tag[323][0], compression: tag[259][0],
      predictor: tag[317]?.[0] ?? 1, offsets: tag[324], sizes: tag[325] });
    at = v.getUint32(at + 2 + n * 12, true);
  }
  if (levels[0]?.compression !== 5) throw new Error("Compression GeoTIFF non gérée");
  return levels;
}

/** range(url, début, fin exclue) => ArrayBuffer */
export async function openCog(url, range) {
  let levels;
  try { levels = parse(await range(url, 0, 16384)); } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    levels = parse(await range(url, 0, 262144));
  }
  const blocks = new Map();
  return {
    levels,
    /** Bloc décodé du niveau l, ou null s'il est vide. */
    block(l, bx, by) {
      const key = `${l}/${bx}/${by}`;
      if (!blocks.has(key)) {
        const L = levels[l], i = by * Math.ceil(L.w / L.bw) + bx, size = L.sizes[i];
        const p = size ? range(url, L.offsets[i], L.offsets[i] + size).then((b) => decodeBlock(new Uint8Array(b), L.bw, L.bh, L.predictor))
          : Promise.resolve(null);
        p.catch(() => blocks.delete(key));
        blocks.set(key, p);
        if (blocks.size > 8) blocks.delete(blocks.keys().next().value);
      }
      return blocks.get(key);
    },
  };
}
