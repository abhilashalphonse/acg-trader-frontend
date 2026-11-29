// Explicit local drawing intents only. No provider interpretation or execution.
const nounPrefix='(?:the )?(?:significant |key |current |recent )?';
const verb='(?:mark|draw|plot) ';
const end='(?: on (?:my|the) chart)?[.!]?$';
const rules=Object.freeze([
 ['ORDER_BLOCK','(?:order[ -]?blocks?|obs?)','order block zones'],
 ['BULLISH_ORDER_BLOCK','bullish (?:order[ -]?blocks?|obs?)','bullish order block zones'],
 ['BEARISH_ORDER_BLOCK','bearish (?:order[ -]?blocks?|obs?)','bearish order block zones'],
 ['BOS','(?:bos|breaks? of structure)','BOS levels'],
 ['CHOCH','(?:choch|changes? of character)','CHoCH levels'],
 ['MSS','(?:mss|market structure shifts?)','MSS levels'],
 ['SWEEP','liquidity sweeps?','liquidity sweeps'],
 ['BUY_SIDE_SWEEP','buy[- ]side (?:liquidity )?sweeps?','buy-side sweeps'],
 ['SELL_SIDE_SWEEP','sell[- ]side (?:liquidity )?sweeps?','sell-side sweeps'],
 ['SUPPLY','supply zones?','supply zones'],
 ['DEMAND','demand zones?','demand zones'],
 ['SUPPLY_DEMAND','(?:supply and demand|demand and supply)(?: zones?)?','supply and demand zones'],
 ['STRUCTURE','(?:market structure|bos and choch|breaks? of structure and changes? of character)','market structure levels']
]);
const commands=new Map(rules.map(([id,noun,label])=>[id,{pattern:new RegExp('^'+verb+nounPrefix+noun+end,'i'),label}]));
export function marketStructureCommand(question){
 if(typeof question!=='string')return null;
 for(const [id,rule] of commands)if(rule.pattern.test(question))return id;
 return null;
}
export const isMarketStructureCommand=command=>commands.has(command);
export const marketStructureDescription=command=>commands.get(command)?.label??null;
export function matchesMarketStructureCommand(command,g){
 if(command==='STRUCTURE')return g.kind==='BOS'||g.kind==='CHOCH';
 if(command==='SUPPLY_DEMAND')return g.kind==='SUPPLY'||g.kind==='DEMAND';
 if(command==='BULLISH_ORDER_BLOCK'||command==='BEARISH_ORDER_BLOCK')return g.kind==='ORDER_BLOCK'&&g.label.startsWith(command==='BULLISH_ORDER_BLOCK'?'Bullish ':'Bearish ');
 if(command==='BUY_SIDE_SWEEP'||command==='SELL_SIDE_SWEEP')return g.kind==='SWEEP'&&g.label.startsWith(command==='BUY_SIDE_SWEEP'?'Buy-side ':'Sell-side ');
 return g.kind===command;
}
