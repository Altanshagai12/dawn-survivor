// Cuts a generated 4x2 sheet into its 8 frames. The picture is keyed out of its
// green screen, split into connected pieces, and every piece goes to the cell that
// holds most of it, so a scarf that crosses a cell line stays with its own frame
// instead of being sliced by a fixed grid.
import sharp from 'sharp';
import { removeGreenMatte } from '../weapon-art-alpha.mjs';
import { GRID } from './pose-guides.mjs';

const SOLID = 24;          // alpha that counts as part of the drawing
const SPECK = 40;          // pieces smaller than this are noise and are dropped
const OWN_WHOLE = 0.85;    // a piece this much inside one cell belongs to it whole

export const SHEET_SIZE = [GRID.cell[0] * GRID.cols, GRID.cell[1] * GRID.rows];

export async function loadKeyedSheet(file) {
  const [w, h] = SHEET_SIZE;
  const { data } = await sharp(file).resize(w, h, { fit: 'fill', kernel: 'lanczos3' })
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (g > 150 && g - Math.max(r, b) > 60 && Math.max(r, b) < 150) data.fill(0, i, i + 4);
  }
  return { data: removeGreenMatte(data), width: w, height: h };
}

const cellOf = (x, y) => Math.min(GRID.rows - 1, Math.floor(y / GRID.cell[1])) * GRID.cols
  + Math.min(GRID.cols - 1, Math.floor(x / GRID.cell[0]));

// Returns, per frame, the pixel owner map and simple measurements in sheet pixels.
// bodyOnly keeps just the biggest piece of each frame: for an attack whose missile
// the game draws itself, a drawn glob would double it (and can drift into the next cell).
export function splitFrames({ data, width, height }, { bodyOnly = false } = {}) {
  const n = width * height;
  const label = new Int32Array(n).fill(-1);
  const pieces = [];
  const stack = new Int32Array(n);
  for (let start = 0; start < n; start++) {
    if (label[start] >= 0 || data[start * 4 + 3] < SOLID) continue;
    const id = pieces.length, cells = new Array(GRID.cols * GRID.rows).fill(0);
    let top = 0, area = 0;
    stack[top++] = start; label[start] = id;
    while (top) {
      const p = stack[--top], x = p % width, y = (p - x) / width;
      area++; cells[cellOf(x, y)]++;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const nx = x + ox, ny = y + oy;
        if ((!ox && !oy) || nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const q = ny * width + nx;
        if (label[q] < 0 && data[q * 4 + 3] >= SOLID) { label[q] = id; stack[top++] = q; }
      }
    }
    const best = cells.indexOf(Math.max(...cells));
    pieces.push({ area, home: best, cell: cells[best] / area >= OWN_WHOLE ? best : -1 });
  }
  const body = new Map();
  for (const piece of pieces) if (!body.has(piece.home) || body.get(piece.home).area < piece.area) body.set(piece.home, piece);
  const owner = new Int8Array(n).fill(-1);
  for (let p = 0; p < n; p++) {
    const piece = pieces[label[p]];
    if (!piece || piece.area < SPECK || (bodyOnly && body.get(piece.home) !== piece)) continue;
    owner[p] = piece.cell >= 0 ? piece.cell : cellOf(p % width, Math.floor(p / width));
  }
  return Array.from({ length: GRID.cols * GRID.rows }, (_, f) => measureFrame(data, width, height, owner, f));
}

function measureFrame(data, width, height, owner, f) {
  let minX = width, minY = height, maxX = -1, maxY = -1;
  const rows = new Map();
  for (let p = 0; p < owner.length; p++) {
    if (owner[p] !== f) continue;
    const x = p % width, y = (p - x) / width;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    if (data[p * 4 + 3] < 128) continue;
    const row = rows.get(y) || { count: 0, sumX: 0 };
    row.count++; row.sumX += x; rows.set(y, row);
  }
  if (maxX < 0) throw new Error(`frame ${f + 1} is empty`);
  const solidRows = [...rows.keys()].sort((a, b) => a - b);
  const bottom = [...solidRows].reverse().find((y) => rows.get(y).count >= 3) ?? maxY;
  const top = solidRows.find((y) => rows.get(y).count >= 2) ?? minY;
  const band = (from, to) => {
    let count = 0, sumX = 0;
    for (const y of solidRows) if (y >= from && y <= to) { count += rows.get(y).count; sumX += rows.get(y).sumX; }
    return count ? sumX / count : (minX + maxX) / 2;
  };
  const tall = bottom - top;
  return {
    frame: f, owner, bbox: { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 },
    top, bottom, headX: band(top, top + tall * 0.12), feetX: band(bottom - tall * 0.1, bottom),
    anchor: { x: (f % GRID.cols) * GRID.cell[0] + GRID.cell[0] / 2, y: Math.floor(f / GRID.cols) * GRID.cell[1] + GRID.baseline },
  };
}

// The frame's own pixels inside its bounding box, as a raw RGBA buffer.
export function frameBuffer({ data, width }, frame) {
  const { x: bx, y: by, w, h } = frame.bbox;
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (by + y) * width + bx + x;
    if (frame.owner[p] === frame.frame) data.copy(out, (y * w + x) * 4, p * 4, p * 4 + 4);
  }
  return { data: out, width: w, height: h };
}
