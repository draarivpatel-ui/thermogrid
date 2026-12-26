/**
 * ThermoGrid - Main Application
 *
 * Offline-first computational physics workbench.
 * Zero external dependencies. Zero Math.random(). Fully deterministic.
 */

import { Heat2D } from '../src/engine/heat2d.js';
import { Wave2D } from '../src/engine/wave2d.js';
import {
  NBodySimulation,
  makeKeplerCircular,
  makeKeplerEccentric,
  makeFigure8,
  makeSunEarthJupiter,
} from '../src/engine/nbody.js';
import { estimateOrder } from '../src/engine/convergence.js';
import { getPreset } from '../src/engine/presets.js';
import {
  heatVerdict,
  waveVerdict,
  nbodyVerdict,
  convergenceVerdict,
} from '../src/takeaway.js';
import {
  gridToCSV,
  nbodyHistoryToCSV,
  gridToJSON,
  toJSON,
  generateReport,
  heatVerificationSection,
  waveVerificationSection,
  nbodyVerificationSection,
  downloadFile,
} from '../src/engine/export.js';

// ---------------------------------------------------------------------------
// Procedural Colormap LUTs (Viridis/Inferno-inspired)
// ---------------------------------------------------------------------------

const COLORMAPS = {
  viridis: [
    [68, 1, 84], [72, 40, 120], [62, 74, 137], [49, 104, 142],
    [38, 130, 142], [31, 158, 137], [53, 183, 121], [109, 205, 89],
    [180, 222, 44], [253, 231, 37],
  ],
  inferno: [
    [0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99],
    [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164],
  ],
  coolwarm: [
    [59, 76, 192], [98, 130, 234], [141, 176, 254], [184, 208, 249],
    [221, 221, 221], [245, 196, 173], [244, 154, 123], [221, 99, 72],
    [180, 4, 38],
  ],
  grayscale: [
    [0, 0, 0], [64, 64, 64], [128, 128, 128], [192, 192, 192], [255, 255, 255],
  ],
};

function buildLUT(name, size = 256) {
  const stops = COLORMAPS[name] || COLORMAPS.viridis;
  const lut = new Uint8Array(size * 3);
  for (let i = 0; i < size; i++) {
    const t = (i / (size - 1)) * (stops.length - 1);
    const i0 = Math.floor(t);
    const i1 = Math.min(i0 + 1, stops.length - 1);
    const frac = t - i0;
    for (let c = 0; c < 3; c++) {
      lut[i * 3 + c] = Math.round(stops[i0][c] + frac * (stops[i1][c] - stops[i0][c]));
    }
  }
  return lut;
}

const LUTS = {
  viridis: buildLUT('viridis'),
  inferno: buildLUT('inferno'),
  coolwarm: buildLUT('coolwarm'),
  grayscale: buildLUT('grayscale'),
};

// ---------------------------------------------------------------------------
// Canvas rendering
// ---------------------------------------------------------------------------

function renderGridToCanvas(canvas, grid, lut, minVal, maxVal) {
  const ctx = canvas.getContext('2d');
  const { nx, ny, data } = grid;
  const img = ctx.createImageData(nx, ny);
  const range = maxVal - minVal || 1;

  for (let k = 0; k < nx * ny; k++) {
    let t = (data[k] - minVal) / range;
    t = Math.max(0, Math.min(1, t));
    const lutIdx = Math.floor(t * 255) * 3;
    img.data[k * 4] = lut[lutIdx];
    img.data[k * 4 + 1] = lut[lutIdx + 1];
    img.data[k * 4 + 2] = lut[lutIdx + 2];
    img.data[k * 4 + 3] = 255;
  }

  // Draw to offscreen then scale up with smoothing disabled
  const off = document.createElement('canvas');
  off.width = nx;
  off.height = ny;
  off.getContext('2d').putImageData(img, 0, 0);

  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
}

function renderDivergingToCanvas(canvas, grid, lut) {
  const ctx = canvas.getContext('2d');
  const { nx, ny, data } = grid;
  const img = ctx.createImageData(nx, ny);

  let maxAbs = 0;
  for (let k = 0; k < data.length; k++) {
    const v = Math.abs(data[k]);
    if (v > maxAbs) maxAbs = v;
  }
  if (maxAbs === 0) maxAbs = 1;

  for (let k = 0; k < nx * ny; k++) {
    // Map [-maxAbs, maxAbs] to [0, 1]
    let t = (data[k] / maxAbs + 1) / 2;
    t = Math.max(0, Math.min(1, t));
    const lutIdx = Math.floor(t * 255) * 3;
    img.data[k * 4] = lut[lutIdx];
    img.data[k * 4 + 1] = lut[lutIdx + 1];
    img.data[k * 4 + 2] = lut[lutIdx + 2];
    img.data[k * 4 + 3] = 255;
  }

  const off = document.createElement('canvas');
  off.width = nx;
  off.height = ny;
  off.getContext('2d').putImageData(img, 0, 0);

  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
}

// ---------------------------------------------------------------------------
// SVG Plot helpers
// ---------------------------------------------------------------------------

const SVG_NS = 'http://www.w3.org/2000/svg';

function clearSVG(svg) {
  while (svg.firstChild) svg.removeChild(svg.firstChild);
}

