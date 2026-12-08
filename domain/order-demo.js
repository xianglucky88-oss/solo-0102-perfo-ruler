export function orderDemo(){
  const width=200,height=120,gray=[],corners=[[10,10],[190,10],[190,110],[10,110]];
  const teeth=[];
  for(let k=0;k<=12;k+=1)teeth.push([6+14*k,2],[11+14*k,6]);
  const holes=teeth.filter(([t,d])=>!(d===6&&t===137)&&(t<74||t>120));
  for(let y=0;y<height;y+=1)for(let x=0;x<width;x+=1){
    const paper=x>=10&&x<=190&&y>=10&&y<=110;
    const mount=x>=84&&x<=130&&y>=10&&y<=22;
    const hole=holes.some(([t,d])=>(x-(10+t))**2+(y-(10+d))**2<=5.2);
    gray.push((hole?224:mount?30:paper?87:11)+(x*3+y*7)%6);
  }
  return {version:1,width,height,gray,corners,
    scale:{from:[20,100],to:[120,100],mm:20},
    settings:{inset:2,halfWidth:1,margin:4,minimumContrast:32,threshold:.52,minWidth:1.5,maxWidth:6,minPitch:5,maxPitch:12},
    order:{edge:0,depths:{shallow:2,deep:6},shallowToDeep:[4.5,5,5.5],deepToShallow:[8.5,9,9.5],tolerance:.2,
      windows:[[12,74],[120,172]],unreadable:[[74,120]]}};
}
