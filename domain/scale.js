import {number,requireValue} from '../core/validation.js';
import {point,length} from './point.js';
export function calibration(input,scan) {
  const pixels=length(point(input.from,scan),point(input.to,scan));
  requireValue(pixels>=4,'尺标两点过近');
  const mm=number(input.mm,.1,200,'尺标长度（毫米）');
  return {pixels,mm,pixelsPerMm:pixels/mm};
}
