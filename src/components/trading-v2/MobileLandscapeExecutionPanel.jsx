import React, { useLayoutEffect, useRef, useState } from 'react';
import { ChevronUp, GripVertical, Minus } from 'lucide-react';
import '../../styles/mobileLandscape.css';

const storageKey = 'acg-trader:landscape-panel:v1';
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
function readPosition() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if ([saved?.x, saved?.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return saved;
  } catch { /* Storage is optional. */ }
  return null;
}

// The existing dock stays in the same React subtree, including when collapsed.
// This component owns presentation only and never receives an order callback.
export default function MobileLandscapeExecutionPanel({ hasTradeBadges }) {
  const grip = useRef(null);
  const [minimised, setMinimised] = useState(false);
  useLayoutEffect(() => {
    const handle = grip.current;
    const panel = handle.parentElement;
    const chart = panel.parentElement;
    const viewport = window.visualViewport;
    let preferred = readPosition();
    let drag;
    let bounds;
    let point;
    function move(x, y) {
      point = { x: clamp(x, bounds.left, bounds.right), y: clamp(y, bounds.top, bounds.bottom) };
      panel.style.setProperty('--panel-x', point.x + 'px');
      panel.style.setProperty('--panel-y', point.y + 'px');
      // Temporary controls open on the side with space. Their fixed position
      // keeps the dock height and the price scale independent of the editor.
      const box = chart.getBoundingClientRect();
      const left = point.x > box.width / 2 - panel.offsetWidth / 2;
      const available = left ? point.x : box.width - point.x - panel.offsetWidth;
      const width = Math.min(290, Math.max(190, available - 16), box.width - 12);
      const x0 = left ? point.x - width - 8 : point.x + panel.offsetWidth + 8;
      panel.style.setProperty('--editor-width', width + 'px');
      panel.style.setProperty('--editor-x', box.left + clamp(x0, 6, box.width - width - 6) + 'px');
      panel.style.setProperty('--editor-y', box.top + bounds.top + bounds.height / 2 + 'px');
    }
    function layout() {
      const box = chart.getBoundingClientRect();
      const top = Math.max(4, (viewport?.offsetTop || 0) - box.top + 4);
      const bottom = Math.min(box.height, (viewport?.height || window.innerHeight) + (viewport?.offsetTop || 0) - box.top);
      const height = Math.max(40, bottom - top - 4);
      panel.style.setProperty('--visible-height', height + 'px');
      const right = Math.max(0, box.width - panel.offsetWidth - 60);
      // The drawing rail sits on the far left. Leave the position and
      // pending-order handles next to it reachable when a saved layout loads.
      bounds = {
        left: Math.min(hasTradeBadges ? 156 : 62, right), right, top, height,
        bottom: Math.max(top, bottom - panel.offsetHeight - (height >= panel.offsetHeight + 32 ? 28 : 4)),
      };
      if (drag) return move(point.x, point.y);
      move(preferred ? bounds.left + preferred.x * (right - bounds.left) : right - 24,
        preferred ? top + preferred.y * (bounds.bottom - top) : bounds.bottom - 16);
    }
    function save() {
      preferred = {
        x: (point.x - bounds.left) / Math.max(1, bounds.right - bounds.left),
        y: (point.y - bounds.top) / Math.max(1, bounds.bottom - bounds.top),
      };
      try { localStorage.setItem(storageKey, JSON.stringify(preferred)); } catch { /* private browsing */ }
    }
    function down(e) {
      if (!e.isPrimary || e.button !== 0 || drag) return;
      e.preventDefault();
      e.stopPropagation();
      handle.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, dx: e.clientX - point.x, dy: e.clientY - point.y };
    }
    function follow(e) {
      if (drag?.id !== e.pointerId) return;
      e.preventDefault();
      move(e.clientX - drag.dx, e.clientY - drag.dy);
    }
    function end(e) {
      if (drag?.id !== e.pointerId) return;
      drag = null;
      if (e.type === 'pointerup') save();
      else layout();
    }
    function keys(e) {
      const delta = {ArrowLeft:[-10,0],ArrowRight:[10,0],ArrowUp:[0,-10],ArrowDown:[0,10]}[e.key];
      if (!delta) return;
      e.preventDefault();
      e.stopPropagation();
      move(point.x + delta[0], point.y + delta[1]);
      save();
    }
    const events = {pointerdown:down, pointermove:follow, pointerup:end, pointercancel:end, lostpointercapture:end, keydown:keys};
    for (const [type, fn] of Object.entries(events)) handle.addEventListener(type, fn);
    const observer = new ResizeObserver(layout);
    observer.observe(chart);
    observer.observe(panel);
    // A left-to-right flip can shift the safe rectangle without resizing it.
    const frame = chart.querySelector('[data-acg-chart-series]');
    if (frame) observer.observe(frame);
    viewport?.addEventListener('resize', layout);
    viewport?.addEventListener('scroll', layout);
    window.addEventListener('resize', layout);
    layout();
    return () => {
      observer.disconnect();
      viewport?.removeEventListener('resize', layout);
      viewport?.removeEventListener('scroll', layout);
      window.removeEventListener('resize', layout);
      for (const [type, fn] of Object.entries(events)) handle.removeEventListener(type, fn);
      for (const key of ['panel-x','panel-y','editor-width','editor-x','editor-y','visible-height']) panel.style.removeProperty('--' + key);
    };
  }, [hasTradeBadges]);

  return <>
    <button ref={grip} type="button" className="ls-grip" aria-label="Move execution panel"><GripVertical size={19}/></button>
    <button type="button" className="ls-fold" aria-expanded={!minimised} aria-label={minimised ? 'Restore execution panel' : 'Minimise execution panel'}
      onPointerDown={e => e.stopPropagation()} onClick={() => setMinimised(value => !value)}>
      {minimised ? <>Trade <ChevronUp size={15}/></> : <Minus size={16}/>}
    </button>
  </>;
}