function plotLineChart(svg, series, opts = {}) {
  clearSVG(svg);
  const W = svg.width.baseVal.value;
  const H = svg.height.baseVal.value;
  const pad = { top: 20, right: 20, bottom: 42, left: 72 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const cs = getComputedStyle(document.documentElement);
  const textColor = cs.getPropertyValue('--text-secondary').trim();
  const gridColor = cs.getPropertyValue('--border').trim();

  const logY = opts.logY ?? false;
  const logX = opts.logX ?? false;
  const LOG_FLOOR = 1e-16;

  // Find data ranges. For log scales, skip exact-zero and negative points
  // entirely rather than clamping them to 1e-300 (which crushes the plot
  // across hundreds of decades).
  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  for (const s of series) {
    for (const pt of s.points) {
      const xOk = logX ? pt.x > 0 : true;
      const yOk = logY ? pt.y > 0 : true;
      if (!xOk || !yOk) continue;
      if (pt.x < xMin) xMin = pt.x;
      if (pt.x > xMax) xMax = pt.x;
      if (pt.y < yMin) yMin = pt.y;
      if (pt.y > yMax) yMax = pt.y;
    }
  }
  if (xMin === Infinity) { xMin = 0; xMax = 1; yMin = 0; yMax = 1; }
  if (xMin === xMax) { if (logX) { xMin /= 2; xMax *= 2; } else { xMax = xMin + 1; } }
  if (yMin === yMax) { if (logY) { yMin /= 2; yMax *= 2; } else { yMin -= 0.5; yMax += 0.5; } }

  // Apply log transforms with a sensible floor near float64 epsilon
  if (logX) {
    xMin = Math.log10(Math.max(xMin, LOG_FLOOR));
    xMax = Math.log10(Math.max(xMax, LOG_FLOOR));
    if (xMin === xMax) { xMin -= 1; xMax += 1; }
  }
  if (logY) {
    yMin = Math.log10(Math.max(yMin, LOG_FLOOR));
    yMax = Math.log10(Math.max(yMax, LOG_FLOOR));
    if (yMin === yMax) { yMin -= 1; yMax += 1; }
  }

  const xScale = (x) => {
    const v = logX ? Math.log10(Math.max(x, LOG_FLOOR)) : x;
    return pad.left + ((v - xMin) / (xMax - xMin)) * plotW;
  };
  const yScale = (y) => {
    const v = logY ? Math.log10(Math.max(y, LOG_FLOOR)) : y;
    return pad.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
  };

  // Format a numeric tick label compactly
  const fmtTick = (v, isLog) => {
    if (isLog) {
      const exp = Math.round(v);
      if (exp === 0) return '1';
      return `1e${exp}`;
    }
    const abs = Math.abs(v);
    if (abs === 0) return '0';
    if (abs >= 1000 || abs < 0.01) return v.toExponential(1);
    return v.toPrecision(3);
  };

  // Grid lines + numeric tick labels on Y axis
  const yTickCount = 5;
  for (let i = 0; i <= yTickCount; i++) {
    const frac = i / yTickCount;
    const y = pad.top + frac * plotH;
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', pad.left);
    line.setAttribute('y1', y);
    line.setAttribute('x2', W - pad.right);
    line.setAttribute('y2', y);
    line.setAttribute('stroke', gridColor);
    line.setAttribute('stroke-width', '0.5');
    svg.appendChild(line);

    // Y tick label: value at this gridline
    const logVal = yMax - frac * (yMax - yMin);
    const displayVal = logY ? Math.pow(10, logVal) : logVal;
    const tick = document.createElementNS(SVG_NS, 'text');
    tick.setAttribute('x', pad.left - 6);
    tick.setAttribute('y', y + 3);
    tick.setAttribute('fill', textColor);
    tick.setAttribute('font-size', '9');
    tick.setAttribute('font-family', 'monospace');
    tick.setAttribute('text-anchor', 'end');
    tick.textContent = logY ? fmtTick(logVal, true) : fmtTick(displayVal, false);
    svg.appendChild(tick);
  }

  // Grid lines + numeric tick labels on X axis
  const xTickCount = 5;
  for (let i = 0; i <= xTickCount; i++) {
    const frac = i / xTickCount;
    const x = pad.left + frac * plotW;
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', x);
    line.setAttribute('y1', pad.top);
    line.setAttribute('x2', x);
    line.setAttribute('y2', pad.top + plotH);
    line.setAttribute('stroke', gridColor);
    line.setAttribute('stroke-width', '0.5');
    svg.appendChild(line);

    const logVal = xMin + frac * (xMax - xMin);
    const tick = document.createElementNS(SVG_NS, 'text');
    tick.setAttribute('x', x);
    tick.setAttribute('y', pad.top + plotH + 14);
    tick.setAttribute('fill', textColor);
    tick.setAttribute('font-size', '9');
    tick.setAttribute('font-family', 'monospace');
    tick.setAttribute('text-anchor', 'middle');
    tick.textContent = logX ? fmtTick(logVal, true) : fmtTick(logVal, false);
    svg.appendChild(tick);
  }

  // Axis titles
  const xLabel = document.createElementNS(SVG_NS, 'text');
  xLabel.setAttribute('x', W / 2);
  xLabel.setAttribute('y', H - 4);
  xLabel.setAttribute('fill', textColor);
  xLabel.setAttribute('font-size', '11');
  xLabel.setAttribute('font-family', 'monospace');
  xLabel.setAttribute('text-anchor', 'middle');
  xLabel.textContent = opts.xLabel || 'x';
  svg.appendChild(xLabel);

  const yLabel = document.createElementNS(SVG_NS, 'text');
  yLabel.setAttribute('x', 14);
  yLabel.setAttribute('y', H / 2);
  yLabel.setAttribute('fill', textColor);
  yLabel.setAttribute('font-size', '11');
  yLabel.setAttribute('font-family', 'monospace');
  yLabel.setAttribute('text-anchor', 'middle');
  yLabel.setAttribute('transform', `rotate(-90, 14, ${H / 2})`);
  yLabel.textContent = opts.yLabel || 'y';
  svg.appendChild(yLabel);

  // Plot each series (skip points invalid for the active log scales)
  for (const s of series) {
    const validPts = s.points.filter((p) => {
      if (logX && p.x <= 0) return false;
      if (logY && p.y <= 0) return false;
      return true;
    });
    if (validPts.length === 0) continue;
    const path = document.createElementNS(SVG_NS, 'polyline');
    const pts = validPts.map((p) => `${xScale(p.x)},${yScale(p.y)}`).join(' ');
    path.setAttribute('points', pts);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', s.color);
    path.setAttribute('stroke-width', '2');
    svg.appendChild(path);
  }

  // Legend
  let lx = pad.left + 10;
  for (const s of series) {
    if (!s.name) continue;
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', lx);
    rect.setAttribute('y', 5);
    rect.setAttribute('width', 10);
    rect.setAttribute('height', 10);
    rect.setAttribute('fill', s.color);
    svg.appendChild(rect);
    const txt = document.createElementNS(SVG_NS, 'text');
    txt.setAttribute('x', lx + 14);
    txt.setAttribute('y', 14);
    txt.setAttribute('fill', textColor);
    txt.setAttribute('font-size', '11');
    txt.setAttribute('font-family', 'monospace');
    txt.textContent = s.name;
    svg.appendChild(txt);
    lx += 14 + s.name.length * 7 + 20;
  }
}

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------

function initTheme() {
  const toggle = document.getElementById('theme-toggle');
  const icon = document.getElementById('theme-icon');
  const saved = localStorage.getItem('thermogrid-theme') || 'dark';
  document.documentElement.setAttribute('data-theme', saved);
  icon.textContent = saved === 'dark' ? 'Light' : 'Dark';

  toggle.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    icon.textContent = next === 'dark' ? 'Light' : 'Dark';
    localStorage.setItem('thermogrid-theme', next);
  });
}

// ---------------------------------------------------------------------------
// Tab switching
// ---------------------------------------------------------------------------

