import profile from "./interface-zoom.json" with { type: "json" };
const descendingAuto = [...profile.auto].reverse();

export function isZoomPreference(value) {
  return value === "auto" || profile.fixed.includes(value);
}

export function automaticZoom(height, kind, previous) {
  const base = kind === "guide" ? profile.guideHeight : profile.mainHeight;
  for (const percent of descendingAuto) {
    const margin = previous !== undefined && percent > previous ? profile.growMargin : 0;
    if (height >= Math.round(base * percent / 100) + margin) return percent;
  }
  return profile.auto[0];
}

export function nextZoom(percent, direction) {
  return (direction === "in"
    ? profile.fixed.find((p) => p > percent)
    : profile.fixed.filter((p) => p < percent).at(-1)) ?? percent;
}
