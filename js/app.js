/**
 * ThermoGrid - Main Application
 *
 * Offline-first computational physics workbench.
 * Zero external dependencies. Zero Math.random(). Fully deterministic.
 */

import { Heat2D, recommendedDT } from '../src/engine/heat2d.js';
import { Wave2D, recommendedWaveDT } from '../src/engine/wave2d.js';
import {
  NBodySimulation,
  makeKeplerCircular,
  makeKeplerEccentric,
  makeFigure8,
  makeSunEarthJupiter,
} from '../src/engine/nbody.js';
import {
  estimateOrder,
  formatConvergenceTable,
} from '../src/engine/convergence.js';
import { getPreset, listPresets } from '../src/engine/presets.js';
import {
  gridToCSV,
  historyToCSV,
  nbodyHistoryToCSV,
  nbodyPositionsToCSV,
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
  const pad = { top: 20, right: 20, bottom: 30, left: 60 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const cs = getComputedStyle(document.documentElement);
  const textColor = cs.getPropertyValue('--text-secondary').trim();
  const gridColor = cs.getPropertyValue('--border').trim();

  // Find data ranges
  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  for (const s of series) {
    for (const pt of s.points) {
      if (pt.x < xMin) xMin = pt.x;
      if (pt.x > xMax) xMax = pt.x;
      if (pt.y < yMin) yMin = pt.y;
      if (pt.y > yMax) yMax = pt.y;
    }
  }
  if (xMin === Infinity) { xMin = 0; xMax = 1; yMin = 0; yMax = 1; }
  if (xMin === xMax) xMax = xMin + 1;
  if (yMin === yMax) { yMin -= 0.5; yMax += 0.5; }

  // Log scale option
  const logY = opts.logY ?? false;
  if (logY) {
    yMin = Math.log10(Math.max(yMin, 1e-300));
    yMax = Math.log10(Math.max(yMax, 1e-300));
    if (yMin === yMax) { yMin -= 1; yMax += 1; }
  }

  const xScale = (x) => pad.left + ((x - xMin) / (xMax - xMin)) * plotW;
  const yScale = (y) => {
    const v = logY ? Math.log10(Math.max(y, 1e-300)) : y;
    return pad.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
  };

  // Grid lines
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + (i / 4) * plotH;
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', pad.left);
    line.setAttribute('y1', y);
    line.setAttribute('x2', W - pad.right);
    line.setAttribute('y2', y);
    line.setAttribute('stroke', gridColor);
    line.setAttribute('stroke-width', '0.5');
    svg.appendChild(line);
  }

  // Axes labels
  const xLabel = document.createElementNS(SVG_NS, 'text');
  xLabel.setAttribute('x', W / 2);
  xLabel.setAttribute('y', H - 5);
  xLabel.setAttribute('fill', textColor);
  xLabel.setAttribute('font-size', '11');
  xLabel.setAttribute('font-family', 'monospace');
  xLabel.setAttribute('text-anchor', 'middle');
  xLabel.textContent = opts.xLabel || 'x';
  svg.appendChild(xLabel);

  const yLabel = document.createElementNS(SVG_NS, 'text');
  yLabel.setAttribute('x', 15);
  yLabel.setAttribute('y', H / 2);
  yLabel.setAttribute('fill', textColor);
  yLabel.setAttribute('font-size', '11');
  yLabel.setAttribute('font-family', 'monospace');
  yLabel.setAttribute('text-anchor', 'middle');
  yLabel.setAttribute('transform', `rotate(-90, 15, ${H / 2})`);
  yLabel.textContent = opts.yLabel || 'y';
  svg.appendChild(yLabel);

  // Plot each series
  for (const s of series) {
    if (s.points.length === 0) continue;
    const path = document.createElementNS(SVG_NS, 'polyline');
    const pts = s.points.map((p) => `${xScale(p.x)},${yScale(p.y)}`).join(' ');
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
    });
  }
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
};

