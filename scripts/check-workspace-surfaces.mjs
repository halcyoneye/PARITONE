// Run with Electron after building. The real app runs in an invisible, isolated window.
import { app, BrowserWindow, screen } from 'electron';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const base = join(root, '.build', 'workspace-surfaces-check');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'sample-'));
app.setPath('userData', join(output, 'profile'));
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.on('browser-window-created', (_, win) => {
  win.setSkipTaskbar(true);
  win.setOpacity(0);
  win.setIgnoreMouseEvents(true);
  win.show = () => win.showInactive();
  win.focus = () => {};
});
await import('../desktop/main.mjs');

async function until(condition, description) {
  for (let attempt = 0; attempt < 400; attempt++) {
    const result = await condition();
    if (result) return result;
    await sleep(50);
  }
  throw new Error(`Timed out: ${description}`);
}

app.whenReady().then(async () => {
  const win = await until(() => BrowserWindow.getAllWindows().find(
    (item) => item.webContents.getURL() === 'app://paritone/index.html',
  ), 'main window');
  const cdp = win.webContents.debugger;
  cdp.attach();
  const js = (source) => win.webContents.executeJavaScript(source);
  const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
  const click = (selector) => js(`${query(selector)}.click()`).catch((error) => {
    throw new Error(`Could not click ${selector}`, { cause: error });
  });
  const probe = (selector) => js(`(() => {
    const el = ${query(selector)}, css = getComputedStyle(el);
    const {x, y, width, height} = el.getBoundingClientRect();
    const {backgroundColor, backgroundImage, backdropFilter, boxShadow, borderTopWidth} = css;
    return {x, y, width, height, backgroundColor, backgroundImage, backdropFilter, boxShadow, borderTopWidth};
  })()`);
  const rows = [], failures = [], controlChecks = [], hoverChecks = [];
  let docNodeId;
  const force = async (selector, forcedPseudoClasses) => {
    docNodeId ??= (await cdp.sendCommand('DOM.getDocument')).root.nodeId;
    const { nodeId } = await cdp.sendCommand('DOM.querySelector', { nodeId: docNodeId, selector });
    await cdp.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses });
  };
  const sameGlass = async (name, selectors) => {
    const controls = await js(`(() => ${JSON.stringify(selectors)}.map(selector => {
      const el = document.querySelector(selector);
      if (!el) throw Error('Missing glass test target: ' + selector);
      const shell = el.querySelector(':scope > .yzrt-glass-shell, :scope > .yzrt-picker-face > .yzrt-glass-shell');
      if (!shell) throw Error('Missing yzrt glass stack: ' + selector);
      const fx = shell.firstElementChild, box = fx.firstElementChild;
      const host = getComputedStyle(el);
      const {backgroundColor,backgroundImage,boxShadow,backdropFilter,filter} = getComputedStyle(box);
      const {width,height} = box.getBoundingClientRect();
      const rect = shell.getBoundingClientRect();
      if (rect.width > 0 && Math.abs(rect.width - width) > 1 || rect.height > 0 && Math.abs(rect.height - height) > 1)
        throw Error('Mis-sized yzrt stack: ' + selector + ' ' + [rect.width,rect.height,width,height]);
      return {selector, radius:getComputedStyle(box).borderRadius, hostRadius:host.borderRadius,
      outline:host.outlineStyle, focusVisible:el.matches(':focus-visible'),
      hostPaint:[host.backgroundColor, host.backgroundImage, host.boxShadow, host.backdropFilter],
      unifiedRadius:el.matches('button:not(.reference-slot), select, a.pill, .liquid-selection'),
      paint:{backgroundColor,backgroundImage,boxShadow,backdropFilter,filter,
        contrast: getComputedStyle(fx).filter,
        darkEdge: getComputedStyle(box, '::before').content,
        glints: getComputedStyle(box, '::after').backgroundImage,
        rimMask: getComputedStyle(box, '::after').maskComposite,
      }};
    }))()`);
    const paint = controls[0].paint;
    assert.equal(paint.backgroundImage, 'none');
    assert.equal(paint.backgroundColor, 'rgba(255, 255, 255, 0.04)');
    assert.match(paint.boxShadow, /inset/, `${name}: Expected a glass rim`);
    assert.equal(paint.backdropFilter, 'blur(1.25px)');
    assert.equal(paint.filter, 'none');
    assert.equal(paint.contrast, 'none');
    assert.equal(paint.darkEdge, 'none');
    assert.match(paint.glints, /^linear-gradient\(45deg,/);
    assert.equal(paint.rimMask, 'exclude, exclude');
    for (const control of controls) {
      assert.deepEqual(control.paint, paint, `${name}: ${control.selector} paints a different material`);
      assert.equal(control.radius, control.hostRadius, `${name}: ${control.selector} has a different edge radius (${control.radius} vs ${control.hostRadius})`);
      if (control.unifiedRadius) {
        assert.equal(control.radius, '12px', `${name}: ${control.selector} has a variant radius`);
        assert.equal(control.outline, control.focusVisible ? 'solid' : 'none', `${name}: ${control.selector} has an unexpected outline`);
        assert.deepEqual(control.hostPaint, ['rgba(0, 0, 0, 0)', 'none', 'none', 'none'], `${name}: ${control.selector} is stacking another material`);
      }
    }
    controlChecks.push({name, controls: controls.map(x => x.selector), paint});
  };
  const gaps = [];
  const checkGaps = async () => {
    const actual = await js(`Object.fromEntries(['.desktop-caption .links','.caption-buttons','.workspace .segmented','.recipe-tabs'].map(s => [s, parseFloat(getComputedStyle(document.querySelector(s)).columnGap)]))`);
    for (const [selector, minimum] of [['.desktop-caption .links',6],['.caption-buttons',4],['.workspace .segmented',7],['.recipe-tabs',8]])
      assert(actual[selector] >= minimum, selector + ' controls are too close');
    gaps.push(actual);
  };
  const coreControls = ['#open-recipe-slots', '#view-3d', '#generate', '#match-engine', '#focus-photo', '#save-project', '.reference-slot'];
  const checkWorkspaceSwitches = async (name) => {
    const selectors = await js(`['compare','recipe','intent'].map(mode=>{
      const selector = '[data-liquid-selection="'+mode+'"]';
      const group = document.querySelector(selector);
      if (group.dataset.liquidSelectionReady !== 'true') throw Error(mode + ' selection is not ready');
      const active = group.querySelector(':scope > button:is([aria-selected=true],[aria-pressed=true])');
      if (!active || getComputedStyle(active).outlineStyle !== 'none') throw Error(mode + ' selected label has an extra outline');
      for (const button of group.querySelectorAll(':scope > button')) {
        const css = getComputedStyle(button), shell = button.querySelector(':scope > .yzrt-glass-shell');
        if (getComputedStyle(shell).display !== 'none' || css.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
            css.backgroundImage !== 'none' || css.boxShadow !== 'none') throw Error(mode + ' label paints a second glass face');
      }
      return selector + ' > .liquid-selection';
    })`);
    await sameGlass(name, ['#open-recipe-slots', '#match-engine', '#generate', ...selectors]);
  };
  const capture = async (name) => {
    await sleep(240);
    const { data } = await cdp.sendCommand('Page.captureScreenshot', { format: 'png' });
    const png = Buffer.from(data, 'base64');
    const toolbar = await probe('.work-toolbar'), panels = await probe('.recipe-panels');
    assert(win.getOpacity() === 0 && !win.isFocused(), 'Test must stay out of the foreground');
    writeFileSync(join(output, `${name}.png`), png);
    rows.push({ name, content: win.getContentSize(), pixels: [png.readUInt32BE(16), png.readUInt32BE(20)], toolbar, panels,
      ...await js('({ viewport: [innerWidth, innerHeight], dpr: devicePixelRatio })') });
    for (const [part, style] of Object.entries({ toolbar, panels })) {
      if (style.backgroundColor !== 'rgba(0, 0, 0, 0)' || style.backgroundImage !== 'none' ||
          style.backdropFilter !== 'none' || style.boxShadow !== 'none') {
        failures.push(`${name}: ${part} paints a separate surface`);
      }
    }
    assert.notEqual(toolbar.borderTopWidth, '0px', 'Lost the toolbar divider');
  };
  const checkHeaderGlass = async (theme, screenshot) => {
    const idle = await js(`(() => [...document.querySelectorAll('.app-header button, .app-header kbd')].map(el => {
      const css = getComputedStyle(el);
      const shell = el.querySelector(':scope > .yzrt-glass-shell');
      return {label: el.ariaLabel || el.textContent.trim(), outline: css.outlineStyle,
        background: css.backgroundColor, image: css.backgroundImage, shadow: css.boxShadow,
        border: css.borderTopWidth === '0px' ? 'rgba(0, 0, 0, 0)' : css.borderTopColor,
        shell: shell ? [getComputedStyle(shell).visibility, getComputedStyle(shell).opacity] : ['hidden', '0']};
    }))()`);
    for (const {label, ...paint} of idle) {
      assert.deepEqual(paint, {outline:'none', background:'rgba(0, 0, 0, 0)', image:'none', shadow:'none',
        border:'rgba(0, 0, 0, 0)', shell:['hidden', '0']}, `${theme}: resting ${label}`);
    }
    assert.equal(await js(`!!document.querySelector('.app-header .brand.gb, .app-header .brand[data-yzrt-glass], .app-header .brand .yzrt-glass-shell')`), false);
    const top = ['.app-header .links button', '#open-search', '#open-menu', '.caption-new', '.caption-buttons button'];
    for (const selector of top) await force(selector, ['hover']);
    for (const selector of top) {
      assert.equal(await js(`getComputedStyle(${query(selector)}.querySelector('.yzrt-glass-shell')).visibility`), 'visible', selector);
    }
    await sameGlass(`${theme} hovered header and workspace controls`, [...top, '#generate']);
    for (const selector of top) await force(selector, []);
    await force('#open-search', ['hover']);
    if (screenshot) await capture(screenshot);
    await force('#open-search', []);
    await force('.app-header .brand', ['hover']);
    assert.equal((await probe('.app-header .brand')).boxShadow, 'none');
    assert.equal((await probe('.app-header .brand')).backgroundColor, 'rgba(0, 0, 0, 0)');
    await force('.app-header .brand', []);
    for (const selector of ['.app-header .brand', '#open-menu']) {
      await force(selector, ['focus', 'focus-visible']);
      assert.equal(await js(`getComputedStyle(${query(selector)}).outlineStyle`), 'solid', selector);
      await force(selector, []);
    }
    const native = '[data-caption-command="toggle-maximize"]';
    try {
      for (const visual of ['hover', 'pressed']) {
        await js(`${query(native)}.dataset.captionVisual = '${visual}'`);
        assert.equal(await js(`getComputedStyle(${query(native + ' .yzrt-glass-shell')}).visibility`), 'visible', visual);
      }
    } finally {
      await js(`delete ${query(native)}.dataset.captionVisual`);
    }
    assert.equal(await js(`getComputedStyle(${query(native + ' .yzrt-glass-shell')}).visibility`), 'hidden');
  };
  const checkHoverMotion = async () => {
    await cdp.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    const previous = await js(`(() => {
      const {dataset} = document.documentElement;
      const old = [dataset.reduced, dataset.motion];
      dataset.reduced = 'false'; dataset.motion = 'full';
      return old;
    })()`);
    const checkTransition = async (trigger, target, property, pseudo = null) => {
      const read = () => js(`getComputedStyle(${query(target)}, ${JSON.stringify(pseudo)}).getPropertyValue('${property}')`);
      const sample = () => js(`(() => {
        const el = ${query(target)};
        const computed = () => getComputedStyle(el, ${JSON.stringify(pseudo)}).getPropertyValue('${property}');
        computed();
        const active = el.getAnimations({subtree:true}).filter(a => a.transitionProperty === '${property}' && a.effect.target === el);
        const matching = active.find(a => (a.effect.pseudoElement || null) === ${JSON.stringify(pseudo)}) || (active.length === 1 && active[0]);
        if (!matching) return {error: 'Missing ${property} transition', current: computed(),
          animations: el.getAnimations({subtree:true}).map(a => ({property: a.transitionProperty, pseudo: a.effect.pseudoElement, target: a.effect.target?.nodeName}))};
        const { duration } = matching.effect.getTiming();
        matching.currentTime = duration / 3;
        const middle = computed();
        matching.finish();
        return { duration, middle, settled: computed() };
      })()`);
      const resting = await read();
      await force(trigger, ['hover']);
      const enter = await sample();
      assert.ok(!enter.error, `${trigger} enter: ${JSON.stringify(enter)}`);
      await sleep(190);
      await force(trigger, []);
      const exit = await sample();
      assert.ok(!exit.error, `${trigger} exit: ${JSON.stringify(exit)}`);
      assert.deepEqual([enter.duration, exit.duration], [180, 120], trigger);
      assert.notEqual(resting, enter.settled, trigger);
      assert.equal(exit.settled, resting, trigger);
      for (const state of [enter, exit]) {
        assert.notEqual(state.middle, resting, trigger);
        assert.notEqual(state.middle, enter.settled, trigger);
      }
      hoverChecks.push({ trigger, property, resting, enter, exit });
    };
    try {
      const rim = ' .yzrt-glass-fx > .box';
      const bevel = ' .yzrt-glass-fx';
      await checkTransition('#open-recipe-slots', '#open-recipe-slots' + bevel, 'opacity', '::after');
      await checkTransition('#match-engine', '#match-engine' + bevel, 'opacity', '::after');
      await checkTransition('#recipe-tab-adjust', '#recipe-tab-adjust', 'color');
      await checkTransition('#recipe-tab-reference', '.recipe-tabs .liquid-selection' + bevel, 'opacity', '::after');
      await checkTransition('#open-search', '#open-search .yzrt-glass-shell', 'opacity');
      assert.equal(await js(`getComputedStyle(${query('#generate' + rim)}, '::after').opacity`), '0.55');
      await force('#generate', ['hover']);
      assert.equal(await js(`getComputedStyle(${query('#generate' + rim)}, '::after').opacity`), '0.55', 'disabled button must not glow');
      await force('#generate', []);
      await sleep(150);
      assert.equal(await js(`getComputedStyle(${query('#open-search .yzrt-glass-shell')}).visibility`), 'hidden');
      assert.equal(await js(`document.querySelector('#recipe-tab-reference').ariaSelected`), 'true', 'hover cannot change the selected segment');
    } finally {
      await js(`([document.documentElement.dataset.reduced, document.documentElement.dataset.motion] = ${JSON.stringify(previous)})`);
      await cdp.sendCommand('Emulation.setEmulatedMedia', { features: [] });
    }
  };
  const pointerChecks = [];
  const checkMovingReflection = async (theme) => {
    const media = (value) => cdp.sendCommand('Emulation.setEmulatedMedia', { features: value ? [{ name: 'prefers-reduced-motion', value }] : [] });
    const previous = await js(`(() => {
      const {dataset} = document.documentElement;
      const old = [dataset.reduced, dataset.motion];
      dataset.reduced = 'false'; dataset.motion = 'full';
      return old;
    })()`);
    const move = (x, y) => cdp.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    const away = () => move(1, 200);
    const shell = (selector) => `document.querySelector(${JSON.stringify(selector)}).querySelector(':scope > .yzrt-glass-shell, :scope > .yzrt-picker-face > .yzrt-glass-shell')`;
    const read = (control, surface = control) => js(`(() => {
      const el = ${query(control)}, shell = ${shell(surface)}, fx = shell.firstElementChild;
      const bevel = getComputedStyle(fx, '::after');
      return { hovering: el.matches(':hover'), x: shell.style.getPropertyValue('--glass-hit-x'),
        y: shell.style.getPropertyValue('--glass-hit-y'), opacity: bevel.opacity, duration: bevel.transitionDuration,
        background: bevel.backgroundImage, mask: bevel.maskComposite, visibility: getComputedStyle(shell).visibility };
    })()`);
    const rect = async (selector) => {
      const { x, y, width, height } = await probe(selector);
      return { x, y, width, height };
    };
    try {
      await media('no-preference');
      for (const [name, selector, surface] of [
        ['toolbar', '#open-recipe-slots', '#open-recipe-slots'], ['picker', '#match-engine', '#match-engine'],
        ['segment', '#recipe-tab-reference', '.recipe-tabs .liquid-selection'], ['header', '#open-search', '#open-search'],
      ]) {
        await away();
        const box = await rect(selector);
        const x = Math.floor(box.x - 10), y = Math.floor(box.y - 8);
        const clip = { x, y, width: Math.ceil(box.x + box.width + 10) - x, height: Math.ceil(box.y + box.height + 8) - y, scale: 1 };
        const snap = async (state) => {
          const { data } = await cdp.sendCommand('Page.captureScreenshot', { format: 'png', clip });
          const png = Buffer.from(data, 'base64');
          const file = `${theme}-${name}-${state}.png`;
          writeFileSync(join(output, file), png);
          return { file, pixels: [png.readUInt32BE(16), png.readUInt32BE(20)] };
        };
        await sleep(200);
        const rest = await read(selector, surface);
        assert.equal(rest.opacity, '0', `${name} idle bevel`);
        assert.equal(rest.x, '', `${name} stale hit point`);
        const states = [{ ...rest, ...await snap('idle') }];
        for (const [side, px, py] of [['left', .15, .25], ['right', .85, .75]]) {
          await move(box.x + box.width * px, box.y + box.height * py);
          await sleep(240);
          const state = await read(selector, surface);
          assert.equal(state.hovering, true, `${name} pointer did not reach control`);
          assert.ok(Math.abs(parseFloat(state.x) - px * 100) <= 5, `${name} ${side}: ${JSON.stringify(state)}`);
          assert.ok(Math.abs(parseFloat(state.y) - py * 100) <= 5, `${name} ${side}: ${JSON.stringify(state)}`);
          assert.equal(state.opacity, '1', `${name} active bevel`);
          assert.equal(state.mask, 'exclude, exclude', `${name} must not cover the centre`);
          assert.match(state.background, /radial-gradient/);
          states.push({ ...state, ...await snap(side) });
        }
        assert.notEqual(states[1].background, states[2].background);
        assert.deepEqual(await rect(selector), box, `${name} hover must not resize or move the button`);
        await away();
        await until(async () => { const state = await read(selector, surface); return state.x === '' && state.opacity === '0'; }, `${name} fades and clears`);
        pointerChecks.push({ theme, name, clip, states });
      }
      await media('reduce');
      await until(() => js("matchMedia('(prefers-reduced-motion: reduce)').matches"), 'reduced motion media');
      const box = await rect('#open-search');
      await move(box.x + box.width * .8, box.y + box.height * .5);
      const reduced = await until(async () => {
        const reading = await read('#open-search');
        return reading.hovering && reading.opacity === '1' && reading;
      }, 'static hover with reduced motion');
      assert.equal(reduced.duration, '0s');
      assert.equal(reduced.x, '');
      assert.equal(reduced.y, '');
      pointerChecks.push({ theme, name: 'reduced-motion', reduced });
    } finally {
      await away();
      await js(`([document.documentElement.dataset.reduced, document.documentElement.dataset.motion] = ${JSON.stringify(previous)})`);
      await media();
    }
  };
  const select = async (tab) => {
    await click(`#recipe-tab-${tab}`);
    assert.equal(await js(`${query(`#recipe-tab-${tab}`)}.getAttribute('aria-selected')`), 'true');
    assert.equal(await js(`${query(`#recipe-panel-${tab}`)}.hidden`), false);
  };
  const theme = async (value) => {
    await click('#open-menu');
    await click('#menu-dialog [data-go="settings"]');
    await until(() => js(`!!${query('#theme')}`), 'theme settings');
    await js(`(() => { const el = ${query('#reduced')}; if (!el.checked) el.click(); })()`);
    await js(`(() => { const el = ${query('#theme')}; el.value = '${value}';
      el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await click('.app-header nav [data-action="continue"]');
    await until(() => js(`!!${query('.recipe-panels')} && document.documentElement.dataset.theme === '${value}'`), `${value} workspace`);
  };

  win.setContentSize(1440, 900);
  await until(() => js("document.body?.dataset.ready === 'true'"), 'startup');
  await cdp.sendCommand('DOM.enable');
  await cdp.sendCommand('CSS.enable');
  await js("document.querySelector('#startup-intro')?.remove()");
  await theme('light');
  await select('reference');
  await capture('light-reference');
  await checkHoverMotion();
  await checkHeaderGlass('light', 'light-search-hover');
  await checkMovingReflection('light');
  await checkGaps();
  await sameGlass('light normal, selected and disabled', coreControls);
  assert.equal(await js(`document.querySelector('#match-engine selectedcontent').textContent.trim()`), 'PARITONE（默认）');
  const pickerTrace = [];
  const picker = `${query('#match-engine')}`;
  await js(`${picker}.focus()`);
  await cdp.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  for (const [key, code, keyCode] of [['ArrowDown', 'ArrowDown', 40], ['ArrowDown', 'ArrowDown', 40], ['Enter', 'Enter', 13]]) {
    for (const type of ['keyDown', 'keyUp'])
      await cdp.sendCommand('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode });
    await sleep(100);
    pickerTrace.push(await js(`({focused:document.activeElement?.id,open:${picker}.matches(':open'),index:${picker}.selectedIndex,active:document.activeElement?.outerHTML.slice(0,200)})`));
  }
  assert.notEqual(await js(`${picker}.selectedIndex`), 0, `Native select keyboard value was not changed: ${JSON.stringify(pickerTrace)}`);
  await cdp.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: false });
  await js(`(() => { const el = ${query('#match-engine')}; el.selectedIndex = 0; el.dispatchEvent(new Event('change', {bubbles:true})); el.blur(); })()`);
  assert.notEqual((await probe('#project-name')).borderTopWidth, '0px', 'Lost the name field edge');
  await select('adjust');
  await capture('light-adjust');
  await checkWorkspaceSwitches('light: disabled intent and the two three-way selectors');
  await select('output');
  await capture('light-output');
  await sameGlass('light export', ['#generate', '#ps-guide', '#download-lut', '#download-preview']);
  assert.equal(await js(`${query('#download-lut')}.disabled`), true);
  await click('#open-recipe-storage');
  assert.equal(await js(`${query('#recipe-storage')}.matches(':modal')`), true);
  assert.match((await probe('#recipe-storage')).backdropFilter, /blur\(4px\)/);
  await sameGlass('recipe dialog', ['#generate', '#recipe-storage .close-button', '#recipe-storage select']);
  await click('#recipe-storage .close-button');
  assert.equal(await js(`${query('#recipe-storage')}.open`), false);

  await click('#open-menu');
  await click('#menu-dialog [data-go="settings"]');
  await until(() => js(`!!${query('input[name="accent-palette"][value="deep-sea"]')}`), 'accent palettes');
  await click('input[name="accent-palette"][value="deep-sea"]');
  await until(() => js(`document.documentElement.dataset.accentPalette === 'deep-sea'`), 'deep sea blue');
  await click('.app-header nav [data-action="continue"]');
  await until(() => js(`!!${query('#recipe-tab-adjust')}`), 'blue workspace');
  await select('adjust');
  await capture('deep-sea-adjust');
  await checkWorkspaceSwitches('deep sea blue: the three controls from the report');
  await click('#open-recipe-slots');
  await until(() => js(`${query('#recipe-slots')}.matches(':popover-open')`), 'recipe A/B opens');
  await sameGlass('recipe A/B popover and trigger', ['#open-recipe-slots', '#recipe-slots [data-slot-action="apply"]', '#recipe-slots [data-slot-action="save"]']);
  await js(`${query('#recipe-slots')}.hidePopover(); document.activeElement.blur()`);

  await theme('dark');
  await select('reference');
  const image = readFileSync(join(root, 'public', 'photography', 'cool-landscape.jpg')).toString('base64');
  await js(`(() => {
    const input = ${query('#reference-file')}, transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.fromBase64('${image}')], 'reference.jpg', { type: 'image/jpeg' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await until(() => js(`${query('#reference-image')}.naturalWidth > 0 && !${query('#reference-image')}.hidden`), 'reference import');
  await capture('dark-reference-loaded');
  await checkHeaderGlass('dark', 'dark-search-hover');
  await checkMovingReflection('dark');
  await sameGlass('dark normal, selected and disabled', coreControls);
  await select('adjust');
  await click('[data-intent="natural"]');
  await until(() => js(`${query('[data-intent="natural"]')}.ariaPressed === 'true'`), 'natural mode selected');
  await capture('dark-natural-adjust');
  await checkWorkspaceSwitches('dark: enabled intent and the two three-way selectors');
  await click('[data-intent="palette"]');
  await select('reference');
  const sourceImage = readFileSync(join(root, 'public', 'photography', 'warm-landscape.jpg')).toString('base64');
  await js(`(() => {
    const input = ${query('#source-file')}, transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.fromBase64('${sourceImage}')], 'source.jpg', { type: 'image/jpeg' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await until(() => js(`!${query('#generate')}.disabled`), 'source import');
  await click('#generate');
  await until(() => js('window.paritoneDiagnostics.stats().session.result && document.querySelector("#result-image").naturalWidth > 0'), 'match with glass controls');
  await capture('dark-photo-comparison');
  await sameGlass('photography and solid backgrounds', ['.photo-badge.original', '.photo-badge.processed', '.compare-handle', '#view-3d']);
  await select('output');
  await capture('dark-output');
  await js('window.paritoneDesktopHost.setInterfaceZoom(100)');
  const display = screen.getPrimaryDisplay();
  win.setPosition(display.workArea.x + 12, display.workArea.y + 12);
  await sleep(325);
  win.setContentSize(960, 540);
  await sleep(325);
  const compact = await js('({width:innerWidth,height:innerHeight,dpr:devicePixelRatio})');
  assert.deepEqual(compact, {width:960,height:540,dpr:1}, `Compact viewport mismatch; native content: ${win.getContentSize()}, minimum: ${win.getMinimumSize()}`);
  await js(`${query('#open-recipe-storage')}.scrollIntoView({block: 'nearest', behavior: 'instant'})`);
  assert(await js(`(() => {
    const el = ${query('#open-recipe-storage')};
    const { x, y, width, height } = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  })()`), 'Storage control is not reachable after scrolling');
  await capture('compact-dark-output');
  await checkGaps();
  assert.deepEqual(rows.at(-1).viewport, [960, 540]);

  for (const [name, value] of [['prefers-reduced-transparency', 'reduce'], ['forced-colors', 'active']]) {
    await cdp.sendCommand('Emulation.setEmulatedMedia', { features: [{ name, value }] });
    assert.equal(await js(`matchMedia('(${name}: ${value})').matches`), true);
    assert.equal(await js(`getComputedStyle(${query('#generate .yzrt-glass-shell')}).display`), 'none');
    if (name === 'prefers-reduced-transparency') {
      assert.equal((await probe('#generate')).backgroundImage, 'none');
      assert.equal((await probe('#generate')).backdropFilter, 'none');
    } else {
      assert.equal((await probe('#generate')).boxShadow, 'none');
      assert.equal((await probe('#generate')).backgroundImage, 'none');
    }
    await capture(name);
  }
  await cdp.sendCommand('Emulation.setEmulatedMedia', { features: [] });
  await js('document.scrollingElement.scrollTop = 0');
  await click('.app-header nav [data-go="referenceArchive"]');
  await until(() => js(`!!${query('.archive-open .read-more .yzrt-glass-shell')}`), 'archive action glass');
  assert.equal(await js(`!!${query('.archive-open > .yzrt-glass-shell')}`), false, 'Archive card must not become a pill');
  win.setContentSize(1440, 900);
  await until(() => js('innerWidth === 1440 && innerHeight === 900'), 'archive viewport');
  await sleep(240);
  await sameGlass('archive action controls', ['.archive-open .read-more', '.archive-card .favorite']);
  const { data: archive } = await cdp.sendCommand('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(output, 'dark-reference-archive.png'), Buffer.from(archive, 'base64'));
  cdp.detach();
  writeFileSync(join(output, 'results.json'), JSON.stringify({ rows, failures, controlChecks, hoverChecks, pointerChecks, gaps }, null, 2));
  assert.equal(failures.length, 0, failures.join('\n'));
  console.log(`Passed ${rows.length} workspace surface checks: ${output}`);
  app.exit(0);
}).catch((error) => {
  writeFileSync(join(output, 'failure.txt'), String(error.stack));
  console.error(output, error);
  app.exit(1);
});
