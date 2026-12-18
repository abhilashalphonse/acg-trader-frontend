// One price-pane primitive per chart. Positions are recomputed by the chart
// during zoom, pan and resize. No DOM hit targets or changes to autoscaling.
export function priceActionPrimitive(bindings) {
  let chart, series, repaint;
  const renderer = {
    draw(target) {
      const studies = bindings.current.filter(b => b.marks?.length);
      if (!studies.length) return;
      const scale = chart.timeScale();
      target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width, height } }) => {
        const labels = [];
        const pad = Math.max(1, scale.options().barSpacing / 2);
        ctx.save();
        ctx.font = '600 10px system-ui, sans-serif';
        ctx.textBaseline = 'middle';
        for (const { marks, indicator } of studies) {
          const s = indicator.settings;
          for (const mark of marks) {
            const start = scale.timeToCoordinate(mark.from), end = scale.timeToCoordinate(mark.to);
            if (start == null || end == null || start > width + pad || end < -pad) continue;
            const x = Math.max(0, start - pad), right = Math.min(width, end + pad);
            const y = mark.session ? 0 : series.priceToCoordinate(mark.upper);
            const bottom = mark.session ? height : mark.lower == null ? y : series.priceToCoordinate(mark.lower);
            if (y == null || bottom == null || y > height || bottom < 0) continue;
            const style = (mark.sign < 0 ? s.signalStyle : mark.sign === 0 ? s.midStyle : s.style) || s.style;
            ctx.fillStyle = ctx.strokeStyle = style.color;
            ctx.lineWidth = style.width;
            ctx.setLineDash(style.lineStyle === 'dotted' ? [2, 3] : style.lineStyle === 'dashed' ? [5, 4] : []);
            if (bottom > y) {
              ctx.globalAlpha = mark.retired ? 0.045 : mark.session ? 0.065 : 0.12;
              ctx.fillRect(x, y, right - x, bottom - y);
              ctx.globalAlpha = mark.retired ? 0.23 : 0.46;
              ctx.strokeRect(x, y, right - x, bottom - y);
            } else {
              ctx.globalAlpha = 0.77;
              ctx.beginPath();
              ctx.moveTo(x, y);
              ctx.lineTo(right, y);
              ctx.stroke();
            }
            if (s.labels === 'off' || mark.retired || right - x < 3) continue;
            const directional = ['structure', 'orderblock', 'fvg'].includes(indicator.id);
            const text = mark.label + (directional ? (mark.sign > 0 ? ' ↑' : ' ↓') : '');
            const w = Math.ceil(ctx.measureText(text).width) + 10;
            const left = Math.min(width - w - 2, Math.max(2, right - w));
            const top = mark.session ? height - 23 : bottom - y > 18 ? (bottom + y) / 2 - 8 : mark.sign === 1 ? bottom + 3 : y - 19;
            if (top < 0 || top + 16 > height) continue;
            labels.push({ left, top, w, text, color: style.color });
          }
        }
        // Newest labels take priority over older levels in crowded ranges.
        const placed = [];
        for (const l of labels.reverse()) {
          if (placed.some(p => l.left < p.left + p.w + 3 && p.left < l.left + l.w + 3 && Math.abs(l.top - p.top) < 18)) continue;
          placed.push(l);
          ctx.globalAlpha = 0.92;
          ctx.fillStyle = '#10161e';
          ctx.beginPath();
          ctx.roundRect(l.left, l.top, l.w, 16, 3);
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.fillStyle = l.color;
          ctx.fillText(l.text, l.left + 5, l.top + 8);
        }
        ctx.restore();
      });
    },
  };
  const views = [{ zOrder: () => 'normal', renderer: () => renderer }];
  return {
    attached(params) { ({ chart, series, requestUpdate: repaint } = params); },
    detached() { chart = series = repaint = null; },
    paneViews: () => views,
    refresh: () => repaint?.(),
  };
}
