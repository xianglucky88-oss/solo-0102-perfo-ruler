#!/usr/bin/env node
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {resolve, dirname, join, basename} from 'node:path';
import {analyzeCalibrationWorkOrder, exportCalibrationReport} from '../domain/calibration-work-order.js';
import {enumerateCalibrations} from '../domain/calibration-evidence.js';
import {encodeGrayscalePng} from '../domain/calibration-image.js';
import {buildCalibrationSvg} from '../domain/calibration-artifacts.js';

function usage() {
  console.error('用法: node tools/calibrate.js <work-order.json> [output-directory]');
  console.error('输出 report.json、original.png 与 overlay.svg。');
}

const [inputArg, outputArg] = process.argv.slice(2);
if (!inputArg || inputArg === '--help' || inputArg === '-h') {
  usage();
  process.exit(inputArg ? 0 : 1);
}

const inputPath = resolve(inputArg);
const outputDirectory = resolve(outputArg ?? join(dirname(inputPath), `${basename(inputPath, '.json')}-calibration-output`));
const order = JSON.parse(await readFile(inputPath, 'utf8'));
const result = analyzeCalibrationWorkOrder(order);
const report = exportCalibrationReport(result);
delete report.image?.gray;
if (report.legacy?.image) delete report.legacy.image.gray;
report.artifacts = {
  originalPng: 'original.png',
  overlaySvg: 'overlay.svg',
  note: 'report.json 中每个孔与遮挡段均带原图像素坐标和 sourceRef；overlay.svg 可在浏览器中打开回指原图。'
};

await mkdir(outputDirectory, {recursive: true});
await writeFile(join(outputDirectory, 'report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');

if (result.image?.gray) {
  const png = encodeGrayscalePng(result.image);
  await writeFile(join(outputDirectory, 'original.png'), png);
  const enumeration = result.schema === 'calibration-work-order-analysis/1'
    ? enumerateCalibrations(order, result.image)
    : {calibrations: []};
  const svg = buildCalibrationSvg({order, result, calibrationFrames: enumeration.calibrations, pngBuffer: png});
  await writeFile(join(outputDirectory, 'overlay.svg'), svg, 'utf8');
}

console.log(JSON.stringify({
  input: inputPath,
  outputDirectory,
  status: result.decision?.status ?? result.schema,
  definiteTotal: result.decision?.definiteTotal ?? null,
  value: result.decision?.value ?? null,
  range: result.decision?.range ?? null,
  validCalibrations: result.evidence?.validCount ?? null,
  files: ['report.json', 'original.png', 'overlay.svg']
}, null, 2));