function initTabs() {
  const tabs = document.querySelectorAll('.tab');
  const panels = document.querySelectorAll('.tab-panel');
  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      const target = tab.dataset.tab;
      for (const t of tabs) t.classList.toggle('active', t === tab);
      for (const p of panels) {
        p.classList.toggle('active', p.id === `tab-${target}`);
      }
      updateVerdict();
    });
  }
}

// ---------------------------------------------------------------------------
// Live Physics Verdict Banner
// ---------------------------------------------------------------------------

const verdictState = {
  heat: { initialHeat: 0, steadyResidual: null },
  wave: { preset: 'gaussian' },
  nbody: { orbits: null, systemName: '' },
  convergence: { study: '', orders: [], expectedOrder: 2 },
};

function activeTabId() {
  const active = document.querySelector('.tab.active');
  return active ? active.dataset.tab : 'heat';
}

function setVerdictBanner(result) {
  const banner = document.getElementById('verdict-banner');
  const headline = document.getElementById('verdict-headline');
  const detail = document.getElementById('verdict-detail');
  if (!banner || !headline || !detail) return;
  banner.classList.remove('tone-good', 'tone-warn', 'tone-bad', 'tone-info');
  banner.classList.add(`tone-${result.tone}`);
  headline.textContent = result.headline;
  detail.textContent = result.detail;
}

function updateVerdict() {
  const tab = activeTabId();
  if (tab === 'heat') updateHeatVerdict();
  else if (tab === 'wave') updateWaveVerdict();
  else if (tab === 'nbody') updateNbodyVerdict();
  else if (tab === 'convergence') updateConvergenceVerdict();
}

function updateHeatVerdict() {
  const $ = (id) => document.getElementById(id);
  const method = $('heat-method').value;
  const cfg = {
    nx: parseInt($('heat-nx').value, 10),
    ny: parseInt($('heat-ny').value, 10),
    lx: parseFloat($('heat-lx').value),
    ly: parseFloat($('heat-ly').value),
    alpha: parseFloat($('heat-alpha').value),
    dt: parseFloat($('heat-dt').value),
  };
  const dx = cfg.lx / (cfg.nx - 1);
  const dy = cfg.ly / (cfg.ny - 1);
  const r = cfg.alpha * cfg.dt * (1 / (dx * dx) + 1 / (dy * dy));
  const stable = method === 'adi' ? true : r <= 0.5;
  const s = heatState.solver;
  const boundary = s && s.boundary ? s.boundary : $('heat-boundary').value;

  const result = heatVerdict({
    method,
    r,
    stable,
    boundary,
    peakTemp: s ? s.maxValue() : 0,
    totalHeat: s ? s.totalHeat() : 0,
    initialHeat: verdictState.heat.initialHeat,
    steadyResidual: verdictState.heat.steadyResidual,
    steps: s ? s.stepCount : 0,
  });
  setVerdictBanner(result);
}

function updateWaveVerdict() {
  const $ = (id) => document.getElementById(id);
  const cfg = {
    nx: parseInt($('wave-nx').value, 10),
    ny: parseInt($('wave-ny').value, 10),
    lx: 2.0,
    ly: 2.0,
    c: parseFloat($('wave-c').value),
    dt: parseFloat($('wave-dt').value),
  };
  const dx = cfg.lx / (cfg.nx - 1);
  const dy = cfg.ly / (cfg.ny - 1);
  const cfl = cfg.c * cfg.dt * Math.sqrt(1 / (dx * dx) + 1 / (dy * dy));
  const stable = cfl <= 1.0;
  const boundary = $('wave-boundary').value;

  const s = waveState.solver;
  const result = waveVerdict({
    preset: verdictState.wave.preset,
    c: cfg.c,
    cfl,
    stable,
    boundary,
    energy: s ? s.computeEnergy() : 0,
    energyDrift: s ? s.getEnergyDrift() : 0,
    steps: s ? s.stepCount : 0,
  });
  setVerdictBanner(result);
}

function updateNbodyVerdict() {
  const sims = Object.entries(nbodyState.sims).map(([name, sim]) => ({
    name,
    finalDrift: sim.getFinalEnergyDrift(),
    maxDrift: sim.getMaxEnergyDrift(),
  }));
  const result = nbodyVerdict({
    system: verdictState.nbody.systemName || 'N-Body system',
    orbits: verdictState.nbody.orbits,
    methods: sims,
  });
  setVerdictBanner(result);
}

function updateConvergenceVerdict() {
  const result = convergenceVerdict({
    study: verdictState.convergence.study || 'Convergence study',
    orders: verdictState.convergence.orders,
    expectedOrder: verdictState.convergence.expectedOrder,
  });
  setVerdictBanner(result);
}

// ---------------------------------------------------------------------------
// Status bar
// ---------------------------------------------------------------------------

function setStatus(msg) {
  document.getElementById('footer-status').textContent = msg;
}

// ---------------------------------------------------------------------------
// HEAT PDE TAB
// ---------------------------------------------------------------------------

const heatState = {
  solver: null,
  errorHistory: [],
  running: false,
  isFourierIC: false,
};

