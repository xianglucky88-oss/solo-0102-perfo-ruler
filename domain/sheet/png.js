// 零依赖 PNG 写出（灰度或 RGB），供透射图与标注叠层的可视化核验。
import zlib from 'node:zlib';
import fs from 'node:fs';

const CRC_TABLE=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
function crc32(buf){let c=0xffffffff;for(let i=0;i<buf.length;i++)c=CRC_TABLE[(c^buf[i])&0xff]^(c>>>8);return (c^0xffffffff)>>>0;}
function chunk(type,data){
  const len=Buffer.alloc(4);len.writeUInt32BE(data.length);
  const typeBuf=Buffer.from(type,'ascii');
  const body=Buffer.concat([typeBuf,data]);
  const crc=Buffer.alloc(4);crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len,body,crc]);
}
export function encodePng({width,height,data,channels=3}){
  const raw=Buffer.alloc((width*channels+1)*height);
  for(let y=0;y<height;y++){
    raw[y*(width*channels+1)]=0;
    data.copy?.(raw,y*(width*channels+1)+1, y*width*channels, (y+1)*width*channels);
    if(!data.copy){ // 普通数组
      for(let x=0;x<width*channels;x++) raw[y*(width*channels+1)+1+x]=data[y*width*channels+x];
    }
  }
  const ihdr=Buffer.alloc(13);
  ihdr.writeUInt32BE(width,0);ihdr.writeUInt32BE(height,4);
  ihdr[8]=8;ihdr[9]=channels===1?0:2;ihdr[10]=0;ihdr[11]=0;ihdr[12]=0;
  return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),
    chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(raw,{level:6})),chunk('IEND',Buffer.alloc(0))]);
}
export function writePng(path,image){fs.writeFileSync(path,encodePng(image));}

// 极简 5x7 点阵字体（大写字母、数字、少量符号），用于标注图。
const FONT={
 '0':['01110','10001','10011','10101','11001','10001','01110'],
 '1':['00100','01100','00100','00100','00100','00100','01110'],
 '2':['01110','10001','00001','00010','00100','01000','11111'],
 '3':['11110','00001','00001','01110','00001','00001','11110'],
 '4':['00010','00110','01010','10010','11111','00010','00010'],
 '5':['11111','10000','11110','00001','00001','10001','01110'],
 '6':['00110','01000','10000','11110','10001','10001','01110'],
 '7':['11111','00001','00010','00100','01000','01000','01000'],
 '8':['01110','10001','10001','01110','10001','10001','01110'],
 '9':['01110','10001','10001','01111','00001','00010','01100'],
 'A':['01110','10001','10001','11111','10001','10001','10001'],
 'B':['11110','10001','10001','11110','10001','10001','11110'],
 'C':['01110','10001','10000','10000','10000','10001','01110'],
 'D':['11100','10010','10001','10001','10001','10010','11100'],
 'E':['11111','10000','10000','11110','10000','10000','11111'],
 'F':['11111','10000','10000','11110','10000','10000','10000'],
 'G':['01110','10001','10000','10111','10001','10001','01111'],
 'H':['10001','10001','10001','11111','10001','10001','10001'],
 'I':['01110','00100','00100','00100','00100','00100','01110'],
 'J':['00111','00010','00010','00010','10010','10010','01100'],
 'K':['10001','10010','10100','11000','10100','10010','10001'],
 'L':['10000','10000','10000','10000','10000','10000','11111'],
 'M':['10001','11011','10101','10101','10001','10001','10001'],
 'N':['10001','11001','10101','10011','10001','10001','10001'],
 'O':['01110','10001','10001','10001','10001','10001','01110'],
 'P':['11110','10001','10001','11110','10000','10000','10000'],
 'Q':['01110','10001','10001','10001','10101','10010','01101'],
 'R':['11110','10001','10001','11110','10100','10010','10001'],
 'S':['01111','10000','10000','01110','00001','00001','11110'],
 'T':['11111','00100','00100','00100','00100','00100','00100'],
 'U':['10001','10001','10001','10001','10001','10001','01110'],
 'V':['10001','10001','10001','10001','10001','01010','00100'],
 'W':['10001','10001','10001','10101','10101','11011','10001'],
 'X':['10001','10001','01010','00100','01010','10001','10001'],
 'Y':['10001','10001','01010','00100','00100','00100','00100'],
 'Z':['11111','00001','00010','00100','01000','10000','11111'],
 '-':['00000','00000','00000','11111','00000','00000','00000'],
 '.':['00000','00000','00000','00000','00000','00110','00110'],
 ':':['00000','00110','00110','00000','00110','00110','00000'],
 '/':['00001','00010','00010','00100','01000','01000','10000'],
 '+':['00000','00100','00100','11111','00100','00100','00000'],
 '?':['01110','10001','00001','00110','00100','00000','00100'],
 ' ':['00000','00000','00000','00000','00000','00000','00000']
};
export class Canvas {
  constructor(width,height,rgb){this.w=width;this.h=height;this.d=Buffer.alloc(width*height*3);if(rgb)this.d.set(rgb);}
  px(x,y,c){x=Math.round(x);y=Math.round(y);if(x<0||y<0||x>=this.w||y>=this.h)return;const i=(y*this.w+x)*3;this.d[i]=c[0];this.d[i+1]=c[1];this.d[i+2]=c[2];}
  rect(x0,y0,x1,y1,c){for(let y=Math.round(y0);y<=Math.round(y1);y++)for(let x=Math.round(x0);x<=Math.round(x1);x++)this.px(x,y,c);}
  line(x0,y0,x1,y1,c,thick=1){
    const dx=x1-x0,dy=y1-y0,steps=Math.max(1,Math.ceil(Math.hypot(dx,dy)));
    for(let i=0;i<=steps;i++){const x=x0+dx*i/steps,y=y0+dy*i/steps;for(let t=-((thick-1)>>1);t<=thick>>1;t++)this.px(x+t,y,c);}
  }
  circle(cx,cy,r,c,fill=false){
    for(let y=Math.floor(cy-r-1);y<=Math.ceil(cy+r+1);y++)for(let x=Math.floor(cx-r-1);x<=Math.ceil(cx+r+1);x++){
      const d=Math.hypot(x-cx,y-cy);
      if(fill?d<=r:d>=r-.8&&d<=r+.8)this.px(x,y,c);
    }
  }
  text(x,y,str,c,scale=1){
    let cx=x;
    for(const ch of String(str).toUpperCase()){
      const g=FONT[ch]||FONT['?'];
      for(let r=0;r<7;r++)for(let col=0;col<5;col++)if(g[r][col]==='1'){
        for(let sy=0;sy<scale;sy++)for(let sx=0;sx<scale;sx++)this.px(cx+col*scale+sx,y+r*scale+sy,c);
      }
      cx+=6*scale;
    }
  }
  png(path){writePng(path,{width:this.w,height:this.h,data:this.d,channels:3});}
}
// 由单通道灰度生成 RGB 画布（可选择把某些区域染色）。
export function grayCanvas(gray,w,h){const c=new Canvas(w,h);for(let i=0;i<w*h;i++){const g=gray[i];c.d[i*3]=g;c.d[i*3+1]=g;c.d[i*3+2]=g;}return c;}
