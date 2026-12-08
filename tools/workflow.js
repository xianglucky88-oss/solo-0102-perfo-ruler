import assert from 'node:assert/strict';

import {demo} from '../domain/demo.js';
import {orderDemo} from '../domain/order-demo.js';
import {analyze} from '../domain/engine.js';
import {report} from '../domain/report.js';
import {fitSequence,reverseTicket} from '../domain/sequence.js';
const asset=demo(), out=analyze(asset);
function closePairAsset(){
  const width=120,height=60,gray=[],corners=[[8,8],[112,8],[112,52],[8,52]];
  const holes=[[30,2],[44,2],[58,2],[31.6,6],[45.6,6],[59.6,6]];
  for(let y=0;y<height;y+=1)for(let x=0;x<width;x+=1){
    const paper=x>=8&&x<=112&&y>=8&&y<=52;
    const hole=holes.some(([t,d])=>(x-(8+t))**2+(y-(8+d))**2<=5.2);
    gray.push((hole?224:paper?87:11)+(x*3+y*7)%6);
  }
  return {version:1,width,height,gray,corners,scale:{from:[8,56],to:[108,56],mm:20},
    settings:{inset:2,halfWidth:1,margin:4,minimumContrast:32,threshold:.52,minWidth:1.5,maxWidth:6,minPitch:5,maxPitch:12},
    order:{edge:0,depths:{shallow:2,deep:6},shallowToDeep:[1.6],deepToShallow:[12.4],tolerance:.2,windows:[[24,66]],unreadable:[]}};
}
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
  export(){assert.equal(report(out).unit,'holes/20mm');assert.ok(Math.abs(report(out).edges[0].gauge-12.5)<.1);},
  order(){
    const result=analyze(orderDemo()),r=result.orderReading;
    assert.equal(r.state,'可用');
    assert.equal(r.readings.length,1);
    const reading=r.readings[0];
    assert.equal(reading.gears.shallowToDeep,5);
    assert.equal(reading.gears.deepToShallow,9);
    assert.equal(reading.period,14);
    assert.equal(reading.teeth.filter(t=>t.status==='实孔').length,14);
    const missed=reading.teeth.filter(t=>t.status==='漏冲');
    assert.equal(missed.length,1);
    assert.ok(Math.abs(missed[0].position-137)<.3);
    assert.ok(reading.teeth.some(t=>t.status==='待复核'&&Math.abs(t.position-118)<.3));
    assert.ok(reading.evidence.shallowToDeep.length>=1&&reading.evidence.deepToShallow.length>=1);
    assert.equal(r.hiddenTeeth.min.count,7);
    assert.equal(r.hiddenTeeth.max.count,7);
    assert.ok(r.hiddenTeeth.min.firstWindowHoles.length&&r.hiddenTeeth.min.secondWindowHoles.length);
    assert.ok(r.holes.some(h=>!h.inWindow&&Math.abs(h.position-11)<.3));
    assert.ok(!r.holes.some(h=>Math.abs(h.position-6)<.3));
    assert.equal(report(result).order.state,'可用');
  },
  orderWindows(){
    const base=orderDemo();
    const r=analyze({...base,order:{...base.order,windows:[[12,76],[120,172]],unreadable:[[76,120]]}}).orderReading;
    assert.equal(r.state,'可用');
    assert.ok(r.hiddenTeeth);
    assert.equal(r.hiddenTeeth.min.count,6);
    assert.equal(r.hiddenTeeth.max.count,7);
    for(const end of [r.hiddenTeeth.min,r.hiddenTeeth.max]){
      assert.ok(end.firstWindowHoles.length>=1,'范围端点须由首窗实孔支撑');
      assert.ok(end.secondWindowHoles.length>=1,'范围端点须由尾窗实孔支撑');
      assert.ok(end.firstWindowHoles.every(h=>Array.isArray(h.point))&&end.secondWindowHoles.every(h=>Array.isArray(h.point)));
    }
  },
  orderDepth(){
    const r=analyze(closePairAsset()).orderReading;
    assert.equal(r.state,'可用');
    assert.equal(r.holes.filter(h=>h.row==='shallow').length,3);
    assert.equal(r.holes.filter(h=>h.row==='deep').length,3);
    const deep=r.holes.find(h=>h.row==='deep'&&Math.abs(h.position-31.6)<.5);
    assert.ok(deep,'投影相距 1.6 像素的深孔须按实际深度分辨');
    assert.ok(r.readings[0].teeth.some(t=>t.row==='deep'&&t.hole&&Math.abs(t.hole.position-deep.position)<1e-9));
    assert.equal(r.readings[0].teeth.filter(t=>t.status==='实孔').length,6);
  },
  orderAmbiguous(){
    const base=orderDemo();
    const r=analyze({...base,order:{...base.order,tolerance:.6}}).orderReading;
    assert.equal(r.state,'多解');
    assert.ok(r.readings.length>=2);
    assert.ok(r.spacings.length>=2,'保留所有可核实的间距和重复周期');
    assert.ok(r.spacings.every(s=>s.period===s.shallowToDeep+s.deepToShallow));
    assert.ok(r.ambiguity);
    assert.ok(r.ambiguity.emptyTeeth.length>=1);
    assert.ok(r.ambiguity.emptyTeeth.every(t=>Array.isArray(t.point)));
    assert.ok(r.ambiguity.divergentHoles.every(h=>Array.isArray(h.point)));
  },
  orderUnproven(){
    const base=orderDemo();
    const r=analyze({...base,order:{...base.order,shallowToDeep:[7],deepToShallow:[7]}}).orderReading;
    assert.equal(r.state,'缺证');
    assert.equal(r.readings.length,0);
    assert.ok(r.unproven);
    assert.equal(r.unproven.holes.length,14);
    assert.ok(r.unproven.holes.every(h=>Array.isArray(h.point)));
    assert.ok(r.unproven.reasons.length>=1);
  },
  orderReverse(){
    const r=analyze(orderDemo()).orderReading,size=r.size;
    const mirrored=r.holes.map(h=>({position:size-h.position,row:h.row}));
    const rev=fitSequence(mirrored,reverseTicket(r.ticket,size)).readings;
    assert.equal(rev.length,r.readings.length);
    const a=r.readings[0],b=rev[0];
    assert.equal(b.gears.shallowToDeep,a.gears.deepToShallow);
    assert.equal(b.gears.deepToShallow,a.gears.shallowToDeep);
    const teeth=(reading,map)=>reading.teeth.map(t=>({p:Math.round(map(t.position)*20)/20,row:t.row,status:t.status})).sort((p,q)=>p.p-q.p);
    assert.deepEqual(teeth(b,p=>size-p),teeth(a,p=>p));
    const support=reading=>reading.evidence.shallowToDeep.concat(reading.evidence.deepToShallow).flatMap(pair=>[pair.from.position,pair.to.position]).sort((p,q)=>p-q);
    const forward=support(a),backward=support(b).map(p=>size-p).sort((p,q)=>p-q);
    assert.equal(forward.length,backward.length);
    forward.forEach((p,i)=>assert.ok(Math.abs(p-backward[i])<1e-6,'支撑齿距的实孔不变'));
  }
};

const selected=process.argv[2];
if(selected&&!Object.hasOwn(checks,selected))throw new Error(`未知检查 ${selected}`);
for(const [name,check] of Object.entries(checks)){
  if(!selected||name===selected){check();console.log(`OK ${name}`);}
}
