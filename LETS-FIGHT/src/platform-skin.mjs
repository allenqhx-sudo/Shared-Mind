import {platformPieces,thinPieces,PLATFORM_THEMES,LIP_ABOVE,LIP_BELOW,DRIP_ROWS,CAP_COLS,THIN_ROWS,LIP_WALK,THIN_WALK} from "../game/platform-art.mjs";
import {LIP_LIFT} from "../game/arena.mjs";

// Turns the platform pieces into small images once and hands them to the page's
// CSS as custom properties on the document. Where there is no canvas (server
// rendering, tests) nothing happens and platforms are left plain.
let installed = false;
export function installPlatformSkin(doc = globalThis.document, theme = "moss") {
  if (installed || !doc?.createElement) return;
  const T = PLATFORM_THEMES[theme] || PLATFORM_THEMES.moss;
  const image = rows => {
    const canvas = doc.createElement("canvas"), w = Math.max(...rows.map(r => r.length)), h = rows.length;
    canvas.width = w; canvas.height = h;
    const c = canvas.getContext?.("2d");
    if (!c) return null;
    rows.forEach((r, y) => { for (let x = 0; x < r.length; x++) if (r[x] !== "." && T[r[x]]) { c.fillStyle = T[r[x]]; c.fillRect(x, y, 1, 1); } });
    try { return 'url("' + canvas.toDataURL("image/png") + '")'; } catch { return null; }
  };
  const p = platformPieces(), t = thinPieces();
  const urls = {strip: image(p.strip), drips: image(p.drips), left: image(p.left), right: image(p.right),
    thin: image(t.strip), thinLeft: image(t.left), thinRight: image(t.right)};
  if (Object.values(urls).some(u => !u)) return;
  const root = doc.documentElement.style;
  root.setProperty("--lip-strip", urls.strip);
  root.setProperty("--lip-drips", urls.drips);
  root.setProperty("--lip-left", urls.left);
  root.setProperty("--lip-right", urls.right);
  root.setProperty("--thin", urls.thin);
  root.setProperty("--thin-left", urls.thinLeft);
  root.setProperty("--thin-right", urls.thinRight);
  // Sizes in sprite pixels; the page's CSS multiplies them by --lip-px, the
  // world pixels per sprite pixel that the arena sets for its current scale.
  root.setProperty("--thin-rows", String(THIN_ROWS));
  root.setProperty("--lip-lift", LIP_LIFT + "px");
  root.setProperty("--lip-walk", String(LIP_WALK));
  root.setProperty("--thin-walk", String(THIN_WALK));
  root.setProperty("--lip-rows", String(LIP_ABOVE + LIP_BELOW));
  root.setProperty("--lip-drip-rows", String(LIP_ABOVE + LIP_BELOW + DRIP_ROWS));
  root.setProperty("--lip-cap-cols", String(CAP_COLS));
  installed = true;
}
