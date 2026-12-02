import sharp from 'sharp';
import encode from './vendor/jpeg-js-rgb/encoder.cjs';

/** Consume the opaque 16-bit storage; the returned RGBA8 reuses it. */
export function quantizeOpaqueRgba16(values) {
  if (!(values instanceof Uint16Array) || values.length % 4) throw new Error('无效的 JPEG 像素表面');
  for (let i=3;i<values.length;i+=4) if (values[i]!==65535) throw new Error('JPEG 表面必须已合成不透明背景');
  const bytes=new Uint8Array(values.buffer,values.byteOffset,values.length);
  for(let i=0;i<values.length;i++) bytes[i]=Math.floor((values[i]+128)/257);
  return bytes;
}

/** Extract only the existing Sharp safe-EXIF/ICC serializer's markers. */
function metadataMarkers(bytes) {
  if(bytes.readUInt16BE(0)!==0xffd8) throw new Error('无效的 JPEG 元数据模板');
  const markers=[];let at=2;
  while(at+4<=bytes.length){
    const start=at;if(bytes[at++]!==255)throw new Error('无效的 JPEG 标记');
    while(bytes[at]===255)at++;
    const marker=bytes[at++];if(marker===0xda||marker===0xd9)break;
    const length=bytes.readUInt16BE(at),end=at+length;
    if(length<2||end>bytes.length)throw new Error('JPEG 元数据越界');
    const body=bytes.subarray(at+2,end);
    if((marker===0xe1&&body.subarray(0,6).equals(Buffer.from('Exif\0\0')))||
       (marker===0xe2&&body.subarray(0,12).equals(Buffer.from('ICC_PROFILE\0'))))markers.push(bytes.subarray(start,end));
    at=end;
  }
  if(!markers.some(b=>b[1]===0xe2))throw new Error('JPEG 缺少 sRGB 色彩配置');
  return markers;
}

/** Encode already graded, opaque encoded-sRGB. Photograph is encoded once. */
export async function encodeRgbJpeg(data,width,height,{quality=95,exif={}}={}) {
  if(!(data instanceof Uint8Array)||![width,height].every(v=>Number.isInteger(v)&&v>0&&v<=65500)||
    width*height>100000000||data.length!==width*height*4)throw new Error('无效或过大的 JPEG 图像尺寸');
  if(!Number.isInteger(quality))throw new Error('JPEG 质量必须为整数');
  for(let i=3;i<data.length;i+=4)if(data[i]!==255)throw new Error('JPEG 编码需要已合成的不透明像素');
  let template=sharp({create:{width:1,height:1,channels:3,background:'white'}}).withIccProfile('srgb');
  if(Object.keys(exif).length)template=template.withExif(exif);
  const markers=metadataMarkers(await template.jpeg({quality:1}).toBuffer());
  const result=encode({data,width,height},Math.max(1,Math.min(100,quality))).data;
  if(result.readUInt16BE(0)!==0xffd8||result.readUInt16BE(result.length-2)!==0xffd9)throw new Error('JPEG 编码失败');
  return Buffer.concat([result.subarray(0,2),...markers,result.subarray(2)]);
}
