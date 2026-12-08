import assert from 'node:assert/strict';

import { solveDualEdge } from '../domain/dual-solve.js';
import { normalizeDualInput } from '../domain/dual-normalize.js';
import { enumerateHoleShapes } from '../domain/dual-shapes.js';
import { shapeCentroid } from '../domain/dual-geometry.js';

function gridWindow({ id, x, y = 0, width = 10, height = 4, holeStart, holeWidth = 3, holeRows = 3, reflectOverride = {}, transmitOverride = {} }) {
  const transmission = [];
  const reflection = [];
  for (let row = 0; row < height; row += 1) {
    for (let col = x; col < x + width; col += 1) {
      const inside = row < holeRows && col >= holeStart && col < holeStart + holeWidth;
      transmission.push({ x: col, y: row + y, label: inside ? 'plate' : 'paper' });
      reflection.push({ x: col, y: row + y, label: inside ? 'suspect' : 'paper' });
    }
  }
  for (const [key, label] of Object.entries(transmitOverride)) {
    const [px, py] = key.split(',').map(Number);
    const hit = transmission.find(p => p.x === px && p.y === py);
    if (hit) hit.label = label;
  }
  for (const [key, label] of Object.entries(reflectOverride)) {
    const [px, py] = key.split(',').map(Number);
    const hit = reflection.find(p => p.x === px && p.y === py);
    if (hit) hit.label = label;
  }
  return {
    id,
    bounds: { x, y, width, height },
    transmission: { pixels: transmission },
    reflection: { pixels: reflection }
  };
}

function baseInput(overrides = {}) {
  return {
    version: 1,
    geometry: { holeWidth: 3, maxEndpointShift: 1, widthMode: 'cells' },
    budget: 0,
    windows: [
      gridWindow({ id: 'w1', x: 0, holeStart: 2 }),
      gridWindow({ id: 'w2', x: 20, holeStart: 22 }),
      gridWindow({ id: 'w3', x: 40, holeStart: 42 })
    ],
    ...overrides
  };
}

function randomCase(seed) {
  let state = seed >>> 0;
  const rnd = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
  const ri = n => Math.floor(rnd() * n);
  const windows = [];
  let xCursor = 0;
  const count = 2 + ri(2);
  for (let i = 0; i < count; i += 1) {
    const width = 5 + ri(4);
    const height = 2 + ri(3);
    const x = xCursor;
    xCursor += width + 3 + ri(4);
    const transmission = [];
    const reflection = [];
    for (let y = 0; y < height; y += 1) {
      for (let col = x; col < x + width; col += 1) {
        const t = rnd();
        transmission.push({ x: col, y, label: t < 0.25 ? 'plate' : t < 0.65 ? 'paper' : 'unknown' });
        const r = rnd();
        reflection.push({ x: col, y, label: r < 0.55 ? 'suspect' : 'paper' });
      }
    }
    windows.push({ id: `w${i}`, bounds: { x, y: 0, width, height }, transmission: { pixels: transmission }, reflection: { pixels: reflection } });
  }
  return { version: 1, geometry: { holeWidth: 1 + ri(2), maxEndpointShift: ri(2), widthMode: 'cells' }, budget: ri(12), windows };
}

function bruteForceReference(raw) {
  const norm = normalizeDualInput(raw);
  const mapper = { map: p => Number(p.x) };
  const locals = norm.windows.map(w => {
    const options = [];
    if (w.transmission.counts.plate === 0) options.push({ kind: 'absent', cost: w.reflection.counts.suspect, s: null });
    for (const shape of enumerateHoleShapes(w, norm.params, 5000).shapes) {
      const centroid = shapeCentroid(shape, mapper);
      options.push({ kind: 'hole', cost: shape.cost, s: centroid.s });
    }
    return options;
  });
  const solutions = [];
  const recurse = (index, chosen, cost) => {
    if (cost > norm.budget) return;
    if (index === locals.length) { solutions.push(chosen); return; }
    for (const option of locals[index]) recurse(index + 1, [...chosen, option], cost + option.cost);
  };
  recurse(0, [], 0);
  const statuses = norm.windows.map((_, i) => {
    const hasHole = solutions.some(solution => solution[i].kind === 'hole');
    const hasAbsent = solutions.some(solution => solution[i].kind === 'absent');
    return hasHole && hasAbsent ? 'uncertain' : hasHole ? 'confirmed-hole' : hasAbsent ? 'confirmed-no-hole' : 'none';
  });
  const ranges = new Map();
  for (let i = 0; i < norm.windows.length; i += 1) {
    for (let j = i + 1; j < norm.windows.length; j += 1) {
      const distances = solutions.filter(solution => solution[i].kind === 'hole' && solution[j].kind === 'hole')
        .map(solution => solution[j].s - solution[i].s);
      if (distances.length) ranges.set(`${norm.windows[i].id}-${norm.windows[j].id}`, [Math.min(...distances), Math.max(...distances)]);
    }
  }
  return { solutions: solutions.length, statuses, ranges, ids: norm.windows.map(w => w.id) };
}

