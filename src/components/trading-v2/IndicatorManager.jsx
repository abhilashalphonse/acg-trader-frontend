import React, { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowLeft, ChartNoAxesColumn, Check, Clock3, Grid2X2, Layers, Sigma, TrendingUp, Waves, Eye, EyeOff, Plus, Search, Settings2, SlidersHorizontal, Star, Trash2, X } from 'lucide-react';
import { STUDY_BY_ID } from '../../utils/studyCatalog.js';
import { INDICATOR_LIBRARY } from '../../utils/indicators.js';
import { abbreviations, INDICATOR_DETAILS, searchIndicators, settingsForSave, validateIndicatorSettings } from '../../utils/chartToolSettings.js';
import { LineStyleEditor, TimeframeEditor, ToolField, ToolTabs } from './ChartToolControls.jsx';

import './desktop/TerminalIndicatorsCompactV6.css';

const filterIcons = [Grid2X2, Star, Layers, Clock3, TrendingUp, Activity, Waves, ChartNoAxesColumn];
const categories = ['All', 'Favorites', 'ICT / SMC', 'Day trading', 'Trend', 'Momentum', 'Volatility', 'Volume'];
const sources = [['close', 'Close'], ['open', 'Open'], ['high', 'High'], ['low', 'Low'], ['hl2', 'HL2 · (high + low) / 2'], ['hlc3', 'HLC3 · typical price'], ['ohlc4', 'OHLC4 · average price']];
function summary({ id, settings: s = {} }) {
  if (id === 'macd') return `${s.fast} / ${s.slow} / ${s.signal}`;
  if (id === 'stochastic') return `${s.kPeriod} / ${s.dPeriod}`;
  if (id === 'bollinger') return `${s.period} / ${s.deviation}`;
  if (id === 'ribbon') return `${s.fast} / ${s.medium} / ${s.slow}`;
  if (s.swing) return `Swing ${s.swing} · ${s.limit ? 'Last ' + s.limit : 'Latest range'}`;
  if (id === 'fvg') return `${s.minTicks} tick minimum · Last ${s.limit}`;
  if (id === 'orb') return `${s.market.toUpperCase()} · ${s.minutes}m`;
  if (id === 'killzones') return `${s.window} · New York time`;
  if (s.anchor) return `UTC ${s.anchor}`;
  return s.period ? `${s.period} · ${s.source || 'bars'}` : id === 'vwap' ? s.sessionReset : 'Data feed volume';
}

