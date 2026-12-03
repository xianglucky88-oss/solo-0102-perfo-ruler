import {locate} from '../domain/edges.js';
import {drawPixels} from './preview.js';
export function overlay(canvas,output){
  const {image,readings,settings}=output;
  const rgba=new Uint8ClampedArray(image.gray.length*4);
  image.gray.forEach((level,i)=>rgba.set([level,level,level,255],i*4));
  drawPixels(canvas,{...image,rgba});
  const context=canvas.getContext('2d');
  context.strokeStyle='#ffb557'; context.fillStyle='#79edc2'; context.lineWidth=.55;
  for(const {edge,holes} of readings){
    context.beginPath(); context.moveTo(...locate(edge,settings.margin,settings.inset));context.lineTo(...locate(edge,Math.max(settings.margin,edge.size-settings.margin),settings.inset));context.stroke();
    for(const hole of holes){context.beginPath();context.arc(...locate(edge,hole.position,settings.inset),1.4,0,Math.PI*2);context.fill();}
  }
}
