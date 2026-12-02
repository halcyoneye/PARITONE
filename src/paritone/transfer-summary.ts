import type { StoredProject } from "../core/project-types";

type Parameters = StoredProject["parameters"];

/** Below this colour gap the two photographs already agree; closure is noise. */
const MIN_GAP = 4;
/** Closure under this, with the strength up, is a fit that barely transferred. */
const WEAK_CLOSURE = 0.15;
/** A strength at or under this is the user asking for little; not a shortfall. */
const LOW_STRENGTH = 0.25;

export interface TransferSummary {
  /** One line for the workspace and the report. Empty when nothing was measured. */
  line: string;
  /** True when the fit moved little although there was a gap and the strength was up. */
  weak: boolean;
  /** What to try, when weak. */
  advice: string;
}

const percent = (value: number) => Math.round(Math.max(0, value) * 100) + "%";

/**
 * Describe how far a fit moved the source toward its reference.
 *
 * A project saved before the measurement existed has no `transfer`; it gets an
 * empty summary rather than a zero it never measured.
 */
export function summarizeTransfer(parameters: Parameters | null): TransferSummary {
  const transfer = parameters?.transfer;
  if (!parameters || !transfer) return { line: "", weak: false, advice: "" };
  const intent = parameters.intent === "palette" ? "palette" : "natural";
  if (transfer.colourGap < MIN_GAP)
    return {
      line: "原图与参考的色彩已经接近，色彩变化很小。",
      weak: false,
      advice: "",
    };
  const line = `向参考靠近：色彩 ${percent(transfer.colourClosure)} · 影调 ${percent(transfer.toneClosure)}`;
  const asked = parameters.chromaStrength > LOW_STRENGTH;
  const held = (parameters.warmProtection ?? 0) > 0.5;
  const weak = asked && !held && transfer.colourClosure < WEAK_CLOSURE;
  if (!weak) return { line, weak: false, advice: "" };
  return {
    line,
    weak: true,
    advice:
      intent === "natural"
        ? "色彩变化有限：自然风格不改变参考里没有的颜色。想换成参考的配色，可改用「参考配色」。"
        : "色彩变化有限：参考照片的颜色与原图差别不大，或保护设置较高。",
  };
}
