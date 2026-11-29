// Direct, explicit visual instructions only. Malformed position-drawing
// intents stay local; they must never fall through to provider generation.
import { exactRiskRatio } from '../../utils/chartOnlyRisk.js';
const prefix=/^(?:draw|mark|plot) (?:a |the )?(?:long|short) position\b/i;
const decimal='([0-9]{1,12}(?:\\.[0-9]{1,8})?)';
const pattern=new RegExp('^(?:draw|mark|plot) (?:a |the )?(long|short) position (?:with )?entry(?: at|:| =)? '+decimal+'(?:,? (?:and )?)'+
 '(?:sl|stop[- ]loss)(?: at|:| =)? '+decimal+'(?:,? (?:and )?)'+
 '(?:tp|take[- ]profit)(?: at|:| =)? '+decimal+'(?: on (?:my|the) chart)?[.!]?$','i');
const invalid=Object.freeze({kind:'RISK_REWARD',valid:false});
function parsePrice(raw){
 const n=Number(raw);
 if(!Number.isFinite(n)||n<=0||n>1e12)return null;
 // Reject input whose decimal value cannot be round-tripped without changing it.
 const canon=s=>s.replace(/^0+(?=\d)/,'').replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
 if(canon(raw)!==canon(n.toFixed((raw.split('.')[1]||'').length)))return null;
 return n;
}
export function riskPositionCommand(question){
 if(typeof question!=='string')return null;
 const q=question.trim().replace(/\s+/g,' ');
 if(!prefix.test(q))return null;
 const m=pattern.exec(q);if(!m)return invalid;
 const [,sideRaw,e,s,t]=m,side=sideRaw.toLowerCase(),entry=parsePrice(e),stop=parsePrice(s),target=parsePrice(t);
 if(!exactRiskRatio({type:side+'-position',a:{price:entry},b:{price:stop},riskTarget:{price:target}}))return invalid;
 return Object.freeze({kind:'RISK_REWARD',valid:true,side,entry,stop,target});
}
export const isRiskPositionCommand=command=>command?.kind==='RISK_REWARD';
