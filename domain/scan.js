import {integer,requireValue} from '../core/validation.js';
export function scan(input) {
  const width=integer(input.width,24,384,'扫描宽度'),height=integer(input.height,24,384,'扫描高度');
  requireValue(Array.isArray(input.gray)&&input.gray.length===width*height,'灰度样本长度与尺寸不符');
  return {width,height,gray:Uint8Array.from(input.gray,v=>integer(v,0,255,'灰度值'))};
}
