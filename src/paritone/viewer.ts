import { syncControlField } from "./control-fields";
import { controlIcon } from "./control-icons";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { $, escapeHtml as e } from "./dom";
import { MatchSession } from "./session";
import type { Preferences } from "./preferences";
import { PHOTO_IDENTITIES } from "./presentation-state";
import { GLASS_HEIGHT, GLASS_WIDTH, makeViewerGlass } from "./viewer-glass";

const DEFAULT_SPREAD = 0.65;
const HOME_CAMERA = new T.Vector3(5.6, 3.4, 11.4);
const SLOT_X = -2.32, SLOT_Y = -0.38, SLOT_Z = 2.72, SLOT_TILT = 0.034;
const STACK_GAP = 0.075;

export function mountViewer(
  host: HTMLElement,
  session: MatchSession,
  prefs: Preferences,
  back: () => void,
) {
  host.innerHTML = `<section class="viewer page"><div class="page-heading"><div><span class="eyebrow">THE RELATION / IN THREE DIMENSIONS</span><h1>Layers of <em>feeling.</em></h1><p>${e(session.state.name)}</p></div><button class="pill secondary" id="viewer-back">返回工作区 ${controlIcon("left", true)}</button></div><div class="viewer-grid"><div class="viewer-stage"><div id="model-canvas" aria-label="三维色彩项目，可拖动旋转和滚轮缩放"></div><div class="viewer-caption"><span>拖动旋转 · 滚轮缩放</span><em>Three frames. One connection.</em></div><div class="viewer-loading">正在建立三维视图…</div></div><aside class="viewer-controls"><span class="eyebrow">YOUR COLOR RELATION</span><h2>一层一层，<br>看见色彩关系。</h2><p class="viewer-lead">可选查看：把原图、仿色结果和参考照片放在同一空间中比较。</p><div class="layer-list">${[
    ["source", PHOTO_IDENTITIES.source.number, PHOTO_IDENTITIES.source.label],
    ["result", PHOTO_IDENTITIES.result.number, PHOTO_IDENTITIES.result.label],
    ["reference", PHOTO_IDENTITIES.reference.number, PHOTO_IDENTITIES.reference.label],
  ]
    .map(
      ([id, n, title]) =>
        `<button data-layer="${id}" aria-pressed="false"><span>${n}</span><strong>${title}</strong><small>${id.toUpperCase()}</small></button>`,
    )
    .join(
      "",
    )}</div><label class="parameter">展开层次 <output id="explode-value">65</output><input id="explode" type="range" min="0" max="100" value="65" aria-label="展开层次"></label><label class="setting-row"><span>缓慢旋转</span><input id="spin" type="checkbox" ${prefs.reduced ? "disabled" : ""}></label><button class="pill" id="reset-view">重置视角 ${controlIcon("refresh", true)}</button><p class="viewer-note">三层分别呈现原图、仿色结果和参考照片。这里用于观察色彩关系，不影响直接导出 LUT。</p></aside></div></section>`;
  host
    .querySelector<HTMLButtonElement>("#reset-view")
    ?.classList.add("secondary");
  const controlsPanel = $(".viewer-controls", host);
  $("h2", controlsPanel).textContent = "照片图层";
  const empty = document.createElement("div");
  empty.className = "viewer-empty";
  empty.innerHTML =
    '<h2>先从一张照片开始。</h2><p>返回工作区导入原图与参考照片，<br>即可在这里比较色彩关系。</p>';
  $(".viewer-stage", host).append(empty);
  const caption = $<HTMLElement>(".viewer-caption", host);
  const syncAvailability = (s = session.state) => {
    const available: Record<string, boolean> = {
      source: Boolean(s.source),
      result: Boolean(s.result),
      reference: Boolean(s.reference),
    };
    for (const [id, present] of Object.entries(available)) {
      const button = $<HTMLButtonElement>(`[data-layer="${id}"]`, controlsPanel);
      if (!button) continue;
      button.disabled = !present;
      if (!present) button.setAttribute("aria-pressed", "false");
    }
    const spinInput = $<HTMLInputElement>("#spin", host);
    spinInput.title = prefs.reduced ? "减少动态效果已开启，缓慢旋转不可用" : Object.values(available).some(Boolean) ? "自动缓慢旋转照片图层" : "导入照片后可用";
    const layerCount = Object.values(available).filter(Boolean).length;
    controlsPanel.classList.toggle("is-single", layerCount === 1);
    controlsPanel.classList.toggle("is-empty", layerCount === 0);
    $<HTMLButtonElement>("#explode", host).disabled = layerCount < 2;
    $<HTMLButtonElement>("#spin", host).disabled = layerCount === 0 || prefs.reduced;
    $<HTMLButtonElement>("#reset-view", host).disabled = layerCount === 0;
    caption.hidden = layerCount < 3;
    empty.hidden = layerCount > 0;
    $("h2", controlsPanel).textContent =
      layerCount === 0 ? "还没有照片图层" : "照片图层";
    $<HTMLElement>(".page-heading p", host).textContent =
      s.name?.trim() || "未命名色彩研究";
  };
  syncAvailability();
  const help = document.createElement("dialog");
  help.className = "recipe-dialog";
  help.setAttribute("aria-labelledby", "viewer-help-title");
  help.innerHTML = `<header class="detail-head"><h2 id="viewer-help-title">查看色彩关系</h2><button class="close-button" aria-label="关闭查看器说明">${controlIcon("close", true)}</button></header><div class="dialog-content"></div>`;
  $(".dialog-content", help).append($(".viewer-lead", host), $(".viewer-note", host));
  host.append(help);
  const helpButton = document.createElement("button");
  helpButton.className = "text viewer-help";
  helpButton.innerHTML = "查看器操作说明 " + controlIcon("external", true);
  helpButton.setAttribute("aria-haspopup", "dialog");
  controlsPanel.append(helpButton);
  helpButton.addEventListener("click", () => help.showModal());
  $(".close-button", help).addEventListener("click", () => help.close());
  const viewerActions = document.createElement("div");
  viewerActions.className = "viewer-actions";
  viewerActions.append($(".setting-row", controlsPanel), $("#reset-view", controlsPanel));
  helpButton.before(viewerActions);
  const container = $("#model-canvas", host),
    abort = new AbortController();
  let disposed = false,
    lost = false,
    frame = 0,
    last = 0,
    spin = false,
    target = DEFAULT_SPREAD,
    current = DEFAULT_SPREAD,
    dragging = false;
  let textureEpoch = 0;
  let renderedFrames = 0;
  let noticeBeforeContextLoss: { hidden: boolean; text: string } | null = null;
  const renderer = new T.WebGLRenderer({
    alpha: true,
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(
    Math.min(
      devicePixelRatio,
      prefs.quality === "high" ? 2 : prefs.quality === "low" ? 1 : 1.5,
    ),
  );
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  container.append(renderer.domElement);
  renderer.domElement.tabIndex = 0;
  renderer.domElement.setAttribute("role", "img");
  renderer.domElement.setAttribute("aria-label", "三维色彩关系，可交互");
  const keyboardHint = document.createElement("p");
  keyboardHint.id = "viewer-keyboard-hint";
  keyboardHint.className = "viewer-keyboard-hint";
  keyboardHint.textContent = "方向键旋转 · + / − 缩放 · Home 复位";
  controlsPanel.append(keyboardHint);
  renderer.domElement.setAttribute("aria-describedby", keyboardHint.id);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(34, 1, 0.1, 100),
    group = new T.Group();
  camera.position.copy(HOME_CAMERA);
  scene.add(group);
  const pmrem = new T.PMREMGenerator(renderer),
    room = new RoomEnvironment();
  let environment = pmrem.fromScene(room, 0.04);
  scene.environment = environment.texture;
  room.dispose();
  pmrem.dispose();
  scene.add(new T.HemisphereLight(0xffffff, 0x8a9097, 1.25));
  const light = new T.DirectionalLight(0xffffff, 2.2);
  light.position.set(-4, 6, 7);
  scene.add(light);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.09;
  controls.minDistance = 5;
  controls.maxDistance = 24;
  controls.enablePan = false;
  controls.target.set(0, 0, 0);
  renderer.domElement.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey ||
      !(session.state.source || session.state.reference || session.state.result)) return;
    if (event.key === "Home") {
      event.preventDefault();
      $<HTMLButtonElement>("#reset-view", host).click();
      return;
    }
    const keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "+", "=", "-", "_"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const orbit = new T.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    const step = event.shiftKey ? 0.16 : 0.08;
    if (event.key === "ArrowLeft") orbit.theta -= step;
    if (event.key === "ArrowRight") orbit.theta += step;
    if (event.key === "ArrowUp") orbit.phi -= step;
    if (event.key === "ArrowDown") orbit.phi += step;
    if (event.key === "+" || event.key === "=") orbit.radius /= 1.1;
    if (event.key === "-" || event.key === "_") orbit.radius *= 1.1;
    orbit.phi = T.MathUtils.clamp(orbit.phi, 0.05, Math.PI - 0.05);
    orbit.radius = T.MathUtils.clamp(orbit.radius, controls.minDistance, controls.maxDistance);
    camera.position.copy(controls.target).add(new T.Vector3().setFromSpherical(orbit));
    controls.update();
    request();
  }, { signal: abort.signal });
  const glass = makeViewerGlass();
  const layers = new Map(["source", "result", "reference"].map(id => {
    const card = glass.makeLayer();
    group.add(card.layer, card.shadow);
    return [id, card] as const;
  }));
  let photoCount = 0;
  const fitCamera = new T.PerspectiveCamera(camera.fov, 1, camera.near, camera.far);
  fitCamera.position.copy(HOME_CAMERA);
  fitCamera.lookAt(0, 0, 0);
  fitCamera.updateMatrixWorld(true);
  const corner = new T.Vector3();
  const zAxis = new T.Vector3(0, 0, 1);

  function fitDefaultView() {
    // Reserve space for maximum expansion at the home angle without changing
    // the framing as the slider moves or the user orbits the cards.
    fitCamera.aspect = camera.aspect;
    fitCamera.updateProjectionMatrix();
    let xExtent = 0, yExtent = 0;
    const count = Math.max(1, photoCount);
    for (let index = 0; index < count; index++) {
      const slot = index - (count - 1) / 2;
      for (const x of [-1, 1]) for (const y of [-1, 1]) {
        corner.set(x * GLASS_WIDTH * 0.52, y * GLASS_HEIGHT * 0.52, 0.024)
          .applyAxisAngle(zAxis, slot * SLOT_TILT);
        corner.x += slot * SLOT_X;
        corner.y += slot * SLOT_Y;
        corner.z += slot * SLOT_Z;
        corner.project(fitCamera);
        xExtent = Math.max(xExtent, Math.abs(corner.x));
        yExtent = Math.max(yExtent, Math.abs(corner.y));
      }
    }
    camera.zoom = Math.min(1.1, 0.94 / xExtent, 0.85 / yExtent);
    camera.updateProjectionMatrix();
  }
  function draw(now: number) {
    frame = 0;
    if (disposed || lost || document.hidden) return;
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 0.016;
    last = now;
    current = prefs.reduced
      ? target
      : current + (target - current) * (1 - Math.exp(-dt * 12));
    let index = 0;
    for (const { layer, shadow } of layers.values()) {
      if (!layer.visible) continue;
      const slot = index++ - (photoCount - 1) / 2;
      const distance = slot * current;
      layer.position.set(distance * SLOT_X, distance * SLOT_Y, slot * STACK_GAP + distance * (SLOT_Z - STACK_GAP));
      layer.rotation.z = distance * SLOT_TILT;
      shadow.position.set(layer.position.x, -2.25, layer.position.z);
    }
    if (spin && !prefs.reduced) group.rotation.y += dt * 0.12;
    const moving = controls.update();
    renderer.render(scene, camera);
    renderedFrames++;
    if (spin || dragging || Math.abs(current - target) > 0.001 || moving)
      request();
    else last = 0;
  }
  function request() {
    if (!frame && !disposed && !lost && !document.hidden)
      frame = requestAnimationFrame(draw);
  }
  function resize() {
    if (disposed || lost) return;
    const { width, height } = container.getBoundingClientRect();
    if (!width || !height) return;
    renderer.setSize(width, height);
    camera.aspect = width / height;
    fitDefaultView();
    request();
  }
  let resizeFrame = 0;
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(resize);
  });
  observer.observe(container);
  controls.addEventListener("change", request);
  controls.addEventListener("start", () => {
    dragging = true;
    request();
  });
  controls.addEventListener("end", () => {
    dragging = false;
    request();
  });
  const signal = abort.signal;
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) {
        cancelAnimationFrame(frame);
        frame = 0;
        last = 0;
      } else request();
    },
    { signal },
  );
  renderer.domElement.addEventListener(
    "webglcontextlost",
    (ev) => {
      ev.preventDefault();
      lost = true;
      cancelAnimationFrame(frame);
      frame = 0;
      const notice = $<HTMLElement>(".viewer-loading", host);
      noticeBeforeContextLoss = { hidden: notice.hidden, text: notice.textContent ?? "" };
      notice.setAttribute("role", "status");
      notice.setAttribute("aria-live", "polite");
      notice.textContent = "三维视图暂时中断，恢复后会继续显示。也可返回工作区继续编辑。";
      notice.hidden = false;
    },
    { signal },
  );
  renderer.domElement.addEventListener(
    "webglcontextrestored",
    () => {
      lost = false;
      // This map is generated on the GPU. Rebuild it after context recovery so
      // the existing materials regain the same room lighting and appearance.
      const recoveredPmrem = new T.PMREMGenerator(renderer),
        recoveredRoom = new RoomEnvironment(),
        recoveredEnvironment = recoveredPmrem.fromScene(recoveredRoom, 0.04);
      environment.dispose();
      environment = recoveredEnvironment;
      scene.environment = environment.texture;
      recoveredRoom.dispose();
      recoveredPmrem.dispose();
      if (noticeBeforeContextLoss) {
        const notice = $<HTMLElement>(".viewer-loading", host);
        notice.textContent = noticeBeforeContextLoss.text;
        notice.hidden = noticeBeforeContextLoss.hidden;
        noticeBeforeContextLoss = null;
      }
      resize();
    },
    { signal },
  );
  $("#viewer-back", host).addEventListener("click", back, { signal });
  $("#explode", host).addEventListener(
    "input",
    () => {
      target = +$<HTMLInputElement>("#explode", host).value / 100;
      $("#explode-value", host).textContent = Math.round(
        target * 100,
      ).toString();
      request();
    },
    { signal },
  );
  $("#spin", host).addEventListener(
    "change",
    () => {
      spin = $<HTMLInputElement>("#spin", host).checked;
      request();
    },
    { signal },
  );
  $("#reset-view", host).addEventListener(
    "click",
    () => {
      camera.position.copy(HOME_CAMERA);
      controls.target.set(0, 0, 0);
      group.rotation.set(0, 0, 0);
      target = DEFAULT_SPREAD;
      spin = false;
      $<HTMLInputElement>("#spin", host).checked = false;
      $<HTMLInputElement>("#explode", host).value = "65";
      syncControlField($<HTMLInputElement>("#explode", host));
      $("#explode-value", host).textContent = "65";
      controls.update();
      host
        .querySelectorAll("[data-layer]")
        .forEach((b) => b.setAttribute("aria-pressed", "false"));
      layers.forEach(({ layer }) => layer.scale.setScalar(1));
      const reset = $<HTMLButtonElement>("#reset-view", host);
      reset.dataset.state = "success";
      window.setTimeout(() => {
        if (!disposed) reset.dataset.state = "ready";
      }, 900);
      request();
    },
    { signal },
  );
  host.querySelectorAll<HTMLElement>("[data-layer]").forEach((b) =>
    b.addEventListener(
      "click",
      () => {
        host
          .querySelectorAll("[data-layer]")
          .forEach((el) => el.setAttribute("aria-pressed", String(el === b)));
        layers.forEach(({ layer }, id) =>
          layer.scale.setScalar(id === b.dataset.layer ? 1.035 : 1),
        );
        if (photoCount > 1) {
          target = 0.95;
          $<HTMLInputElement>("#explode", host).value = "95";
          syncControlField($<HTMLInputElement>("#explode", host));
          $("#explode-value", host).textContent = "95";
        }
        request();
      },
      { signal },
    ),
  );
  let previous = "";
  function syncComposition() {
    photoCount = [...layers.values()].filter(({ layer }) => layer.visible).length;
    fitDefaultView();
    request();
  }
  const unsubscribe = session.subscribe((s) => {
    syncAvailability(s);
    const key = [s.source?.url, s.result, s.reference?.url].join("|");
    if (key === previous) return;
    previous = key;
    const epoch = ++textureEpoch;
    for (const [id, url] of [
      ["source", s.source?.url],
      ["result", s.result],
      ["reference", s.reference?.url],
    ] as const) {
      const card = layers.get(id)!;
      if (!url) {
        card.clearPhoto();
        continue;
      }
      void fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error("Photo unavailable");
          return r.blob();
        })
        .then((blob) => createImageBitmap(blob))
        .then((bitmap) => {
          try {
            if (disposed || epoch !== textureEpoch) return;
            card.setPhoto(bitmap);
            syncComposition();
          } finally {
            bitmap.close();
          }
        })
        .catch(() => {
          if (!disposed && epoch === textureEpoch) {
            $(".viewer-loading", host).removeAttribute("hidden");
            $(".viewer-loading", host).textContent =
              "部分照片暂时无法载入，可返回工作区重新导入。";
          }
        });
    }
    syncComposition();
  });
  $(".viewer-loading", host).setAttribute("hidden", "");
  resize();
  request();
  return Object.assign(
    () => {
      disposed = true;
      textureEpoch++;
      unsubscribe();
      abort.abort();
      cancelAnimationFrame(frame);
      observer.disconnect();
      cancelAnimationFrame(resizeFrame);
      controls.dispose();
      layers.forEach((card) => card.dispose());
      glass.dispose();
      environment.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
    {
      snapshot: () => ({
        frames: renderedFrames,
        active: !!frame,
        photos: photoCount,
        camera: camera.position.toArray(),
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
      }),
    },
  );
}
