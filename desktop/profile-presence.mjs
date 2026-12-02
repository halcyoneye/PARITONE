import {open} from 'node:fs/promises';

// Inspect container declarations when the decoder silently discards an ICC.
// Skip image payloads by offset; do not decompress or trust a declared size.
export async function containerHasProfile(file, format) {
  const fd=await open(file,'r');
  try {
    const {size}=await fd.stat();let steps=0;
    async function read(at,n){
      if(!Number.isSafeInteger(at)||at<0||at+n>size)return null;
      if(++steps>65536)throw Error('照片元数据过于复杂，无法确认色彩配置');
      const b=Buffer.alloc(n);return (await fd.read(b,0,n,at)).bytesRead===n?b:null;
    }
    if(format==='png'||format==='webp'){
      const png=format==='png';let at=png?8:12;
      for(let h;(h=await read(at,8));){const key=h.toString('latin1',png?4:0,png?8:4);
        if(key===(png?'iCCP':'ICCP'))return true;
        if(png&&(key==='IDAT'||key==='IEND'))break;
        if(!png&&key==='VP8X'){const flags=await read(at+8,1);if(flags&&(flags[0]&32))return true;}
        const n=png?h.readUInt32BE():h.readUInt32LE(4);at+=8+n+(png?4:n%2);
      }
    } else if(format==='jpeg'){
      let at=2;for(let h;(h=await read(at,4))&&h[0]===255;){
        if(h[1]===255){at++;continue;}if(h[1]===218||h[1]===217)break;
        const n=h.readUInt16BE(2);if(n<2)break;
        if(h[1]===226&&n>=14&&(await read(at+4,12))?.toString('latin1')==='ICC_PROFILE\0')return true;
        at+=2+n;
      }
    } else if(format==='tiff'){
      const h=await read(0,16);if(!h)return false;const le=h.toString('ascii',0,2)==='II';
      const num=(b,n,i=0)=>n===8?Number(le?b.readBigUInt64LE(i):b.readBigUInt64BE(i)):le?b.readUIntLE(i,n):b.readUIntBE(i,n);
      const big=num(h,2,2)===43,off=num(h,big?8:4,big?8:4),w=big?8:2,entry=big?20:12;
      const count=await read(off,w);if(count){const total=num(count,w);for(let i=0;i<total;i++){const tag=await read(off+w+i*entry,2);if(!tag)break;if(num(tag,2)===34675)return true;}}
    } else if(format==='heif'||format==='avif'){
      async function boxes(at,end,level){while(at+8<=end&&level<=6){const h=await read(at,8);if(!h)break;
        const type=h.toString('ascii',4),s=h.readUInt32BE();let length=s||end-at,head=8;
        if(s===1){const x=await read(at+8,8);if(!x)break;length=Number(x.readBigUInt64BE());head=16;}
        if(length<head||length>end-at)break;
        if(type==='colr'&&length>=head+4&&['prof','rICC'].includes((await read(at+head,4)).toString('ascii')))return true;
        if(['meta','iprp','ipco'].includes(type)&&await boxes(at+head+(type==='meta'?4:0),at+length,level+1))return true;
        at+=length;
      }return false;}return await boxes(0,size,0);
    }
    return false;
  }finally{await fd.close();}
}
