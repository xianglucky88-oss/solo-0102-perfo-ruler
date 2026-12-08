export function report(result) {
  const summary={unit:'holes/20mm', calibration:result.scale, edges:result.readings.map(({edge,tones,pitch,gauge,holes,gaps,state})=>({edge:edge.label,tones,pitch,gauge,holes,gaps,state}))};
  if(result.orderReading)summary.order=result.orderReading;
  return summary;
}
