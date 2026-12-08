import {demo} from '../domain/demo.js';
import {orderDemo} from '../domain/order-demo.js';
import {analyze} from '../domain/engine.js';
import {report} from '../domain/report.js';
import {byId} from './document.js';
import {overlay} from './overlay.js';
import {showTable} from './table.js';
import {showDownloads} from './actions.js';
import {showOrder} from './order-view.js';
export {demo,orderDemo};
export const run=analyze;
export function mount(output){
  overlay(byId('scan'),output);
  byId('scale').textContent=`尺标 ${output.scale.pixelsPerMm.toFixed(3)} 像素/毫米`;
  const summary=report(output);
  showTable(byId('readings'),['边','孔数','孔/20 mm','状态'],summary.edges.map(edge=>[edge.edge,edge.holes.length,edge.gauge?.toFixed(2),edge.state]));
  showTable(byId('gaps'),['边','起点 px','间距 px','跨距'],summary.edges.flatMap(edge=>edge.gaps.map(gap=>[edge.edge,gap.start.toFixed(2),gap.distance.toFixed(2),gap.ok?`${gap.step} 齿`:'待复核'])));
  const orderBox=byId('order');
  if(output.orderReading)showOrder(orderBox,output.orderReading);else orderBox.replaceChildren();
  showDownloads(byId('downloads'),[{label:'下载量测记录',file:()=>({name:'stamp-measurements.json',mime:'application/json',bytes:JSON.stringify(summary,null,2)})}]);
}
