import {setTimeout as delay} from 'node:timers/promises';
// Resolve only after both the utility and all native helpers are gone.
export function filmOwner(job,child) {
  let exited=false,closing;
  child.once('exit',()=>{exited=true;});
  function close(){return closing??=(async()=>{
    const start=performance.now();let forced=false;
    try {
      if(!exited){try{child.postMessage({action:'cancel'});}catch{} }
      while(!exited || job.active()!==0){
        const ms=performance.now()-start;
        if(!forced && ms>=3000){forced=true;job.terminate();if(!exited)child.kill();}
        if(ms>=5000)throw Error('FilmCraft: 无法确认工作进程组已退出');
        await delay(25);
      }
    }finally{job.close();}
  })();}
  return {child,close,get closing(){return closing;}};
}