function checkRandomBruteForce() {
  for (let seed = 1; seed <= 120; seed += 1) {
    const raw = randomCase(seed * 7919 + 17);
    const result = solveDualEdge(raw);
    const reference = bruteForceReference(raw);
    if (!result.ok) {
      assert.equal(reference.solutions, 0, `seed ${seed}: solver conflict but brute force has solutions`);
      assert.ok(['transmission-shape-incompatible', 'reflection-budget-insufficient'].includes(result.conflict.code));
      continue;
    }
    const got = raw.windows.map(w => result.classification.confirmedHole.includes(w.id) ? 'confirmed-hole'
      : result.classification.confirmedNoHole.includes(w.id) ? 'confirmed-no-hole' : 'uncertain');
    assert.deepEqual(got, reference.statuses, `seed ${seed} classification mismatch`);
    for (const measurement of result.measurements) {
      const expected = reference.ranges.get(`${measurement.leftWindowId}-${measurement.rightWindowId}`);
      assert.ok(expected, `seed ${seed}: unexpected measurement ${measurement.id}`);
      assert.ok(Math.abs(measurement.distanceBounds.min - expected[0]) < 1e-7, `seed ${seed} min range`);
      assert.ok(Math.abs(measurement.distanceBounds.max - expected[1]) < 1e-7, `seed ${seed} max range`);
    }
  }
  console.log('OK dual-edge random brute-force (120 cases)');
}

