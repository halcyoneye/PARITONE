// Electron check against the extracted, unmodified source and the built CSS.
import { app, BrowserWindow } from 'electron';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const original = process.argv[2] ?? join(root, 'tests/fixtures/yzrt-glass');
const base = join(root, '.build', 'yzrt-migration');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'optics-'));
app.setPath('userData', join(output, 'profile'));
app.commandLine.appendSwitch('force-device-scale-factor', '1');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1100, height: 700, useContentSize: true, show: false,
    webPreferences: { sandbox: true, backgroundThrottling: false } });
  const wc = win.webContents;
  const source = readFileSync(join(original, 'css', 'styles.css'), 'utf8');
  const migrated = readFileSync(join(root, 'src/paritone/yzrt-glass-upstream.css'), 'utf8');
  const originalRules = source.slice(source.indexOf('.fx-layer {')).trim();
  const clean = value => value.replaceAll('\r\n', '\n').trim();
  assert.equal(clean(migrated.slice(migrated.indexOf('.fx-layer {'), migrated.lastIndexOf('}'))), clean(originalRules));
  const built = JSON.parse(readFileSync(join(root, 'dist', '.vite', 'manifest.json'), 'utf8'));
  const cssFile = built['src/paritone/glass-buttons.ts']?.css?.[0] ??
    Object.values(built).flatMap(v => v.css ?? []).find(v => v.startsWith('assets/glass-buttons-'));
  assert(cssFile, 'Missing built glass stylesheet');
  const css = readFileSync(join(root, 'dist', cssFile), 'utf8');
  await win.loadFile(join(original, 'index.html'));
  const js = code => wc.executeJavaScript(code);
  const addCSS = css => js(`(() => { const style = document.createElement('style'); style.textContent = ${JSON.stringify(css)}; document.head.append(style); })()`);
  const capture = async name => {
    await wait(340);
    const png = await wc.capturePage();
    writeFileSync(join(output, `${name}.png`), png.toPNG());
    return png;
  };
  const diff = (a, b) => {
    const x = a.toBitmap(), y = b.toBitmap();
    assert.equal(x.length, y.length);
    let different = 0, sum = 0, max = 0;
    for (let i = 0; i < x.length; i += 4) {
      let changed = false;
      for (let channel = 0; channel < 3; channel++) {
        const delta = Math.abs(x[i + channel] - y[i + channel]);
        changed ||= delta !== 0; sum += delta; max = Math.max(max, delta);
      }
      if (changed) different++;
    }
    return { pixels: x.length / 4, different, meanChannelDelta: sum / (x.length * .75), max };
  };
  const native = await capture('01-original');
  const layout = source.slice(0, source.indexOf('.fx-layer {'));
  await js(`(() => { document.body.classList.add('yzrt-glass-scope'); const style = document.createElement('style'); style.textContent = ${JSON.stringify(layout + migrated)}; document.querySelector('link').replaceWith(style); })()`);
  const scoped = await capture('02-scoped-source');
  const unmodified = diff(native, scoped);
  assert.equal(unmodified.different, 0, 'Scoping changed the original rendering');

  const fixture = `html body{display:block!important;background-color:#F3F3F3!important;background-image:linear-gradient(0deg, transparent 24%, #E1E1E1 25%, #E1E1E1 26%, transparent 27%,transparent 74%, #E1E1E1 75%, #E1E1E1 76%, transparent 77%,transparent),linear-gradient(90deg, transparent 24%, #E1E1E1 25%, #E1E1E1 26%, transparent 27%,transparent 74%, #E1E1E1 75%, #E1E1E1 76%, transparent 77%,transparent)!important;background-size:55px 55px!important} .probe{position:absolute;top:220px;box-sizing:border-box;width:var(--w);height:var(--h);font:inherit;border:0} .probe-a{left:200px;--w:100px;--h:100px;--tr:25%} .probe-b{left:380px;--w:320px;--h:100px;--tr:15%}`;
  await addCSS(fixture);
  await js(`document.body.innerHTML = ['a','b'].map(v=>'<div class="probe probe-'+v+' fx-layer"><div class="box" style="--w:inherit;--h:inherit;--tr:inherit"><div class="circle-overlay"></div></div></div>').join('')`);
  const reference = await capture('03-original-material');
  await addCSS(css);
  // Set the same absolute positions as before without importing any app theme.
  await addCSS(layout + fixture);
  await js(`document.body.classList.remove('yzrt-glass-scope'); document.body.innerHTML = ['a','b'].map(v=>'<button class="probe probe-'+v+'" data-yzrt-glass><i class="yzrt-glass-shell yzrt-glass-scope" aria-hidden="true"><i class="yzrt-glass-fx fx-layer"><i class="box"></i></i></i></button>').join('')`);
  await addCSS('.probe[data-yzrt-glass]{position:absolute;padding:0;border:0;overflow:visible}');
  const adapted = await capture('04-restrained-glass');
  const geometry = await js(`Array.from(document.querySelectorAll('.box'), e => ({ width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height,radius:getComputedStyle(e).borderRadius,blur:getComputedStyle(e).backdropFilter}))`);
  assert.deepEqual(geometry.map(({width,height}) => [width,height]), [[100,100],[320,100]]);
  assert(geometry.every(e => e.radius === '12px' && e.blur === 'blur(1.25px)'), JSON.stringify(geometry));
  await addCSS('.probe .yzrt-glass-shell { display: none !important; }');
  const bare = await capture('05-bare-grid');
  const center = [{x:235,y:252,width:30,height:35}, {x:420,y:252,width:228,height:35}];
  const regionStats = center.map(rect => ({ original: diff(reference.crop(rect), bare.crop(rect)), restrained: diff(adapted.crop(rect), bare.crop(rect)) }));
  const result = { viewport: [1100, 700], dpr: await js('devicePixelRatio'), unmodified, geometry, regionStats };
  writeFileSync(join(output, 'result.json'), JSON.stringify(result, null, 2));
  assert(regionStats.every(r => r.restrained.meanChannelDelta > 0 && r.restrained.meanChannelDelta < r.original.meanChannelDelta), 'The adapted glass should disturb the background less than the upstream material');
  console.log(JSON.stringify({ output, ...result }));
  app.exit(0);
}).catch(error => {
  console.error(output, error);
  app.exit(1);
});
