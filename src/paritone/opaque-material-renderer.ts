import { Mesh, OrthographicCamera, PlaneGeometry, Scene, WebGLRenderer } from "three";
import { makeMaterial, makeTextures, type OpaqueTextures } from "./opaque-material-source";

// One shared context renders static source-shader results. Existing CSS owns all
// card movement/scan/hover; no per-card context and no permanent animation loop.
let renderer: WebGLRenderer | undefined;
let lost = false;
const scene = new Scene();
const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 10);
camera.position.z = 2;
const geometry = new PlaneGeometry(2, 2);
export const opaqueRendererState = { renders: 0, contexts: 0, lost: false };
const listeners = new Set<(lost: boolean) => void>();

function sharedRenderer() {
  if (!renderer) {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setClearColor(0, 0);
    renderer.domElement.addEventListener("webglcontextlost", event => {
      event.preventDefault(); lost = true; opaqueRendererState.lost = true;
      listeners.forEach(listener => listener(true));
    });
    renderer.domElement.addEventListener("webglcontextrestored", () => {
      lost = false; opaqueRendererState.lost = false;
      listeners.forEach(listener => listener(false));
    });
    opaqueRendererState.contexts++;
  }
  if (lost) throw new Error("Card material context lost");
  return renderer;
}

export function onOpaqueContextChange(listener: (lost: boolean) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export type OpaqueFrame = { canvas: HTMLCanvasElement; dispose: () => void };
/** Editorial cards have no photo: feed their neutral surface through the
 * same 512/24 texture factory and original edge shader. Text stays in the DOM. */
export function renderOpaquePanel(tint: string, width: number, height: number, pixelRatio = 1): OpaqueFrame {
  const textures = makeTextures((ctx, size) => {
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, size, size);
    const light = ctx.createLinearGradient(0, 0, size, size);
    light.addColorStop(0, "rgba(255,255,255,.24)");
    light.addColorStop(.48, "rgba(255,255,255,0)");
    light.addColorStop(1, "rgba(255,255,255,.08)");
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, size, size);
  });
  const aspect = width / height;
  return renderOpaqueTextures(textures, width * pixelRatio, height * pixelRatio, [aspect, 1], [aspect, 1]);
}
/** The crop rectangle adapts the existing object-fit:cover before shader sampling.
 * A square texture is unprojected into the same logical image/mesh aspect, so
 * UV cover stays identity and there is no second crop or distorted subject. */
export function renderOpaqueCover(image: HTMLImageElement, width: number, height: number, position = "50% 50%", pixelRatio = 1): OpaqueFrame {
  const aspect = width / height;
  const sourceAspect = image.naturalWidth / image.naturalHeight;
  let sw = image.naturalWidth, sh = image.naturalHeight;
  if (sourceAspect > aspect) sw = sh * aspect;
  else sh = sw / aspect;
  const coordinates = position.split(/\s+/);
  const fraction = (value: string | undefined) => value?.endsWith("%") ? parseFloat(value) / 100 : .5;
  const sx = (image.naturalWidth - sw) * fraction(coordinates[0]);
  const sy = (image.naturalHeight - sh) * fraction(coordinates[1] ?? coordinates[0]);
  const textures = makeTextures((ctx, size) => ctx.drawImage(image, sx, sy, sw, sh, 0, 0, size, size));
  return renderOpaqueTextures(textures, width * pixelRatio, height * pixelRatio, [aspect, 1], [aspect, 1]);
}

/** Also used by the reference harness to validate unadapted square-cell inputs. */
export function renderOpaqueTextures(textures: OpaqueTextures, width: number, height: number, meshSize: [number, number], imageSize: [number, number]): OpaqueFrame {
  const material = makeMaterial(textures, meshSize, imageSize);
  const mesh = new Mesh(geometry, material);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  try {
    const gl = sharedRenderer();
    gl.setSize(canvas.width, canvas.height, false);
    scene.add(mesh);
    gl.render(scene, camera);
    // Prefer a CPU-backed static bitmap instead of one live GPU canvas
    // backing per card. Chromium still performs its normal RGBA quantization.
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Canvas 2D unavailable");
    ctx.drawImage(gl.domElement, 0, 0);
    opaqueRendererState.renders++;
  } finally {
    scene.remove(mesh);
    material.dispose();
    textures.sharp.dispose(); textures.blur.dispose();
  }
  return { canvas, dispose: () => {canvas.width = 0; canvas.height = 0;} };
}

// Context recovery test entry uses the same context as production rendering.
export function opaqueContextElement() { return renderer?.domElement; }

