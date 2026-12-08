import {version} from '../core/validation.js';
import {scan} from './scan.js';
import {corners} from './corners.js';
import {calibration} from './scale.js';
import {edges} from './edges.js';
import {options} from './options.js';
import {measure} from './measure-edge.js';
import {orderTicket} from './order.js';
import {readOrder} from './order-reading.js';
export function analyze(input) {
  version(input);
  const image=scan(input),points=corners(input.corners,image),scale=calibration(input.scale,image),settings=options(input.settings);
  const result={image,points,scale,settings,readings:edges(points).map(edge=>measure(image,edge,settings,scale))};
  if(input.order!==undefined&&input.order!==null){
    const ticket=orderTicket(input.order);
    result.orderReading=readOrder(image,edges(points)[ticket.edge],ticket,settings);
  }
  return result;
}
