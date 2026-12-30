/* Pure-JS Standards-Compliant QR Code Generator (ISO/IEC 18004)
 * Mode: Byte (UTF-8), ECC Level: M, Versions: 1–10 (up to 213 bytes).
 * Zero external requests — runs 100% offline so Child Safety QR tokens never leak!
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeECC(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(ecCount);
  for (const b of data) {
    const lead = b ^ res[0];
    res.copyWithin(0, 1);
    res[ecCount - 1] = 0;
    if (lead !== 0) {
      for (let i = 0; i < ecCount; i++) {
        res[i] ^= gfMul(gen[i + 1], lead);
      }
    }
  }
  return res;
}

// Version table for ECC Level M: [totalCodewords, ecPerBlock, blocksG1, dataG1, blocksG2, dataG2, alignCenters]
const VERSIONS_M = {
  1:  [26, 10, 1, 16, 0, 0, []],
  2:  [44, 16, 1, 28, 0, 0, [6, 18]],
  3:  [70, 26, 1, 44, 0, 0, [6, 22]],
  4:  [100, 18, 2, 32, 0, 0, [6, 26]],
  5:  [134, 24, 2, 43, 0, 0, [6, 30]],
  6:  [172, 16, 4, 27, 0, 0, [6, 34]],
  7:  [196, 18, 4, 31, 0, 0, [6, 22, 38]],
  8:  [242, 22, 2, 38, 2, 39, [6, 24, 42]],
  9:  [292, 22, 3, 36, 2, 37, [6, 26, 46]],
  10: [346, 26, 4, 43, 1, 44, [6, 28, 50]],
};

function selectVersion(byteLen) {
  for (let v = 1; v <= 10; v++) {
    const [, , b1, d1, b2, d2] = VERSIONS_M[v];
    const dataCodewords = b1 * d1 + b2 * d2;
    const headerBits = 4 + (v < 10 ? 8 : 16);
    const maxBytes = Math.floor((dataCodewords * 8 - headerBits) / 8);
    if (byteLen <= maxBytes) return v;
  }
  throw new Error('QR payload too long (max 213 bytes).');
}

function encodeDataBits(bytes, version) {
  const [, , b1, d1, b2, d2] = VERSIONS_M[version];
  const totalDataCw = b1 * d1 + b2 * d2;
  const bits = [];
  const push = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  push(0b0100, 4); // Byte mode
  push(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) push(b, 8);
  const maxBits = totalDataCw * 8;
  push(0, Math.min(4, maxBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    out.push(byte);
  }
  let padIdx = 0;
  const pads = [0xec, 0x11];
  while (out.length < totalDataCw) {
    out.push(pads[padIdx % 2]);
    padIdx++;
  }
  return new Uint8Array(out);
}

function interleaveBlocks(dataCw, version) {
  const [, ecPerBlock, b1, d1, b2, d2] = VERSIONS_M[version];
  const dataBlocks = [];
  const eccBlocks = [];
  let offset = 0;
  for (let i = 0; i < b1; i++) {
    const blk = dataCw.slice(offset, offset + d1);
    offset += d1;
    dataBlocks.push(blk);
    eccBlocks.push(rsComputeECC(blk, ecPerBlock));
  }
  for (let i = 0; i < b2; i++) {
    const blk = dataCw.slice(offset, offset + d2);
    offset += d2;
    dataBlocks.push(blk);
    eccBlocks.push(rsComputeECC(blk, ecPerBlock));
  }
  const result = [];
  const maxD = Math.max(d1, d2);
  for (let i = 0; i < maxD; i++) {
    for (const blk of dataBlocks) if (i < blk.length) result.push(blk[i]);
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const blk of eccBlocks) result.push(blk[i]);
  }
  return result;
}

function makeMatrix(size) {
  return Array.from({ length: size }, () => new Int8Array(size).fill(-1));
}

function placeFinder(mat, r0, c0) {
  const size = mat.length;
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = r0 + dr, c = c0 + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const dark = inOuter && (
        dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
        (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
      );
      mat[r][c] = dark ? 1 : 0;
    }
  }
}

function placeAlignment(mat, r0, c0) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
      mat[r0 + dr][c0 + dc] = dark ? 1 : 0;
    }
  }
}

function formatBits(mask) {
  // ECC M = 00
  const data = (0b00 << 3) | mask;
  let rem = data << 10;
  const gen = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= gen << (i - 10);
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function versionBits(v) {
  let rem = v << 12;
  const gen = 0b1111100100101;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= gen << (i - 12);
  }
  return (v << 12) | rem;
}

function placeFormat(mat, mask) {
  const size = mat.length;
  const bits = formatBits(mask);
  const get = (i) => (bits >>> i) & 1;
  for (let i = 0; i <= 5; i++) mat[8][i] = get(14 - i);
  mat[8][7] = get(8);
  mat[8][8] = get(7);
  mat[7][8] = get(6);
  for (let i = 0; i <= 5; i++) mat[5 - i][8] = get(5 - i);
  for (let i = 0; i <= 6; i++) mat[size - 1 - i][8] = get(14 - i);
  for (let i = 0; i <= 7; i++) mat[8][size - 8 + i] = get(7 - i);
  mat[size - 8][8] = 1; // dark module
}

function maskFn(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function computePenalty(mat) {
  const n = mat.length;
  let score = 0;
  for (let r = 0; r < n; r++) {
    let run = 1;
    for (let c = 1; c < n; c++) {
      if (mat[r][c] === mat[r][c - 1]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else run = 1;
    }
  }
  for (let c = 0; c < n; c++) {
    let run = 1;
    for (let r = 1; r < n; r++) {
      if (mat[r][c] === mat[r - 1][c]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else run = 1;
    }
  }
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = mat[r][c];
      if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) score += 3;
    }
  }
  let dark = 0;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) dark += mat[r][c];
  const pct = (dark * 100) / (n * n);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

export function generateQRMatrix(text) {
  const bytes = new TextEncoder().encode(String(text));
  const version = selectVersion(bytes.length);
  const size = 17 + version * 4;
  const dataCw = encodeDataBits(bytes, version);
  const fullCw = interleaveBlocks(dataCw, version);
  const align = VERSIONS_M[version][6];

  const base = makeMatrix(size);
  placeFinder(base, 0, 0);
  placeFinder(base, 0, size - 7);
  placeFinder(base, size - 7, 0);

  for (let i = 8; i < size - 8; i++) {
    const bit = i % 2 === 0 ? 1 : 0;
    if (base[6][i] === -1) base[6][i] = bit;
    if (base[i][6] === -1) base[i][6] = bit;
  }

  for (const r of align) {
    for (const c of align) {
      if (base[r][c] === -1) placeAlignment(base, r, c);
    }
  }

  // Reserve format info cells
  for (let i = 0; i <= 8; i++) {
    if (base[8][i] === -1) base[8][i] = 0;
    if (base[i][8] === -1) base[i][8] = 0;
  }
  for (let i = 0; i <= 7; i++) {
    if (base[8][size - 1 - i] === -1) base[8][size - 1 - i] = 0;
    if (base[size - 1 - i][8] === -1) base[size - 1 - i][8] = 0;
  }
  base[size - 8][8] = 1;

  if (version >= 7) {
    const vb = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = (vb >>> i) & 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      base[b][a] = bit;
      base[a][b] = bit;
    }
  }

  // Bitstream array
  const bitStream = [];
  for (const cw of fullCw) {
    for (let i = 7; i >= 0; i--) bitStream.push((cw >>> i) & 1);
  }

  let bestMat = null;
  let bestScore = Infinity;

  for (let mask = 0; mask < 8; mask++) {
    const m = base.map((row) => Int8Array.from(row));
    let bitIdx = 0;
    let upward = true;
    for (let col = size - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (let i = 0; i < size; i++) {
        const r = upward ? size - 1 - i : i;
        for (let dc = 0; dc < 2; dc++) {
          const c = col - dc;
          if (m[r][c] === -1) {
            let bit = bitIdx < bitStream.length ? bitStream[bitIdx++] : 0;
            if (maskFn(mask, r, c)) bit ^= 1;
            m[r][c] = bit;
          }
        }
      }
      upward = !upward;
    }
    placeFormat(m, mask);
    const score = computePenalty(m);
    if (score < bestScore) {
      bestScore = score;
      bestMat = m;
    }
  }
  return bestMat;
}

export function renderQRSvg(text, { quiet = 4, fg = '#183f43', bg = '#ffffff' } = {}) {
  const mat = generateQRMatrix(text);
  const n = mat.length;
  const dim = n + quiet * 2;
  let path = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (mat[r][c] === 1) path += `M${c + quiet},${r + quiet}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges" role="img" aria-label="Privacy-safe QR code"><rect width="${dim}" height="${dim}" fill="${bg}"/><path d="${path}" fill="${fg}"/></svg>`;
}

export function downloadQRPng(text, filename = 'pondy-child-safety-qr.png', { size = 768, label = '', token = '' } = {}) {
  const mat = generateQRMatrix(text);
  const n = mat.length;
  const quiet = 4;
  const scale = Math.floor((size - 64) / (n + quiet * 2));
  const qrPx = scale * (n + quiet * 2);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = label || token ? size + 110 : size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const offsetX = Math.floor((size - qrPx) / 2);
  const offsetY = 28;
  ctx.fillStyle = '#183f43';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (mat[r][c] === 1) {
        ctx.fillRect(offsetX + (c + quiet) * scale, offsetY + (r + quiet) * scale, scale, scale);
      }
    }
  }
  if (label || token) {
    ctx.strokeStyle = '#087e83';
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
    ctx.fillStyle = '#087e83';
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(token || 'RAKSHA CONNECT SAFETY ID', size / 2, qrPx + 66);
    ctx.fillStyle = '#4e6e6a';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText(label || 'Zero personal details in QR · Call 112 in emergency', size / 2, qrPx + 102);
  }
  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
}
