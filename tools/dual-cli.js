#!/usr/bin/env node
// 双图联读求解命令行：node tools/dual-cli.js <input.json> [output.json]

import { readFile, writeFile } from 'node:fs/promises';
import { solveDualEdge } from '../domain/dual-solve.js';

const inputPath = process.argv[2];
const outputPath = process.argv[3];

if (!inputPath || inputPath.startsWith('--')) {
  console.error('用法: node tools/dual-cli.js <双图联读输入.json> [输出.json]');
  process.exit(64);
}

const raw = JSON.parse(await readFile(inputPath, 'utf8'));
const result = solveDualEdge(raw);
const text = `${JSON.stringify(result, null, 2)}\n`;

if (outputPath) {
  await writeFile(outputPath, text, 'utf8');
  console.log(`已写入 ${outputPath}`);
} else {
  process.stdout.write(text);
}

if (!result.ok) process.exitCode = 2;
