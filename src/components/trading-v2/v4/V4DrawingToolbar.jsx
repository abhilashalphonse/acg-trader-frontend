import React from 'react';
import DrawingControls from '../DrawingControls.jsx';
import { DRAWING_TOOL_LABELS, V4_DRAWING_TOOL_SECTIONS } from '../../../utils/drawingTools.js';
import { DRAWING_TOOL_ICONS } from '../DrawingToolIcons.jsx';
import './V4DrawingToolbar.css';

export default function V4DrawingToolbar({
  selectedTool = 'cursor',
  onSelectTool = () => {},
  tradePlanActive = false,
  ...controls
}) {
  return <>
    <div className="acg-v4-drawing-scroll" data-v4-drawing-scroll aria-label="Drawing and analysis tools">
      {V4_DRAWING_TOOL_SECTIONS.map((section,index)=>(
        <div key={section.id} data-v4-drawing-section={section.id}
          className="acg-v4-drawing-section" role="group" aria-label={section.label}>
          {index>0 && <div className="acg-v4-drawing-divider" aria-hidden="true"/>}
          {section.tools.map(id=>{
            const Icon=DRAWING_TOOL_ICONS[id];
            const label=DRAWING_TOOL_LABELS[id];
            return <button key={id} type="button" data-v4-drawing-tool={id}
              className="acg-v4-drawing-button"
              aria-label={label} title={label} aria-pressed={selectedTool===id}
              disabled={tradePlanActive}
              onClick={()=>onSelectTool(id)}>
              <Icon size={18} strokeWidth={1.7}/>
            </button>;
          })}
        </div>
      ))}
    </div>
    <DrawingControls {...controls} tradePlanActive={tradePlanActive}/>
  </>;
}
