import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, readFile, writeFile, link, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { digest, readLedger, recoverTasks } from '../desktop/task-ledger.mjs';
import { reserveStage, ownedStage } from '../desktop/output-group.mjs';
import { samplePaths, writeSample } from '../tools/promo/studio/sample-output.mjs';

const fresh = () => mkdtemp(join(tmpdir(),'paritone-recovery-'));
const task = {id:'test',mode:'fixed',spec:{format:'png'},output:'directory',state:'paused',items:[]};
test('offline batch keeps success and rechecks old waiting receipts when directory returns',async()=>{
 const parent=await fresh(),dir=join(parent,'remount'),output=join(dir,'photo.png'),receipt=join(parent,'receipt');
 await writeFile(receipt,JSON.stringify({outputHash:digest('ok'),inputHash:'input'}));
 const i={state:'success',output,receipt,fingerprint:{hash:'input'}},t={...task,output:dir,items:[i]};
 await recoverTasks([t]);assert.equal(i.state,'success');assert.equal(i.receipt,receipt);
 await mkdir(dir);await writeFile(output,'ok');i.state='waiting';await recoverTasks([t],true);assert.equal(i.state,'success');assert.deepEqual(await readdir(dir),['photo.png']);
});
test('quarantine preserves exact bytes and valid siblings; I/O errors are not corruption', async () => {
  const dir = await fresh(), file=join(dir,'tasks.json');
  const raw = JSON.stringify([task,{...task,id:'invalid',items:[null]}]);
  await writeFile(file,raw);
  const result=await readLedger(file);
  assert.deepEqual(result.tasks,[task]); assert.ok(result.error);
  const backup=(await readdir(dir)).find(n=>n.startsWith('tasks.json.corrupt-'));
  assert.equal(await readFile(join(dir,backup),'utf8'),raw);
  await mkdir(join(dir,'not-a-file'));
  await assert.rejects(readLedger(join(dir,'not-a-file')));
  assert.equal((await readdir(dir)).filter(n=>n.includes('.corrupt-')).length,1);
});

test('interrupted group completes with verified stages and no duplicate names', async () => {
  const dir=await fresh(), output=join(dir,'result.png'), receipt=join(dir,'receipt');
  const parts=['photo','cube','parameters'], stages=[];
  for (const data of parts) {
    const stage=await reserveStage(output); stages.push(stage);
    await writeFile(await ownedStage(output,stage),data);
  }
  await link(await ownedStage(output,stages[0]),output);
  await writeFile(receipt,JSON.stringify({hashes:parts.map(digest),inputHash:'input',context:'recipe'}));
  const item={state:'running',output,receipt,stages,fingerprint:{hash:'input'}};
  const t={state:'running',taskVersion:2,recipeHash:'recipe',mode:'refit',items:[item]};
  await recoverTasks([t]); assert.equal(t.state,'paused'); assert.equal(item.state,'publishing');
  await recoverTasks([t],true); assert.equal(item.state,'success');
  assert.deepEqual(await Promise.all(['','.cube','.json'].map(s=>readFile(output+s,'utf8'))),parts);
  assert.equal((await readdir(dir)).length,4);
  await writeFile(output+'.json','external');
  await recoverTasks([t],true); assert.equal(item.state,'conflict');
  assert.equal(await readFile(output+'.json','utf8'),'external');
});

test('missing output requeues success; unverifiable and modified outputs stay intact', async () => {
  const dir=await fresh(), receipt=join(dir,'receipt');
  await writeFile(receipt,JSON.stringify({inputHash:'a',outputHash:digest('correct')}));
  for (const state of ['running','success']) {
    const output=join(dir,state), i={state,output,receipt,fingerprint:{hash:'a'}};
    await writeFile(output+'.partial','stranger');
    await recoverTasks([{items:[i],mode:'fixed'}]); assert.equal(i.state,'waiting');
    for (const r of [receipt,join(dir,'missing-receipt')]) {
      await writeFile(output,'changed'); Object.assign(i,{state,receipt:r});
      await recoverTasks([{items:[i],mode:'fixed'}]); assert.equal(i.state,'conflict');
      assert.equal(await readFile(output,'utf8'),'changed');
    }
    assert.equal(await readFile(output+'.partial','utf8'),'stranger');
  }
});

test('promo sample preflight checks every name and exclusive write catches late collisions', async () => {
  const dir=await fresh(), [a,b]=await samplePaths(dir,[1,2],'png');
  await writeSample(b,'old'); await assert.rejects(samplePaths(dir,[1,2],'png'),/exists/);
  assert.deepEqual(await readdir(dir),['f0002.png']); await unlink(b);
  await samplePaths(dir,[1,2],'png'); await writeFile(a,'raced');
  await assert.rejects(writeSample(a,'new'),{code:'EEXIST'});
  assert.equal(await readFile(a,'utf8'),'raced');
});
