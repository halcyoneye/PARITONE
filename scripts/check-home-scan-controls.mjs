// Run with Electron after building. All input and saved projects stay in a disposable profile.
import assert from 'node:assert/strict';
import {evaluateDesktop} from './lib/desktop-probe.mjs';
import { app, BrowserWindow } from 'electron';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const appRoot = resolve(root, process.argv.find(arg => arg.startsWith('--app-root='))?.slice(11) || '.');
const base = join(root, '.build', 'home-scan-check');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const report = { checks: [], captures: [] };
app.setPath('userData', join(output, 'profile'));
app.on('browser-window-created', (_, win) => {
  win.setSkipTaskbar(true);
  win.setPosition(-16000, -16000);
  win.webContents.setBackgroundThrottling(false);
  win.setIgnoreMouseEvents(true);
  win.show = () => win.showInactive();
  win.focus = () => {};
});

async function wait(read, label) {
  for (let i = 0; i < 320; i++) {
    const result = await read();
    if (result) return result;
    await sleep(32);
  }
  throw Error(`Timed out: ${label}`);
}

await import(pathToFileURL(join(appRoot, 'desktop', 'main.mjs')).href);

async function run() {
  await app.whenReady();
  const win = await wait(() => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/index.html')), 'home window');
  const wc = win.webContents;
  const js = code => evaluateDesktop(wc,code);
  wc.debugger.attach('1.3');
  const cdp = (method, params = {}) => wc.debugger.sendCommand(method, params);
  const until = (code, label) => wait(() => js(code), label);
  const query = selector => `document.querySelector(${JSON.stringify(selector)})`;
  const click = selector => js(`${query(selector)}.click()`);
  const focus = selector => js(`${query(selector)}.focus()`);
  const active = () => js('document.activeElement.id');
  const rect = selector => js(`${query(selector)}.getBoundingClientRect().toJSON()`);
  const scrollTo = selector => js(`${query(selector)}.scrollIntoView({block:'center'})`);
  const mode = 'paritoneDiagnostics.stats().mode';
  const scene = 'paritoneDiagnostics.stats().scene';
  const state = () => js(`(({ offset, anchor, paused, speed, running, velocity, geometry, blocked }) => ({ offset, anchor, paused, speed, running, velocity, geometry, blocked }))(${scene})`);
  const mouse = (type, x, y, options = {}) => cdp('Input.dispatchMouseEvent', { type, x, y, ...options });
  const point = r => [r.x + r.width / 2, r.y + r.height / 2];
  const frame = () => js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  const move = async ([x, y], buttons = 0) => {
    await mouse('mouseMoved', x, y, { buttons, button:buttons===1?'left':'none' });
    // Chromium may defer mouse moves to a compositor frame.
    await frame();
  };
  const press = async p => {
    await move(p);
    await mouse('mousePressed', ...p, { button: 'left', buttons: 1, clickCount: 1 });
  };
  const release = ([x, y]) => mouse('mouseReleased', x, y, { button: 'left', buttons: 0, clickCount: 1 });
  const tap = async p => { await press(p); await release(p); };
  const key = async (key, code, vk, modifiers = 0) => {
    const params = { key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers };
    await cdp('Input.dispatchKeyEvent', key === 'Enter'
      ? { type: 'keyDown', text: '\r', unmodifiedText: '\r', ...params }
      : { type: 'rawKeyDown', ...params });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
  };
  const right = () => key('ArrowRight', 'ArrowRight', 39);
  const end = () => key('End', 'End', 35);
  const homeKey = () => key('Home', 'Home', 36);
  const space = () => key(' ', 'Space', 32);
  const tab = () => key('Tab', 'Tab', 9);
  const thumb = '#home-pause', range = '#home-speed', prev = '#home-previous', next = '#home-next';
  const thumbPoint = async () => { await sleep(160); return point(await rect(thumb)); };
  const speedIs = async speed => assert.equal((await state()).speed, speed);
  const ensurePaused = async () => { if (!(await state()).paused) await click(thumb); };
  async function setField(selector, value) {
    await js(`(() => { const el = ${query(selector)}; el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('change', {bubbles:true})); })()`);
  }
  async function settings() {
    await click('#open-menu');
    await click('#menu-dialog [data-go="settings"]');
    await until(`!!${query('#reduced')}`, 'settings');
  }
  async function home() {
    await click('.app-header .brand');
    await until(`${mode} === 'archiveHome' && !${query('#home')}.hidden && !!${scene}`, 'home');
  }

  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await until(`document.body.dataset.ready === 'true' && !!${scene} && !${query('#startup-intro')}`, 'home ready');
  // Existing background harness convention: exercise renderer focus without activating the host window.
  await js(`window.__scanCheckFocused = true; Object.defineProperty(document, 'hasFocus', { configurable:true, value:() => window.__scanCheckFocused }); window.dispatchEvent(new Event('focus'));`);
  await until(`${scene}.running`, 'initial playback');

  const box = '.scan-transport-controls';
  const trackSel = '.scan-speed-track', marksSel = '.scan-speed-marks';
  const toTop = () => js(`window.scrollTo({top:0, left:0, behavior:'instant'})`);
  const toBottom = () => js(`window.scrollTo({top:document.scrollingElement.scrollHeight, left:0, behavior:'instant'})`);
  const reveal = () => js(`(() => {
    const knob = ${query(thumb)};
    return ['::before', '::after'].map(p => Number(getComputedStyle(knob, p).opacity)).concat(
      [...knob.querySelectorAll('svg')].some(svg => getComputedStyle(svg).display !== 'none' && Number(getComputedStyle(svg).opacity) === 1));
  })()`);
  async function assertReveal(expected, label) {
    await wait(async () => JSON.stringify(await reveal()) === JSON.stringify(expected), label);
  }
  const atRest = () => assertReveal([1, 0, false], 'only the dot is visible at rest');
  const tickScales = () => js(`Array.from(${query(marksSel)}.children, tick =>
    new DOMMatrixReadOnly(getComputedStyle(tick, '::before').transform).m22)`);
  const arrowOffset = selector => js(`new DOMMatrixReadOnly(getComputedStyle(${query(`${selector} svg`)}).transform).m41`);
  const glyphOpacity = name => js(`Number(getComputedStyle(${query(`${thumb} .icon-tabler-player-${name}`)}).opacity)`);
  const assertGlyph = (on, off) => wait(async () => await glyphOpacity(on) === 1 && await glyphOpacity(off) === 0, `${on} glyph settled`);
  async function layout() {
    return js(`(() => {
      const get = selector => document.querySelector(selector);
      const box = selector => get(selector).getBoundingClientRect().toJSON();
      const hit = selector => {
        const r = box(selector);
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest(selector) === get(selector);
      };
      return {
        css: [innerWidth, innerHeight], dpr: devicePixelRatio, scroll: [scrollX, scrollY], theme: document.documentElement.dataset.theme,
        headerBottom: box('.app-header').bottom,
        maxScroll: document.scrollingElement.scrollHeight - document.scrollingElement.clientHeight,
        inFooter: get('${box}').parentElement === get('.transport'),
        controls: box('${box}'), knob: box('${thumb}'),
        previous: box('${prev}'), next: box('${next}'), belt: box('.belt'), badge: box('.badge'),
        photo: box('.cards .card'),
        hint: box('#home-status'), footer: box('.transport'), stage: box('.stage'),
        hit: ['${prev}', '${thumb}', '${next}'].map(hit),
      };
    })()`);
  }
  function assertPlacement(info, name) {
    const { controls, inFooter, photo, hint, footer, stage } = info;
    assert(inFooter && Math.abs(controls.left - footer.left) <= 1, `${name}: original footer position`);
    assert(controls.top >= footer.top && controls.bottom <= footer.bottom, `${name}: contained in footer`);
    assert(controls.top > photo.bottom, `${name}: below photo (${controls.top}, ${photo.bottom})`);
    assert(hint.top >= footer.top && hint.bottom <= footer.bottom && Math.abs(stage.bottom - footer.bottom - 16) <= 1, `${name}: bottom hint`);
    assert(hint.left >= controls.right, `${name}: hint does not overlap controls`);
  }
  async function capture(name, requested, view) {
    await frame();
    const info = await layout();
    assertPlacement(info, name);
    if (view === 'first') assert.deepEqual(info.scroll, [0, 0], `${name}: first viewport, no scrolling`);
    if (view === 'bottom') assert(Math.abs(info.scroll[1] - info.maxScroll) <= 1, `${name}: page scrolled to its bottom`);
    const { controls, hit, css, headerBottom } = info;
    const visible = controls.left >= 0 && controls.right <= css[0] && controls.top >= headerBottom && controls.bottom <= css[1];
    if (view !== 'first' || requested[0] === 1600) {
      assert(visible, `${name}: complete control bounds`);
      assert(hit.every(Boolean), `${name}: all three controls hit-test (${hit})`);
    }
    const image = await wc.capturePage();
    writeFileSync(join(output, `${name}.png`), image.toPNG());
    report.captures.push({ name, requested, view, visible, ...info, pixels: image.getSize(),
      exact: css.every((n, i) => n === requested[i]) });
  }
  async function resizeTo(width, height) {
    win.setContentSize(width, height);
    for (let i = 0; i < 3; i++) {
      await sleep(160);
      const css = await js('[innerWidth, innerHeight]');
      const dx = width - css[0], dy = height - css[1];
      if (!dx && !dy) return;
      const [w, h] = win.getSize();
      win.setSize(w + dx, h + dy);
    }
    await sleep(160);
  }
  for (const theme of ['light', 'dark']) {
    await settings();
    await setField('#theme', theme);
    await setField('#interface-zoom', '100');
    await home();
    await until(`document.documentElement.dataset.interfaceZoom === '100' && document.documentElement.dataset.theme === '${theme}'`, 'fixed scale and theme');
    for (const size of [[1600, 900], [1280, 720], [960, 540]]) {
      await resizeTo(...size);
      await toTop();
      await move([6, 6]);
      await atRest();
      assert((await tickScales()).every(n => n === 1));
      await until(`${scene}.running`, 'playing capture');
      await capture(`${theme}-${size.join('x')}-first`, size, 'first');
      if (size[0] !== 1600) {
        await toBottom();
        await capture(`${theme}-${size.join('x')}-bottom`, size, 'bottom');
      }
      if (size[0] === 1280) {
        const center = await thumbPoint();
        await move(center);
        await assertReveal([0, 1, true], 'hover reveals the circle and pause icon');
        await assertGlyph('pause', 'play');
        await wait(async () => (await tickScales())[5] === 1.5, 'default mark rises on hover');
        assert((await tickScales()).every((n, i) => i === 5 || n === 1), 'only the nearby mark should rise');
        await capture(`${theme}-1280x720-hover`, size, 'bottom');
        await tap(center);
        assert((await state()).paused);
        await assertGlyph('play', 'pause');
        await assertReveal([0, 1, true], 'paused hover settles on the play icon');
        await capture(`${theme}-1280x720-paused-hover`, size, 'bottom');
        await press(center);
        await move([center[0] + 13, center[1]], 1);
        await assertReveal([1, 0, false], 'drag shows the tracking dot instead of a play button');
        const scales = await tickScales();
        assert.deepEqual(scales.flatMap((scale, i) => scale > 1 ? [i] : []), [6, 7], 'in-between feedback is split across the nearest two marks');
        assert(Math.abs(scales[6] + scales[7] - 2.5) < .01, 'nearby marks share one continuous highlight');
        await capture(`${theme}-1280x720-drag`, size, 'bottom');
        await move(center, 1);
        await release(center);
        await speedIs(1);
        assert((await state()).paused);
        await move([6, 6]);
        await atRest();
        await wait(async () => (await tickScales()).every(n => n === 1), 'marks settle on pointer leave');
        await capture(`${theme}-1280x720-paused-rest`, size, 'bottom');
        await move(point(await rect(prev)));
        await wait(async () => await arrowOffset(prev) === -1.5, 'previous arrow nudges left');
        assert.equal(await arrowOffset(next), 0);
        await move(point(await rect(next)));
        await wait(async () => await arrowOffset(next) === 1.5 && await arrowOffset(prev) === 0, 'next arrow alone nudges right');
        await capture(`${theme}-1280x720-next-hover`, size, 'bottom');
        await move([6, 6]);
        await click(thumb);
      }
    }
  }
  report.checks.push('light/dark first view and short-window footer; quiet rest, nearby tick feedback, glyph transition, arrow nudge, drag, and paused states');
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
  await focus(prev);
  await tab();
  assert.equal(await active(), 'home-speed');
  assert(await js(`${query(range)}.matches(':focus-visible')`));
  await frame();
  await toBottom();
  await capture('forced-colors-emulated-keyboard', [960, 540], 'bottom');
  await cdp('Emulation.setEmulatedMedia', { features: [] });

  // Vary both dimensions with the same instance and a focused knob.
  await ensurePaused();
  await right();
  await speedIs(1.05);
  await tab();
  assert.equal(await active(), 'home-pause');
  await assertReveal([0, 1, true], 'keyboard focus reveals the play control');
  await frame();
  await toBottom();
  await capture('dark-960x540-keyboard', [960, 540], 'bottom');
  const anchorBeforeResize = (await state()).anchor;
  await js(`window.__scanCheckKnob = ${query(thumb)}`);
  const resizeCases = [];
  for (const [width, height] of [[1600, 900], [1040, 900], [1600, 900], [1280, 740], [960, 540], [1600, 900]]) {
    await resizeTo(width, height);
    const info = await layout();
    assertPlacement(info, `${width}x${height}`);
    assert(await js(`window.__scanCheckKnob === ${query(thumb)} && document.activeElement === window.__scanCheckKnob`));
    await speedIs(1.05);
    const s = await state();
    assert(s.paused && !s.running);
    assert.equal(s.anchor.id, anchorBeforeResize.id);
    assert(Math.abs(s.anchor.progress - anchorBeforeResize.progress) < .001);
    resizeCases.push({ requested: [width, height], actual: info.css, inFooter: info.inFooter });
  }
  report.checks.push({ resizeCases, retained: 'same node, focus, speed, pause and scan anchor' });
  await focus(range);
  await key('ArrowLeft', 'ArrowLeft', 37);
  await click(thumb);
  await scrollTo('.scan-transport-controls');
  assert.equal(await js(`${query('.scan-transport-controls')}.textContent.trim()`), '');
  assert.equal((await rect(box)).width, 176);
  assert.equal((await rect(thumb)).width, 24);
  assert.equal((await rect(prev)).width, 28);
  assert.equal((await rect(next)).width, 28);
  await speedIs(1);
  await until(`${scene}.anchor.progress > .12 && ${scene}.anchor.progress < .95`, 'mid-scan pause point');
  await tap(await thumbPoint());
  const frozen = await state();
  assert(frozen.paused && !frozen.running && frozen.velocity === 0);
  await sleep(550);
  assert.deepEqual(await state(), frozen);
  await tap(await thumbPoint());
  await wait(async () => (await state()).offset < frozen.offset, 'resume from frozen offset');
  await tap(await thumbPoint());
  assert((await state()).paused);
  report.checks.push('trusted pointer click pauses mid-scan and resumes; offset and progress frozen for 550ms');

  const rulerRect = await rect(trackSel);
  const mark = await rect(`${marksSel} .scan-speed-default`);
  const style = await js(`(() => {
    const knob = ${query(thumb)}, dot = getComputedStyle(knob, '::before');
    return { dot: parseFloat(dot.width), clip: getComputedStyle(knob).clipPath,
      tickCount: ${query(marksSel)}.children.length, icon: parseFloat(getComputedStyle(knob.querySelector('.icon-tabler-player-play')).width) };
  })()`);
  const knobAtDefault = await rect(thumb);
  assert.equal(knobAtDefault.height, 24);
  assert.equal(rulerRect.width, 84);
  assert.equal(style.dot, 6);
  assert.equal(style.icon, 10);
  assert.equal(style.tickCount, 11);
  assert.match(style.clip, /^circle\(50%/);
  assert(mark.top > knobAtDefault.bottom);
  assert.equal(mark.height, 7);
  assert.equal((await rect(`${marksSel} i:nth-child(2)`)).height, 4);
  assert.equal((await rect(`${marksSel} i:first-child`)).height, 5);
  assert.equal((await rect(`${marksSel} i:last-child`)).height, 5);
  assert.equal((await rect(`${marksSel} i:nth-child(2)`)).bottom, mark.bottom);
  const expectedAt = x => Math.max(10, Math.min(30, Math.round(10 + 20 * (x - rulerRect.left) / rulerRect.width))) / 20;
  const setKnobSpeed = async speed => {
    await focus(range);
    if (speed === 1.5) await end();
    else {
      await homeKey();
      if (speed === 1) for (let i = 0; i < 10; i++) await right();
    }
    await speedIs(speed);
    return thumbPoint();
  };
  const add = ([x, y], dx, dy) => [x + dx, y + dy];
  for (const speed of [.5, 1, 1.5]) {
    const direction = speed === 1.5 ? -1 : 1;
    const center = await setKnobSpeed(speed);
    await tap(center);
    assert(!(await state()).paused, 'center resumes');
    await tap(add(center, direction * 9, 5));
    assert((await state()).paused, 'inside edge pauses');
    await speedIs(speed);
    const subThreshold = add(center, direction * 4, 0);
    await press(center);
    await move(subThreshold, 1);
    await release(subThreshold);
    assert(!(await state()).paused, '4px still toggles when released inside');
    await tap(center);
    const inside = add(center, direction * 9, 6);
    const outside = add(center, direction * 12, 6);
    await press(inside);
    await move(outside, 1);
    await release(outside);
    assert((await state()).paused, 'circle press released outside must do nothing');
    await speedIs(speed);

    for (const [dx, dy] of [[direction * 11, 7], [11, 11], [-11, 11], [11, -11], [-11, -11], [direction * 8.4, 17]]) {
      const target = add(await setKnobSpeed(speed), dx, dy);
      assert(await js(`document.elementFromPoint(${target[0]},${target[1]}).closest('.scan-speed') !== null && !document.elementFromPoint(${target[0]},${target[1]}).closest('${thumb}')`), `ruler hit: ${speed}, ${dx}, ${dy}`);
      await tap(target);
      assert((await state()).paused, 'outside hits must not toggle');
      await speedIs(expectedAt(target[0]));
    }
  }
  await setKnobSpeed(1);
  const dragGate = await thumbPoint();
  await js(`window.__scanCheckDrag = [];
    window.__scanCheckEvents = ['pointerdown','pointermove','pointerup','pointercancel','gotpointercapture','lostpointercapture','blur'];
    window.__scanCheckRecord = ({type,target,clientX,clientY,buttons,pointerId,eventPhase}) => {
      const ruler = ${query('.scan-speed')}, knob = ${query(thumb)};
      window.__scanCheckDrag.push({type,target:target?.id || target?.className,clientX,clientY,buttons,pointerId,eventPhase,
        dragging:ruler.dataset.dragging, captured:ruler.hasPointerCapture(pointerId || 1), knob:knob.className,
        css:getComputedStyle(knob).transitionProperty, speed:${query(range)}.value});
    };
    for (const type of window.__scanCheckEvents) for (const capture of [true,false]) window.addEventListener(type, window.__scanCheckRecord, capture);`);
  await press(dragGate);
  // Stay past 5 CSS px after native pixel rounding at fractional DPR.
  await move(add(dragGate, 6, 0), 1);
  assert.equal(await js(`getComputedStyle(${query(thumb)}).transitionProperty`), 'none', JSON.stringify(await js('window.__scanCheckDrag')));
  assert(Math.abs((await thumbPoint())[0] - (dragGate[0] + 6)) < 1, 'drag marker follows the unrounded pointer');
  await speedIs(1.05);
  await release(add(dragGate, 6, 0));
  assert(Math.abs((await thumbPoint())[0] - (dragGate[0] + 4.2)) < .2, 'marker eases to the selected speed step');
  await setKnobSpeed(1);
  await js(`for (const type of window.__scanCheckEvents) for (const capture of [true,false]) window.removeEventListener(type, window.__scanCheckRecord, capture);`);
  await press(dragGate);
  await move(add(dragGate, 6, 0), 1);
  await move(dragGate, 1);
  await release(dragGate);
  await speedIs(1);
  assert((await state()).paused, 'crossing the threshold starts drag and cannot toggle');
  await press(dragGate);
  await move(add(dragGate, 2, 14), 1);
  await release(dragGate);
  await speedIs(1);
  assert((await state()).paused, 'vertical gesture is not a tap');
  await js(`${query('.scan-speed')}.addEventListener('pointerdown', event => window.__scanCheckPointer = event.pointerId, {once:true})`);
  await press(dragGate);
  await js(`${query('.scan-speed')}.dispatchEvent(new PointerEvent('pointercancel', {pointerId:window.__scanCheckPointer,bubbles:true}))`);
  await release(dragGate);
  assert((await state()).paused, 'cancelled tap must not activate');
  await speedIs(1);
  report.checks.push('6px dot, 24px circular activation and visible center tick; trusted center, edge, corner, neighboring tick and outside release at minimum, default and maximum; continuous drag, snap, vertical and pointer cancellation');

  const p = await thumbPoint();
  await press(p);
  await sleep(250);
  assert((await state()).paused, 'holding does not toggle');
  await move([p[0] + 48, p[1]], 1);
  assert((await state()).speed > 1);
  await move(p, 1);
  await release(p);
  await speedIs(1);
  assert((await state()).paused, 'returning to drag origin must not toggle');
  const again = await thumbPoint();
  await move(again);
  await press(again);
  await move([again[0] + 28, again[1]], 1);
  assert((await state()).speed > 1, 'second drag must start');
  await move([again[0] + 240, again[1]], 1);
  await release([again[0] + 240, again[1]]);
  await speedIs(1.5);
  assert((await state()).paused);
  const edge = await thumbPoint();
  await press(edge);
  await move([edge[0] - 35, edge[1]], 1);
  const cancelledSpeed = (await state()).speed;
  await js(`window.__scanCheckFocused = false; window.dispatchEvent(new Event('blur'));`);
  await release([edge[0] - 60, edge[1]]);
  assert((await state()).paused);
  await speedIs(cancelledSpeed);
  await js(`window.__scanCheckFocused = true; window.dispatchEvent(new Event('focus'));`);
  const track = await rect('.scan-speed-track');
  await tap([track.left + 1, track.top + 20]);
  await speedIs(.5);
  const wheel = delta => js(`(() => {const e=new WheelEvent('wheel',{deltaY:${delta},cancelable:true}); ${query('.scan-speed')}.dispatchEvent(e); return e.defaultPrevented;})()`);
  assert.equal(await wheel(80), false);
  assert.equal(await wheel(-20), true);
  await speedIs(.5);
  assert.equal(await wheel(-20), true);
  await speedIs(.55);
  report.checks.push('held press, drag back, drag outside, blur cancellation, track click and wheel boundary');

  await focus(prev);
  await tab();
  assert.equal(await active(), 'home-speed');
  await right();
  await speedIs(.6);
  await end();
  await speedIs(1.5);
  assert.equal(await wheel(-80), false);
  await tab();
  assert.equal(await active(), 'home-pause');
  await space();
  assert(!(await state()).paused);
  await key('Enter', 'Enter', 13);
  assert((await state()).paused);
  await tab();
  assert.equal(await active(), 'home-next');
  await tab();
  assert.notEqual(await active(), 'home-next');
  const { nodes } = await cdp('Accessibility.getFullAXTree');
  const axSpeed = nodes.find(n => n.role?.value === 'slider' && n.name?.value === '传送带速度');
  assert(axSpeed, 'speed slider must be present in the accessibility tree');
  assert.equal(axSpeed.value?.value, 1.5, JSON.stringify(axSpeed));
  assert.match(axSpeed.description?.value ?? '', /1\.50 倍/);
  for (const name of ['上一张照片', '下一张照片', '继续展示'])
    assert(nodes.some(n => n.role?.value === 'button' && n.name?.value === name), name);
  report.checks.push('native Tab ordering, range keyboard steps, Space/Enter, and Chromium accessibility tree');

  await move([6, 6]);
  const velocities = [];
  for (const [expected, select] of [[.5, homeKey], [1, async () => { await homeKey(); for (let i = 0; i < 10; i++) await right(); }], [1.5, end]]) {
    await focus(range);
    await select();
    await speedIs(expected);
    await click(thumb);
    const measured = await wait(async () => {
      const s = await state();
      return s.running && Math.abs(-s.velocity * 6 / s.geometry.width - expected) < .02 && s;
    }, `stable ${expected}x`);
    velocities.push({ expected, measured: -measured.velocity * 6 / measured.geometry.width });
    await click(thumb);
  }
  const initialId = (await state()).anchor.id;
  await click(prev);
  assert.notEqual((await state()).anchor.id, initialId);
  await click(next);
  assert.equal((await state()).anchor.id, initialId);
  assert((await state()).paused);
  await click(thumb);
  await click(next);
  assert((await state()).running && !(await state()).paused);
  await speedIs(1.5);
  report.checks.push({ velocities, browse: 'previous/next cycle while paused and playing' });

  await click('#open-menu');
  await until(`${scene}.blocked && !${scene}.running`, 'menu stops playback');
  await click('#menu-dialog [data-close]');
  await until(`${scene}.running`, 'menu close resumes playback');
  await ensurePaused();
  await settings();
  await click('#reduced');
  await home();
  await until(`${scene}.reduced && ${scene}.staticBrowse`, 'reduced static state');
  assert(await js(`${query(range)}.disabled && ${query(thumb)}.disabled && !${query(next)}.disabled`));
  await toBottom();
  await move(point(await rect(next)));
  assert.equal(await arrowOffset(next), 0, 'no decorative arrow motion in the reduced-motion setting');
  assert((await tickScales()).every(n => n === 1));
  const staticId = (await state()).anchor.id;
  await click(next);
  assert.notEqual((await state()).anchor.id, staticId);
  await settings();
  await click('#reduced');
  await home();
  await until(`!${scene}.reduced && ${scene}.paused && !${query(thumb)}.disabled`, 'restored manual pause');
  await speedIs(1.5);
  report.checks.push('menu, blur and reduced-motion round trip preserve manual transport settings');

  // Pick a real homepage example, save a project using the bundled JPEG, then reopen it from home.
  const card = `#home .card[data-scan-instance="${(await state()).anchor.index}"]`;
  await click(card);
  await until(`!!${query('.confirm-dialog[open] button[value="reference"]')}`, 'confirm homepage reference');
  await click('.confirm-dialog[open] button[value="reference"]');
  await until(`${mode} === 'matchWorkspace' && paritoneDiagnostics.stats().session.reference`, 'home example imported as reference');
  const { root: documentRoot } = await cdp('DOM.getDocument');
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: documentRoot.nodeId, selector: '#source-file' });
  await cdp('DOM.setFileInputFiles', { nodeId, files: [join(root, 'public', 'fusion', 'source.jpg')] });
  await until(`paritoneDiagnostics.stats().session.source && !${query('#save-project')}.disabled`, 'JPEG ready to save');
  await click('#save-project');
  const saved = await until(`paritoneDiagnostics.stats().session.id && !paritoneDiagnostics.stats().session.dirty && paritoneDiagnostics.stats().session.id`, 'saved project');
  await settings();
  await click('#home-project-photos');
  await home();
  await until(`${query('#home-status')}.textContent.includes('最近项目') && ${scene}.anchor.id === ${JSON.stringify(saved)}`, 'recent project on homepage');
  assert(await js(`${query(prev)}.disabled && ${query(next)}.disabled`));
  assert((await state()).paused);
  await speedIs(1.5);
  await click('#home .card');
  await until(`${mode} === 'matchWorkspace' && paritoneDiagnostics.stats().session.id === ${JSON.stringify(saved)}`, 'recent project opened from homepage');
  report.checks.push('real example photo import, saved recent project, disabled single-project arrows, state preserved across source changes');

  // The six-slot belt repeats the first project when there are five summaries.
  await js(`new Promise((resolve, reject) => {
    const open = indexedDB.open('paritone');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('summaries', 'readwrite');
      const store = tx.objectStore('summaries');
      const get = store.get(${JSON.stringify(saved)});
      get.onsuccess = () => {
        for (let i = 1; i <= 4; i++) store.put({ ...get.result, id:'scan-check-'+i, name:'Scan fixture '+i, updatedAt:get.result.updatedAt-i });
      };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  })`);
  // Direct fixture inserts bypass repository notifications. Use a real save
  // to invalidate the list instead of relying on navigation to re-read it.
  await js(`(() => {const name = ${query('#project-name')}; name.value = 'Scan check saved'; name.dispatchEvent(new Event('input', {bubbles:true}));})()`);
  await until(`!${query('#save-project')}.disabled`, 'dirty project can be saved');
  await click('#save-project');
  await until(`!paritoneDiagnostics.stats().session.dirty`, 'saved project invalidates home');
  await home();
  await until(`${scene}.cards[4]?.id === 'scan-check-4' && !${query(prev)}.disabled`, 'repeated boundary fixture');
  assert.equal((await state()).anchor.index, 0);
  await click(prev);
  assert.equal((await state()).anchor.id, 'scan-check-4', 'previous skips repeated copy at the end');
  await click(next);
  assert.equal((await state()).anchor.index, 5);
  await click(next);
  assert.equal((await state()).anchor.id, 'scan-check-1', 'next skips repeated copy at the start');
  assert((await state()).paused);
  await speedIs(1.5);
  report.checks.push('both directions skip a duplicate project copy across the loop boundary');

}

void run().then(() => {
  report.status = 'PASS';
  writeFileSync(join(output, 'results.json'), JSON.stringify(report, null, 2));
  console.log(`PASS: ${report.checks.length} check groups, ${report.captures.length} captures: ${output}`);
  app.exit(0);
}, error => {
  report.status = 'FAIL';
  report.error = error?.stack || String(error);
  writeFileSync(join(output, 'results.json'), JSON.stringify(report, null, 2));
  console.error(error, output);
  app.exit(1);
});
