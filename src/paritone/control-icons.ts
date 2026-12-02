// Tabler Icons 3.35.0, MIT. Original SVG assets and license live in ./icons.
import right from "./icons/arrow-right.svg?raw";
import left from "./icons/arrow-left.svg?raw";
import down from "./icons/arrow-down.svg?raw";
import up from "./icons/arrow-up.svg?raw";
import external from "./icons/arrow-up-right.svg?raw";
import horizontal from "./icons/arrows-horizontal.svg?raw";
import chevron from "./icons/chevron-down.svg?raw";
import check from "./icons/check.svg?raw";
import close from "./icons/x.svg?raw";
import star from "./icons/star.svg?raw";
import refresh from "./icons/refresh.svg?raw";
import plus from "./icons/plus.svg?raw";
import minus from "./icons/minus.svg?raw";
import undo from "./icons/arrow-back-up.svg?raw";
import redo from "./icons/arrow-forward-up.svg?raw";
import play from "./icons/player-play.svg?raw";
import pause from "./icons/player-pause.svg?raw";

const icons = { right, left, down, up, external, horizontal, chevron, check, close, star, refresh, plus, minus, undo, redo, play, pause };
export type ControlIcon = keyof typeof icons;

/** Fixed library assets only. Text and accessible names stay with the control. */
export function controlIcon(name: ControlIcon, action = false) {
  return icons[name]
    .replace(/class="([^"]*)"/, (_, classes: string) => `class="${classes} ui-icon${action ? " control-action-icon" : ""}"`)
    .replace("<svg", '<svg aria-hidden="true" focusable="false"');
}
