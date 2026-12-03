export function demo(){
  const width=140,height=108,gray=[],corners=[[18,16],[122,16],[122,90],[18,90]];
  const holes=[];
  for(let x=25;x<117;x+=8){holes.push([x,18]);if(x!==57)holes.push([x,88]);}
  for(let y=24;y<86;y+=8)holes.push([20,y],[120,y]);
  for(let y=0;y<height;y+=1)for(let x=0;x<width;x+=1){
    const paper=x>=18&&x<=122&&y>=16&&y<=90;
    const hole=holes.some(([px,py])=>(px-x)**2+(py-y)**2<=5.2);
    const ink=paper&&x>33&&x<105&&y>30&&y<77;
    gray.push((hole?224:paper?ink?40:87:11)+(x*3+y*7)%6);
  }
  return {version:1,width,height,gray,corners,scale:{from:[20,101],to:[100,101],mm:16},settings:{inset:2,halfWidth:1,margin:4,minimumContrast:32,threshold:.52,minWidth:1.5,maxWidth:6,minPitch:5,maxPitch:12}};
}
