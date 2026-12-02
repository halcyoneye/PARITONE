// Disposable fault-injection worker. No user data or installed helper is opened.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {join,dirname} from 'node:path';
import {createRequire} from 'node:module';
const [root,exe,name,mode,node]=process.argv.slice(2);
if(name)createRequire(import.meta.url)(join(dirname(exe),'paritone-raw-job.node')).join(name);
const child=spawn(node,['-e',"process.stdin.resume();setInterval(()=>{},60000);console.log('ready')"],{windowsHide:true,stdio:['pipe','pipe','ignore']});
await once(child.stdout,'data');const port=process.parentPort;
port.on('message',async({data:m})=>{
 if(m.action==='test-release'||(m.action==='close'&&mode==='normal')){child.kill();await once(child,'exit');process.exit(0);}
 else if(m.action==='close'){
   if(mode==='ack')port.postMessage({closed:true});
   if(mode==='helper'){child.stdin.write('close\n');await once(child,'exit');process.exit(0);}
   if(mode==='orphan')process.exit(0);
 } else port.postMessage({id:m.id,progress:{percent:10},helperPid:child.pid,workerPid:process.pid});
});
