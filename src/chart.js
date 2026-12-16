// The harbor chart: one SVG drawn in the style of a nautical chart.
// Static layers (water, land, piers) are built once per puzzle; the live layer
// (soundings, crates, ship, route, notes) is redrawn from the game state.

import {
  LAND,
  TIDE_NAMES,
  baseDepth,
  draftFor,
  isAground,
  pierAt,
  soundingAt,
  tideAt,
} from './rules.js';

const NS = 'http://www.w3.org/2000/svg';
export const CELL = 64;
const M = 30; // frame margin
export const PIER_COLORS = ['#a23b2a', '#1f6f86', '#7b4f93', '#b07d12', '#3f7a3a', '#2f4f7f', '#9a4f6e'];
const HEADING_ANGLE = { 6: 0, 2: 90, 4: 180, 8: -90 };

function el(name, attrs = {}, parent) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}

const cx = (x) => M + x * CELL + CELL / 2;
const cy = (y) => M + y * CELL + CELL / 2;

const DEFS = `
  <filter id="hs-band" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB">
    <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="blur"/>
    <feComponentTransfer in="blur" result="fill"><feFuncA type="linear" slope="22" intercept="-10"/></feComponentTransfer>
    <feMorphology in="fill" operator="erode" radius="1.1" result="inner"/>
    <feComposite in="fill" in2="inner" operator="out" result="edge"/>
    <feFlood flood-color="#4f7d93" flood-opacity="0.55"/>
    <feComposite in2="edge" operator="in" result="line"/>
    <feMerge><feMergeNode in="fill"/><feMergeNode in="line"/></feMerge>
  </filter>
  <filter id="hs-land" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB">
    <feGaussianBlur in="SourceGraphic" stdDeviation="7" result="blur"/>
    <feComponentTransfer in="blur" result="fill"><feFuncA type="linear" slope="22" intercept="-9"/></feComponentTransfer>
    <feMorphology in="fill" operator="dilate" radius="5" result="halo"/>
    <feFlood flood-color="#6f8f9c" flood-opacity="0.35"/>
    <feComposite in2="halo" operator="in" result="haloInk"/>
    <feMorphology in="fill" operator="erode" radius="2" result="inner"/>
    <feComposite in="fill" in2="inner" operator="out" result="edge"/>
    <feFlood flood-color="#3b2d1f"/>
    <feComposite in2="edge" operator="in" result="coast"/>
    <feMerge><feMergeNode in="haloInk"/><feMergeNode in="fill"/><feMergeNode in="coast"/></feMerge>
  </filter>
  <filter id="hs-grain" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="n"/>
    <feColorMatrix in="n" values="0 0 0 0 0.35  0 0 0 0 0.27  0 0 0 0 0.15  0 0 0 0.09 0"/>
    <feComposite in2="SourceGraphic" operator="in"/>
  </filter>
  <filter id="hs-shadow" x="-20%" y="-20%" width="140%" height="160%">
    <feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#1a1208" flood-opacity="0.28"/>
  </filter>
  <pattern id="hs-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
    <rect width="7" height="7" fill="#c9b98a" fill-opacity="0.32"/>
    <line x1="0" y1="0" x2="0" y2="7" stroke="#7d5b3a" stroke-width="1.6" stroke-opacity="0.55"/>
  </pattern>
  <pattern id="hs-stipple" width="9" height="9" patternUnits="userSpaceOnUse">
    <circle cx="2" cy="2" r="0.9" fill="#8c6c3d" fill-opacity="0.45"/>
    <circle cx="6.5" cy="6.5" r="0.7" fill="#8c6c3d" fill-opacity="0.35"/>
  </pattern>
  <clipPath id="hs-board"><rect x="${M}" y="${M}" width="${9 * CELL}" height="${7 * CELL}"/></clipPath>
`;

