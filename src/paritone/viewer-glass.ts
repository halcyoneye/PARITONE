import * as T from "three";
import { FRAG, VERT } from "./opaque-material-source";

export const GLASS_WIDTH = 4.9;
export const GLASS_HEIGHT = 3.5;
const bevel = 0.012;
const bodyDepth = 0.024;
const faceWidth = GLASS_WIDTH - 2 * bevel;
const faceHeight = GLASS_HEIGHT - 2 * bevel;
const faceAspect = faceWidth / faceHeight;

function roundedFace() {
  const x = faceWidth / 2, y = faceHeight / 2, r = 0.075;
  const shape = new T.Shape();
  shape.moveTo(-x + r, -y);
  shape.lineTo(x - r, -y);
  shape.quadraticCurveTo(x, -y, x, -y + r);
  shape.lineTo(x, y - r);
  shape.quadraticCurveTo(x, y, x - r, y);
  shape.lineTo(-x + r, y);
  shape.quadraticCurveTo(-x, y, -x, y - r);
  shape.lineTo(-x, -y + r);
  shape.quadraticCurveTo(-x, -y, -x + r, -y);
  return shape;
}

type PhotoTextures = { sharp: T.CanvasTexture; blur: T.CanvasTexture };
const glassFragment = FRAG
  .replace("float margin = 0.15;", "float margin = 0.060;")
  .replace("  gl_FragColor = color;", `
    // The frost mixes with the glass backing rather than the card behind it.
    float edge = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
    float polish = (1.0 - smoothstep(0.0, 0.012, edge)) * 0.18;
    vec3 glass = vec3(0.90, 0.91, 0.92);
    gl_FragColor = vec4(mix(glass, color.rgb, color.a * (1.0 - polish)), 1.0);
  `);

function photoTexture(width: number, height: number, image: ImageBitmap) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Photo texture canvas unavailable");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, width, height);
  // OPAQUE samples display-encoded sRGB directly, outside the scene lighting.
  return new T.CanvasTexture(canvas);
}

export function makeViewerGlass() {
  const outline = roundedFace();
  const body = new T.ExtrudeGeometry(outline, {
    depth: bodyDepth, bevelEnabled: true, bevelThickness: bevel,
    bevelSize: bevel, bevelSegments: 3, curveSegments: 6,
  });
  body.translate(0, 0, -bodyDepth / 2);
  const face = new T.ShapeGeometry(outline, 6);
  const positions = face.getAttribute("position");
  const uv = face.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, positions.getX(i) / faceWidth + 0.5, positions.getY(i) / faceHeight + 0.5);
  }
  const rim = new T.MeshPhysicalMaterial({
    color: 0xb5bac0, roughness: 0.38, clearcoat: 0.28,
    clearcoatRoughness: 0.42, envMapIntensity: 0.48,
  });
  const shadowGeometry = new T.PlaneGeometry(5.55, 2.5);
  const shadowMaterial = new T.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: `
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float fade = pow(1.0 - smoothstep(0.0, 1.0, abs(p.x)), 0.55)
                   * (1.0 - smoothstep(0.0, 1.0, abs(p.y)));
        gl_FragColor = vec4(vec3(0.16), fade * 0.15);
      }
    `,
    transparent: true, depthWrite: false, toneMapped: false,
  });

  function makeLayer() {
    const layer = new T.Group();
    layer.visible = false;
    const material = new T.ShaderMaterial({
      vertexShader: VERT, fragmentShader: glassFragment, toneMapped: false,
      uniforms: {
        uMeshSize: { value: new T.Vector2(faceAspect, 1) },
        uImageSize: { value: new T.Vector2(1, 1) },
        uImageTexture: { value: null }, uBlurTexture: { value: null }, uOpacity: { value: 1 },
      },
    });
    const photo = new T.Mesh(face, material);
    photo.position.z = bodyDepth / 2 + bevel + 0.001;
    layer.add(new T.Mesh(body, rim), photo);
    const shadow = new T.Mesh(shadowGeometry, shadowMaterial);
    shadow.rotation.x = -Math.PI / 2;
    shadow.visible = false;
    let textures: PhotoTextures | undefined;

    function clearPhoto() {
      textures?.sharp.dispose();
      textures?.blur.dispose();
      textures = undefined;
      material.uniforms.uImageTexture.value = null;
      material.uniforms.uBlurTexture.value = null;
      layer.visible = shadow.visible = false;
    }

    function setPhoto(image: ImageBitmap) {
      let sharp: T.CanvasTexture | undefined;
      let blur: T.CanvasTexture;
      try {
        const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
        sharp = photoTexture(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)), image);
        blur = photoTexture(24, 24, image);
        blur.minFilter = blur.magFilter = T.LinearFilter;
      } catch (error) {
        sharp?.dispose();
        throw error;
      }
      clearPhoto();
      textures = { sharp, blur };
      material.uniforms.uImageSize.value.set(image.width, image.height);
      material.uniforms.uImageTexture.value = sharp;
      material.uniforms.uBlurTexture.value = blur;
      layer.visible = shadow.visible = true;
    }

    return { layer, shadow, setPhoto, clearPhoto, dispose: () => { clearPhoto(); material.dispose(); } };
  }

  return { makeLayer, dispose() {
    body.dispose();
    face.dispose();
    rim.dispose();
    shadowGeometry.dispose();
    shadowMaterial.dispose();
  } };
}