export function checkDualEdge() {
  {
    const result = solveDualEdge(baseInput());
    assert.equal(result.ok, true, JSON.stringify(result.conflict ?? result, null, 2));
    assert.deepEqual(result.classification.confirmedHole, ['w1', 'w2', 'w3']);
    assert.equal(result.measurements.length, 2);
    assert.ok(Math.abs(result.measurements[0].distanceBounds.min - 20) < 1e-9);
    assert.ok(Math.abs(result.measurements[0].distanceBounds.max - 20) < 1e-9);
    assert.ok(Math.abs(result.measurements[1].distanceBounds.min - 20) < 1e-9);
    assert.equal(result.pitchBounds.min.value, 20);
    assert.equal(result.pitchBounds.max.value, 20);
    for (const m of result.measurements) {
      assert.equal(m.lowerBoundExplanation.feasible, true);
      assert.equal(m.upperBoundExplanation.feasible, true);
      assert.equal(m.lowerBoundExplanation.totalReflectionCost, 0);
      assert.equal(m.upperBoundExplanation.totalReflectionCost, 0);
      assert.equal(m.lowerBoundExplanation.choices.length, 3);
    }
  }

  {
    const input = baseInput({
      budget: 0,
      windows: [
        gridWindow({ id: 'w1', x: 0, holeStart: 2, reflectOverride: { '3,1': 'paper' } }),
        gridWindow({ id: 'w2', x: 20, holeStart: 22 }),
        gridWindow({ id: 'w3', x: 40, holeStart: 42 })
      ]
    });
    const result = solveDualEdge(input);
    assert.equal(result.ok, false);
    assert.equal(result.conflict.code, 'reflection-budget-insufficient');
    assert.equal(result.minimumTotalReflectionCost, 1);
    assert.equal(result.shortfall, 1);
    assert.ok(result.conflict.locations.some(l => l.windowId === 'w1' && l.cost === 1));

    input.budget = 1;
    const fitted = solveDualEdge(input);
    assert.equal(fitted.ok, true, JSON.stringify(fitted.conflict));
    assert.equal(fitted.classification.confirmedHole.length, 3);
    assert.equal(fitted.measurements[0].budgetCost.lower, 1);
    assert.equal(fitted.measurements[0].lowerBoundExplanation.totalReflectionCost, 1);
  }

  {
    const input = baseInput({
      windows: [
        gridWindow({ id: 'w1', x: 0, holeStart: 2, transmitOverride: { '8,0': 'plate' } }),
        gridWindow({ id: 'w2', x: 20, holeStart: 22 }),
        gridWindow({ id: 'w3', x: 40, holeStart: 42 })
      ]
    });
    const result = solveDualEdge(input);
    assert.equal(result.ok, false);
    assert.equal(result.conflict.code, 'transmission-shape-incompatible');
    assert.equal(result.conflict.locations[0].windowId, 'w1');
    assert.ok(result.conflict.locations[0].badRows.some(r => r.y === 0 && r.candidateCount === 0));
  }

  {
    // w2 透射全为纸面，反射疑孔再多也只能计额度，不能变成真实孔；
    // 已知必无孔窗不打断 w1-w3 的相邻确认孔链。
    const w2 = gridWindow({ id: 'w2', x: 20, holeStart: 22 });
    w2.transmission.pixels = w2.transmission.pixels.map(p => ({ ...p, label: 'paper' }));
    w2.reflection.pixels = w2.reflection.pixels.map(p => ({ ...p, label: 'suspect' }));
    const input = baseInput({ budget: 40, windows: [
      gridWindow({ id: 'w1', x: 0, holeStart: 2 }),
      w2,
      gridWindow({ id: 'w3', x: 40, holeStart: 42 })
    ] });
    const result = solveDualEdge(input);
    assert.equal(result.ok, true, JSON.stringify(result.conflict));
    assert.deepEqual(result.classification.confirmedNoHole, ['w2']);
    assert.deepEqual(result.classification.confirmedHole, ['w1', 'w3']);
    assert.equal(result.measurements.length, 1);
    assert.equal(result.measurements[0].leftWindowId, 'w1');
    assert.equal(result.measurements[0].rightWindowId, 'w3');
    assert.equal(result.measurements[0].distanceBounds.min, 40);
    assert.equal(result.measurements[0].lowerBoundExplanation.totalReflectionCost, 40);
    assert.ok(result.measurements[0].interveningWindows.some(x => x.windowId === 'w2' && x.status === 'confirmed-no-hole'));

    const tooSmall = solveDualEdge({ ...input, budget: 39 });
    assert.equal(tooSmall.ok, false);
    assert.equal(tooSmall.conflict.code, 'reflection-budget-insufficient');
    assert.equal(tooSmall.shortfall, 1);
  }

  {
    // 两图均无标签的窗在两种状态下都可行，必须待判并断开测量链。
    const empty = { id: 'w2', bounds: { x: 20, y: 0, width: 10, height: 4 }, transmission: { pixels: [] }, reflection: { pixels: [] } };
    const input = baseInput({ budget: 10, windows: [
      gridWindow({ id: 'w1', x: 0, holeStart: 2 }),
      empty,
      gridWindow({ id: 'w3', x: 40, holeStart: 42 })
    ] });
    const result = solveDualEdge(input);
    assert.equal(result.ok, true, JSON.stringify(result.conflict));
    assert.deepEqual(result.classification.uncertain, ['w2']);
    assert.equal(result.measurements.length, 0);
    assert.ok(result.measurementBreaks.some(b => b.type === 'uncertain-window' && b.atWindowId === 'w2'));
  }

  {
    // 无效区可放在单张图证据对象内；两图无效投影交集构成断链段。
    const input = baseInput();
    input.windows = input.windows.slice(0, 2);
    input.windows[0].transmission.invalid = [{ x: 12, y: -5, width: 4, height: 20 }];
    input.windows[1].reflection.invalid = [{ x: 13, y: -5, width: 4, height: 20 }];
    const result = solveDualEdge(input);
    assert.equal(result.ok, true, JSON.stringify(result.conflict));
    assert.equal(result.measurements.length, 0);
    assert.ok(result.measurementBreaks.some(b => b.type === 'dual-unreadable-segment'));
  }

  {
    // 单行单孔窗：轮廓重心随可行区间变化，距离上下界必须来自各自完整解释。
    const left = {
      id: 'w1', bounds: { x: 0, y: 0, width: 10, height: 1 },
      transmission: { pixels: [{ x: 4, y: 0, label: 'plate' }] },
      reflection: { pixels: [] }
    };
    const right = {
      id: 'w2', bounds: { x: 20, y: 0, width: 10, height: 1 },
      transmission: { pixels: [{ x: 22, y: 0, label: 'plate' }, { x: 23, y: 0, label: 'plate' }] },
      reflection: { pixels: [] }
    };
    const result = solveDualEdge({ version: 1, geometry: { holeWidth: 2, maxEndpointShift: 1 }, budget: 0, windows: [left, right] });
    assert.equal(result.ok, true, JSON.stringify(result.conflict));
    assert.equal(result.measurements.length, 1);
    const range = result.measurements[0].distanceBounds;
    assert.ok(Math.abs(range.min - 18) < 1e-9, `min=${range.min}`);
    assert.ok(Math.abs(range.max - 19) < 1e-9, `max=${range.max}`);
    assert.equal(result.pitchBounds.min.value, 18);
    assert.equal(result.pitchBounds.max.value, 19);
    assert.equal(result.pitchBounds.min.explanationId, result.measurements[0].lowerBoundExplanation.id);
    assert.equal(result.pitchBounds.max.explanationId, result.measurements[0].upperBoundExplanation.id);
  }

  checkRandomBruteForce();
  console.log('OK dual-edge');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  checkDualEdge();
}
