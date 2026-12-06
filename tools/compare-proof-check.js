import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {
  assessUnpairedHole,
  compareProofs,
  pitchEvidence,
} from '../domain/compare-proof.js';

const A = [
  {id: 'A2', position: 2, complete: true, readable: true},
  {id: 'A6', position: 6, complete: true, readable: true},
  {id: 'A10', position: 10, complete: true, readable: true},
  {id: 'A14', position: 14, complete: true, readable: true},
  {id: 'A18', position: 18, complete: true, readable: true},
];

const B_BASE = [
  {id: 'B14', position: 14, complete: true, readable: true},
  {id: 'B17', position: 17, complete: true, readable: true},
  {id: 'B19', position: 19, complete: true, readable: true},
  {id: 'B22', position: 22, complete: true, readable: true},
];

const B_CENTER_18 = [
  {id: 'B14', position: 14, complete: true, readable: true},
  {id: 'B18', position: 18, complete: true, readable: true},
  {id: 'B22', position: 22, complete: true, readable: true},
];

function close(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${message}: expected ${expected}, got ${actual}`);
}

export function runCompareProofChecks() {
  const base = compareProofs({
    a: A,
    b: B_BASE,
    proofLength: 24,
    slipRange: [-1, 1],
    tolerance: 1,
    minCommonLength: 22,
  });

  assert.equal(base.commonSegment.ok, true, '24 mm 轴域在 [-1,1] 滑移下仍满足共同段至少 22');
  assert.equal(base.optimal.length, 2, '基础例保留两个全局最优解');
  assert.ok(base.optimal.every(solution => solution.orientation === 'reverse'), '基础例应反摆');
  const slips = base.optimal.map(solution => solution.slip).sort((left, right) => left - right);
  close(slips[0], -1 / 3, '负向最优滑移');
  close(slips[1], 1 / 3, '正向最优滑移');
  assert.ok(base.optimal.every(solution => solution.count === 3), '反摆最大可信对数为 3');
  assert.ok(base.optimal.every(solution => Math.abs(solution.sse - 2 / 3) < 1e-9), '两个最优解 SSE 均为 2/3');

  assert.deepEqual(
    base.confirmedPairs.map(pair => `${pair.aId}=${pair.bId}`).sort(),
    ['A10=B14', 'A2=B22'],
    '只有两个配对为所有最优解共有',
  );
  assert.deepEqual(base.correspondenceMap.A6, ['B17', 'B19'], '甲 6 在两个最优配对间不定');
  assert.deepEqual(base.unpairedA, ['A14', 'A18'], '甲 14、18 均未配');

  const a14 = assessUnpairedHole({
    hole: A[3],
    comparison: base,
    b: B_BASE,
    readableRanges: [[8, 12]],
  });
  assert.equal(a14.readable, true, '甲 14 的乙侧整个容差带可读');
  assert.deepEqual(a14.candidates, [], '甲 14 容差带确无乙孔候选');
  assert.equal(a14.confirmedDifference, true, '甲 14 确认齿差');

  const a18 = assessUnpairedHole({
    hole: A[4],
    comparison: base,
    b: B_BASE,
    readableRanges: [[8, 24]],
  });
  assert.equal(a18.readable, false, '甲 18 的乙侧容差带未全可读');
  assert.deepEqual(a18.candidates, [], '甲 18 数值上也无候选，但证据不足');
  assert.equal(a18.confirmedDifference, false, '甲 18 只能待判');

  for (const [left, right] of [['A2', 'A6'], ['A6', 'A10']]) {
    const pitch = pitchEvidence({leftId: left, rightId: right, comparison: base, a: A, b: B_BASE});
    assert.equal(pitch.canConfirmPitch, false, `基础例不可确认 ${left}-${right} 相邻孔距`);
  }

  const centered = compareProofs({
    a: A,
    b: B_CENTER_18,
    proofLength: 24,
    slipRange: [-1, 1],
    tolerance: 1,
    minCommonLength: 22,
  });
  assert.equal(centered.optimal.length, 1, '17/19 归并为完整孔 18 后只有一个最优解');
  assert.equal(centered.optimal[0].orientation, 'reverse');
  assert.equal(centered.optimal[0].slip, 0, '居中孔例滑移唯一为零');
  assert.equal(centered.optimal[0].sse, 0, '居中孔例三对均严格重合');
  assert.deepEqual(
    centered.confirmedPairs.map(pair => [pair.aId, pair.bId]),
    [['A2', 'B22'], ['A6', 'B18'], ['A10', 'B14']],
    '居中孔例确认 A2/A6/A10 链条',
  );

  const pitch26 = pitchEvidence({
    leftId: 'A2', rightId: 'A6', comparison: centered, a: A, b: B_CENTER_18,
    aReadableRanges: [[2, 6]],
    bReadableRanges: [[18, 22]],
  });
  const pitch610 = pitchEvidence({
    leftId: 'A6', rightId: 'A10', comparison: centered, a: A, b: B_CENTER_18,
    aReadableRanges: [[6, 10]],
    bReadableRanges: [[14, 18]],
  });
  assert.equal(pitch26.distance, 4);
  assert.equal(pitch26.canConfirmPitch, true, '甲 2-6 可量');
  assert.deepEqual(pitch26.intermediateA, []);
  assert.deepEqual(pitch26.intermediateB, []);
  assert.equal(pitch610.distance, 4);
  assert.equal(pitch610.canConfirmPitch, true, '甲 6-10 可量');
  assert.deepEqual(pitch610.intermediateA, []);
  assert.deepEqual(pitch610.intermediateB, []);

  const capped = compareProofs({
    a: A,
    b: B_BASE,
    proofLength: 24,
    slipRange: [0, 1 / 4],
    tolerance: 1,
    minCommonLength: 22,
  });
  assert.equal(capped.optimal.length, 1, '限定 [0,1/4] 后只有一个最优解');
  assert.equal(capped.optimal[0].slip, 1 / 4, '受限滑移签闭区间上端点 1/4');
  close(capped.optimal[0].sse, 11 / 16, '端点最优 SSE');
  const cappedA6 = capped.optimal[0].pairs.find(pair => pair.aId === 'A6');
  assert.equal(cappedA6.bId, 'B19', '非负滑移端点分支确认甲 6 对应乙原坐标 19');
  assert.deepEqual(capped.correspondenceMap.A6, ['B19'], '限定域内甲 6 对应唯一');

  console.log('OK compare-proof：基础双最优、齿差/待判、居中零滑移、[0,1/4] 端点均通过');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCompareProofChecks();
}
