const WIDTH = 1100;
const HEIGHT = 580;
const EDGE_DEPTH = 24; // CSS pixels of source material below the measured top edge.
const FOOT_HALF = 9;
const HEADROOM = 38;
const emptyLayout = "This section needs three platforms within jumping distance of each other. Try another page.";
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const center = tile => tile.x + tile.w / 2;
const priority = { heading: 8, image: 9, text: 3, section: 1 };

function gap(a,b) {
  return Math.max(0, a.x - b.x - b.w, b.x - a.x - a.w);
}

function conflicts(a,b) {
  if (a.x + a.w <= b.x || b.x + b.w <= a.x) return false;
  const [upper, lower] = a.y <= b.y ? [a,b] : [b,a];
  return lower.y - (upper.y + upper.h) < HEADROOM;
}

// A double jump peaks about 216 world px above takeoff. Reserve a margin
// for turning and landing on a short edge, including on touch controls.
function reachable(a,b) {
  const rise = Math.abs(a.y - b.y);
  return rise <= 205 && gap(a,b) <= 235 - rise * .45;
}

function selectSurfaces(options) {
  const selected = [options[0]];
  while (selected.length < 8) {
    let best, bestScore = -Infinity;
    for (const item of options) {
      if (selected.some(other => conflicts(item,other)) || !selected.some(other => reachable(item,other))) continue;
      const spread = Math.min(...selected.map(other => Math.abs(item.y-other.y)*.9 + Math.min(300,Math.abs(center(item)-center(other)))*.35));
      const score = spread + (priority[item.feature.kind] || 0);
      if (score > bestScore) { best = item; bestScore = score; }
    }
    if (!best) break;
    selected.push(best);
  }
  return selected;
}

// Find a bomb landing point with a clear drop past every lower surface and
// a second, reachable surface to preserve. No synthetic floor or ledge is added.
function recoveryAnchor(tiles) {
  let best, bestScore = -Infinity;
  for (const breach of tiles) {
    for (const fraction of [.5,.2,.8]) {
      const x = breach.x + breach.w*fraction;
      if (tiles.some(t => t.y > breach.y && x+FOOT_HALF >= t.x && x-FOOT_HALF <= t.x+t.w)) continue;
      for (const anchor of tiles) {
        if (anchor === breach || !reachable(breach,anchor)) continue;
        const horizontal = Math.max(0, anchor.x-x, x-anchor.x-anchor.w);
        const rise = Math.max(0,breach.y-anchor.y);
        if (horizontal > 235-rise*.35) continue;
        const oneJump = rise <= 101 && horizontal <= 190-rise*.6;
        const score = (oneJump ? 300 : 0) + breach.y*.15 + Math.min(anchor.w,230)*.18 - horizontal*.16 - Math.abs(breach.y-anchor.y)*.22;
        if (score > bestScore) { bestScore = score; best = anchor; }
      }
    }
  }
  return best;
}

function bestViewAtScale(features, scale) {
  const edges = features.map(feature => ({
    feature, x:feature.x*scale, y:feature.y*scale, w:feature.w*scale, h:Math.min(EDGE_DEPTH,feature.h)*scale
  })).filter(edge => edge.w >= 44 && edge.w <= WIDTH-110);
  edges.sort((a,b) => a.y-b.y || (priority[b.feature.kind]||0)-(priority[a.feature.kind]||0) || a.x-b.x);
  const starts = [];
  for (const edge of edges) {
    if (!starts.length || edge.y-starts.at(-1) >= 20) starts.push(edge.y);
  }
  // Inspect bounded samples throughout a long document and prefer an equally
  // playable earlier section. Repetitive prose need not consume unbounded work.
  const stride = Math.max(1, Math.ceil(starts.length / 60));
  let best;
  for (let i=0; i<starts.length; i+=stride) {
    const top = starts[i];
    const options = edges.filter(t => t.y >= top && t.y-top <= 410);
    if (options.length < 3) continue;
    const tiles = selectSurfaces(options);
    if (tiles.length < 3) continue;
    const left = Math.min(...tiles.map(t=>t.x)), right = Math.max(...tiles.map(t=>t.x+t.w));
    const upper = Math.min(...tiles.map(t=>t.y)), lower = Math.max(...tiles.map(t=>t.y+t.h));
    if (lower-upper < 65 || right-left > WIDTH-76) continue;
    const anchor = recoveryAnchor(tiles);
    if (!anchor) continue;
    const kinds = new Set(tiles.map(t=>t.feature.kind));
    const score = Math.min(5,tiles.length)*14 + (lower-upper)*.11 + (right-left)*.024 + kinds.size*7
      + (kinds.has("image") ? 12 : 0) + scale*49 - Math.min(240, (top-edges[0].y)*.88);
    if (!best || score > best.score) best = {tiles,anchor,score,scale,left,right,upper,lower};
  }
  return best;
}

