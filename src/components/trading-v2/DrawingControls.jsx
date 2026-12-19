import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronRight, Eye, EyeOff, Lock, LockOpen, Magnet, PencilLine, RotateCcw, Trash2, Undo2 } from 'lucide-react';
import { getDrawingSnapshot, subscribeDrawings, undoDrawings, visibleDrawingOnTimeframe } from '../../utils/drawingStore.js';
import { drawingToolLabel } from '../../utils/drawingTools.js';
import './DrawingControls.css';

function useDrawings(symbol) {
  const subscribe = useCallback(listener => subscribeDrawings(symbol, listener), [symbol]);
  const snapshot = () => getDrawingSnapshot(symbol);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function DrawingUndo({ notice, dismiss }) {
  const history = useDrawings(notice.symbol);
  useEffect(() => {
    if (history.revision !== notice.revision) {
      dismiss(null);
      return;
    }
    const timer = setTimeout(() => dismiss(null), 6000);
    return () => clearTimeout(timer);
  }, [notice, history.revision, dismiss]);
  if (history.revision !== notice.revision) return null;
  return <div className="acg-draw-undo" role="status">
    {notice.count === 1 ? 'Drawing deleted' : notice.count + ' drawings deleted'}
    <button type="button" onClick={() => {
      if (getDrawingSnapshot(notice.symbol).revision === notice.revision) undoDrawings(notice.symbol);
      dismiss(null);
    }}><Undo2 size={15}/>Undo</button>
  </div>;
}

// The rail scrolls independently of the chart. Float beside its button even
// inside a clipped chart pane, including the browser's fullscreen element.
function Flyout({ anchor, label, tip = false, close, children }) {
  const panel = useRef(null);
  useLayoutEffect(() => {
    const node = panel.current;
    const position = () => {
      const box = anchor.getBoundingClientRect();
      const left = box.right + 8;
      const x = left + node.offsetWidth <= window.innerWidth - 8 ? left : box.left - node.offsetWidth - 8;
      node.style.left = Math.max(8, x) + 'px';
      const rail = anchor.closest('[data-v4-drawing-toolbar], [data-acg-mobile-audit-palette]');
      const bottom = Math.min(window.innerHeight, rail?.getBoundingClientRect().bottom ?? window.innerHeight);
      node.style.top = Math.max(8, Math.min(bottom - node.offsetHeight - 8,
        box.top + (box.height - node.offsetHeight) / 2)) + 'px';
    };
    position();
    if (!tip) node.querySelector('[data-initial]')?.focus({ preventScroll: true });
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [anchor, tip, label]);
  useEffect(() => {
    if (tip) return;
    const outside = e => {
      if (!panel.current?.contains(e.target) && !anchor.contains(e.target)) close();
    };
    const keydown = e => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close();
      anchor.focus({ preventScroll: true });
    };
    document.addEventListener('keydown', keydown, true);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('keydown', keydown, true);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
    };
  }, [anchor, close, tip]);
  return createPortal(<div ref={panel} role={tip ? 'tooltip' : 'dialog'} aria-label={label}
    className={tip ? 'acg-draw-tip' : 'acg-draw-flyout'}>{children}</div>,
    document.fullscreenElement || document.body);
}

const strengths = [
  ['off', 'Off', 'Draw freely'],
  ['weak', 'Weak', 'Snap near candle prices'],
  ['strong', 'Strong', 'Always snap to the nearest price'],
];

