// Strict deterministic orchestration: direct user creation only.
// Existing single-command parser remains authoritative for every clause.
const begin=/^(?:please )?(?:draw|mark|plot|show me) /i;
const connectors=/(?:, ?(?:and |then )?| and then | and | then |; ?)/i;
const nativeVerb=/^(?:draw|mark|plot) /i;
const naturalPrefix=/^(?:please )?(?:show me|draw|mark|plot) /i;
export function normalizeNaturalDrawing(q){
 if(!naturalPrefix.test(q))return q;
 return q.replace(/^please /i,'').replace(/^show me /i,'mark ').replace(/^(draw|mark|plot) (?:the )?(?:important|major) /i,'$1 key ');
}
export const isCompoundDrawingCommand=c=>c?.kind==='COMPOUND_CREATE';
export function compoundDrawingCommand(question,parseSingle){
 if(typeof question!=='string'||!begin.test(question)||question.length>1024)return null;
 // No clause may redirect the symbol, timeframe, trade or destructive action.
 const q=normalizeNaturalDrawing(question).replace(/(?: on (?:my|the) chart)?[.!]?$/i,'');
 const body=q.replace(nativeVerb,'');
 if(!connectors.test(body))return null;
 // Prefer longest exact existing clause, e.g. premium and discount zones.
 // Bound the partition search to six fragments, three commands.
 const parts=body.split(connectors);
 if(parts.length<2||parts.length>6||parts.some(p=>!p.trim()))return null;
 // Preserve connectors when a compound noun is reconstructed. Only "and"
 // can join fragments within a single existing native command.
 const matches=[];
 const walk=(start,commands)=>{
  if(start===parts.length){if(commands.length>=2&&commands.length<=3)matches.push(commands);return;}
  if(commands.length===3)return;
  for(let end=Math.min(parts.length,start+3);end>start;end--){
   const clause=parts.slice(start,end).join(' and ').trim();
   const c=parseSingle(nativeVerb.test(clause)?clause:'mark '+clause);
   if(typeof c!=='string'||c==='UNDO'||c.includes('_THEN_'))continue;
   walk(end,[...commands,c]);
  }
 };
 walk(0,[]);
 if(!matches.length)return null;
 // Prefer intact recognized multi-shape groups; reject equally plausible parses.
 const min=Math.min(...matches.map(x=>x.length));
 const unique=new Map(matches.filter(x=>x.length===min).map(x=>[JSON.stringify(x),x]));
 if(unique.size!==1)return null;
 const commands=[...unique.values()][0];
 if(new Set(commands).size!==commands.length)return null;
 return Object.freeze({kind:'COMPOUND_CREATE',commands:Object.freeze(commands)});
}
// Recognize unsupported action-like requests separately from analysis. Do not
// change existing parser null contracts or accidentally dispatch to a provider.
export function unsupportedDrawingIntent(question){
 if(typeof question!=='string')return false;
 const q=question.trim().replace(/\s+/g,' ');
 if(/^(?:please )?(?:draw|mark|plot|show me) /i.test(q)&&/\b(?:order blocks?|liquidity|fvgs?|fair value gaps?|trendlines?|channels?|fibonacci|fib|premium|discount|equilibrium|swing range|support|resistance|long position|short position|bos|choch|mss|supply|demand)\b/i.test(q))return true;
 return /^(?:please )?(?:remove|delete|extend|shorten|change|set|undo|hide|move) (?:.*\b)?(?:drawing|drawings|fibonacci|trendline|rectangle|order blocks?|liquidity|fvg|channel|that)\b/i.test(q);
}