export function layoutPagePlatforms(features, { pageWidth, pageHeight }) {
  const measured = features.filter(f =>
    [f.x,f.y,f.w,f.h].every(Number.isFinite) && f.w >= 35 && f.h >= 4 && f.x >= 0 && f.y >= 0 &&
    f.x+f.w <= pageWidth+1 && f.y < pageHeight && !(f.kind === "section" && (f.h > 330 || f.w > pageWidth*.88))
  );
  // A heading and its padded wrapper often describe the same piece of page.
  // Use the first line measured by Range rather than the padding box above it.
  const headings = measured.filter(f => f.kind === "heading");
  const sources = measured.filter(f => f.kind !== "section" || !headings.some(line =>
    f.h <= 120 && line.y >= f.y && line.y-f.y <= 28 && line.y+line.h <= f.y+f.h+1 &&
    line.x >= f.x-1 && line.x+line.w <= f.x+f.w+1
  ));
  if (sources.length < 3) throw Error(emptyLayout);
  const sourceWidth = Math.max(...sources.map(f=>f.x+f.w)) - Math.min(...sources.map(f=>f.x));
  const wideScale = clamp((WIDTH-160)/sourceWidth,.55,1.35);
  let best;
  for (const scale of new Set([wideScale,Math.max(.55,wideScale*.82),Math.max(.55,wideScale*.66),Math.max(.55,wideScale*.54)])) {
    const result = bestViewAtScale(sources,scale);
    if (result && (!best || result.score > best.score)) best = result;
  }
  if (!best) throw Error(emptyLayout);
  const {scale,left,right,upper,lower} = best;
  const view = {scale,offsetX:(WIDTH-left-right)/2,offsetY:(HEIGHT-upper-lower)/2};
  const tiles = best.tiles.sort((a,b)=>a.y-b.y || a.x-b.x).map((edge,i)=>{
    const f = edge.feature;
    const x = Math.round(edge.x+view.offsetX), y = Math.round(edge.y+view.offsetY);
    const tile = {
      id:"web-"+(i+1), featureId:f.id, art:"web", fixed:edge===best.anchor,
      x,y,w:Math.round(edge.x+edge.w+view.offsetX)-x,h:Math.round(edge.y+edge.h+view.offsetY)-y,
      title:f.title || "", section:f.section || "", body:f.body || ""
    };
    for (const key of ["background","color","borderColor"]) if (f[key]) tile[key]=f[key];
    return tile;
  });
  return { tiles,view };
}

// A full document uses its native CSS coordinate system from the first row to
// the footer. Only material outside the page bounds is clipped.
export function layoutDocumentPlatforms(features, {pageWidth, pageHeight}, limits) {
  const tiles=[], byEdge=new Map(), featureTiles=new Map();
  for(const f of features){
    if(f.kind!=="heading"&&f.kind!=="image")continue;
    const x=clamp(Math.round(f.x),0,pageWidth);
    const y=clamp(Math.round(f.y),0,pageHeight);
    const w=clamp(Math.round(f.x+f.w),0,pageWidth)-x;
    const h=clamp(Math.round(f.y+Math.min(f.h,EDGE_DEPTH)),0,pageHeight)-y;
    if(w<1||h<1)continue;
    const key=[x,y,w].join("/");
    let tile=byEdge.get(key);
    if(!tile){
      if(tiles.length>=limits.maxTiles)throw Error("This page has more than "+limits.maxTiles+" platform edges. Choose a shorter page.");
      tile={id:"web-"+(tiles.length+1),featureId:f.id,art:"web",fixed:false,x,y,w,h,
        title:f.title,section:"",body:"",color:f.color,background:f.background,borderColor:f.borderColor};
      byEdge.set(key,tile);
      tiles.push(tile);
    }
    featureTiles.set(f.id,tile.id);
  }
  // A text-only document has no primary ledges. Its captured content can
  // still support a route, so the final layout decides whether it is playable.
  return {tiles,featureTiles,view:{scale:1,offsetX:0,offsetY:0}};
}