export default function IndicatorManager({ popup = false, onClose = () => {}, limit = Infinity, applied = [], favorites = [], onAdd = () => {}, onRemove = () => {}, onToggleVisible = () => {}, onUpdate = () => {}, onToggleFavorite = () => {}, focusInstanceId = null, onClearFocus = () => {} }) {
  const [libraryQuery, setLibraryQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const appliedRef = useRef(null);
  const scrollRef = useRef({ Library: 0, 'On chart': 0 });
  const [category, setCategory] = useState('All');
  const [view, setView] = useState(focusInstanceId ? 'On chart' : 'Library');
  const [editingId, setEditingId] = useState(focusInstanceId);
  const [notice, setNotice] = useState('');
  const searchRef = useRef(null);
  const resultsRef = useRef(null);
  const shellRef = useRef(null);
  useEffect(() => { if (focusInstanceId) setEditingId(focusInstanceId); }, [focusInstanceId]);
  const editing = applied.find(item => item.instanceId === editingId);
  const library = view === 'Library';
  const query = library ? libraryQuery : appliedQuery;
  const setQuery = library ? setLibraryQuery : setAppliedQuery;
  const available = useMemo(() => searchIndicators(INDICATOR_LIBRARY, query, library ? category : 'All', favorites), [query, category, favorites, library]);
  const matches = available.flatMap(match => applied.filter(item => item.id === match.id));
  const filteredApplied = query.trim() ? matches : applied;
  const returnFocus = useRef(null);
  const openEditor = id => {
    scrollRef.current[view] = (library ? resultsRef : appliedRef).current?.scrollTop || 0;
    const button = document.activeElement;
    returnFocus.current = button === searchRef.current ? 'input' : id;
    setEditingId(id);
  };
  const closeEditor = () => { setEditingId(null); onClearFocus(); };
  const full = applied.length >= limit;
  const choose = (id, duplicate = false) => {
    const copies = applied.filter(item => item.id === id);
    if (!duplicate && copies.length) {
      if (copies.length > 1) {
        setAppliedQuery(INDICATOR_DETAILS[id][0]);
        setView('On chart');
      } else if (copies[0].visible === false) {
        onToggleVisible(copies[0].instanceId);
      } else openEditor(copies[0].instanceId);
      return;
    }
    if (full) return;
    onAdd(id);
    setNotice(INDICATOR_DETAILS[id][0] + ' selected.');
  };
  useLayoutEffect(() => {
    if (editing) {
      shellRef.current?.querySelector('.acg-tool-editor-heading button')?.focus({ preventScroll: true });
    } else {
      const list = (library ? resultsRef : appliedRef).current;
      list?.scrollTo(0, scrollRef.current[view]);
      if (returnFocus.current) {
        const previous = list && [...list.querySelectorAll('[data-edit-id]')].find(el => el.dataset.editId === returnFocus.current);
        (previous || searchRef.current)?.focus({ preventScroll: true });
        returnFocus.current = null;
      }
    }
  }, [editing, library, view]);
  useLayoutEffect(() => {
    scrollRef.current[view] = 0;
    (library ? resultsRef : appliedRef).current?.scrollTo(0, 0);
  }, [query, category, view, library]);
  const dismiss = useEffectEvent(onClose);
  useLayoutEffect(() => {
    if (!popup) return;
    const node = shellRef.current;
    const opener = document.activeElement;
    node.showPopover?.();
    if (window.matchMedia('(pointer: fine)').matches) searchRef.current?.focus({ preventScroll: true });
    const outside = event => {
      if (!node.contains(event.target) && !event.target.closest('[data-v4-header-tool="indicators"]')) dismiss();
    };
    const escape = event => {
      if (event.key === 'Escape' && event.target === document.body) dismiss();
    };
    document.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', outside);
      node.hidePopover?.();
      if (node.contains(document.activeElement) || document.activeElement === document.body) opener?.focus?.({ preventScroll: true });
    };
  }, [popup]);

  function handleKeys(event) {
    if (popup) event.stopPropagation();
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape' && popup) { event.preventDefault(); onClose(); return; }
    if (editing) return;
    const input = event.target === searchRef.current;
    if (input && event.key === 'Enter' && (library ? available.length : filteredApplied.length)) {
      event.preventDefault();
      if (!event.repeat) {
        if (library) choose(available[0].id);
        else openEditor(filteredApplied[0].instanceId);
      }
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const rows = [...shellRef.current.querySelectorAll('.study-select:not(:disabled), .acg-indicator-edit')];
    const index = rows.indexOf(event.target);
    if (!input && index < 0) return;
    event.preventDefault();
    const next = event.key === 'ArrowDown' ? rows[index + 1] : rows[input ? rows.length - 1 : index - 1];
    (next || searchRef.current)?.focus();
  }

  return <div ref={shellRef} className={`acg-chart-tools acg-indicators${popup ? ' study-popup' : ''}`}
    {...(popup ? { popover: 'manual', role: 'dialog', 'aria-label': 'Indicators', 'data-v4-header-menu': 'indicators' } : {})}
    onClick={event => {
      if (!popup || event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
        event.stopPropagation();
        onClose();
      }
    }}
    onKeyDown={handleKeys}>
    <div className="study-heading">
      {popup && <strong><Sigma size={17} aria-hidden="true" />Indicators</strong>}
      {!editing && <div role="group" aria-label="Indicator view" className="study-tabs">
        <button type="button" aria-pressed={library} onClick={() => setView('Library')}>Library</button>
        <button type="button" aria-label="On chart" aria-pressed={!library} onClick={() => { setAppliedQuery(''); setView('On chart'); }}>On chart <span>{applied.length}</span></button>
      </div>}
      {popup && <button className="study-close" type="button" aria-label="Close indicators" onClick={onClose}><X size={17} /></button>}
    </div>
    {editing ? <IndicatorSettings key={editing.instanceId} indicator={editing} onCancel={closeEditor} onApply={settings => { onUpdate(editing.instanceId, settings); setNotice(editing.name + ' settings applied.'); closeEditor(); }} /> : <>
      <div className="study-search">
        <Search size={16} aria-hidden="true" />
        <input ref={searchRef} aria-label="Search indicators" placeholder={library ? 'Search indicators' : 'Search on chart'} value={query} onChange={event => { setQuery(event.target.value); if (library) setCategory('All'); }} />
        {query && <button type="button" aria-label="Clear search" onClick={() => { setQuery(''); searchRef.current?.focus(); }}><X size={14} /></button>}
      </div>
      {library ? <div className="study-browser">
        <nav className="study-filters" role="group" aria-label="Indicator category">
          {categories.map((item, index) => {
            const Icon = filterIcons[index];
            return <React.Fragment key={item}>
              {index === 2 && <div className="study-caption">Categories</div>}
              <button type="button" aria-label={item} aria-pressed={category === item} onClick={() => { setCategory(item); setQuery(''); }}>
                <Icon size={15} strokeWidth={1.65} />{item === 'All' ? 'All indicators' : item}
              </button>
            </React.Fragment>;
          })}
        </nav>
        <section className="study-list">
          <div className="study-caption"><span>Name</span><span>{available.length} {available.length === 1 ? 'result' : 'results'}</span></div>
          <div ref={resultsRef} className="study-scroll">
            {available.map(({ id }) => {
              const copies = applied.filter(item => item.id === id);
              const count = copies.length;
              const hidden = count > 0 && copies.every(item => item.visible === false);
              const action = count > 1 ? 'Manage' : hidden ? 'Show' : count ? 'Configure' : 'Add';
              const favorite = favorites.includes(id);
              const [name, description] = INDICATOR_DETAILS[id];
              return <div key={id} className="acg-indicator-row study-row">
                <button type="button" className="study-star" aria-label={`${favorite ? 'Unfavorite' : 'Favorite'} ${name}`} aria-pressed={favorite} onClick={() => onToggleFavorite(id)}><Star size={14} fill={favorite ? 'currentColor' : 'none'} /></button>
                <button type="button" className="study-select" data-edit-id={copies[0]?.instanceId} aria-label={`${action} ${name}`} disabled={full && !count}
                  title={action + ' ' + name + ' — ' + description} onClick={() => choose(id)}>
                  <span>{name}</span><small>{abbreviations[id]}</small>
                  <span className="study-state">{count ? <>{hidden ? <EyeOff size={14} /> : <Check size={14} />}{count > 1 && count}</> : <Plus size={14} />}</span>
                </button>
                {count > 0 && id !== 'volume' && <button type="button" className="study-copy" aria-label={`Add another ${name}`} title={`Add another ${name}`} disabled={full} onClick={event => { if (event.detail < 2) choose(id, true); }}><Plus size={14} /></button>}
              </div>;
            })}
            {!available.length && <div className="acg-tool-empty"><strong>{category === 'Favorites' && !query ? 'No favorites yet' : 'No matching indicators'}</strong><span>{category === 'Favorites' && !query ? 'Star an indicator to save it here.' : 'Try a name, abbreviation or category.'}</span><button type="button" className="acg-tool-button" onClick={() => { setCategory('All'); setQuery(''); }}>Browse all indicators</button></div>}
          </div>
        </section>
      </div> : <div className="study-applied study-scroll" ref={appliedRef}>
        {applied.length > 0 && !filteredApplied.length && <div className="acg-tool-empty">No matching indicators on this chart</div>}
        {filteredApplied.map(indicator => <div key={indicator.instanceId} className="acg-indicator-row" data-hidden={indicator.visible === false}>
          <span className="acg-indicator-swatch" style={{ background: indicator.settings?.style?.color || '#8996a8' }} />
          <button type="button" className="acg-indicator-edit" data-edit-id={indicator.instanceId} onClick={() => openEditor(indicator.instanceId)}><strong>{indicator.name}</strong><span>{summary(indicator)}{indicator.visible === false ? ' · Hidden' : ''}</span></button>
          <div className="acg-tool-actions">
            <button type="button" className="acg-tool-icon" aria-label={`${indicator.visible === false ? 'Show' : 'Hide'} ${indicator.name}`} onClick={() => onToggleVisible(indicator.instanceId)}>{indicator.visible === false ? <EyeOff size={16} /> : <Eye size={16} />}</button>
            <button type="button" className="acg-tool-icon" aria-label={`Edit ${indicator.name}`} onClick={() => openEditor(indicator.instanceId)}><Settings2 size={16} /></button>
            <button type="button" className="acg-tool-icon acg-tool-danger" aria-label={`Remove ${indicator.name}`} onClick={() => { onRemove(indicator.instanceId); if (filteredApplied.length === 1) setAppliedQuery(''); setNotice(indicator.name + ' removed.'); }}><Trash2 size={16} /></button>
          </div>
        </div>)}
        {!applied.length && <div className="acg-tool-empty"><SlidersHorizontal size={22} /><strong>No indicators on this chart</strong><button type="button" className="acg-tool-button" onClick={() => setView('Library')}>Explore indicators</button></div>}
      </div>}
      <div className="study-footer">
        <span className="acg-tool-count">{full ? 'Chart limit reached' : applied.length + ' on chart'}</span>
        {library && <span className="study-keys"><kbd>↑</kbd><kbd>↓</kbd> Navigate <kbd>↵</kbd> Select</span>}
      </div>
    </>}
    <span className="sr-only" role="status">{notice}</span>
  </div>;
}

function IndicatorSettings({ indicator, onCancel, onApply }) {
  const [settings, setSettings] = useState(() => structuredClone(indicator.settings));
  const [tab, setTab] = useState('Inputs');
  const [attempted, setAttempted] = useState(false);
  const error = validateIndicatorSettings(indicator.id, settings);
  const patch = value => setSettings(current => ({ ...current, ...value }));
  const numeric = (key, label, min, max, step = 1) => <ToolField key={key} type="number" label={label} value={settings[key] ?? ''} min={min} max={max} step={step} onChange={value => patch({ [key]: value })} />;
  const id = indicator.id;
  const study = STUDY_BY_ID.get(id);
  const choice = (key, label, options) => <ToolField label={label} value={settings[key] ?? 'on'} options={options} onChange={value => patch({ [key]: value })} />;
  const styles = {
    adx: ['ADX', '+DI', '−DI'], ribbon: ['Fast EMA', 'Middle EMA', 'Slow EMA'],
    donchian: ['Outer bands', 'Basis'], keltner: ['Outer bands', 'Basis'],
    previous: ['Low', 'Open', 'High'], pivots: ['Support', 'Pivot', 'Resistance'],
    premium: ['Discount', 'Equilibrium', 'Premium'], orb: ['Low', null, 'High'],
    equal: ['Equal lows', null, 'Equal highs'], stochrsi: ['%K', null, '%D'],
    killzones: ['Session'], supertrend: ['Uptrend'],
  }[id] || (study?.placement === 'marks' ? ['Bullish', null, 'Bearish'] : ['Line']);
  return <form className="acg-tool-editor" noValidate onSubmit={event => { event.preventDefault(); setAttempted(true); if (!error) onApply(settingsForSave(settings)); }} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onCancel(); } }}>
    <div className="acg-tool-editor-heading"><button type="button" className="acg-tool-icon" aria-label="Cancel indicator settings" onClick={onCancel}><ArrowLeft size={18} /></button><div><strong>{INDICATOR_DETAILS[id][0]}</strong><span>Indicator settings</span></div></div>
    <ToolTabs label="Settings section" options={['Inputs', 'Style', 'Visibility']} value={tab} onChange={setTab} />
    <div className="acg-tool-editor-body">
      {tab === 'Inputs' && <><p className="acg-tool-help">{INDICATOR_DETAILS[id][1]}</p><div className="acg-tool-grid">
        {study?.fields.map(field => numeric(...field))}
        {settings.anchor && choice('anchor', 'Reference period', [['day', 'UTC day'], ['week', 'UTC week']])}
        {settings.history && choice('history', 'Show zones', [['active', 'Active only'], ['all', 'Include retired']])}
        {id === 'orb' && choice('market', 'Local open', [['ny', 'New York · 09:30'], ['london', 'London · 08:00'], ['asia', 'Tokyo · 09:00']])}
        {id === 'killzones' && choice('window', 'Session window', [['all', 'All windows'], ['asia', 'Asia'], ['london', 'London'], ['ny', 'New York'], ['close', 'London close']])}
        {study?.placement === 'marks' && choice('labels', 'Chart labels', [['on', 'Show'], ['off', 'Hide']])}
        {['ema', 'sma'].includes(id) && numeric('period', 'Length', 1, 500)}
        {['rsi', 'atr', 'bollinger'].includes(id) && numeric('period', 'Length', 2, 200)}
        {id === 'bollinger' && numeric('deviation', 'Standard deviations', 0.1, 10, 0.1)}
        {id === 'macd' && <>{numeric('fast', 'Fast length', 1, 100)}{numeric('slow', 'Slow length', 2, 200)}{numeric('signal', 'Signal smoothing', 1, 100)}</>}
        {id === 'stochastic' && <>{numeric('kPeriod', '%K length', 2, 100)}{numeric('dPeriod', '%D smoothing', 1, 50)}</>}
        {settings.source && <ToolField label="Source" value={settings.source} onChange={source => patch({ source })} options={sources} />}
        {id === 'vwap' && <ToolField label="Anchor / reset" value={settings.sessionReset} onChange={sessionReset => patch({ sessionReset })} options={[[ 'session', 'Instrument session'], ['utc-day', 'UTC day'], ['utc-week', 'UTC week'], ['none', 'Continuous']]} />}
        {['rsi', 'stochastic', 'mfi', 'stochrsi'].includes(id) && <>{numeric('lowerGuide', 'Lower guide', 0, 100)}{numeric('upperGuide', 'Upper guide', 0, 100)}</>}
      </div>
      {study?.category === 'ICT / SMC' && id !== 'killzones' && <p className="acg-tool-help">Uses closed candles only.{settings.swing ? ' Swings confirm after ' + settings.swing + ' bars on the right.' : ''}</p>}
      {id === 'orb' && <p className="acg-tool-help">Choose a chart interval that divides the range exactly. Session times follow the local market clock.</p>}
      {id === 'volume' && <p className="acg-tool-help">Volume uses the available data feed. No calculation inputs are required.</p>}</>}
      {tab === 'Style' && <>
        {study ? <>
          {['style', 'midStyle', 'signalStyle'].map((key, index) => styles[index] && <LineStyleEditor key={key} label={styles[index]} value={settings[key]} onChange={value => patch({ [key]: value })} />)}
          {id === 'supertrend' && <ToolField type="color" label="Downtrend color" value={settings.signalStyle.color} onChange={color => patch({ signalStyle: { ...settings.signalStyle, color } })} />}
        </> : id === 'volume' ? <p className="acg-tool-help">Volume bars follow the chart’s up and down candle colors.</p> : <LineStyleEditor label={id === 'bollinger' ? 'Outer bands' : id === 'macd' ? 'MACD' : id === 'stochastic' ? '%K' : 'Line'} value={settings.style} onChange={style => patch({ style })} />}
        {id === 'bollinger' && <LineStyleEditor label="Basis" value={settings.midStyle} onChange={midStyle => patch({ midStyle })} />}
        {['macd', 'stochastic'].includes(id) && <LineStyleEditor label={id === 'macd' ? 'Signal' : '%D'} value={settings.signalStyle} onChange={signalStyle => patch({ signalStyle })} />}
      </>}
      {tab === 'Visibility' && <TimeframeEditor value={settings.timeframeVisibility} onChange={timeframeVisibility => patch({ timeframeVisibility })} />}
    </div>
    {attempted && error && <p className="acg-tool-error" role="alert">{error}</p>}
    <div className="acg-tool-footer"><button type="button" className="acg-tool-button acg-tool-reset" onClick={() => { setSettings(structuredClone(INDICATOR_LIBRARY.find(item => item.id === id).defaults)); setAttempted(false); }}>Reset defaults</button><button type="button" className="acg-tool-button" onClick={onCancel}>Cancel</button><button type="submit" className="acg-tool-button acg-tool-primary">Apply</button></div>
  </form>;
}
