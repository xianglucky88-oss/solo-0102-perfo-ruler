import assert from 'node:assert/strict';

import {demo} from '../domain/demo.js';
import {analyze} from '../domain/engine.js';
import {report} from '../domain/report.js';
import {runCalibrationChecks} from './calibration-check.js';
const asset=demo(), out=analyze(asset);
const checks={
  source(){assert.throws(()=>analyze({...asset,gray:[]}),/长度/);},
  geometry(){assert.throws(()=>analyze({...asset,corners:[asset.corners[0],asset.corners[2],asset.corners[1],asset.corners[3]]}),/凸四边形/);assert.equal(out.readings[2].edge.unit[0],-1);},
  scale(){assert.equal(out.scale.pixelsPerMm,5);assert.equal(analyze({...asset,scale:{...asset.scale,mm:32}}).readings[0].gauge,out.readings[0].gauge/2);},
  coverage(){assert.ok(out.readings.every(r=>r.tones.coverage===1));const half=analyze({...asset,corners:asset.corners.map(([x,y])=>[x,y-16]),settings:{...asset.settings,inset:0,halfWidth:3}});assert.equal(half.readings[0].tones.coverage,0);},
  contrast(){const flat=analyze({...asset,gray:asset.gray.map(()=>99)});assert.equal(flat.readings[0].state,'对比度或覆盖不足');},
  centers(){assert.ok(out.readings[0].holes.length>=10);assert.ok(Math.abs(out.readings[0].holes[0].position-7)<.2);},
  pitch(){assert.ok(out.readings.every(r=>Math.abs(r.pitch-8)<.15));},
  missing(){assert.ok(out.readings[2].gaps.some(gap=>gap.ok&&gap.step===2));},
  uncertain(){const r=analyze({...asset,settings:{...asset.settings,minPitch:10,maxPitch:12}});assert.ok(r.readings.every(v=>v.gauge===null));},
  export(){assert.equal(report(out).unit,'holes/20mm');assert.ok(Math.abs(report(out).edges[0].gauge-12.5)<.1);}
};

const selected=process.argv[2];
if(selected==='calibration'){
  await runCalibrationChecks();
} else {
  if(selected&&!Object.hasOwn(checks,selected))throw new Error(`未知检查 ${selected}`);
  for(const [name,check] of Object.entries(checks)){
    if(!selected||name===selected){await check();console.log(`OK ${name}`);}
  }
  if(!selected) await runCalibrationChecks();
}
