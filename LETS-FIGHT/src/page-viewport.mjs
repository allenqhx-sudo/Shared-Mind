export const CAMERA_BAND_HEIGHT=256;

// The host browser chooses the page's desktop breakpoints once. Physics, room
// snapshots and remote cameras still use the same 1100-unit game coordinates.
export function pageViewport(width = 1100, height = 580) {
  const dimension = (v, low, high) => Number.isFinite(v) ? Math.min(high, Math.max(low, Math.round(v))) : low;
  return {width: dimension(width,1100,1920), height: dimension(height,360,1440)};
}

export function normalizePageLayout(page) {
  if (page.pageWidth === 1100) return page;
  const factor = 1100 / page.pageWidth;
  const px = value => Math.round(value * factor * 10000) / 10000;
  const bounds = item => ({...item, x:px(item.x), y:px(item.y), w:px(item.w), h:px(item.h)});
  const height = Math.max(580, Math.ceil(page.pageHeight * factor));
  function paint(node) {
    const out = bounds(node);
    if (node.clip) out.clip = node.clip.map(px);
    if (node.kind === "text") {
      out.size = Math.max(1, px(node.size));
      if (node.spacing !== undefined) out.spacing = px(node.spacing);
      if (node.baseline !== undefined) out.baseline = px(node.baseline);
      if (node.shadow) out.shadow = [px(node.shadow[0]),px(node.shadow[1]),px(node.shadow[2]),node.shadow[3]];
      if (node.glyphs) out.glyphs = node.glyphs.map((part,i) => i%3 === 0 ? part : px(part));
    }
    if (node.corners) out.corners=node.corners.map(px);
    if (node.kind === "box") {
      if (node.border) out.border = node.border.map(edge => edge && [px(edge[0]), ...edge.slice(1)]);
      if (node.radius !== undefined) out.radius = px(node.radius);
      if (node.shadows) out.shadows = node.shadows.map(edge => [...edge.slice(0,4).map(px), ...edge.slice(4)]);
      if (node.marker) out.marker = {...node.marker, size:Math.max(1,px(node.marker.size)),
        lineHeight:node.marker.lineHeight === "normal" ? "normal" : Math.max(1,px(node.marker.lineHeight))};
    }
    return out;
  }
  return {
    pageWidth:1100, pageHeight:height, features:page.features.map(bounds),
    capture(featureTiles, images) {
      const scene = page.capture(featureTiles, images);
      return {...scene, width:1100, height, contentWidth:Math.max(1,Math.round(px(scene.contentWidth || scene.width))),
        nodes:scene.nodes.map(paint)};
    }
  };
}