export function createChart(svg, handlers) {
  let p = null,
    layers = {},
    shipAngle = 0,
    lastHeading = 6,
    freshShip = true;
  let boardW = 0,
    boardH = 0,
    tideY = 0,
    width = 0,
    height = 0;

  svg.innerHTML = '';
  el('defs', {}, svg).innerHTML = DEFS;
  const root = el('g', {}, svg);

  function cellFromEvent(e) {
    // The letter on shore and the berth point to the same destination.
    const marker = e.target.closest('[data-pier]');
    if (marker) {
      const pier = p.piers[Number(marker.dataset.pier)];
      return [pier.x, pier.y];
    }
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const local = pt.matrixTransform(svg.getScreenCTM().inverse());
    const x = Math.floor((local.x - M) / CELL),
      y = Math.floor((local.y - M) / CELL);
    return p && x >= 0 && y >= 0 && x < p.w && y < p.h ? [x, y] : null;
  }

  svg.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const c = cellFromEvent(e);
    c ? handlers.onHover(c[0], c[1]) : handlers.onLeave();
  });
  svg.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && handlers.onLeave());
  svg.addEventListener('click', (e) => {
    const crate = e.target.closest('[data-crate]');
    if (crate) return handlers.onCrate(Number(crate.dataset.crate));
    const c = cellFromEvent(e);
    if (c) handlers.onTap(c[0], c[1]);
  });

  function setPuzzle(puzzle) {
    p = puzzle;
    boardW = p.w * CELL;
    boardH = p.h * CELL;
    tideY = M + boardH + 16;
    width = boardW + 2 * M;
    height = tideY + 78 + 18;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    root.innerHTML = '';
    layers = {};
    drawPaper();
    drawWater();
    drawLand();
    drawGrid();
    drawDecor();
    drawPiers();
    for (const name of ['shallow', 'soundings', 'hover', 'route', 'crates', 'ship', 'notes', 'tide']) {
      layers[name] = el('g', { class: `hs-layer-${name}` }, root);
    }
    drawShip();
    shipAngle = 0;
    lastHeading = 6;
    freshShip = true;
  }

  // ------------------------------------------------------------ static layers

  function drawPaper() {
    el('rect', { x: 0, y: 0, width, height, rx: 6, fill: '#f3ead3' }, root);
    el('rect', { x: 0, y: 0, width, height, rx: 6, fill: '#f3ead3', filter: 'url(#hs-grain)' }, root);
    // Double ruled border with an alternating scale bar, as on survey charts.
    el(
      'rect',
      {
        x: M - 14,
        y: M - 14,
        width: boardW + 28,
        height: tideY + 78 - M + 14,
        fill: 'none',
        stroke: '#2a3640',
        'stroke-width': 1.2,
      },
      root,
    );
    el(
      'rect',
      {
        x: M - 1,
        y: M - 1,
        width: boardW + 2,
        height: boardH + 2,
        fill: 'none',
        stroke: '#2a3640',
        'stroke-width': 2,
      },
      root,
    );
    const ticks = el('g', { fill: '#2a3640' }, root);
    for (let i = 0; i < p.w * 2; i++)
      if (i % 2 === 0) {
        el('rect', { x: M + (i * CELL) / 2, y: M - 7, width: CELL / 2, height: 5 }, ticks);
        el('rect', { x: M + (i * CELL) / 2, y: M + boardH + 2, width: CELL / 2, height: 5 }, ticks);
      }
    for (let i = 0; i < p.h * 2; i++)
      if (i % 2 === 0) {
        el('rect', { x: M - 7, y: M + (i * CELL) / 2, width: 5, height: CELL / 2 }, ticks);
        el('rect', { x: M + boardW + 2, y: M + (i * CELL) / 2, width: 5, height: CELL / 2 }, ticks);
      }
    const ink = { fill: '#2a3640', 'font-size': 9, 'letter-spacing': 1.5, class: 'hs-serif' };
    el('text', { ...ink, x: M, y: M - 19 }, root).textContent =
      `${p.name.toUpperCase()} · CHART ${p.id === 'intro' ? 'I' : p.seed}`;
    el('text', { ...ink, x: M + boardW, y: M - 19, 'text-anchor': 'end' }, root).textContent =
      'DEPTHS INCLUDE THE CURRENT TIDE';
  }

  // Depth bands are drawn as merged blobs (blur + threshold) for a hand-drawn contour feel.
  function band(test, fill) {
    const g = el(
      'g',
      { filter: 'url(#hs-band)', fill },
      el('g', { 'clip-path': 'url(#hs-board)' }, root),
    );
    eachCell((x, y, d) => {
      if (d !== LAND && test(d)) el('rect', cellRect(x, y, 2), g);
    });
    return g;
  }

  function cellRect(x, y, grow) {
    // Cells on the chart edge bleed outward so the blur does not erode them.
    const x0 = M + x * CELL - grow - (x === 0 ? 20 : 0),
      y0 = M + y * CELL - grow - (y === 0 ? 20 : 0);
    const x1 = M + (x + 1) * CELL + grow + (x === p.w - 1 ? 20 : 0),
      y1 = M + (y + 1) * CELL + grow + (y === p.h - 1 ? 20 : 0);
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  }

  function eachCell(fn) {
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) fn(x, y, baseDepth(p, x, y));
  }

  function drawWater() {
    band((d) => d >= 0, '#a2cbd3');
    band((d) => d <= 2, '#c0dce0');
    band((d) => d <= 1, '#dbe8e2');
    layers.bars = band((d) => d === 0, '#bfc79a');
    layers.bars.parentNode.classList.add('hs-bars');
  }

  function drawLand() {
    const clip = el('g', { 'clip-path': 'url(#hs-board)' }, root);
    const g = el('g', { filter: 'url(#hs-land)', fill: '#e6cc8f' }, clip);
    eachCell((x, y, d) => d === LAND && el('rect', cellRect(x, y, 1), g));
    const inland = el('g', { fill: 'url(#hs-stipple)' }, clip);
    eachCell((x, y, d) => {
      if (d !== LAND) return;
      const around = [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ].filter(([dx, dy]) => baseDepth(p, x + dx, y + dy) === LAND).length;
      if (around >= 2)
        el(
          'rect',
          { x: M + x * CELL + 12, y: M + y * CELL + 12, width: CELL - 24, height: CELL - 24, rx: 10 },
          inland,
        );
    });
  }

  function drawGrid() {
    const g = el(
      'g',
      { stroke: '#2a3640', 'stroke-opacity': 0.12, 'stroke-width': 1, 'stroke-dasharray': '2 5' },
      root,
    );
    for (let x = 1; x < p.w; x++)
      el('line', { x1: M + x * CELL, y1: M, x2: M + x * CELL, y2: M + boardH }, g);
    for (let y = 1; y < p.h; y++)
      el('line', { x1: M, y1: M + y * CELL, x2: M + boardW, y2: M + y * CELL }, g);
  }

  function drawDecor() {
    // Lateral buoys mark deep water beside a drying bar.
    const g = el('g', { class: 'hs-buoys' }, root);
    let n = 0;
    eachCell((x, y, d) => {
      if (d < 2 || n >= 5) return;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        if (baseDepth(p, x + dx, y + dy) !== 0 || pierAt(p, x, y) >= 0) continue;
        const bx = cx(x) + dx * 22 + dy * 20,
          by = cy(y) + dy * 22 + dx * 20;
        const red = (x + y) % 2 === 0;
        const b = el('g', { transform: `translate(${bx} ${by})` }, g);
        const bob = el('g', { class: 'hs-bob', style: `animation-delay:${-(n * 0.7).toFixed(1)}s` }, b);
        el('ellipse', { cx: 0, cy: 6, rx: 7, ry: 2.4, fill: '#2a3640', 'fill-opacity': 0.18 }, bob);
        if (red)
          el(
            'rect',
            {
              x: -4,
              y: -6,
              width: 8,
              height: 11,
              rx: 1.5,
              fill: '#b23a2a',
              stroke: '#3a1e16',
              'stroke-width': 1,
            },
            bob,
          );
        else
          el(
            'path',
            { d: 'M -5 5 L 0 -7 L 5 5 Z', fill: '#2f7a4a', stroke: '#16301f', 'stroke-width': 1 },
            bob,
          );
        n++;
        break;
      }
    });
    // A few hand-ruled swell marks in open water.
    // Tiny engraved landmarks stay off the piers and never imply playable tiles.
    let lighthouse = false;
    eachCell((x, y, d) => {
      if (d !== LAND || p.piers.some((q) => q.lx === x && q.ly === y)) return;
      const mark = el(
        'g',
        {
          transform: `translate(${cx(x)} ${cy(y)})`,
          'pointer-events': 'none',
          stroke: '#544b39',
          'stroke-width': 1.2,
          'stroke-linejoin': 'round',
        },
        g,
      );
      if (!lighthouse) {
        mark.innerHTML =
          '<ellipse cx="0" cy="14" rx="16" ry="4" fill="#bda776" stroke="none"/><path d="M-10 14L-6 -10H6L10 14Z" fill="#fff3dc"/><path d="M-8 3L7 -5L8 1L-9 9Z" fill="#bb5031" stroke="none"/><path d="M-5 -11v-7h10v7Z" fill="#fae28f"/><path d="M-7 -18L0 -23L7 -18Z" fill="#b44530"/><path d="M-9 -10h18M-2 14V8H2V14" fill="#514735"/>';
        lighthouse = true;
      } else if ((x + y) % 3 !== 1) {
        mark.innerHTML =
          '<path d="M-18 8Q-11 -1 0 6Q9 -1 18 9" fill="none" stroke="#af9459"/><path d="M-12 6V11M0 3V10M11 9V14" fill="none"/><path d="M-18 6L-12 -9L-6 6ZM-8 3L0 -17L8 3ZM5 9L11 -5L17 9Z" fill="#7f996e"/>';
      }
    });
    const waves = el(
      'g',
      {
        class: 'hs-swell',
        fill: 'none',
        stroke: '#5c8798',
        'stroke-opacity': 0.4,
        'stroke-width': 1.3,
        'stroke-linecap': 'round',
      },
      root,
    );
    eachCell((x, y, d) => {
      if (d !== 3 || (x * 7 + y * 13) % 5 !== 0 || pierAt(p, x, y) >= 0) return;
      el(
        'path',
        {
          d: `M ${cx(x) - 14} ${cy(y) + 16} q 4 -4 8 0 t 8 0 t 8 0`,
          style: `animation-delay:${-((x + y) % 4)}s`,
        },
        waves,
      );
    });
  }

  function drawPiers() {
    const g = el('g', { class: 'hs-piers' }, root);
    p.piers.forEach((q, i) => {
      const dx = q.lx - q.x,
        dy = q.ly - q.y;
      // Jetty: planks from the shore edge to the middle of the berth.
      const ex = cx(q.x) + (dx * CELL) / 2,
        ey = cy(q.y) + (dy * CELL) / 2;
      const sx = cx(q.x) - dx * 6,
        sy = cy(q.y) - dy * 6;
      const horiz = dy === 0;
      const jw = 18;
      const rect = horiz
        ? { x: Math.min(sx, ex), y: cy(q.y) - jw / 2, width: Math.abs(ex - sx), height: jw }
        : { x: cx(q.x) - jw / 2, y: Math.min(sy, ey), width: jw, height: Math.abs(ey - sy) };
      el('rect', { ...rect, fill: '#8a5d3b', stroke: '#3b2615', 'stroke-width': 1.4, rx: 2 }, g);
      for (let k = 6; k < (horiz ? rect.width : rect.height); k += 6) {
        const line = horiz
          ? { x1: rect.x + k, y1: rect.y + 1, x2: rect.x + k, y2: rect.y + jw - 1 }
          : { x1: rect.x + 1, y1: rect.y + k, x2: rect.x + jw - 1, y2: rect.y + k };
        el('line', { ...line, stroke: '#5b3a22', 'stroke-width': 0.8 }, g);
      }
      for (const side of [-1, 1]) {
        el(
          'circle',
          { cx: sx + (horiz ? 0 : side * 11), cy: sy + (horiz ? side * 11 : 0), r: 3, fill: '#2a3640' },
          g,
        );
      }
      // Name plate on the shore.
      const lx = cx(q.lx) - dx * 14,
        ly = cy(q.ly) - dy * 14;
      el(
        'circle',
        {
          cx: lx,
          cy: ly,
          r: 13,
          fill: '#fbf5e6',
          stroke: PIER_COLORS[i],
          'stroke-width': 3,
          filter: 'url(#hs-shadow)',
        },
        g,
      );
      const t = el(
        'text',
        {
          x: lx,
          y: ly + 5,
          'text-anchor': 'middle',
          'font-size': 15,
          'font-weight': 700,
          fill: PIER_COLORS[i],
          class: 'hs-serif',
        },
        g,
      );
      t.textContent = q.letter;
      const marker = el(
        'circle',
        { cx: lx, cy: ly, r: 20, 'data-pier': i, fill: 'transparent', cursor: 'pointer' },
        g,
      );
      el('title', {}, marker).textContent = `${q.letter} · ${q.name}`;
    });
  }

  function drawShip() {
    const ship = el('g', { class: 'hs-ship' }, layers.ship);
    const body = el('g', { class: 'hs-ship-body' }, ship);
    const wake = el(
      'g',
      {
        class: 'hs-wake',
        fill: 'none',
        stroke: '#fbf5e6',
        'stroke-width': 2,
        'stroke-linecap': 'round',
      },
      body,
    );
    el('path', { d: 'M -26 -6 L -40 -13 M -26 6 L -40 13 M -30 0 L -42 0' }, wake);
    el(
      'path',
      {
        d: 'M -23 -11 L 9 -11 Q 24 -10 28 0 Q 24 10 9 11 L -23 11 Q -27 0 -23 -11 Z',
        fill: '#c4432c',
        stroke: '#2b1510',
        'stroke-width': 1.8,
        filter: 'url(#hs-shadow)',
      },
      body,
    );
    el(
      'path',
      { d: 'M -20 -7.5 L 8 -7.5 Q 19 -7 22 0 Q 19 7 8 7.5 L -20 7.5 Z', fill: '#efe2c4' },
      body,
    );
    el(
      'rect',
      {
        x: -21,
        y: -6.5,
        width: 12,
        height: 13,
        rx: 2,
        fill: '#fbf7ec',
        stroke: '#2b1510',
        'stroke-width': 1.2,
      },
      body,
    );
    el('circle', { cx: -15, cy: 0, r: 3, fill: '#23303a' }, body);
    ship.slots = [0, 1].map((k) =>
      el(
        'rect',
        {
          x: -6 + k * 12,
          y: -5.5,
          width: 10,
          height: 11,
          rx: 1.5,
          fill: 'none',
          stroke: '#8f7a55',
          'stroke-width': 1,
          'stroke-dasharray': '2 1.5',
        },
        body,
      ),
    );
    el('circle', { cx: 23, cy: 0, r: 1.6, fill: '#2b1510' }, body);
    layers.shipNode = ship;
  }

  // ------------------------------------------------------------ live layer

  function render(v) {
    const { s } = v;
    const draft = draftFor(s.hold.length);
    clear('shallow', 'soundings', 'hover', 'route', 'crates', 'notes', 'tide');

    const tide = tideAt(p, s.t);
    layers.bars.parentNode.style.opacity = [1, 0.6, 0.28][tide];

    eachCell((x, y, d) => {
      if (d === LAND) return;
      const sound = soundingAt(p, x, y, s.t);
      const shallow = sound < draft;
      if (shallow)
        el(
          'rect',
          {
            x: M + x * CELL + 2,
            y: M + y * CELL + 2,
            width: CELL - 4,
            height: CELL - 4,
            rx: 7,
            fill: 'url(#hs-hatch)',
          },
          layers.shallow,
        );
      if (x === s.x && y === s.y) return;
      const pier = pierAt(p, x, y);
      let tx = cx(x),
        ty = cy(y) + 6;
      if (pier >= 0) {
        const q = p.piers[pier];
        tx -= (q.lx - q.x) * 20 + (q.ly - q.y) * 16;
        ty -= (q.ly - q.y) * 20 + (q.lx - q.x) * 16;
      }
      const t = el(
        'text',
        { x: tx, y: ty, 'text-anchor': 'middle', class: `hs-sounding${shallow ? ' is-shallow' : ''}` },
        layers.soundings,
      );
      t.textContent = sound;
    });

    if (v.hover) {
      const [hx, hy] = v.hover;
      el(
        'rect',
        {
          x: M + hx * CELL + 3,
          y: M + hy * CELL + 3,
          width: CELL - 6,
          height: CELL - 6,
          rx: 8,
          class: 'hs-hover',
        },
        layers.hover,
      );
    }

    drawCrates(s);
    drawRoute(v);
    placeShip(s, v);
    if (isAground(p, s))
      el(
        'text',
        { x: cx(s.x), y: cy(s.y) - 22, 'text-anchor': 'middle', class: 'hs-aground' },
        layers.notes,
      ).textContent = 'AGROUND';
    drawTide(s, v.preview?.route);
    if (v.hint && !v.preview && !v.moving) drawNote(v.hint);
    if (v.result?.over) drawBanner(v.result, s);
    svg.setAttribute('aria-label', describe(s, draft, tide));
  }

  function clear(...names) {
    for (const n of names) layers[n].replaceChildren();
  }

  function drawCrates(s) {
    p.piers.forEach((q, pi) => {
      const here = s.locs.map((loc, id) => (loc === pi ? id : -1)).filter((id) => id >= 0);
      const dx = q.lx - q.x,
        dy = q.ly - q.y;
      here.forEach((id, k) => {
        const c = p.crates[id];
        // Crates sit on the jetty, near the shore end, side by side.
        const along = 20,
          across = (k - (here.length - 1) / 2) * 28;
        const x = cx(q.x) + dx * along + (dy !== 0 ? across : 0);
        const y = cy(q.y) + dy * along + (dx !== 0 ? across : 0);
        drawCrate(layers.crates, x, y, id, c);
      });
    });
  }

  function drawCrate(parent, x, y, id, c) {
    const g = el(
      'g',
      { transform: `translate(${x} ${y})`, 'data-crate': id, class: 'hs-crate' },
      parent,
    );
    el('title', {}, g).textContent =
      `Crate for ${p.piers[c.to].letter}, ${c.value} coins${c.tidal ? ', tide contract' : ''}`;
    el(
      'rect',
      {
        x: -10,
        y: -10,
        width: 20,
        height: 20,
        rx: 2.5,
        fill: PIER_COLORS[c.to],
        stroke: '#1d1610',
        'stroke-width': 1.4,
        filter: 'url(#hs-shadow)',
      },
      g,
    );
    el(
      'path',
      { d: 'M -10 -3.5 H 10 M -10 3.5 H 10', stroke: '#000', 'stroke-opacity': 0.18, 'stroke-width': 1 },
      g,
    );
    el(
      'text',
      {
        x: 0,
        y: 4.5,
        'text-anchor': 'middle',
        'font-size': 12,
        'font-weight': 700,
        fill: '#fffaf0',
        class: 'hs-serif',
      },
      g,
    ).textContent = p.piers[c.to].letter;
    el(
      'circle',
      {
        cx: 10,
        cy: -10,
        r: 8,
        fill: c.tidal ? '#e7b94c' : '#fbf5e6',
        stroke: c.tidal ? '#6b4a0c' : '#2a3640',
        'stroke-width': 1.3,
      },
      g,
    );
    el(
      'text',
      { x: 10, y: -6.5, 'text-anchor': 'middle', 'font-size': 10, 'font-weight': 700, fill: '#2a1f10' },
      g,
    ).textContent = c.value;
  }

  function drawRoute(v) {
    const pv = v.preview;
    if (!pv) return;
    const g = layers.route;
    if (!pv.route) {
      const x = cx(pv.x),
        y = cy(pv.y);
      el(
        'path',
        {
          d: `M ${x - 10} ${y - 10} L ${x + 10} ${y + 10} M ${x + 10} ${y - 10} L ${x - 10} ${y + 10}`,
          class: 'hs-route-blocked',
        },
        g,
      );
      return;
    }
    const cells = pv.route.cells;
    const pts = [];
    const waits = new Map();
    cells.forEach((c, i) => {
      if (i > 0 && c === cells[i - 1]) waits.set(c, (waits.get(c) || 0) + 1);
      else pts.push([cx(c % p.w), cy((c / p.w) | 0)]);
    });
    if (pts.length > 1) {
      el('polyline', { points: pts.map((q) => q.join(',')).join(' '), class: 'hs-route-under' }, g);
      el('polyline', { points: pts.map((q) => q.join(',')).join(' '), class: 'hs-route' }, g);
    }
    pts.slice(1, -1).forEach(([x, y]) => el('circle', { cx: x, cy: y, r: 3, class: 'hs-route-dot' }, g));
    for (const [c, n] of waits) {
      const x = cx(c % p.w) + 16,
        y = cy((c / p.w) | 0) - 18;
      el('rect', { x: x - 15, y: y - 10, width: 30, height: 18, rx: 9, class: 'hs-wait' }, g);
      el('text', { x, y: y + 3.5, 'text-anchor': 'middle', class: 'hs-wait-text' }, g).textContent =
        `⏸${n}`;
    }
    const [ex, ey] = pts[pts.length - 1];
    el('circle', { cx: ex, cy: ey, r: 22, class: 'hs-route-end' }, g);
    el('text', { x: ex, y: ey + 36, 'text-anchor': 'middle', class: 'hs-route-eta' }, g).textContent =
      `turn ${pv.route.arrive}`;
  }

  function placeShip(s, v) {
    const node = layers.shipNode;
    if (s.heading !== lastHeading) {
      let delta = HEADING_ANGLE[s.heading] - ((((shipAngle % 360) + 540) % 360) - 180);
      delta = ((delta + 540) % 360) - 180;
      shipAngle += delta;
      lastHeading = s.heading;
    }
    if (freshShip) node.style.transition = 'none';
    node.style.transform = `translate(${cx(s.x)}px, ${cy(s.y)}px) rotate(${shipAngle}deg)`;
    if (freshShip) {
      node.getBoundingClientRect();
      node.style.transition = '';
      freshShip = false;
    }
    node.classList.toggle('is-aground', isAground(p, s));
    node.classList.toggle('is-moving', !!v.moving);
    node.slots.forEach((slot, k) => {
      const id = s.hold[k];
      slot.setAttribute('fill', id === undefined ? 'none' : PIER_COLORS[p.crates[id].to]);
      slot.setAttribute('stroke', id === undefined ? '#8f7a55' : '#1d1610');
      slot.setAttribute('stroke-dasharray', id === undefined ? '2 1.5' : 'none');
    });
  }

  function drawTide(s, route) {
    const g = layers.tide;
    const x0 = M + 116,
      x1 = M + boardW - 86,
      base = tideY + 62,
      step = 17;
    const tx = (t) => x0 + ((x1 - x0) * t) / p.turns;
    const ty = (t) => base - 6 - tideAt(p, t) * step;
    el('text', { x: M, y: tideY + 22, class: 'hs-tide-title' }, g).textContent = 'TIDE TABLE';
    el('text', { x: M, y: tideY + 40, class: 'hs-tide-now' }, g).textContent =
      TIDE_NAMES[tideAt(p, s.t)];
    el('text', { x: M, y: tideY + 56, class: 'hs-tide-sub' }, g).textContent =
      `turn ${s.t} of ${p.turns}`;
    for (let lvl = 0; lvl <= 2; lvl++) {
      el(
        'line',
        { x1: x0, x2: x1, y1: base - 6 - lvl * step, y2: base - 6 - lvl * step, class: 'hs-tide-rule' },
        g,
      );
      el(
        'text',
        { x: x0 - 8, y: base - 3 - lvl * step, 'text-anchor': 'end', class: 'hs-tide-axis' },
        g,
      ).textContent = `+${lvl}`;
    }
    let d = `M ${tx(0)} ${ty(0)}`;
    for (let t = 1; t <= p.turns; t++) {
      const mx = (tx(t - 1) + tx(t)) / 2;
      d += ` C ${mx} ${ty(t - 1)} ${mx} ${ty(t)} ${tx(t)} ${ty(t)}`;
    }
    el('path', { d: `${d} L ${tx(p.turns)} ${base} L ${tx(0)} ${base} Z`, class: 'hs-tide-fill' }, g);
    el('path', { d, class: 'hs-tide-line' }, g);
    el(
      'rect',
      {
        x: x0 - 2,
        y: tideY + 4,
        width: Math.max(0, tx(s.t) - x0 + 2),
        height: base - tideY - 4,
        class: 'hs-tide-past',
      },
      g,
    );
    for (let t = 0; t <= p.turns; t++) {
      el('circle', { cx: tx(t), cy: ty(t), r: t === s.t ? 0 : 1.8, class: 'hs-tide-dot' }, g);
      const labelStep = Math.max(2, 2 * Math.ceil(p.turns / 30));
      if ((t % labelStep === 0 && p.turns - t >= labelStep * 0.75) || t === p.turns)
        el(
          'text',
          { x: tx(t), y: base + 12, 'text-anchor': 'middle', class: 'hs-tide-axis' },
          g,
        ).textContent = t;
    }
    if (route && route.arrive !== s.t) {
      el(
        'line',
        { x1: tx(route.arrive), x2: tx(route.arrive), y1: tideY + 6, y2: base, class: 'hs-tide-eta' },
        g,
      );
    }
    el('line', { x1: tx(s.t), x2: tx(s.t), y1: tideY + 4, y2: base, class: 'hs-tide-cursor' }, g);
    el('circle', { cx: tx(s.t), cy: ty(s.t), r: 5.5, class: 'hs-tide-marker' }, g);
    drawCompass(g, M + boardW - 34, tideY + 38);
  }

  function drawCompass(g, x, y) {
    const c = el('g', { transform: `translate(${x} ${y})`, class: 'hs-compass' }, g);
    el('circle', { r: 27, fill: 'none', stroke: '#2a3640', 'stroke-width': 0.8 }, c);
    el(
      'circle',
      { r: 22, fill: 'none', stroke: '#2a3640', 'stroke-width': 0.6, 'stroke-dasharray': '1.5 2.5' },
      c,
    );
    for (let k = 0; k < 4; k++) {
      const long = el('g', { transform: `rotate(${k * 90})` }, c);
      el('path', { d: 'M 0 -25 L 5 -5 L 0 0 Z', fill: '#2a3640' }, long);
      el(
        'path',
        { d: 'M 0 -25 L -5 -5 L 0 0 Z', fill: '#fbf5e6', stroke: '#2a3640', 'stroke-width': 0.8 },
        long,
      );
      const short = el('g', { transform: `rotate(${k * 90 + 45})` }, c);
      el('path', { d: 'M 0 -15 L 3 -3 L -3 -3 Z', fill: '#a23b2a', 'fill-opacity': 0.85 }, short);
    }
    el(
      'text',
      {
        x: 0,
        y: -30,
        'text-anchor': 'middle',
        'font-size': 9,
        'font-weight': 700,
        fill: '#2a3640',
        class: 'hs-serif',
      },
      c,
    ).textContent = 'N';
  }

  function drawNote(hint) {
    const [hx, hy] = hint.at;
    el('circle', { cx: cx(hx), cy: cy(hy), r: 28, class: 'hs-note-ring' }, layers.notes);
  }

  function drawBanner(result, s) {
    const g = el('g', { class: 'hs-banner', 'aria-hidden': 'true' }, layers.notes);
    const w = 300,
      h = 118,
      x = M + (boardW - w) / 2,
      y = M + (boardH - h) / 2;
    el('rect', { x, y, width: w, height: h, rx: 6, class: 'hs-banner-card' }, g);
    el(
      'text',
      { x: x + w / 2, y: y + 34, 'text-anchor': 'middle', class: 'hs-banner-title' },
      g,
    ).textContent = result.won ? 'Shift complete' : 'Target missed';
    el(
      'text',
      { x: x + w / 2, y: y + 70, 'text-anchor': 'middle', class: 'hs-banner-stars' },
      g,
    ).textContent = '★'.repeat(result.stars) + '☆'.repeat(3 - result.stars);
    el(
      'text',
      { x: x + w / 2, y: y + 98, 'text-anchor': 'middle', class: 'hs-banner-sub' },
      g,
    ).textContent = `${s.score} coins · target ${p.stars[0]} · best mark ${p.stars[2]}`;
  }

  function describe(s, draft, tide) {
    const pier = pierAt(p, s.x, s.y);
    const where = pier >= 0 ? `at pier ${p.piers[pier].letter}` : `at column ${s.x + 1}, row ${s.y + 1}`;
    return `Harbor chart. Tug ${where}, draft ${draft}, ${TIDE_NAMES[tide].toLowerCase()}, turn ${s.t} of ${p.turns}.`;
  }

  return { setPuzzle, render };
}