function initHeatTab() {
  const $ = (id) => document.getElementById(id);

  function readConfig() {
    return {
      nx: parseInt($('heat-nx').value, 10),
      ny: parseInt($('heat-ny').value, 10),
      lx: parseFloat($('heat-lx').value),
      ly: parseFloat($('heat-ly').value),
      alpha: parseFloat($('heat-alpha').value),
      dt: parseFloat($('heat-dt').value),
      boundary: $('heat-boundary').value,
      boundaryValue: 0.0,
    };
  }

  function updateStabilityBadge() {
    const cfg = readConfig();
    const method = $('heat-method').value;
    const dx = cfg.lx / (cfg.nx - 1);
    const dy = cfg.ly / (cfg.ny - 1);
    const r = cfg.alpha * cfg.dt * (1 / (dx * dx) + 1 / (dy * dy));
    const badge = $('heat-stability');
    if (method === 'adi') {
      badge.classList.toggle('stable', true);
      badge.classList.toggle('unstable', false);
      $('heat-r-value').textContent = r.toFixed(6);
      $('heat-r-status').textContent = 'UNCONDITIONALLY STABLE';
    } else if (method === 'steady') {
      badge.classList.toggle('stable', true);
      badge.classList.toggle('unstable', false);
      $('heat-r-value').textContent = 'N/A';
      $('heat-r-status').textContent = 'STEADY-STATE';
    } else {
      const stable = r <= 0.5;
      badge.classList.toggle('stable', stable);
      badge.classList.toggle('unstable', !stable);
      $('heat-r-value').textContent = r.toFixed(6);
      $('heat-r-status').textContent = stable ? 'STABLE' : 'UNSTABLE';
    }
    updateVerdict();
  }

  function updateTelemetry() {
    const s = heatState.solver;
    if (!s) return;
    $('heat-time').textContent = s.time.toExponential(4);
    $('heat-steps').textContent = String(s.stepCount);
    $('heat-total').textContent = s.totalHeat().toExponential(4);
    $('heat-l2').textContent = s.l2Norm().toExponential(4);
    $('heat-minmax').textContent = `${s.minValue().toFixed(4)} / ${s.maxValue().toFixed(4)}`;
    if (heatState.isFourierIC) {
      try {
        const ferr = s.fourierError(1.0);
        $('heat-fourier-err').textContent = ferr.l2.toExponential(4);
      } catch {
        $('heat-fourier-err').textContent = 'N/A (non-Fourier IC)';
      }
    } else {
      $('heat-fourier-err').textContent = 'N/A (non-Fourier IC)';
    }
  }

  function render() {
    const s = heatState.solver;
    if (!s) return;
    const lutName = $('heat-colormap').value;
    const lut = LUTS[lutName];
    renderGridToCanvas($('heat-canvas'), s.grid, lut, s.minValue(), s.maxValue());
    updateTelemetry();
    renderHeatPlot();
  }

  function renderHeatPlot() {
    const svg = $('heat-plot');
    const series = [];
    if (heatState.errorHistory.length > 0) {
      series.push({
        name: 'L2 Error',
        color: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
        points: heatState.errorHistory.map((e) => ({ x: e.time, y: e.l2 })),
      });
    }
    plotLineChart(svg, series, { xLabel: 'time', yLabel: 'L2 error', logY: true });
  }

  function initSolver() {
    const cfg = readConfig();
    const presetId = $('heat-preset').value;
    const method = $('heat-method').value;

    const solver = new Heat2D(cfg);

    heatState.isFourierIC = false;
    if (presetId !== 'custom') {
      const preset = getPreset(presetId);
      if (preset && preset.setup) {
        preset.setup(solver);
        heatState.isFourierIC = presetId === 'fourier-eigenmode';
      }
    } else {
      // Default: Gaussian hotspot in center
      solver.setGaussianHotspot(cfg.lx / 2, cfg.ly / 2, 0.1, 1.0);
    }

    heatState.solver = solver;
    heatState.errorHistory = [];
    verdictState.heat.initialHeat = solver.totalHeat();
    verdictState.heat.steadyResidual = null;

    if (method === 'steady') {
      const result = solver.solveSteadyState(5000, 1e-10);
      verdictState.heat.steadyResidual = result.residual;
      setStatus(`Steady-state solved in ${result.iterations} iterations, residual=${result.residual.toExponential(3)}`);
    }

    // Record initial error only for Fourier ICs
    if (heatState.isFourierIC) {
      try {
        const ferr = solver.fourierError(1.0);
        heatState.errorHistory.push({ time: 0, l2: ferr.l2, linf: ferr.linf });
      } catch { /* not Fourier */ }
    }

    updateStabilityBadge();
    render();
    updateVerdict();
    setStatus('Heat solver initialized');
  }

  function stepSolver(n = 1) {
    const s = heatState.solver;
    if (!s) return;
    const method = $('heat-method').value;
    try {
      for (let i = 0; i < n; i++) {
        if (method === 'ftcs') s.stepFTCS();
        else if (method === 'adi') s.stepADI();
        else return; // steady-state doesn't step
      }
      if (heatState.isFourierIC) {
        try {
          const ferr = s.fourierError(1.0);
          heatState.errorHistory.push({ time: s.time, l2: ferr.l2, linf: ferr.linf });
        } catch { /* not Fourier */ }
      }
      render();
      updateVerdict();
      setStatus(`Stepped to t=${s.time.toExponential(4)}`);
    } catch (err) {
      setStatus(`Error: ${err.message}`);
    }
  }

  // Wire events
  $('heat-init').addEventListener('click', initSolver);
  $('heat-step').addEventListener('click', () => stepSolver(1));
  $('heat-run').addEventListener('click', () => stepSolver(100));
  $('heat-reset').addEventListener('click', initSolver);
  $('heat-colormap').addEventListener('change', render);
  $('heat-method').addEventListener('change', () => {
    verdictState.heat.steadyResidual = null;
    updateStabilityBadge();
  });
  $('heat-boundary').addEventListener('change', initSolver);

  for (const id of ['heat-nx', 'heat-ny', 'heat-lx', 'heat-ly', 'heat-alpha', 'heat-dt']) {
    $(id).addEventListener('input', updateStabilityBadge);
  }

  $('heat-preset').addEventListener('change', () => {
    const presetId = $('heat-preset').value;
    if (presetId !== 'custom') {
      const preset = getPreset(presetId);
      if (preset) {
        $('heat-nx').value = preset.config.nx;
        $('heat-ny').value = preset.config.ny;
        $('heat-lx').value = preset.config.lx ?? 1.0;
        $('heat-ly').value = preset.config.ly ?? 1.0;
        $('heat-alpha').value = preset.config.alpha;
        $('heat-dt').value = preset.config.dt;
        $('heat-boundary').value = preset.config.boundary;
      }
    }
    updateStabilityBadge();
  });

  // Export
  $('heat-export-csv').addEventListener('click', () => {
    if (!heatState.solver) return;
    downloadFile(gridToCSV(heatState.solver.grid), 'thermogrid_heat_field.csv', 'text/csv');
    setStatus('Exported heat field CSV');
  });
  $('heat-export-json').addEventListener('click', () => {
    if (!heatState.solver) return;
    downloadFile(
      gridToJSON(heatState.solver.grid, { solver: 'heat2d', time: heatState.solver.time }),
      'thermogrid_heat_field.json',
      'application/json'
    );
    setStatus('Exported heat field JSON');
  });
  $('heat-export-report').addEventListener('click', () => {
    if (!heatState.solver) return;
    const report = generateReport({
      title: 'ThermoGrid Heat Solver Verification Report',
      timestamp: new Date().toISOString(),
      sections: [heatVerificationSection(heatState.solver)],
    });
    downloadFile(report, 'thermogrid_heat_report.txt', 'text/plain');
    setStatus('Exported verification report');
  });

  // Initial badge update
  updateStabilityBadge();
}

// ---------------------------------------------------------------------------
// WAVE PDE TAB
// ---------------------------------------------------------------------------

const waveState = {
  solver: null,
};

