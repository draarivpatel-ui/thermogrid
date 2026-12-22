/**
 * ThermoGrid - Export Utilities
 *
 * CSV/JSON export for simulation data and printable numerical
 * verification reports. All exports are deterministic and
 * work fully offline.
 *
 * Zero Math.random(). Fully deterministic.
 */

// ---------------------------------------------------------------------------
// CSV Export
// ---------------------------------------------------------------------------

/**
 * Export a 2D grid field as CSV (one row per grid row).
 */
export function gridToCSV(grid) {
  const { nx, ny, data } = grid;
  const lines = [];
  for (let j = 0; j < ny; j++) {
    const row = [];
    for (let i = 0; i < nx; i++) {
      row.push(data[j * nx + i].toExponential(10));
    }
    lines.push(row.join(','));
  }
  return lines.join('\n');
}

/**
 * Export time-series history as CSV.
 * @param {Array<{time: number, [key]: number}>} history
 * @param {string[]} keys - keys to export (beyond 'time')
 */
export function historyToCSV(history, keys) {
  const header = ['time', ...keys].join(',');
  const lines = [header];
  for (const entry of history) {
    const row = [entry.time.toExponential(10)];
    for (const k of keys) {
      const v = entry[k];
      row.push(typeof v === 'number' ? v.toExponential(10) : String(v));
    }
    lines.push(row.join(','));
  }
  return lines.join('\n');
}

/**
 * Export N-body trajectory history as CSV.
 */
export function nbodyHistoryToCSV(history) {
  const lines = [];
  lines.push('time,energy,energyDrift,angularMomentum,angularMomentumDrift');
  for (const h of history) {
    lines.push(
      [
        h.time.toExponential(10),
        h.energy.toExponential(10),
        h.energyDrift.toExponential(10),
        h.angularMomentum.toExponential(10),
        h.angularMomentumDrift.toExponential(10),
      ].join(',')
    );
  }
  return lines.join('\n');
}

/**
 * Export N-body positions at a single time as CSV.
 */
