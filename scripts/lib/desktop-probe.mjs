export async function evaluateDesktop(wc,code){
  try{return await wc.executeJavaScript(code);}catch(e){
    const state=await wc.executeJavaScript(`({url:location.href,route:document.body.dataset.page,focus:document.activeElement?.id,text:document.body.innerText.slice(-350)})`).catch(()=>null);
    throw Error(`${String(e)}\nProbe: ${code}\nWindow: ${JSON.stringify(state)}`,{cause:e});
  }
}
