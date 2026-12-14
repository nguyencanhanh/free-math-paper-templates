#!/usr/bin/env node
/**
 * generate.mjs — Zero-dependency A4 vector SVG + PDF math paper generator.
 * Produces crisp, print-ready A4 (210 x 297 mm / 595.28 x 841.89 pt) templates.
 */

import fs from 'node:fs';
import path from 'node:path';

const MM_TO_PT = 72 / 25.4;
const W_MM = 210;
const H_MM = 297;
const W_PT = Number((W_MM * MM_TO_PT).toFixed(2));
const H_PT = Number((H_MM * MM_TO_PT).toFixed(2));
const OUT_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), 'templates');

const r = (n) => Number(n.toFixed(3));
const mmYToPdf = (yMm) => (H_MM - yMm) * MM_TO_PT;

function createCanvas() {
  const ops = [];
  return {
    line(x1, y1, x2, y2, { stroke = [0.78, 0.85, 0.93], widthMm = 0.2 } = {}) {
      ops.push({ kind: 'line', x1, y1, x2, y2, stroke, widthMm });
    },
    circle(cx, cy, rad, { stroke = [0.78, 0.85, 0.93], widthMm = 0.2 } = {}) {
      ops.push({ kind: 'circle', cx, cy, rad, stroke, widthMm });
    },
    toSvg(title) {
      const parts = [
        `<?xml version="1.0" encoding="UTF-8"?>`,
        `<svg xmlns="http://www.w3.org/2000/svg" width="${W_MM}mm" height="${H_MM}mm" viewBox="0 0 ${W_MM} ${H_MM}">`,
        `  <title>${title}</title>`,
        `  <rect width="${W_MM}" height="${H_MM}" fill="#ffffff"/>`,
      ];
      for (const op of ops) {
        const rgb = `rgb(${op.stroke.map((c) => Math.round(c * 255)).join(',')})`;
        if (op.kind === 'line') {
          parts.push(
            `  <line x1="${r(op.x1)}" y1="${r(op.y1)}" x2="${r(op.x2)}" y2="${r(op.y2)}" stroke="${rgb}" stroke-width="${r(op.widthMm)}"/>`
          );
        } else if (op.kind === 'circle') {
          parts.push(
            `  <circle cx="${r(op.cx)}" cy="${r(op.cy)}" r="${r(op.rad)}" fill="none" stroke="${rgb}" stroke-width="${r(op.widthMm)}"/>`
          );
        }
      }
      parts.push('</svg>', '');
      return parts.join('\n');
    },
    toPdf(title) {
      const streamLines = [
        '1 1 1 rg',
        `0 0 ${W_PT} ${H_PT} re f`,
      ];
      let prevKey = '';
      for (const op of ops) {
        const wPt = r(op.widthMm * MM_TO_PT);
        const key = `${op.stroke.join(',')}:${wPt}`;
        if (key !== prevKey) {
          streamLines.push(`${op.stroke.map((c) => r(c)).join(' ')} RG ${wPt} w`);
          prevKey = key;
        }
        if (op.kind === 'line') {
          streamLines.push(
            `${r(op.x1 * MM_TO_PT)} ${r(mmYToPdf(op.y1))} m ${r(op.x2 * MM_TO_PT)} ${r(mmYToPdf(op.y2))} l S`
          );
        } else if (op.kind === 'circle') {
          // 4 cubic Bezier segments approximating circle cleanly
          const k = 0.5522847498;
          const cx = op.cx * MM_TO_PT;
          const cy = mmYToPdf(op.cy);
          const rad = op.rad * MM_TO_PT;
          const kr = rad * k;
          streamLines.push(
            `${r(cx + rad)} ${r(cy)} m`,
            `${r(cx + rad)} ${r(cy + kr)} ${r(cx + kr)} ${r(cy + rad)} ${r(cx)} ${r(cy + rad)} c`,
            `${r(cx - kr)} ${r(cy + rad)} ${r(cx - rad)} ${r(cy + kr)} ${r(cx - rad)} ${r(cy)} c`,
            `${r(cx - rad)} ${r(cy - kr)} ${r(cx - kr)} ${r(cy - rad)} ${r(cx)} ${r(cy - rad)} c`,
            `${r(cx + kr)} ${r(cy - rad)} ${r(cx + rad)} ${r(cy - kr)} ${r(cx + rad)} ${r(cy)} c S`
          );
        }
      }
      const stream = `${streamLines.join('\n')}\n`;
      const streamBytes = Buffer.byteLength(stream, 'utf8');
      const esc = String(title).replace(/[()\\]/g, '\\$&');
      const objs = [
        '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
        '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
        `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W_PT} ${H_PT}] /Contents 4 0 R /Resources << >> >>\nendobj\n`,
        `4 0 obj\n<< /Length ${streamBytes} >>\nstream\n${stream}endstream\nendobj\n`,
        `5 0 obj\n<< /Title (${esc}) /Producer (Qnote Templates Generator) >>\nendobj\n`,
      ];

      let pdf = '%PDF-1.4\n%\xFF\xFF\xFF\xFF\n';
      const offsets = [0];
      for (const obj of objs) {
        offsets.push(Buffer.byteLength(pdf, 'binary'));
        pdf += obj;
      }
      const xrefOffset = Buffer.byteLength(pdf, 'binary');
      pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
      for (let i = 1; i <= objs.length; i++) {
        pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
      }
      pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
      return Buffer.from(pdf, 'binary');
    },
  };
}