function initHeatTab() {
  const $ = (id) => document.getElementById(id);

  function readConfig() {
    return {
      nx: parseInt($('heat-nx').value, 10),
      ny: parseInt($('heat-ny').value, 10),
      lx: 1.0,
      ly: 1.0,
      alpha: parseFloat($('heat-alpha').value),
      dt: parseFloat($('heat-dt').value),
      boundary: $('heat-boundary').value,
      boundaryValue: 0.0,
    };
  }

  function updateStabilityBadge() {
    const cfg = readConfig();
    const dx = cfg.lx / (cfg.nx - 1);
    const dy = cfg.ly / (cfg.ny - 1);
    const r = cfg.alpha * cfg.dt * (1 / (dx * dx) + 1 / (dy * dy));
    const stable = r <= 0.5;
    const badge = $('heat-stability');
    badge.classList.toggle('stable', stable);
    badge.classList.toggle('unstable', !stable);
    $('heat-r-value').textContent = r.toFixed(6);
    $('heat-r-status').textContent = stable ? 'STABLE' : 'UNSTABLE';
  }

  function updateTelemetry() {
    const s = heatState.solver;
    if (!s) return;
    $('heat-time').textContent = s.time.toExponential(4);
    $('heat-steps').textContent = String(s.stepCount);
    $('heat-total').textContent = s.totalHeat().toExponential(4);
    $('heat-l2').textContent = s.l2Norm().toExponential(4);
    $('heat-minmax').textContent = `${s.minValue().toFixed(4)} / ${s.maxValue().toFixed(4)}`;
    try {
      const ferr = s.fourierError(1.0);
      $('heat-fourier-err').textContent = ferr.l2.toExponential(4);
    } catch {
      $('heat-fourier-err').textContent = 'N/A';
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

    if (presetId !== 'custom') {
      const preset = getPreset(presetId);
      if (preset && preset.setup) preset.setup(solver);
    } else {
      // Default: Gaussian hotspot in center
      solver.setGaussianHotspot(cfg.lx / 2, cfg.ly / 2, 0.1, 1.0);
    }

    heatState.solver = solver;
    heatState.errorHistory = [];

    if (method === 'steady') {
      const result = solver.solveSteadyState(5000, 1e-10);
      setStatus(`Steady-state solved in ${result.iterations} iterations, residual=${result.residual.toExponential(3)}`);
    }

    // Record initial error
    try {
      const ferr = solver.fourierError(1.0);
      heatState.errorHistory.push({ time: 0, l2: ferr.l2, linf: ferr.linf });
    } catch { /* not Fourier */ }

    updateStabilityBadge();
    render();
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
      try {
        const ferr = s.fourierError(1.0);
        heatState.errorHistory.push({ time: s.time, l2: ferr.l2, linf: ferr.linf });
      } catch { /* not Fourier */ }
      render();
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

  for (const id of ['heat-nx', 'heat-ny', 'heat-alpha', 'heat-dt']) {
    $(id).addEventListener('input', updateStabilityBadge);
  }

  $('heat-preset').addEventListener('change', () => {
    const presetId = $('heat-preset').value;
    if (presetId !== 'custom') {
      const preset = getPreset(presetId);
      if (preset) {
        $('heat-nx').value = preset.config.nx;
        $('heat-ny').value = preset.config.ny;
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
  }

  function updateTelemetry() {
    const s = waveState.solver;
    if (!s) return;
    $('wave-time').textContent = s.time.toExponential(4);
    $('wave-steps').textContent = String(s.stepCount);
    $('wave-energy').textContent = s.computeEnergy().toExponential(4);
    $('wave-drift').textContent = s.getEnergyDrift().toExponential(4);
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
    } else {
      solver.setGaussianPulse(cfg.lx / 2, cfg.ly / 2, 0.1, 1.0);
    }

    waveState.solver = solver;
    updateStabilityBadge();
    render();
    setStatus('Wave solver initialized');
  }

  function stepSolver(n = 1) {
    const s = waveState.solver;
    if (!s) return;
    try {
      s.run(n);
      render();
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

  for (const id of ['wave-nx', 'wave-ny', 'wave-c', 'wave-dt']) {
    $(id).addEventListener('input', updateStabilityBadge);
  }

  $('wave-preset').addEventListener('change', () => {
    const presetId = $('wave-preset').value;
    if (presetId === 'double-slit') {
      $('wave-initial').value = 'doubleslit';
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

function initNbodyTab() {
  const $ = (id) => document.getElementById(id);

  function getSystemFactory() {
    const sysId = $('nbody-system').value;
    switch (sysId) {
      case 'kepler-circular': return () => makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
      case 'kepler-eccentric': return () => makeKeplerEccentric(1.0, 1.0, 0.001, 1.0, 0.5);
      case 'figure8': return () => makeFigure8(1.0);
      case 'sun-earth-jupiter': return () => makeSunEarthJupiter(1.0);
      default: return () => makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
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
      updateDriftTable();
      renderNbodyCanvas();
      renderNbodyPlot();
      renderLegend();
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

  $('nbody-run').addEventListener('click', runComparison);
  $('nbody-reset').addEventListener('click', () => {
    nbodyState.sims = {};
    $('nbody-drift-body').innerHTML = '<tr><td colspan="4" class="dim">Run comparison to see results</td></tr>';
    const canvas = $('nbody-canvas');
    const ctx = canvas.getContext('2d');
    const cs = getComputedStyle(document.documentElement);
    ctx.fillStyle = cs.getPropertyValue('--bg-input').trim();
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    clearSVG($('nbody-plot'));
    $('nbody-legend').innerHTML = '';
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
    const dtList = [];
    let dt = 0.01;
    for (let i = 0; i < levels; i++) {
      dtList.push(dt);
      dt /= 2;
    }

    const results = [];
    for (const dtVal of dtList) {
      const system = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
      const sim = new NBodySimulation(system, method);
      const steps = Math.ceil((2 * Math.PI) / dtVal); // one orbit
      sim.run(dtVal, steps, Math.max(1, Math.floor(steps / 50)));
      results.push({ n: steps, h: dtVal, error: sim.getFinalEnergyDrift() });
    }

    const expectedOrder = method === 'euler' ? 1 : method === 'verlet' ? 2 : 4;
    displayConvergenceResults(results, resultsDiv, `N-Body ${method.toUpperCase()} Convergence (expect O(h^${expectedOrder}))`, expectedOrder);
    plotConvergence(results);
    setStatus(`N-body ${method} convergence study complete`);
  }

  function displayConvergenceResults(results, resultsDiv, title, expectedOrder) {
    const errors = results.map((r) => r.error);
    const orders = estimateOrder(errors);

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
  }

  function plotConvergence(results) {
    const svg = $('conv-plot');
    const cs = getComputedStyle(document.documentElement);
    const series = [{
      name: 'Error',
      color: cs.getPropertyValue('--accent').trim(),
      points: results.map((r) => ({ x: r.h, y: r.error })),
    }];
    plotLineChart(svg, series, { xLabel: 'h (log)', yLabel: 'error (log)', logY: true });

    // Order plot
    const errors = results.map((r) => r.error);
    const orders = estimateOrder(errors);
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
// Guided Demo
// ---------------------------------------------------------------------------

function initDemo() {
  document.getElementById('demo-btn').addEventListener('click', async () => {
    setStatus('Running guided demo...');
    // Switch to heat tab and run Fourier benchmark
    document.querySelector('[data-tab="heat"]').click();
    document.getElementById('heat-preset').value = 'fourier-eigenmode';
    document.getElementById('heat-preset').dispatchEvent(new Event('change'));
    document.getElementById('heat-init').click();
    await new Promise((r) => setTimeout(r, 100));
    document.getElementById('heat-run').click();
    await new Promise((r) => setTimeout(r, 200));
    document.getElementById('heat-run').click();
    setStatus('Demo: Fourier eigenmode benchmark complete. Check the error telemetry.');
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
  setStatus('ThermoGrid ready. All systems offline and deterministic.');
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', main);
  } else {
    main();
  }
}
