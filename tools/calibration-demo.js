import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {
  createUniqueWorkOrder,
  createRangeWorkOrder,
  createLegacyWorkOrder
} from '../domain/calibration-fixture.js';

const outputDirectory = resolve('examples/calibration-work-orders');
await mkdir(outputDirectory, {recursive: true});

const scenarios = {
  'unique-single-value': createUniqueWorkOrder(),
  'occluded-indeterminate': createUniqueWorkOrder({occluded: true}),
  'no-calibration': createUniqueWorkOrder({exactEvidence: false}),
  'range-ambiguous': createRangeWorkOrder(),
  'legacy-single-ruler': createLegacyWorkOrder()
};

for (const [name, order] of Object.entries(scenarios)) {
  const file = resolve(outputDirectory, `${name}.json`);
  await writeFile(file, `${JSON.stringify(order, null, 2)}\n`, 'utf8');
  console.log(`wrote ${file}`);
}
