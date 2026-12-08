import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {
  createUniqueWorkOrder,
  createRangeWorkOrder,
  createLegacyWorkOrder
} from '../domain/calibration-fixture.js';
import {
  analyzeCalibrationWorkOrder,
  exportCalibrationReport
} from '../domain/calibration-work-order.js';
import {enumerateCalibrations} from '../domain/calibration-evidence.js';
import {distance} from '../domain/calibration-geometry.js';

function check(name, fn) {
  return {name, fn};
}

const checks = [
  check('unique-calibration', () => {
    const order = createUniqueWorkOrder();
    const result = analyzeCalibrationWorkOrder(order);
    assert.equal(result.schema, 'calibration-work-order-analysis/1');
    assert.equal(result.evidence.validCount, 1);
    const calibration = result.evidence.calibrations[0];
    assert.equal(calibration.id, 'CAL-001');
    assert.equal(calibration.exactMarkIds.length, 6);
    assert.ok(calibration.nonDegenerate);
    assert.equal(calibration.windowEvidence.uniqueHitCount, 2);
    assert.deepEqual(calibration.windowEvidence.hitIds.sort(), ['7', '8']);
    const duplicatedWindowId = calibration.windowEvidence.groups.find(group => group.id === '7');
    assert.equal(duplicatedWindowId.windows.length, 2, 'same numbered window records count as one mark');

    assert.equal(result.decision.status, 'single');
    assert.equal(result.decision.definiteTotal, true);
    assert.equal(result.decision.value, 10);
    assert.equal(result.decision.actualHoleCount, 10);
    assert.equal(result.decision.missingHoleCount, 1);
    const reading = result.readings[0];
    assert.equal(reading.readable, true);
    assert.equal(reading.holeCount, 10);
    assert.equal(reading.missingHoleCount, 1);
    assert.ok(Math.abs(reading.pitchMm - 6) < .1);

    const enumerated = enumerateCalibrations(order, result.image);
    const frame = enumerated.calibrations[0].frame;
    for (const hole of reading.holes) {
      const mapped = frame.map(hole.centerPhysical);
      assert.ok(distance(mapped, hole.centerPixel) < 1e-6, 'hole must be traceable to its calibration mapping');
      const ref = hole.sourceRef;
      assert.ok(ref.x >= 0 && ref.y >= 0 && ref.x < order.width && ref.y < order.height);
      assert.equal(order.gray[ref.y * order.width + ref.x], hole.sourceGray, 'source pixel must point back to original gray');
    }
    assert.doesNotThrow(() => JSON.stringify(exportCalibrationReport(result)));
  }),

  check('occluded-calibration-blocks-total', () => {
    const order = createUniqueWorkOrder({occluded: true});
    const result = analyzeCalibrationWorkOrder(order);
    assert.equal(result.evidence.validCount, 1);
    assert.equal(result.decision.status, 'indeterminate_unreadable');
    assert.equal(result.decision.definiteTotal, false);
    assert.equal(result.decision.value, null);
    assert.equal(result.decision.blockingCalibrations[0].calibrationId, 'CAL-001');
    const segment = result.decision.obscuredSegments[0];
    assert.equal(segment.regionIds[0], 'OCC-1');
    assert.ok(segment.tangentRangeMm[0] < 24 && segment.tangentRangeMm[1] > 30);
    assert.ok(segment.crop.width > 0 && segment.crop.height > 0);
    assert.equal(segment.crop.gray.length, segment.crop.width * segment.crop.height);
    assert.ok(segment.sourceRef.bbox.x >= 0 && segment.sourceRef.bbox.y >= 0);
    assert.ok(segment.sourceRef.bbox.x + segment.sourceRef.bbox.width <= order.width);
    assert.ok(segment.sourceRef.bbox.y + segment.sourceRef.bbox.height <= order.height);
    assert.ok(result.readings[0].obstructionSegments.length >= 1);
  }),

  check('no-calibration-retains-original-and-reports-conflict', () => {
    const order = createUniqueWorkOrder({exactEvidence: false});
    const result = analyzeCalibrationWorkOrder(order);
    assert.equal(result.evidence.validCount, 0);
    assert.equal(result.decision.status, 'no_calibration');
    assert.equal(result.decision.definiteTotal, false);
    assert.equal(result.decision.retainOriginal, true);
    assert.equal(result.decision.conflictingEvidence[0].kind, 'check-mark-conflict');
    assert.ok(result.decision.rejectionCounts['fewer-than-three-exact-marks'] > 0);
    assert.equal(result.image.width, order.width);
    assert.equal(result.image.height, order.height);
    assert.equal(result.image.gray.length, order.width * order.height);
  }),

  check('missing-ruler-candidate-is-reported', () => {
    const order = createUniqueWorkOrder();
    delete order.rulers.vertical.candidates;
    const result = analyzeCalibrationWorkOrder(order);
    assert.equal(result.decision.status, 'no_calibration');
    assert.ok(result.decision.missingRulerEvidence.some(item => item.role === 'vertical'));
  }),

  check('missing-ruler-length-is-reported', () => {
    const order = createUniqueWorkOrder();
    delete order.rulers.vertical.lengthMm;
    const result = analyzeCalibrationWorkOrder(order);
    assert.equal(result.decision.status, 'no_calibration');
    assert.ok(result.decision.missingRulerEvidence.some(item => item.role === 'vertical' && item.kind === 'ruler-length'));
  }),

  check('tolerance-window-minimum-filters-calibration', () => {
    const order = createUniqueWorkOrder();
    order.requiredWindowHits = 3;
    const result = analyzeCalibrationWorkOrder(order);
    assert.equal(result.evidence.validCount, 0);
    assert.ok(result.evidence.rejectionCounts['tolerance-window-minimum-not-met'] > 0);
    assert.equal(result.decision.status, 'no_calibration');
  }),

  check('tolerance-window-radius-and-linked-mark-candidates', () => {
    const shifted = createUniqueWorkOrder();
    shifted.windows = [
      {id: '7', physical: [15, 35], center: [84, 120], tolerance: 2.5},
      {id: '8', physical: [60, 35], center: [172.5, 120], tolerance: 0.2}
    ];
    shifted.requiredWindowHits = 2;
    const shiftedResult = analyzeCalibrationWorkOrder(shifted);
    assert.equal(shiftedResult.evidence.validCount, 1);
    const groups = shiftedResult.evidence.calibrations[0].windowEvidence.groups;
    assert.equal(groups.find(group => group.id === '7').hit, true);
    assert.equal(groups.find(group => group.id === '8').hit, true);

    const linked = createUniqueWorkOrder();
    linked.windows = [{id: '1', tolerance: 3}];
    linked.requiredWindowHits = 1;
    const linkedResult = analyzeCalibrationWorkOrder(linked);
    assert.equal(linkedResult.evidence.validCount, 1);
    const linkedGroup = linkedResult.evidence.calibrations[0].windowEvidence.groups[0];
    assert.equal(linkedGroup.id, '1');
    assert.equal(linkedGroup.hit, true);
  }),

  check('multiple-readable-calibrations-show-range-and-end-evidence', () => {
    const order = createRangeWorkOrder();
    const result = analyzeCalibrationWorkOrder(order);
    assert.equal(result.evidence.validCount, 2);
    assert.equal(result.decision.status, 'range');
    assert.equal(result.decision.definiteTotal, false);
    assert.deepEqual(result.decision.range.actualHoles, {min: 10, max: 12});
    const ends = result.decision.supportingEnds.actualHoles;
    assert.equal(ends.minimum.calibration.calibrationId, 'CAL-001');
    assert.equal(ends.minimum.holeCount, 10);
    assert.equal(ends.maximum.calibration.calibrationId, 'CAL-002');
    assert.equal(ends.maximum.holeCount, 12);
    for (const end of [ends.minimum, ends.maximum]) {
      assert.ok(end.calibration.selection.origin.point.length === 2);
      assert.ok(end.calibration.selection.horizontalEnd.point.length === 2);
      assert.ok(end.calibration.selection.verticalEnd.point.length === 2);
      assert.equal(end.actualHoles.length, end.holeCount);
      assert.ok(end.firstHole.sourceRef && end.lastHole.sourceRef);
    }
    assert.ok(result.readings.every(reading => reading.readable));
    assert.deepEqual(result.readings.map(reading => reading.holeCount).sort(), [10, 12]);
  }),

  check('legacy-single-ruler-still-uses-proportional-scale', () => {
    const result = analyzeCalibrationWorkOrder(createLegacyWorkOrder());
    assert.equal(result.mode, 'single-ruler-proportional');
    assert.equal(result.decision.status, 'legacy-single-ruler');
    assert.ok(Math.abs(result.decision.value - 12.5) < .1);
    assert.equal(result.legacy.scale.pixelsPerMm, 5);
  })
];

export async function runCalibrationChecks(selected) {
  const selectedChecks = selected ? checks.filter(item => item.name === selected) : checks;
  if (selected && selectedChecks.length === 0) throw new Error(`未知标定检查 ${selected}`);
  for (const item of selectedChecks) {
    await item.fn();
    console.log(`OK calibration: ${item.name}`);
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(process.argv[1]).href : '';
if (import.meta.url === invokedPath) {
  const selected = process.argv[2];
  runCalibrationChecks(selected).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
