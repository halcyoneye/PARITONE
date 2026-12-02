export function brandArt({ symbol = false, decorative = false } = {}): string {
  return `<span class="brand-art" ${decorative ? 'aria-hidden="true"' : 'role="img" aria-label="PARITONE"'}>${symbol ? '<img class="brand-symbol" src="/brand/fold-symbol.svg" width="128" height="128" alt="">' : ''}<img class="brand-wordmark brand-on-light" src="/brand/fold-wordmark-dark.svg" width="724" height="124" alt=""><img class="brand-wordmark brand-on-dark" src="/brand/fold-wordmark-light.svg" width="724" height="124" alt=""></span>`;
}
