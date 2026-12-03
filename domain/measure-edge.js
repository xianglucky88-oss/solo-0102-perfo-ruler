import {profile} from './strip.js';
import {contrast} from './contrast.js';
import {threshold} from './threshold.js';
import {findHoles} from './holes.js';
import {gaps,grade} from './gaps.js';
import {estimate} from './pitch.js';
export function measure(scan,edge,settings,scale) {
  const rows=profile(scan,edge,settings), tones=contrast(rows);
  const output={edge,tones,holes:[],gaps:[],pitch:null,gauge:null,state:'可用'};
  if(tones.coverage<.8||tones.range<settings.minimumContrast) return {...output,state:'对比度或覆盖不足'};
  const holes=findHoles(rows,threshold(tones,settings.threshold),settings.minWidth,settings.maxWidth);
  const separations=gaps(holes);
  const pitch=estimate(separations,settings.minPitch,settings.maxPitch);
  if(pitch===null)return {...output,holes,gaps:separations,state:'孔距证据不足'};
  return {...output,holes,pitch,gauge:20*scale.pixelsPerMm/pitch,gaps:separations.map(row=>grade(row,pitch))};
}