export default function DrawingControls({
  drawingKey, symbol, timeframe, selectedId, onDelete, tradePlanActive, collapsed = false,
  showDrawings = true, onToggleVisibility, onRestoreHiddenDrawings, drawingSnap = 'off', onSnapChange,
  lockAllDrawings, onToggleLock, keepDrawingTool, onTogglePin,
}) {
  const { present, revision } = useDrawings(drawingKey);
  const hiddenCount = present.filter(item => item.hidden).length;
  const visible = showDrawings ? present.filter(d => visibleDrawingOnTimeframe(d, timeframe)) : [];
  const selected = visible.find(item => item.id === selectedId);
  const removable = visible.filter(item => !item.locked);
  const [popup, setPopup] = useState(null);
  const [tip, setTip] = useState(null);
  const close = useCallback(() => setPopup(null), [setPopup]);
  const locked = lockAllDrawings || selected?.locked;
  const canDelete = !tradePlanActive && !locked && removable.length > 0;
  const mode = strengths.find(([id]) => id === drawingSnap)?.[1] || 'Off';
  const deleteLabel = selected ? 'Delete selected drawing' : 'Delete drawings';
  const deleteHint = locked ? 'Unlock to delete' : !showDrawings ? 'Show drawings to delete'
    : !removable.length ? 'No unlocked drawings' : selected ? 'Delete ' + drawingToolLabel(selected.type).toLowerCase() : 'Delete drawings…';
  // A dialog belongs to the exact chart state that opened it.
  const scope = JSON.stringify([drawingKey, timeframe, revision, selectedId, tradePlanActive, collapsed, lockAllDrawings, showDrawings]);
  if (popup && popup.scope !== scope) setPopup(null);

  function button(id, Icon, label, pressed, action, { hint = label, disabled = tradePlanActive, menu = false } = {}) {
    const open = popup?.id === id;
    return <button type="button" className="acg-draw-action" data-v4-drawing-control={id}
      aria-label={label} aria-pressed={pressed} aria-haspopup={menu ? 'dialog' : undefined}
      aria-expanded={menu ? open : undefined} disabled={disabled}
      onMouseEnter={e => setTip({ id, anchor: e.currentTarget })}
      onMouseLeave={() => setTip(null)}
      onFocus={e => { if (e.currentTarget.matches(':focus-visible')) setTip({ id, anchor: e.currentTarget }); }}
      onBlur={() => setTip(null)}
      onClick={e => {
        setTip(null);
        setPopup(menu && !open ? { id, anchor: e.currentTarget, revision, scope } : null);
        if (!menu) action();
      }}>
      <Icon size={19} strokeWidth={1.7}/>
      {id === 'snap' && <ChevronRight className="acg-draw-caret" size={10} strokeWidth={2}/>}
      {id === 'snap' && drawingSnap !== 'off' && <span className="acg-draw-strength">{mode[0]}</span>}
      {id === 'pin' && <Lock className="acg-draw-stay" size={10} strokeWidth={2.2}/>}
      {tip?.id === id && !popup && <Flyout tip anchor={tip.anchor} label={hint}>{hint}</Flyout>}
    </button>;
  }

  if (collapsed && !present.length) return null;
  return <section className="acg-draw-controls" data-v4-drawing-controls role="group" aria-label="Drawing controls">
    {!collapsed && <>
      {button('snap', Magnet, 'Magnet mode', drawingSnap !== 'off', null, { menu: true, hint: 'Magnet · ' + mode })}
      {button('pin', PencilLine, 'Stay in drawing mode', keepDrawingTool, onTogglePin)}
      {button('lock', lockAllDrawings ? Lock : LockOpen, lockAllDrawings ? 'Unlock all drawings' : 'Lock all drawings', lockAllDrawings, onToggleLock)}
      {button('visibility', showDrawings ? Eye : EyeOff, showDrawings ? 'Hide all drawings' : 'Show all drawings',
        !showDrawings, onToggleVisibility, { disabled: false, hint: (showDrawings ? 'Hide drawings' : 'Show drawings') + ' · ' + present.length })}
      {hiddenCount > 0 && button('restore-hidden', RotateCcw, 'Restore ' + hiddenCount + ' hidden drawings', undefined, onRestoreHiddenDrawings)}
      <span className="acg-draw-separator"/>
    </>}
    {button('delete', Trash2, deleteLabel, undefined, () => onDelete([selected.id], revision),
      { disabled: !canDelete, menu: !selected, hint: deleteHint })}
    {popup?.id === 'snap' && !tradePlanActive && <Flyout label="Magnet mode" anchor={popup.anchor} close={close}>
      <strong>Magnet mode</strong>
      {strengths.map(([id, name, description]) => <button type="button" key={id}
        data-initial={drawingSnap === id || undefined} aria-pressed={drawingSnap === id}
        onClick={() => { onSnapChange?.(id); close(); popup.anchor.focus({ preventScroll: true }); }}>
        <span>{name}<small>{description}</small></span>{drawingSnap === id && <Check size={16}/>}
      </button>)}
    </Flyout>}
    {popup?.id === 'delete' && canDelete && !selected && popup.revision === revision &&
      <Flyout label="Delete drawings" anchor={popup.anchor} close={close}>
        <strong>{removable.length === 1 ? 'Delete drawing?' : 'Delete ' + removable.length + ' drawings?'}</strong>
        <p>{removable.length === 1
          ? drawingToolLabel(removable[0].type) + ' will be removed from every ' + symbol + ' timeframe where it appears.'
          : 'Remove visible, unlocked drawings on ' + symbol + ' across the timeframes they appear on.'}</p>
        <div className="acg-draw-actions">
          <button type="button" data-initial onClick={() => { close(); popup.anchor.focus({ preventScroll: true }); }}>Cancel</button>
          <button type="button" onClick={() => { onDelete(removable.map(d => d.id), popup.revision); close(); }}>
            <Trash2 size={15}/>Delete
          </button>
        </div>
      </Flyout>}
  </section>;
}
