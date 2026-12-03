export function percentile(values,fraction) {
  if(!values.length) return null;
  const sorted=[...values].sort((a,b)=>a-b);
  const index=(sorted.length-1)*fraction;
  const lower=Math.floor(index),upper=Math.ceil(index);
  return sorted[lower]+(sorted[upper]-sorted[lower])*(index-lower);
}
