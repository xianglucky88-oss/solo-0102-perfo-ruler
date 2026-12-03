import {grade} from './gaps.js';
import {percentile} from './percentile.js';
export function estimate(gaps, min, max) {
  const candidates=gaps.map(row=>row.distance).filter(d=>d>=min&&d<=max);
  let best=null;
  for(const pitch of candidates) {
    const evidence=gaps.map(gap=>grade(gap,pitch));
    const direct=evidence.filter(row=>row.ok&&row.step===1).length;
    const support=evidence.filter(row=>row.ok).length;
    const loss=evidence.reduce((sum,row)=>sum+Math.min(.25,row.error/pitch),0);
    if(direct<2||support<Math.max(2,Math.ceil(gaps.length*.65))) continue;
    if(!best||support>best.support||(support===best.support&&(direct>best.direct||(direct===best.direct&&loss<best.loss)))) best={pitch,direct,support,loss,evidence};
  }
  if(!best) return null;
  const refinement=percentile(best.evidence.filter(row=>row.ok).map(row=>row.distance/row.step),.5);
  return Math.max(min,Math.min(max,refinement));
}
