import React, { useMemo } from 'react';

/**
 * Self-contained ISO/IEC 18004 QR Code encoder (Byte mode, ECC Level M, Versions 1–10).
 * Zero external network calls or dependencies — 100% CSP-compliant and offline-ready
 * across Web, Electron, Android, and iOS.
 */

// Version 1..10 tables for ECC Level M: [totalCodewords, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data, alignCoords]
const VERSION_TABLE_M = [
  null,
  [26,  10, 1, 16, 0,  0, []],                  // V1  (21x21, max 14 bytes)
  [44,  16, 1, 28, 0,  0, [6, 18]],             // V2  (25x25, max 26 bytes)
  [70,  26, 1, 44, 0,  0, [6, 22]],             // V3  (29x29, max 42 bytes)
  [100, 18, 2, 32, 0,  0, [6, 26]],             // V4  (33x33, max 62 bytes)
  [134, 24, 2, 43, 0,  0, [6, 30]],             // V5  (37x37, max 84 bytes)
  [172, 16, 4, 27, 0,  0, [6, 34]],             // V6  (41x41, max 106 bytes)
  [196, 18, 4, 31, 0,  0, [6, 22, 38]],         // V7  (45x45, max 122 bytes)
  [242, 22, 2, 38, 2, 39, [6, 24, 42]],         // V8  (49x49, max 152 bytes)
  [292, 22, 3, 36, 2, 37, [6, 26, 46]],         // V9  (53x53, max 180 bytes)
  [346, 26, 4, 43, 1, 44, [6, 28, 50]],         // V10 (57x57, max 213 bytes)
];

// GF(256) exp/log tables with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

// BCH(15,5) format bits for ECC Level M (00) + mask 0..7, XORed with 0x5412
function formatInfoBits(mask) {
  const data = (0b00 << 3) | (mask & 7); // ECC Level M = 00
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

// BCH(18,6) version info bits for versions 7+
function versionInfoBits(ver) {
  let rem = ver << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (ver << 12) | rem;
}

const MASK_FNS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function scorePenalty(modules, size) {
  let penalty = 0;
  // Rule 1: 5+ consecutive same-color modules in rows & cols
  for (let r = 0; r < size; r++) {
    let run = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r * size + c] === modules[r * size + c - 1]) {
        run++;
        if (run === 5) penalty += 3;
        else if (run > 5) penalty += 1;
      } else run = 1;
    }
  }
  for (let c = 0; c < size; c++) {
    let run = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r * size + c] === modules[(r - 1) * size + c]) {
        run++;
        if (run === 5) penalty += 3;
        else if (run > 5) penalty += 1;
      } else run = 1;
    }
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r * size + c];
      if (v === modules[r * size + c + 1] && v === modules[(r + 1) * size + c] && v === modules[(r + 1) * size + c + 1]) {
        penalty += 3;
      }
    }
  }
  // Rule 4: dark module balance
  let dark = 0;
  for (let i = 0; i < modules.length; i++) dark += modules[i];
  const pct = (dark * 100) / modules.length;
  penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return penalty;
}

