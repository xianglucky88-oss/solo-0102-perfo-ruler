import {node} from './document.js';
import {showTable} from './table.js';
const rowName={shallow:'浅排',deep:'深排'};
export function showOrder(container,reading){
  const blocks=[];
  const summary=node('div');
  showTable(summary,['状态','边','窗内实孔'],[[reading.state,reading.edge,reading.holes.filter(h=>h.inWindow).length]]);
  blocks.push(summary);
  if(reading.spacings.length){
    const box=node('div');
    showTable(box,['浅到深 px','深到浅 px','重复周期 px'],reading.spacings.map(s=>[s.shallowToDeep,s.deepToShallow,s.period]));
    blocks.push(box);
  }
  reading.readings.forEach((r,i)=>{
    const box=node('div');
    showTable(box,['读数','齿位','排','位置 px','状态'],r.teeth.map(t=>[`#${i+1}`,`${t.row==='shallow'?'浅':'深'}${t.index}`,rowName[t.row],t.position.toFixed(2),t.status]));
    blocks.push(box);
  });
  if(reading.hiddenTeeth)blocks.push(node('p',`两窗间被遮齿位可达范围：${reading.hiddenTeeth.min.count} 至 ${reading.hiddenTeeth.max.count}，两端由两窗实孔与所用齿序支撑。`));
  if(reading.ambiguity)blocks.push(node('p',`读数不唯一：${reading.ambiguity.readings.length} 份；分歧实孔 ${reading.ambiguity.divergentHoles.length} 个；空位 ${reading.ambiguity.emptyTeeth.length} 处，已连同原图位置交件。`));
  if(reading.unproven)blocks.push(node('p',`无实孔支持的读数：缺证实孔 ${reading.unproven.holes.length} 处、缺证空位 ${reading.unproven.teeth.length} 处，已按原图位置交件。`));
  container.replaceChildren(...blocks);
}