function initWaveTab() {
  const $ = (id) => document.getElementById(id);

  function readConfig() {
    return {
      nx: parseInt($('wave-nx').value, 10),
      ny: parseInt($('wave-ny').value, 10),
      lx: 2.0,
      ly: 2.0,
      c: parseFloat($('wave-c').value),
      dt: parseFloat($('wave-dt').value),
      boundary: $('wave-boundary').value,
    };
  }

  function updateStabilityBadge() {
    const cfg = readConfig();
    const dx = cfg.lx / (cfg.nx - 1);
    const dy = cfg.ly / (cfg.ny - 1);
    const cfl = cfg.c * cfg.dt * Math.sqrt(1 / (dx * dx) + 1 / (dy * dy));
    const stable = cfl <= 1.0;
    const badge = $('wave-stability');
    badge.classList.toggle('stable', stable);
    badge.classList.toggle('unstable', !stable);
    $('wave-cfl-value').textContent = cfl.toFixed(6);
    $('wave-cfl-status').textContent = stable ? 'STABLE' : 'UNSTABLE';
    updateVerdict();
  }

  function updateTelemetry() {
    const s = waveState.solver;
    if (!s) return;
    $('wave-time').textContent = s.time.toExponential(4);
    $('wave-steps').textContent = String(s.stepCount);
    $('wave-energy').textContent = s.computeEnergy().toExponential(4);
    const driftLabel = $('wave-drift-label');
    if (s.boundary === 'absorbing') {
      // Mur absorbing boundaries intentionally remove energy from the
      // domain, so a raw "energy drift" percentage is expected rather
      // than alarming. Report absorbed vs remaining energy instead.
      const e0 = s.energyHistory.length > 0 ? s.energyHistory[0].energy : 0;
      const eNow = s.computeEnergy();
      driftLabel.textContent = 'Absorbed / Remaining Energy';
      if (e0 > 0) {
        const absorbedPct = Math.max(0, ((e0 - eNow) / e0) * 100);
        const remainingPct = Math.max(0, (eNow / e0) * 100);
        $('wave-drift').textContent = `${absorbedPct.toFixed(1)}% / ${remainingPct.toFixed(1)}%`;
      } else {
        $('wave-drift').textContent = '0.0% / 0.0%';
      }
    } else {
      driftLabel.textContent = 'Energy Drift';
      $('wave-drift').textContent = s.getEnergyDrift().toExponential(4);
    }
    $('wave-max').textContent = s.maxAbsValue().toExponential(4);
  }

  function render() {
    const s = waveState.solver;
    if (!s) return;
    const lutName = $('wave-colormap').value;
    const lut = LUTS[lutName];
    renderDivergingToCanvas($('wave-canvas'), s.getField(), lut);
    updateTelemetry();
    renderWavePlot();
  }

  function renderWavePlot() {
    const svg = $('wave-plot');
    const s = waveState.solver;
    if (!s || s.energyHistory.length === 0) {
      clearSVG(svg);
      return;
    }
    const series = [{
      name: 'Energy',
      color: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
      points: s.energyHistory.map((e) => ({ x: e.time, y: e.energy })),
    }];
    plotLineChart(svg, series, { xLabel: 'time', yLabel: 'energy' });
  }

  function initSolver() {
    const cfg = readConfig();
    const solver = new Wave2D(cfg);
    const initial = $('wave-initial').value;
    const presetId = $('wave-preset').value;

    if (presetId === 'double-slit' || initial === 'doubleslit') {
      solver.setDoubleSlit(0.4, 0.1, 1.0, 0.8);
      verdictState.wave.preset = 'double-slit';
    } else {
      solver.setGaussianPulse(cfg.lx / 2, cfg.ly / 2, 0.1, 1.0);
      verdictState.wave.preset = 'gaussian';
    }

    waveState.solver = solver;
    updateStabilityBadge();
    render();
    updateVerdict();
    setStatus('Wave solver initialized');
  }

  function stepSolver(n = 1) {
    const s = waveState.solver;
    if (!s) return;
    try {
      s.run(n);
      render();
      updateVerdict();
      setStatus(`Stepped to t=${s.time.toExponential(4)}`);
    } catch (err) {
      setStatus(`Error: ${err.message}`);
    }
  }

  $('wave-init').addEventListener('click', initSolver);
  $('wave-step').addEventListener('click', () => stepSolver(1));
  $('wave-run').addEventListener('click', () => stepSolver(50));
  $('wave-reset').addEventListener('click', initSolver);
  $('wave-colormap').addEventListener('change', render);
  $('wave-boundary').addEventListener('change', initSolver);
  $('wave-initial').addEventListener('change', () => {
    verdictState.wave.preset = $('wave-initial').value === 'doubleslit' ? 'double-slit' : 'gaussian';
    initSolver();
  });

  for (const id of ['wave-nx', 'wave-ny', 'wave-c', 'wave-dt']) {
    $(id).addEventListener('input', updateStabilityBadge);
  }

  $('wave-preset').addEventListener('change', () => {
    const presetId = $('wave-preset').value;
    if (presetId === 'double-slit') {
      $('wave-initial').value = 'doubleslit';
      verdictState.wave.preset = 'double-slit';
    } else {
      verdictState.wave.preset = 'gaussian';
    }
    updateStabilityBadge();
  });

  // Export
  $('wave-export-csv').addEventListener('click', () => {
    if (!waveState.solver) return;
    downloadFile(gridToCSV(waveState.solver.getField()), 'thermogrid_wave_field.csv', 'text/csv');
    setStatus('Exported wave field CSV');
  });
  $('wave-export-json').addEventListener('click', () => {
    if (!waveState.solver) return;
    downloadFile(
      gridToJSON(waveState.solver.getField(), { solver: 'wave2d', time: waveState.solver.time }),
      'thermogrid_wave_field.json',
      'application/json'
    );
    setStatus('Exported wave field JSON');
  });
  $('wave-export-report').addEventListener('click', () => {
    if (!waveState.solver) return;
    const report = generateReport({
      title: 'ThermoGrid Wave Solver Verification Report',
      timestamp: new Date().toISOString(),
      sections: [waveVerificationSection(waveState.solver)],
    });
    downloadFile(report, 'thermogrid_wave_report.txt', 'text/plain');
    setStatus('Exported verification report');
  });

  updateStabilityBadge();
}

// ---------------------------------------------------------------------------
// N-BODY TAB
// ---------------------------------------------------------------------------

const nbodyState = {
  sims: {},
  systemFactory: null,
};

const METHOD_COLORS = {
  euler: 'var(--euler)',
  rk4: 'var(--rk4)',
  verlet: 'var(--verlet)',
};