export function encodeQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  let version = 0;
  for (let v = 1; v < VERSION_TABLE_M.length; v++) {
    const [, , g1b, g1d, g2b, g2d] = VERSION_TABLE_M[v];
    const dataCap = g1b * g1d + g2b * g2d;
    const headerBytes = v <= 9 ? 2 : 3; // 4-bit mode + 8/16-bit len + 4-bit terminator fits in header+data
    const bitLen = 4 + (v <= 9 ? 8 : 16) + bytes.length * 8;
    if (Math.ceil(bitLen / 8) <= dataCap && bytes.length + headerBytes - 1 <= dataCap) {
      version = v;
      break;
    }
  }
  if (!version) return null;

  const [, ecPerBlock, g1b, g1d, g2b, g2d, alignCoords] = VERSION_TABLE_M[version];
  const dataCap = g1b * g1d + g2b * g2d;

  // Pack bit buffer: Mode 0100 (Byte), char count (8 bits for V1-9, 16 bits for V10), bytes, terminator, pad
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);
  const maxBits = dataCap * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const dataCw = new Uint8Array(dataCap);
  for (let i = 0; i < bits.length / 8; i++) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i * 8 + j];
    dataCw[i] = v;
  }
  const padBytes = [0xec, 0x11];
  for (let i = bits.length / 8, p = 0; i < dataCap; i++, p ^= 1) {
    dataCw[i] = padBytes[p];
  }

  // Split into RS blocks and interleave
  const blocks = [];
  const ecs = [];
  let offset = 0;
  for (let i = 0; i < g1b; i++) {
    const blk = dataCw.subarray(offset, offset + g1d);
    blocks.push(blk);
    ecs.push(rsRemainder(blk, ecPerBlock));
    offset += g1d;
  }
  for (let i = 0; i < g2b; i++) {
    const blk = dataCw.subarray(offset, offset + g2d);
    blocks.push(blk);
    ecs.push(rsRemainder(blk, ecPerBlock));
    offset += g2d;
  }
  const codewords = [];
  const maxDataLen = Math.max(g1d, g2d);
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of blocks) if (i < blk.length) codewords.push(blk[i]);
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const ec of ecs) codewords.push(ec[i]);
  }

  // Build matrix & function pattern mask
  const size = version * 4 + 17;
  const base = new Uint8Array(size * size);
  const isFunc = new Uint8Array(size * size);
  const setFunc = (r, c, dark) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    base[r * size + c] = dark ? 1 : 0;
    isFunc[r * size + c] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark =
          inOuter &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment patterns
  for (const r of alignCoords) {
    for (const c of alignCoords) {
      if (isFunc[r * size + c]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFunc(r + dr, c + dc, dark);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    if (!isFunc[6 * size + i]) setFunc(6, i, i % 2 === 0);
    if (!isFunc[i * size + 6]) setFunc(i, 6, i % 2 === 0);
  }

  // Reserve format info + dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) setFunc(8, size - 1 - i, false);
  for (let i = 0; i < 7; i++) setFunc(size - 1 - i, 8, false);
  setFunc(size - 8, 8, true); // dark module

  // Version info for V7+
  if (version >= 7) {
    const vBits = versionInfoBits(version);
    for (let i = 0; i < 18; i++) {
      const dark = Boolean((vBits >> i) & 1);
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, dark);
      setFunc(b, a, dark);
    }
  }

  // Place data bits in upward/downward 2-column zig-zag
  const totalDataBits = codewords.length * 8;
  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5;
    for (let i = 0; i < size; i++) {
      const r = upward ? size - 1 - i : i;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (isFunc[r * size + c]) continue;
        let bit = 0;
        if (bitIdx < totalDataBits) {
          bit = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        base[r * size + c] = bit;
      }
    }
    upward = !upward;
  }

  // Choose lowest-penalty mask
  let best = null;
  let bestPenalty = Infinity;
  for (let m = 0; m < 8; m++) {
    const cand = new Uint8Array(base);
    const fn = MASK_FNS[m];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r * size + c] && fn(r, c)) cand[r * size + c] ^= 1;
      }
    }
    // Write format info
    const fBits = formatInfoBits(m);
    const setF = (r, c, bitIdxF) => { cand[r * size + c] = (fBits >> bitIdxF) & 1; };
    for (let i = 0; i <= 5; i++) setF(8, i, 14 - i);
    setF(8, 7, 8);
    setF(8, 8, 7);
    setF(7, 8, 6);
    for (let i = 0; i <= 5; i++) setF(5 - i, 8, 5 - i);
    for (let i = 0; i <= 7; i++) setF(8, size - 1 - i, i);
    for (let i = 0; i <= 6; i++) setF(size - 1 - i, 8, 14 - i);

    const pen = scorePenalty(cand, size);
    if (pen < bestPenalty) {
      bestPenalty = pen;
      best = cand;
    }
  }

  return { size, modules: best };
}

export default function QrCodeSvg({ value, size = 180, label = 'Payment QR code' }) {
  const qr = useMemo(() => (value ? encodeQrMatrix(value) : null), [value]);
  if (!qr) return null;

  const quiet = 3;
  const total = qr.size + quiet * 2;
  const paths = [];
  for (let r = 0; r < qr.size; r++) {
    let runStart = -1;
    for (let c = 0; c <= qr.size; c++) {
      const dark = c < qr.size && qr.modules[r * qr.size + c] === 1;
      if (dark && runStart < 0) runStart = c;
      else if (!dark && runStart >= 0) {
        paths.push(`M${runStart + quiet},${r + quiet}h${c - runStart}v1h-${c - runStart}z`);
        runStart = -1;
      }
    }
  }

  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${total} ${total}`}
      shapeRendering="crispEdges"
      style={{
        display: 'block',
        background: '#ffffff',
        borderRadius: 12,
        border: '2px solid rgba(255,217,120,.75)',
        boxShadow: '0 6px 20px rgba(0,0,0,.45)',
      }}
    >
      <rect width={total} height={total} fill="#ffffff" />
      <path d={paths.join('')} fill="#0b0812" />
    </svg>
  );
}