export function nbodyPositionsToCSV(bodies, time) {
  const lines = [];
  lines.push('time,body,mass,x,y,vx,vy');
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    lines.push(
      [
        time.toExponential(10),
        b.name || `body${i}`,
        b.mass.toExponential(10),
        b.pos.x.toExponential(10),
        b.pos.y.toExponential(10),
        b.vel.x.toExponential(10),
        b.vel.y.toExponential(10),
      ].join(',')
    );
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// JSON Export
// ---------------------------------------------------------------------------

/**
 * Export any simulation state as deterministic JSON.
 * Floats are serialized with full precision.
 */
export function toJSON(obj) {
  return JSON.stringify(obj, null, 2);
}

/**
 * Export a grid as JSON with metadata.
 */
export function gridToJSON(grid, metadata = {}) {
  const { nx, ny, data } = grid;
  return toJSON({
    ...metadata,
    nx,
    ny,
    data: Array.from(data),
  });
}

// ---------------------------------------------------------------------------
// Printable Verification Report
// ---------------------------------------------------------------------------

/**
 * Generate a printable numerical verification report.
 *
 * @param {object} report
 *   title, timestamp, sections: [{heading, lines: string[]}]
 */
export function generateReport(report) {
  const lines = [];
  const separator = '='.repeat(70);
  const thinSep = '-'.repeat(70);

  lines.push(separator);
  lines.push(`  ${report.title}`);
  lines.push(separator);
  lines.push(`  Generated: ${report.timestamp}`);
  lines.push(`  ThermoGrid v1.0.0 - Offline-First Computational Physics Workbench`);
  lines.push(separator);
  lines.push('');

  for (const section of report.sections) {
    lines.push(thinSep);
    lines.push(`  ${section.heading}`);
    lines.push(thinSep);
    for (const line of section.lines) {
      lines.push(`  ${line}`);
    }
    lines.push('');
  }

  lines.push(separator);
  lines.push('  End of report.');
  lines.push(separator);

  return lines.join('\n');
}

/**
 * Build a heat solver verification report section.
 */
export function heatVerificationSection(solver, label = 'Heat Solver') {
  const info = solver.getStabilityInfo();
  const lines = [
    `Grid:          ${solver.nx} x ${solver.ny}`,
    `Domain:        ${solver.lx} x ${solver.ly}`,
    `Alpha:         ${solver.alpha}`,
    `dt:            ${solver.dt}`,
    `dx:            ${solver.dx.toExponential(6)}`,
    `dy:            ${solver.dy.toExponential(6)}`,
    `Stability r:   ${info.r.toExponential(6)} (limit: 0.5)`,
    `Stable:        ${info.stable ? 'YES' : 'NO'}`,
    `Boundary:      ${solver.boundary}`,
    `Time:          ${solver.time.toExponential(6)}`,
    `Steps:         ${solver.stepCount}`,
    `Total heat:    ${solver.totalHeat().toExponential(10)}`,
    `L2 norm:       ${solver.l2Norm().toExponential(10)}`,
    `Min/Max:       ${solver.minValue().toExponential(6)} / ${solver.maxValue().toExponential(6)}`,
  ];

  // Add Fourier error if applicable
  try {
    const ferr = solver.fourierError(1.0);
    lines.push(`Fourier L2 err: ${ferr.l2.toExponential(6)}`);
    lines.push(`Fourier Linf:   ${ferr.linf.toExponential(6)}`);
  } catch {
    // Not a Fourier mode setup
  }

  return { heading: label, lines };
}

/**
 * Build a wave solver verification report section.
 */
export function waveVerificationSection(solver, label = 'Wave Solver') {
  const info = solver.getStabilityInfo();
  const lines = [
    `Grid:          ${solver.nx} x ${solver.ny}`,
    `Domain:        ${solver.lx} x ${solver.ly}`,
    `Wave speed c:  ${solver.c}`,
    `dt:            ${solver.dt}`,
    `CFL number:    ${info.cfl.toExponential(6)} (limit: 1.0)`,
    `Stable:        ${info.stable ? 'YES' : 'NO'}`,
    `Boundary:      ${solver.boundary}`,
    `Time:          ${solver.time.toExponential(6)}`,
    `Steps:         ${solver.stepCount}`,
    `Energy:        ${solver.computeEnergy().toExponential(10)}`,
    `Energy drift:  ${solver.getEnergyDrift().toExponential(6)}`,
    `Max |u|:       ${solver.maxAbsValue().toExponential(6)}`,
  ];
  return { heading: label, lines };
}

/**
 * Build an N-body verification report section.
 */
export function nbodyVerificationSection(sim, label = 'N-Body Simulation') {
  const sys = sim.system;
  const lines = [
    `Method:        ${sim.method}`,
    `Bodies:        ${sys.bodies.length}`,
    `G:             ${sys.G}`,
    `Time:          ${sys.time.toExponential(6)}`,
    `Initial E:     ${sim.initialEnergy.toExponential(10)}`,
    `Final E:       ${sys.totalEnergy().toExponential(10)}`,
    `Energy drift:  ${sim.getFinalEnergyDrift().toExponential(6)}`,
    `Max E drift:   ${sim.getMaxEnergyDrift().toExponential(6)}`,
    `Initial Lz:    ${sim.initialAngularMomentum.toExponential(10)}`,
    `Final Lz:      ${sys.angularMomentum().toExponential(10)}`,
    `Lz drift:      ${sim.getFinalAngularMomentumDrift().toExponential(6)}`,
  ];
  return { heading: label, lines };
}

// ---------------------------------------------------------------------------
// Download helper (browser only)
// ---------------------------------------------------------------------------

/**
 * Trigger a file download in the browser. No-op on server.
 */
export function downloadFile(content, filename, mimeType = 'text/plain') {
  if (typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
