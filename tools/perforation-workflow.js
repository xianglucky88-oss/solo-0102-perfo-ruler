// 双扫齿孔直径工作流检查：node tools/perforation-workflow.js [检查名]
import assert from 'node:assert/strict';

import { analyzePerforation } from '../domain/perforation/engine.js';
import { perforationReport } from '../domain/perforation/report.js';
import {
  caseArcWallConflict,
  caseBothDiameters,
  caseShiftedRegistrationOnly,
  caseUnique26,
} from '../domain/perforation/demo-cases.js';

const unique26 = analyzePerforation(caseUnique26());
const both = analyzePerforation(caseBothDiameters());
const shifted = analyzePerforation(caseShiftedRegistrationOnly());
const conflict = analyzePerforation(caseArcWallConflict());

const checks = {
  // 情形一：(13,0) 与 (15,0) 两个合法登记，目录 26/30，只报 26。
  unique26() {
    assert.equal(unique26.result.mode, 'unique');
    assert.equal(unique26.result.uniqueDiameter, 26);
    const d30 = unique26.candidates.find((c) => c.diameter === 30);
    assert.equal(d30.ok, false);
    const d26 = unique26.candidates.find((c) => c.diameter === 26 && c.ok);
    assert.ok(d26, '26 mm 须至少在一组登记下通过');
    // 两图都要有支撑证据。
    const images = new Set(d26.checked.filter((c) => !c.skipped).map((c) => c.evidence.imageId));
    assert.deepEqual([...images].sort(), ['scan-first', 'scan-second']);
    // 至少三个不同实体深度。
    assert.ok(unique26.depths.length >= 3);
    // 无资格物证被排除。
    assert.ok(unique26.observations.some((o) => o.source === 'paper-spot' && !o.eligible));
    assert.ok(unique26.observations.some((o) => o.source === 'adjacent-hole' && !o.eligible));
    assert.ok(unique26.observations.some((o) => o.source === 'damaged-edge' && !o.eligible));
    // 节距链原样保留。
    assert.equal(unique26.pitchChainModified, false);
    assert.equal(unique26.pitchChain.id, 'pitch-1');
  },

  // 情形二：后端改 (19,0)，26 与 30 均可，不报单值，逐径附两图证据和登记。
  bothDiameters() {
    assert.equal(both.result.mode, 'arc-conflict');
    assert.equal(both.result.uniqueDiameter, null);
    assert.deepEqual(both.result.passingDiameters.sort((a, b) => a - b), [26, 30]);
    assert.ok(both.pitchChainModified === false);
    for (const diameter of [26, 30]) {
      const pass = both.candidates.filter((c) => c.ok && c.diameter === diameter);
      assert.ok(pass.length >= 1, `直径 ${diameter} 须有通过候选`);
      for (const candidate of pass) {
        const ids = new Set(candidate.checked.filter((c) => !c.skipped).map((c) => c.evidence.imageId));
        assert.ok(ids.has('scan-first') && ids.has('scan-second'),
          `直径 ${diameter} 须附两图证据`);
        assert.ok(candidate.registration, `直径 ${diameter} 须附登记`);
      }
    }
    assert.ok(both.conflicts && both.conflicts.length >= 1);
  },

  // 情形三：仅有错移登记，第三点核验失败 -> 无合格登记，保留首扫并注明。
  shiftedRegistration() {
    assert.equal(shifted.result.mode, 'first-scan-only');
    assert.equal(shifted.result.reason, 'no-qualified-registration');
    assert.equal(shifted.result.uniqueDiameter, null);
    assert.ok(shifted.registrations.every((r) => !r.ok));
    assert.ok(shifted.registrations[0].issues.some((m) => m.includes('第三登记点')));
    assert.ok(shifted.notes.some((n) => n.includes('无合格登记')));
    // 复扫物证不参与：观测里只剩首扫图像。
    assert.ok(shifted.observations.every((o) => o.imageId === 'scan-first'));
  },

  // 情形四：登记对而弧壁冲突，定位原图物证，节距链照旧。
  arcWallConflict() {
    assert.equal(conflict.result.mode, 'arc-conflict');
    assert.equal(conflict.result.uniqueDiameter, null);
    assert.ok(conflict.registrations.every((r) => r.ok));
    assert.ok(conflict.candidates.every((c) => c.ok === false));
    assert.ok(conflict.conflicts[0].worstEvidence.some((e) => e.imageId === 'scan-second'));
    const located = conflict.conflicts[0].worstEvidence[0];
    assert.ok(Array.isArray(located.localPoint) && located.localPoint.length === 2);
    assert.equal(conflict.pitchChainModified, false);
    assert.equal(conflict.pitchChain.id, 'pitch-1');
  },

  // 元数据回显：尺标、遮挡、边方向、孔位、带宽、门限、极性、目录直径齐全。
  metadata() {
    for (const image of unique26.images) {
      assert.ok(image.scaleBar && image.occlusion && image.edgeDirection);
      assert.ok(Number.isFinite(image.bandWidthMm));
      assert.ok(Number.isFinite(image.grayThreshold));
      assert.ok(['bright-on-dark', 'dark-on-bright'].includes(image.polarity));
      assert.ok(image.holeLocation);
    }
    const listed = [...new Set(unique26.candidates.map((c) => c.diameter))].sort((a, b) => a - b);
    assert.deepEqual(listed, [26, 30]);
    assert.equal(unique26.scaleConsistent, true);
  },

  // 方向与毫米尺度一致性：合法登记的方向检查通过、尺度差为零。
  registrationConsistency() {
    const reg = unique26.registrations.find((r) => r.ok);
    assert.ok(reg);
    assert.equal(reg.directionChecks[0].ok, true);
    assert.equal(reg.scaleMismatch, 0);
    assert.ok(reg.checkResidual <= 1.0);
  },

  // 圆心可在原齿边外：26 mm 解圆心 (0,0) 在竖截线 x=-5 右侧（齿边实体之外一侧），不被拒绝。
  centerOutsideEdge() {
    const winner = unique26.candidates.find((c) => c.diameter === 26 && c.ok);
    assert.ok(winner.center[0] > -5);
    assert.equal(unique26.centerMayLieOutsideEdge, true);
  },

  // 中文报告：唯一径、逐径两图证据、冲突物证定位与节距链保留都体现在文本里。
  report() {
    const summary = perforationReport(unique26);
    assert.equal(summary.mode, 'unique');
    assert.equal(summary.uniqueDiameter, 26);
    assert.match(summary.text, /唯一直径：26 mm/);
    assert.match(summary.text, /scan-first/);
    assert.match(summary.text, /scan-second/);
    assert.match(summary.text, /原样保留/);
    const conflictReport = perforationReport(conflict);
    assert.match(conflictReport.text, /弧壁冲突物证定位/);
    assert.match(conflictReport.text, /局部坐标/);
  },
};

const selected = process.argv[2];
if (selected && !Object.hasOwn(checks, selected)) throw new Error(`未知检查 ${selected}`);
for (const [name, check] of Object.entries(checks)) {
  if (!selected || name === selected) {
    check();
    console.log(`OK ${name}`);
  }
}