// Orbital period for each preset system (G=1, central mass M=1).
// Used to express elapsed simulation time as a count of completed orbits.
function orbitalPeriod(sysId) {
  switch (sysId) {
    case 'kepler-circular':
      // r=1, v=sqrt(GM/r)=1, T = 2*pi*r/v = 2*pi
      return 2 * Math.PI;
    case 'kepler-eccentric':
      // rPeri=1, e=0.6, a = rPeri/(1-e) = 2.5, T = 2*pi*sqrt(a^3/(GM))
      return 2 * Math.PI * Math.sqrt(Math.pow(2.5, 3));
    case 'figure8':
      // Chenciner-Montgomery figure-8 period (G=1, m=1)
      return 6.32591398;
    case 'sun-earth-jupiter':
      // Earth at 1 AU, circular: T = 2*pi
      return 2 * Math.PI;
    default:
      return 0;
  }
}

function initNbodyTab() {
  const $ = (id) => document.getElementById(id);

  function getSystemFactory() {
    const sysId = $('nbody-system').value;
    switch (sysId) {
      case 'kepler-circular': return () => makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
      case 'kepler-eccentric': return () => makeKeplerEccentric(1.0, 1.0, 0.001, 1.0, 0.6);
      case 'figure8': return () => makeFigure8(1.0);
      case 'sun-earth-jupiter': return () => makeSunEarthJupiter(1.0);
      default: return () => makeKeplerEccentric(1.0, 1.0, 0.001, 1.0, 0.6);
    }
  }

  function runComparison() {
    const dt = parseFloat($('nbody-dt').value);
    const steps = parseInt($('nbody-steps').value, 10);
    const factory = getSystemFactory();
    nbodyState.systemFactory = factory;
    nbodyState.sims = {};

    const methods = [];
    if ($('method-euler').checked) methods.push('euler');
    if ($('method-rk4').checked) methods.push('rk4');
    if ($('method-verlet').checked) methods.push('verlet');

    if (methods.length === 0) {
      setStatus('Select at least one method');
      return;
    }

    setStatus('Running comparison...');

    // Use setTimeout to allow UI update
    setTimeout(() => {
      for (const method of methods) {
        const system = factory();
        const sim = new NBodySimulation(system, method);
        const recordEvery = Math.max(1, Math.floor(steps / 200));
        sim.run(dt, steps, recordEvery);
        nbodyState.sims[method] = sim;
      }

      // Compute orbital count and system name for the verdict banner
      const sysId = $('nbody-system').value;
      const sysLabel = $('nbody-system').selectedOptions[0]?.textContent || sysId;
      verdictState.nbody.systemName = sysLabel;
      const firstSim = Object.values(nbodyState.sims)[0];
      if (firstSim) {
        const period = orbitalPeriod(sysId);
        verdictState.nbody.orbits = period > 0 ? firstSim.system.time / period : null;
      }

      updateDriftTable();
      renderNbodyCanvas();
      renderNbodyPlot();
      renderLegend();
      updateVerdict();
      setStatus(`Comparison complete: ${methods.join(', ')}`);
    }, 30);
  }

  function updateDriftTable() {
    const tbody = $('nbody-drift-body');
    tbody.innerHTML = '';
    for (const [method, sim] of Object.entries(nbodyState.sims)) {
      const row = document.createElement('tr');
      const cs = getComputedStyle(document.documentElement);
      const color = cs.getPropertyValue(`--${method}`).trim();
      row.innerHTML = `
        <td style="color:${color};font-weight:600">${method}</td>
        <td>${sim.getFinalEnergyDrift().toExponential(4)}</td>
        <td>${sim.getMaxEnergyDrift().toExponential(4)}</td>
        <td>${sim.getFinalAngularMomentumDrift().toExponential(4)}</td>
      `;
      tbody.appendChild(row);
    }
  }

  function renderNbodyCanvas() {
    const canvas = $('nbody-canvas');
    const ctx = canvas.getContext('2d');
    const cs = getComputedStyle(document.documentElement);
    ctx.fillStyle = cs.getPropertyValue('--bg-input').trim();
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const sims = Object.values(nbodyState.sims);
    if (sims.length === 0) return;

    // Find bounds across all sims
    let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
    for (const sim of sims) {
      for (const h of sim.history) {
        for (const p of h.positions) {
          if (p.x < xMin) xMin = p.x;
          if (p.x > xMax) xMax = p.x;
          if (p.y < yMin) yMin = p.y;
          if (p.y > yMax) yMax = p.y;
        }
      }
    }
    const pad = 0.1;
    const xRange = xMax - xMin || 1;
    const yRange = yMax - yMin || 1;
    xMin -= xRange * pad; xMax += xRange * pad;
    yMin -= yRange * pad; yMax += yRange * pad;

    const W = canvas.width;
    const H = canvas.height;
    const scale = Math.min(W / (xMax - xMin), H / (yMax - yMin));
    const offsetX = (W - (xMax - xMin) * scale) / 2;
    const offsetY = (H - (yMax - yMin) * scale) / 2;

    const toScreen = (x, y) => ({
      sx: offsetX + (x - xMin) * scale,
      sy: H - offsetY - (y - yMin) * scale,
    });

    // Draw trajectories
    for (const [method, sim] of Object.entries(nbodyState.sims)) {
      const color = cs.getPropertyValue(`--${method}`).trim();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = 0.7;

      const nBodies = sim.history[0]?.positions.length || 0;
      for (let b = 0; b < nBodies; b++) {
        ctx.beginPath();
        for (let i = 0; i < sim.history.length; i++) {
          const p = sim.history[i].positions[b];
          const { sx, sy } = toScreen(p.x, p.y);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }

      // Draw final positions as dots
      ctx.globalAlpha = 1.0;
      const final = sim.history[sim.history.length - 1];
      for (const p of final.positions) {
        const { sx, sy } = toScreen(p.x, p.y);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(sx, sy, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1.0;
  }

  function renderNbodyPlot() {
    const svg = $('nbody-plot');
    const cs = getComputedStyle(document.documentElement);
    const series = [];
    for (const [method, sim] of Object.entries(nbodyState.sims)) {
      series.push({
        name: method,
        color: cs.getPropertyValue(`--${method}`).trim(),
        points: sim.history.map((h) => ({ x: h.time, y: h.energyDrift })),
      });
    }
    plotLineChart(svg, series, { xLabel: 'time', yLabel: '|dE/E0|', logY: true });
  }

  function renderLegend() {
    const legend = $('nbody-legend');
    legend.innerHTML = '';
    const cs = getComputedStyle(document.documentElement);
    for (const method of Object.keys(nbodyState.sims)) {
      const item = document.createElement('div');
      item.className = 'legend-item';
      const color = cs.getPropertyValue(`--${method}`).trim();
      item.innerHTML = `<span class="legend-swatch" style="background:${color}"></span><span>${method}</span>`;
      legend.appendChild(item);
    }
  }

  // N-Body preset selector: wires the 4th preset (Kepler vs Figure-8)
  // into the UI alongside the manual system/method controls.
  $('nbody-preset').addEventListener('change', () => {
    const presetId = $('nbody-preset').value;
    if (presetId === 'custom') return;
    const preset = getPreset(presetId);
    if (!preset || preset.engine !== 'nbody') return;
    const cfg = preset.config;
    if (cfg.dt) $('nbody-dt').value = cfg.dt;
    if (cfg.steps) $('nbody-steps').value = cfg.steps;
    if (cfg.systems && cfg.systems.length > 0) {
      $('nbody-system').value = cfg.systems[0];
    }
    if (cfg.methods) {
      $('method-euler').checked = cfg.methods.includes('euler');
      $('method-rk4').checked = cfg.methods.includes('rk4');
      $('method-verlet').checked = cfg.methods.includes('verlet');
    }
    nbodyState.sims = {};
    verdictState.nbody.orbits = null;
    verdictState.nbody.systemName = $('nbody-system').selectedOptions[0]?.textContent || $('nbody-system').value;
    updateVerdict();
  });
  $('nbody-system').addEventListener('change', () => {
    nbodyState.sims = {};
    verdictState.nbody.orbits = null;
    verdictState.nbody.systemName = $('nbody-system').selectedOptions[0]?.textContent || $('nbody-system').value;
    updateVerdict();
  });

  $('nbody-run').addEventListener('click', runComparison);
  $('nbody-reset').addEventListener('click', () => {
    nbodyState.sims = {};
    verdictState.nbody.orbits = null;
    verdictState.nbody.systemName = '';
    $('nbody-drift-body').innerHTML = '<tr><td colspan="4" class="dim">Run comparison to see results</td></tr>';
    const canvas = $('nbody-canvas');
    const ctx = canvas.getContext('2d');
    const cs = getComputedStyle(document.documentElement);
    ctx.fillStyle = cs.getPropertyValue('--bg-input').trim();
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    clearSVG($('nbody-plot'));
    $('nbody-legend').innerHTML = '';
    updateVerdict();
    setStatus('N-body reset');
  });

  // Export
  $('nbody-export-csv').addEventListener('click', () => {
    const sims = Object.values(nbodyState.sims);
    if (sims.length === 0) return;
    // Export first sim's history
    const sim = sims[0];
    downloadFile(nbodyHistoryToCSV(sim.history), `thermogrid_nbody_${sim.method}.csv`, 'text/csv');
    setStatus('Exported N-body history CSV');
  });
  $('nbody-export-json').addEventListener('click', () => {
    const sims = Object.values(nbodyState.sims);
    if (sims.length === 0) return;
    const data = {};
    for (const [method, sim] of Object.entries(nbodyState.sims)) {
      data[method] = {
        finalEnergyDrift: sim.getFinalEnergyDrift(),
        maxEnergyDrift: sim.getMaxEnergyDrift(),
        angularMomentumDrift: sim.getFinalAngularMomentumDrift(),
        history: sim.history.map((h) => ({
          time: h.time,
          energy: h.energy,
          energyDrift: h.energyDrift,
          angularMomentum: h.angularMomentum,
        })),
      };
    }
    downloadFile(toJSON(data), 'thermogrid_nbody_comparison.json', 'application/json');
    setStatus('Exported N-body comparison JSON');
  });
  $('nbody-export-report').addEventListener('click', () => {
    const sims = Object.values(nbodyState.sims);
    if (sims.length === 0) return;
    const sections = Object.entries(nbodyState.sims).map(([method, sim]) =>
      nbodyVerificationSection(sim, `N-Body: ${method.toUpperCase()}`)
    );
    const report = generateReport({
      title: 'ThermoGrid N-Body Integrator Comparison Report',
      timestamp: new Date().toISOString(),
      sections,
    });
    downloadFile(report, 'thermogrid_nbody_report.txt', 'text/plain');
    setStatus('Exported N-body report');
  });
}

// ---------------------------------------------------------------------------
// CONVERGENCE TAB
// ---------------------------------------------------------------------------

function initConvergenceTab() {
  const $ = (id) => document.getElementById(id);

  async function runStudy() {
    const studyType = $('conv-study').value;
    const levels = parseInt($('conv-levels').value, 10);
    const finalTime = parseFloat($('conv-time').value);
    const resultsDiv = $('conv-results');

    resultsDiv.innerHTML = '<p>Running convergence study...</p>';
    setStatus('Running convergence study...');

    await new Promise((r) => setTimeout(r, 30));

    try {
      if (studyType === 'heat') {
        await runHeatConvergence(levels, finalTime, resultsDiv);
      } else {
        await runNbodyConvergence(studyType, levels, resultsDiv);
      }
    } catch (err) {
      resultsDiv.innerHTML = `<p class="bad">Error: ${err.message}</p>`;
      setStatus(`Convergence error: ${err.message}`);
    }
  }

  async function runHeatConvergence(levels, finalTime, resultsDiv) {
    const { Heat2D } = await import('../src/engine/heat2d.js');
    const results = [];
    let nx = 20;

    for (let level = 0; level < levels; level++) {
      const n = nx * Math.pow(2, level);
      const dx = 1.0 / (n - 1);
      const dt = 0.4 * dx * dx / (2 * 0.1);
      const steps = Math.ceil(finalTime / dt);

      const solver = new Heat2D({ nx: n, ny: n, lx: 1.0, ly: 1.0, alpha: 0.1, dt, boundary: 'dirichlet' });
      solver.setFourierMode(1.0);
      solver.runFTCS(steps);
      const err = solver.fourierError(1.0);
      results.push({ n, h: dx, error: err.l2 });
    }

    displayConvergenceResults(results, resultsDiv, 'Heat FTCS Convergence (expect O(h^2))', 2);
    plotConvergence(results);
    setStatus('Heat convergence study complete');
  }

  async function runNbodyConvergence(studyType, levels, resultsDiv) {
    const method = studyType.replace('nbody-', '');
    // Use large enough timesteps to stay well above float64 rounding error.
    // dt = 0.2, 0.1, 0.05, 0.025, ... gives clean order estimates.
    const dtList = [];
    let dt = 0.2;
    for (let i = 0; i < levels; i++) {
      dtList.push(dt);
      dt /= 2;
    }

    // Exact analytical solution for a circular Kepler orbit with G=M=1, r=1
    // and negligible orbiter mass (central body fixed at origin):
    // position = (cos(t), sin(t)).
    // We integrate to T=1.0 and measure the position L2 error of the
    // orbiter against (cos(T), sin(T)).
    const T = 1.0;
    const results = [];
    for (const dtVal of dtList) {
      const system = makeKeplerCircular(1.0, 1.0, 1e-12, 1.0);
      const sim = new NBodySimulation(system, method);
      const steps = Math.round(T / dtVal);
      // Run without intermediate recording for speed; we only need the final state
      for (let s = 0; s < steps; s++) sim.step(dtVal);

      // Position L2 error of the orbiter (body index 1) vs exact (cos(T), sin(T))
      const orbiter = system.bodies[1];
      const exactX = Math.cos(T);
      const exactY = Math.sin(T);
      const dxErr = orbiter.pos.x - exactX;
      const dyErr = orbiter.pos.y - exactY;
      const posL2 = Math.sqrt(dxErr * dxErr + dyErr * dyErr);

      results.push({ n: steps, h: dtVal, error: posL2 });
    }

    const expectedOrder = method === 'euler' ? 1 : method === 'verlet' ? 2 : 4;
    displayConvergenceResults(results, resultsDiv, `N-Body ${method.toUpperCase()} Position L2 Convergence (expect O(h^${expectedOrder}))`, expectedOrder);
    plotConvergence(results);
    setStatus(`N-body ${method} convergence study complete`);
  }

  function displayConvergenceResults(results, resultsDiv, title, expectedOrder) {
    const errors = results.map((r) => r.error);
    const orders = estimateOrder(errors, results.map((r) => r.h));

    // Store for the verdict banner
    verdictState.convergence.study = title;
    verdictState.convergence.orders = orders;
    verdictState.convergence.expectedOrder = expectedOrder;

    let html = `<h4>${title}</h4>`;
    html += '<table><thead><tr><th>Level</th><th>h</th><th>Error</th><th>Order p</th><th>Expected</th><th>Match</th></tr></thead><tbody>';

    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      const order = i < orders.length ? orders[i] : null;
      const match = order !== null && Math.abs(order - expectedOrder) < 0.3;
      html += `<tr>
        <td>${i}</td>
        <td>${r.h.toExponential(4)}</td>
        <td>${r.error.toExponential(4)}</td>
        <td>${order !== null ? order.toFixed(4) : '---'}</td>
        <td>${i < orders.length ? expectedOrder : '---'}</td>
        <td class="${match ? 'good' : i < orders.length ? 'bad' : ''}">${order !== null ? (match ? 'YES' : 'NO') : '---'}</td>
      </tr>`;
    }
    html += '</tbody></table>';

    resultsDiv.innerHTML = html;
    updateVerdict();
  }

  function plotConvergence(results) {
    const svg = $('conv-plot');
    const cs = getComputedStyle(document.documentElement);
    const series = [{
      name: 'Error',
      color: cs.getPropertyValue('--accent').trim(),
      points: results.map((r) => ({ x: r.h, y: r.error })),
    }];
    plotLineChart(svg, series, { xLabel: 'h (log scale)', yLabel: 'error (log scale)', logY: true, logX: true });

    // Order plot
    const errors = results.map((r) => r.error);
    const orders = estimateOrder(errors, results.map((r) => r.h));
    const orderSvg = $('conv-order-plot');
    const orderSeries = [{
      name: 'Observed p',
      color: cs.getPropertyValue('--accent').trim(),
      points: orders.map((p, i) => ({ x: i, y: p })),
    }];
    plotLineChart(orderSvg, orderSeries, { xLabel: 'refinement level', yLabel: 'order p' });
  }

  $('conv-run').addEventListener('click', runStudy);
}

// ---------------------------------------------------------------------------
// Guided Demo ("Show me")
// ---------------------------------------------------------------------------

function initDemo() {
  let demoTimers = [];
  let demoRunId = 0;

  function clearDemoTimers() {
    for (const t of demoTimers) clearTimeout(t);
    demoTimers = [];
  }

  function demoSleep(ms, runId) {
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        if (runId === demoRunId) resolve(true);
        else resolve(false);
      }, ms);
      demoTimers.push(t);
    });
  }

  document.getElementById('demo-btn').addEventListener('click', async () => {
    // Cancel any in-flight demo: bump run id and clear all pending timers
    demoRunId++;
    const runId = demoRunId;
    clearDemoTimers();

    const sleep = (ms) => demoSleep(ms, runId);

    // --- Tab 1: Heat PDE - Fourier eigenmode benchmark ---
    setStatus('Demo [1/4] Heat: Fourier eigenmode benchmark...');
    document.querySelector('[data-tab="heat"]').click();
    document.getElementById('heat-preset').value = 'fourier-eigenmode';
    document.getElementById('heat-preset').dispatchEvent(new Event('change'));
    document.getElementById('heat-init').click();
    if (!(await sleep(100))) return;
    document.getElementById('heat-run').click();
    if (!(await sleep(200))) return;
    document.getElementById('heat-run').click();
    if (!(await sleep(200))) return;

    // --- Tab 2: Wave PDE - Double-slit diffraction ---
    setStatus('Demo [2/4] Wave: Double-slit diffraction...');
    document.querySelector('[data-tab="wave"]').click();
    document.getElementById('wave-preset').value = 'double-slit';
    document.getElementById('wave-preset').dispatchEvent(new Event('change'));
    document.getElementById('wave-init').click();
    if (!(await sleep(100))) return;
    document.getElementById('wave-run').click();
    if (!(await sleep(200))) return;
    document.getElementById('wave-run').click();
    if (!(await sleep(200))) return;

    // --- Tab 3: N-Body - Symplectic drift audit (eccentric orbit) ---
    setStatus('Demo [3/4] N-Body: Eccentric orbit integrator comparison...');
    document.querySelector('[data-tab="nbody"]').click();
    document.getElementById('nbody-preset').value = 'symplectic-drift-audit';
    document.getElementById('nbody-preset').dispatchEvent(new Event('change'));
    if (!(await sleep(50))) return;
    document.getElementById('nbody-run').click();
    if (!(await sleep(500))) return;

    // --- Tab 4: Convergence Lab - Verlet order verification ---
    setStatus('Demo [4/4] Convergence: Verlet order-of-accuracy study...');
    document.querySelector('[data-tab="convergence"]').click();
    document.getElementById('conv-study').value = 'nbody-verlet';
    document.getElementById('conv-run').click();
    if (!(await sleep(500))) return;

    setStatus('Demo complete: all 4 tabs exercised. Explore the telemetry, plots, and convergence tables.');
  });
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  initTheme();
  initTabs();
  initHeatTab();
  initWaveTab();
  initNbodyTab();
  initConvergenceTab();
  initDemo();
  updateVerdict();
  setStatus('ThermoGrid ready. All systems offline and deterministic.');
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', main);
  } else {
    main();
  }
}
