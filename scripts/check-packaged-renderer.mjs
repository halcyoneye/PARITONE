import { chromium } from "playwright";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import sharp from "sharp";

const [profile, phase = "smoke"] = process.argv.slice(2);
const photo = join(profile, "fixture.png");
const png = () => sharp({create:{width:32,height:32,channels:3,background:'#987857'}}).png().toBuffer();
if (phase === "seed-batch") {
  const {digest} = await import('../desktop/task-ledger.mjs');
  const {processingIdentity,taskRecipeHash} = await import('../desktop/processing-identity.mjs');
  const {rawIdentity} = await import('../desktop/raw-service.mjs');
  const {identityLut,toCube} = await import('../desktop/generated/color-engine.mjs');
  const processing = join(profile,'processing'), output = join(profile,'output');
  await mkdir(processing);await mkdir(output);
  const bytes = await png(), fingerprint = {hash:digest(bytes)};
  await writeFile(photo,bytes);
  const task = {id:'packaged-history',name:'Packaged release fixture',taskVersion:2,engineVersion:6,
    processorFingerprint:(await processingIdentity()).fingerprint,raw:{componentFingerprint:(await rawIdentity()).fingerprint,colorPolicy:1},
    mode:'fixed',spec:{format:'png'},output,cube:toCube(identityLut(2),'Packaged fixture'),
    recipe:{engineVersion:6,cubeVersion:2,colorSpace:'srgb'},state:'completed'};
  task.recipeHash=taskRecipeHash(task);
  const receipt=join(processing,'receipt.json');
  await writeFile(receipt,JSON.stringify({inputHash:fingerprint.hash,context:task.recipeHash,hashes:[fingerprint.hash]}));
  task.items=[{id:'one',state:'success',name:'fixture.png',path:photo,output:join(output,'fixture_PARITONE.png'),receipt,fingerprint}];
  await writeFile(join(processing,'tasks.json'),JSON.stringify([task]));
  process.exit(0);
}
let port;
for (let i = 0; i < 200 && !port; i++) {
  try {
    port = Number(
      (
        await readFile(join(profile, "DevToolsActivePort"), "utf8")
      ).split("\n")[0],
    );
  } catch {}
  await sleep(100);
}
assert(port, "No debugging endpoint from disposable packaged application");
const browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
const ctx = browser.contexts()[0];
let page;
for (let i = 0; i < 200 && !page; i++) {
  page = ctx.pages().find((p) => p.url() === "app://paritone/index.html");
  if (!page) await sleep(100);
}
assert(page);
page.on('console',message=>{if(message.type()==='error')console.error(message.text());});
page.setDefaultTimeout(12000);
const checks=[];
if (phase === 'restart-keep') {
  const dialog=page.getByRole('dialog',{name:'恢复上次创作？'});
  await dialog.waitFor();
  checks.push('Recovery prompt appeared after keeping the draft.');
  await dialog.getByRole('button',{name:'丢弃草稿'}).click();
}
await page.waitForFunction(() => document.body.dataset.ready === "true");
assert.equal(
  await page.evaluate(() => window.paritoneDesktopHost.desktop),
  true,
);
if(phase==='batch'){
  await page.locator('.app-header [data-go="batchTasks"]').click();
  const row=page.locator('[data-task="packaged-history"]');
  await row.getByText('输出待核验',{exact:true}).waitFor();
  await row.locator('summary').click();
  await row.getByText('输出缺失',{exact:true}).waitFor();
  await row.getByRole('button',{name:'重做缺失项'}).click();
  await page.getByRole('dialog',{name:'重做缺失项？'}).getByRole('button',{name:'重做',exact:true}).click();
  await page.waitForFunction(async()=>{
    const task=(await window.paritoneDesktopHost.image({action:'tasks'})).find(t=>t.id==='packaged-history');
    return task.state==='completed'&&task.items[0].state==='success'&&!task.items[0].error;
  });
  await row.getByRole('button',{name:'核验输出',exact:true}).click();
  await row.getByText(/^输出已核验 1\/1/).waitFor();
  assert.equal((await sharp(join(profile,'output','fixture_PARITONE.png')).metadata()).width,32);
  checks.push('Historical output remained unchecked until opening details; missing-item remake wrote and verified a readable PNG.');
}else if(phase==='restart-discard'){
  assert.equal(await page.getByRole('dialog',{name:'恢复上次创作？'}).count(),0);
  checks.push('Startup finished without a recovery prompt after explicit discard.');
}else if(['smoke','keep','discard'].includes(phase)){
  await page.locator('.app-header [data-action="new"]').click();
  await page.locator('#generate').waitFor({state:'attached'});
  checks.push('Packaged workspace opened.');
  if(phase!=='smoke'){
    await page.locator('#reference-file').setInputFiles({name:'draft.png',mimeType:'image/png',buffer:await png()});
    await page.waitForFunction(()=>{
      const state=window.paritoneDiagnostics.stats().session;
      return state.reference&&state.dirty;
    });
    await page.waitForFunction(()=>new Promise((resolve,reject)=>{
      const open=indexedDB.open('paritone');
      open.onerror=()=>reject(open.error);
      open.onsuccess=()=>{
        const db=open.result, tx=db.transaction('drafts','readonly');
        tx.oncomplete=()=>db.close();
        const result=tx.objectStore('drafts').getKey('current');
        result.onsuccess=()=>resolve(!!result.result);
        result.onerror=()=>reject(result.error);
      };
    }),undefined,{polling:100});
    checks.push('A real photo import made the session dirty and persisted a recovery draft before native close.');
  }
}
const entry=page.url();
const closed=page.waitForEvent('close',{timeout:15000});
await page.evaluate(() => { window.paritoneDesktopHost.caption.run('close'); });
await closed;
const receipt={phase,entry,profile,checks};
await writeFile(join(profile,`${phase}.json`),JSON.stringify(receipt,null,2));
console.log(JSON.stringify(receipt));
await browser.close();
