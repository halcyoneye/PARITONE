// Directly extracted from D:/DSH_work/opaque-projects/index.html
// SHA-256: e5ed48c31a1589ba73ab97360c240a06a30afaba7f76fa003a76e175992c2828
// Shader bodies are verbatim. Factory arguments only adapt uniforms to a DOM cover.
import { ShaderMaterial, Vector2, CanvasTexture, LinearFilter } from "three";

export const VERT = [
  'varying vec2 vUv;',
  'void main(){',
  '  vUv = uv;',
  '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
  '}'
].join('\n');

export const FRAG = [
  'precision highp float;',
  'varying vec2 vUv;',
  'uniform vec2 uMeshSize;',
  'uniform vec2 uImageSize;',
  'uniform sampler2D uImageTexture;',
  'uniform sampler2D uBlurTexture;',
  'uniform float uOpacity;',
  'void main(){',
  '  vec2 ratio = vec2(min((uMeshSize.x / uMeshSize.y) / (uImageSize.x / uImageSize.y), 1.0), min((uMeshSize.y / uMeshSize.x) / (uImageSize.y / uImageSize.x), 1.0));',
  '  vec2 uvCover = vUv * ratio + (1.0 - ratio) * 0.5;',
  '  vec4 sharp = texture2D(uImageTexture, uvCover);',
  '  vec4 blur = texture2D(uBlurTexture, uvCover);',
  '  vec3 progress = vec3(1.0);',
  '  float margin = 0.15;',
  '  progress.rgb *= smoothstep(0.0, margin, vUv.x);',
  '  progress.rgb *= 1.0 - smoothstep(1.0 - margin, 1.0, vUv.x);',
  '  progress.rgb *= smoothstep(0.0, margin, vUv.y);',
  '  progress.rgb *= 1.0 - smoothstep(1.0 - margin, 1.0, vUv.y);',
  '  blur.a *= 0.75;',
  '  vec4 color = mix(sharp, blur, 1.0 - progress.r);',
  '  color.a *= uOpacity;',
  '  gl_FragColor = color;',
  '}'
].join('\n');

export function makeMaterial(p: OpaqueTextures, meshSize: [number, number] = [1.25, 5/3], imageSize: [number, number] = [1,1]){
  return new ShaderMaterial({
    transparent:true,
    uniforms:{
      uMeshSize:{value:new Vector2(...meshSize)},
      uImageSize:{value:new Vector2(...imageSize)},
      uImageTexture:{value:p.sharp},
      uBlurTexture:{value:p.blur},
      uOpacity:{value:1}
    },
    vertexShader:VERT,
    fragmentShader:FRAG
  });
}

export type OpaqueTextures = {sharp: CanvasTexture; blur: CanvasTexture};
/** Original 512/24 canvas and filtering path; caller supplies only the image-region adapter. */
export function makeTextures(draw: (ctx: CanvasRenderingContext2D, size: number) => void): OpaqueTextures {
  function cellCanvas(size: number) {
    const c = document.createElement("canvas");
    c.width = size; c.height = size;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D unavailable");
    draw(ctx, size);
    return c;
  }
  const sharpCanvas = cellCanvas(512);
  const blurCanvas = cellCanvas(24);
  const sharp = new CanvasTexture(sharpCanvas);
  const blur = new CanvasTexture(blurCanvas);
  blur.minFilter = LinearFilter;
  blur.magFilter = LinearFilter;
  return {sharp, blur};
}
