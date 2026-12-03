import {percentile} from './percentile.js';
export function contrast(rows) {
  const usable=rows.flatMap(r=>r.value===null?[]:[r.value]);
  const dark=percentile(usable,.2),bright=percentile(usable,.9);
  return {dark,bright,coverage:rows.length?usable.length/rows.length:0,range:bright-dark};
}
