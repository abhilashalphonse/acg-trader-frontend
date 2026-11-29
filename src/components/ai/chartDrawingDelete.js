// Deletion is always a separately confirmed native mutation. Never trust
// persisted metadata as authority; verified session ownership is mandatory.
import {isNativeAnnotationType,annotationKind} from './chartDrawingGeometry.js';
import {drawingOwnership} from './chartDrawingInventory.js';
import {visibleDrawingOnTimeframe} from '../../utils/drawingStore.js';
import {canonicalDrawingTimeframe} from '../../utils/drawingTools.js';

const semanticRules=[
 ['ORDER_BLOCK',/^(?:order blocks?|obs?)$/i,'order block'],
 ['FIBONACCI',/^(?:fibonacci(?: retracements?)?|fib(?: retracements?)?)$/i,'Fibonacci'],
 ['FVG',/^(?:fvgs?|fair value gaps?)$/i,'fair value gap'],
 ['LIQUIDITY',/^liquidity (?:lines?|levels?)$/i,'liquidity line'],
 ['SUPPORT',/^support(?: levels?| lines?)?$/i,'support'],
 ['RESISTANCE',/^resistance(?: levels?| lines?)?$/i,'resistance'],
 ['PREMIUM',/^premium zones?$/i,'premium zone'],
 ['DISCOUNT',/^discount zones?$/i,'discount zone'],
 ['EQUILIBRIUM',/^equilibrium(?: levels?)?$/i,'equilibrium'],
 ['SWING_RANGE',/^swing ranges?$/i,'swing range'],
 ['TRENDLINE',/^trendlines?$/i,'trendline'],
 ['CHANNEL',/^(?:parallel )?channels?$/i,'channel boundary'],
 ['RISK_REWARD',/^(?:risk\/reward|position drawings?)$/i,'position drawing'],
 ['SUPPLY',/^supply zones?$/i,'supply zone'],
 ['DEMAND',/^demand zones?$/i,'demand zone'],
 ['BOS',/^bos(?: levels?)?$/i,'BOS'],
 ['CHOCH',/^choch(?: levels?)?$/i,'CHoCH'],
 ['MSS',/^mss(?: levels?)?$/i,'MSS'],
 ['SWEEP',/^liquidity sweeps?$/i,'liquidity sweep']
];
const semantic=name=>semanticRules.find(([,regex])=>regex.test(name));
export function drawingDeleteCommand(question){
 if(typeof question!=='string')return null;
 const q=question.trim().replace(/\s+/g,' ');
 const bulk=/^(?:delete|remove) all (?:the )?ai(?:-created)? (.+?)(?: on (?:my|the) chart)?[.!]?$/i.exec(q);
 if(bulk){
  const name=bulk[1],rule=semantic(name);
  if(/^drawings$/i.test(name)||rule)return Object.freeze({selected:false,target:null,bulk:true,semantic:rule?.[0]??null,label:rule?.[2]??'drawing'});
  return null;
 }
 const m=/^(?:delete|remove) (?:the )?(selected )?(?:ai )?(fvg|fair value gap|liquidity line|liquidity level|drawing)[.!]?$/i.exec(q);
 if(m){
  const target=/^(?:fvg|fair value gap)$/i.test(m[2])?'rectangle':/^liquidity /i.test(m[2])?'hline':null;
  return target||m[1]?Object.freeze({selected:!!m[1],target}):null;
 }
 const named=/^(?:delete|remove) (?:the )?(selected |that )?(?:ai(?:-created)? )?(.+?)[.!]?$/i.exec(q);
 if(!named)return null;
 const rule=semantic(named[2]);
 return rule?Object.freeze({selected:!!named[1],target:null,bulk:false,semantic:rule[0],label:rule[2]}):null;
}
export function resolveDrawingDeletion({question,workspace,snapshot,selection}={}){
 const command=drawingDeleteCommand(question),frame=canonicalDrawingTimeframe(workspace?.timeframe);
 if(!command||!Array.isArray(snapshot?.present)||!workspace?.symbol||!workspace.chartInstanceId||!frame)return {state:'DENIED'};
 let matches=snapshot.present.filter(d=>isNativeAnnotationType(d.type)&&(!command.target||d.type===command.target&&(command.target==='rectangle'?annotationKind(d)==='FVG':annotationKind(d)==='LIQUIDITY'))&&(!command.semantic||annotationKind(d)===command.semantic)&&visibleDrawingOnTimeframe(d,frame));
 if(command.bulk)matches=matches.filter(d=>d.createdBy==='ai');
 if(command.selected){
  if(selection?.symbol!==workspace.symbol||selection.chartInstanceId!==workspace.chartInstanceId)return {state:'NO_TARGET'};
  matches=matches.filter(d=>d.id===selection.selectedId);
 }
 if(!matches.length)return {state:'NO_TARGET'};
 if(!command.bulk&&matches.length!==1)return {state:'AMBIGUOUS_TARGET'};
 if(matches.length>8)return {state:'LIMIT_EXCEEDED'};
 // A channel pair must be removed together; never delete only one boundary.
 if(matches.some(d=>annotationKind(d)==='CHANNEL')&&(!command.bulk||command.semantic!=='CHANNEL'))return {state:'PROTECTED_TARGET'};
 if(matches.some(d=>d.locked||drawingOwnership(workspace.symbol,d)!=='VERIFIED_AI'||canonicalDrawingTimeframe(d.sourceTimeframe)!==frame))return {state:'PROTECTED_TARGET'};
 return {state:'READY',current:matches[0],currents:matches,command};
}
