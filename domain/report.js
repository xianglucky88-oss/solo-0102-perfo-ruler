export function report(result) {
  return {unit:'holes/20mm', calibration:result.scale, edges:result.readings.map(({edge,tones,pitch,gauge,holes,gaps,state})=>({edge:edge.label,tones,pitch,gauge,holes,gaps,state}))};
}
