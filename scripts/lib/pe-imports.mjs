/** PE import inspection for the shipped Windows helper. */
export function importedDlls(b) {
  if(b.length<64||b.toString('ascii',0,2)!=='MZ')throw Error('Invalid PE executable');
  const pe=b.readUInt32LE(60),sections=pe+24+b.readUInt16LE(pe+20),count=b.readUInt16LE(pe+6),opt=pe+24;
  const offset=r=>{for(let i=0;i<count;i++){const p=sections+i*40,va=b.readUInt32LE(p+12),size=Math.max(b.readUInt32LE(p+8),b.readUInt32LE(p+16));if(r>=va&&r<va+size)return r-va+b.readUInt32LE(p+20);}throw Error('Invalid PE section');};
  const dir=opt+(b.readUInt16LE(opt)===0x20b?112:96),rva=b.readUInt32LE(dir+8);if(!rva)return [];
  const names=[];for(let p=offset(rva);b.readUInt32LE(p+12);p+=20){const at=offset(b.readUInt32LE(p+12)),end=b.indexOf(0,at);if(end<at||end-at>256)throw Error('Invalid DLL import');names.push(b.toString('ascii',at,end));}
  return names;
}