function addClippedGrid(c, { xMin, yMin, xMax, yMax, step = 5, minorColor, majorColor, majorEvery = 10 }) {
  for (let x = xMin; x <= xMax + 0.001; x += step) {
    const isMajor = Math.abs(Math.round((x - xMin) / step) % (majorEvery / step)) === 0;
    c.line(x, yMin, x, yMax, { stroke: isMajor ? majorColor : minorColor, widthMm: isMajor ? 0.26 : 0.14 });
  }
  for (let y = yMin; y <= yMax + 0.001; y += step) {
    const isMajor = Math.abs(Math.round((y - yMin) / step) % (majorEvery / step)) === 0;
    c.line(xMin, y, xMax, y, { stroke: isMajor ? majorColor : minorColor, widthMm: isMajor ? 0.26 : 0.14 });
  }
}

const MINOR = [0.83, 0.89, 0.96];
const MAJOR = [0.68, 0.78, 0.9];
const AXIS = [0.15, 0.22, 0.34];
const CORNELL_RULE = [0.84, 0.34, 0.36];

function clipLineToBox(x0, y0, dx, dy, xMin, yMin, xMax, yMax) {
  let t0 = -Infinity;
  let t1 = Infinity;
  const check = (p, q) => {
    if (Math.abs(p) < 1e-9) return q >= 0;
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  if (
    check(-dx, x0 - xMin) &&
    check(dx, xMax - x0) &&
    check(-dy, y0 - yMin) &&
    check(dy, yMax - y0)
  ) {
    return [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy];
  }
  return null;
}

function buildTemplates() {
  const list = [];

  // 1. 5mm Math Grid
  {
    const c = createCanvas();
    addClippedGrid(c, { xMin: 10, yMin: 10, xMax: 200, yMax: 285, step: 5, minorColor: MINOR, majorColor: MAJOR, majorEvery: 10 });
    list.push({ name: 'a4-math-grid-5mm', title: 'A4 Math Grid 5mm', canvas: c });
  }

  // 2. 3D Isometric Geometry Grid (30 / 60 deg)
  {
    const c = createCanvas();
    const xMin = 10;
    const yMin = 10;
    const xMax = 200;
    const yMax = 285;
    const step = 8;
    const dx = step * Math.cos(Math.PI / 6);
    const dy = step * Math.sin(Math.PI / 6);

    for (let x = xMin; x <= xMax + 0.01; x += dx) {
      c.line(x, yMin, x, yMax, { stroke: MINOR, widthMm: 0.16 });
    }
    for (let offset = -320; offset <= 320; offset += step) {
      const s1 = clipLineToBox(xMin, yMin + offset, dx, dy, xMin, yMin, xMax, yMax);
      if (s1) c.line(...s1, { stroke: MINOR, widthMm: 0.16 });
      const s2 = clipLineToBox(xMin, yMin + offset, dx, -dy, xMin, yMin, xMax, yMax);
      if (s2) c.line(...s2, { stroke: MINOR, widthMm: 0.16 });
    }
    c.line(xMin, yMin, xMax, yMin, { stroke: MAJOR, widthMm: 0.3 });
    c.line(xMax, yMin, xMax, yMax, { stroke: MAJOR, widthMm: 0.3 });
    c.line(xMax, yMax, xMin, yMax, { stroke: MAJOR, widthMm: 0.3 });
    c.line(xMin, yMax, xMin, yMin, { stroke: MAJOR, widthMm: 0.3 });
    list.push({ name: 'a4-isometric-3d-geometry', title: 'A4 Isometric 3D Geometry Paper', canvas: c });
  }

  // 3. Cartesian Oxy Coordinate Paper
  {
    const c = createCanvas();
    const xMin = 15;
    const yMin = 17;
    const xMax = 195;
    const yMax = 277;
    addClippedGrid(c, { xMin, yMin, xMax, yMax, step: 5, minorColor: MINOR, majorColor: MAJOR, majorEvery: 10 });
    const ox = 105;
    const oy = 147;
    c.line(xMin, oy, xMax, oy, { stroke: AXIS, widthMm: 0.45 });
    c.line(ox, yMin, ox, yMax, { stroke: AXIS, widthMm: 0.45 });
    // Arrowheads
    c.line(xMax - 3.5, oy - 2, xMax, oy, { stroke: AXIS, widthMm: 0.45 });
    c.line(xMax - 3.5, oy + 2, xMax, oy, { stroke: AXIS, widthMm: 0.45 });
    c.line(ox - 2, yMin + 3.5, ox, yMin, { stroke: AXIS, widthMm: 0.45 });
    c.line(ox + 2, yMin + 3.5, ox, yMin, { stroke: AXIS, widthMm: 0.45 });
    // Unit ticks every 10mm
    for (let x = xMin + 10; x < xMax - 5; x += 10) {
      c.line(x, oy - 1.4, x, oy + 1.4, { stroke: AXIS, widthMm: 0.32 });
    }
    for (let y = yMin + 10; y < yMax; y += 10) {
      c.line(ox - 1.4, y, ox + 1.4, y, { stroke: AXIS, widthMm: 0.32 });
    }
    list.push({ name: 'a4-cartesian-oxy-axes', title: 'A4 Cartesian Oxy Coordinate Paper', canvas: c });
  }

  // 4. Cornell Math Notes (5mm Grid)
  {
    const c = createCanvas();
    addClippedGrid(c, { xMin: 60, yMin: 35, xMax: 200, yMax: 245, step: 5, minorColor: MINOR, majorColor: MAJOR, majorEvery: 10 });
    for (let y = 35; y <= 245; y += 10) {
      c.line(12, y, 60, y, { stroke: MINOR, widthMm: 0.16 });
    }
    for (let y = 250; y <= 282; y += 8) {
      c.line(12, y, 200, y, { stroke: MINOR, widthMm: 0.16 });
    }
    c.line(12, 35, 200, 35, { stroke: CORNELL_RULE, widthMm: 0.45 });
    c.line(60, 35, 60, 245, { stroke: CORNELL_RULE, widthMm: 0.45 });
    c.line(12, 245, 200, 245, { stroke: AXIS, widthMm: 0.4 });
    list.push({ name: 'a4-cornell-math-notes', title: 'A4 Cornell Math Notes Paper', canvas: c });
  }

  // 5. Polar Coordinate Grid
  {
    const c = createCanvas();
    const cx = 105;
    const cy = 148.5;
    const maxR = 85;
    for (let rad = 10; rad <= maxR; rad += 10) {
      c.circle(cx, cy, rad, { stroke: rad % 20 === 0 ? MAJOR : MINOR, widthMm: rad % 20 === 0 ? 0.25 : 0.16 });
    }
    for (let deg = 0; deg < 180; deg += 15) {
      const a = (deg * Math.PI) / 180;
      const dx = Math.cos(a) * maxR;
      const dy = Math.sin(a) * maxR;
      const isOrtho = deg === 0 || deg === 90;
      c.line(cx - dx, cy - dy, cx + dx, cy + dy, {
        stroke: isOrtho ? AXIS : deg % 30 === 0 ? MAJOR : MINOR,
        widthMm: isOrtho ? 0.4 : deg % 30 === 0 ? 0.22 : 0.14,
      });
    }
    list.push({ name: 'a4-polar-coordinate-grid', title: 'A4 Polar Coordinate Grid', canvas: c });
  }

  return list;
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const templates = buildTemplates();
for (const tpl of templates) {
  const svgPath = path.join(OUT_DIR, `${tpl.name}.svg`);
  const pdfPath = path.join(OUT_DIR, `${tpl.name}.pdf`);
  fs.writeFileSync(svgPath, tpl.canvas.toSvg(tpl.title), 'utf8');
  fs.writeFileSync(pdfPath, tpl.canvas.toPdf(tpl.title));
  console.log(`Generated ${tpl.name}.{svg,pdf}`);
}
