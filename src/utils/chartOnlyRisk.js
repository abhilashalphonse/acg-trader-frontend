// Geometry-only ratio, reduced exactly from decimal prices (not binary
// floating-point subtraction). No account, quote, sizing or execution inputs.
export const isChartOnlyRisk=d=>d?.aiKind==='RISK_REWARD'||(d?.createdBy==='ai'&&['long-position','short-position'].includes(d?.type));
function decimalParts(n){
 if(typeof n!=='number'||!Number.isFinite(n)||n<=0||n>1e12)return null;
 const m=/^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(n));
 if(!m)return null;
 const fraction=m[2]||'', exponent=Number(m[3]||0)-fraction.length;
 if(Math.abs(exponent)>30)return null;
 return {coefficient:BigInt(m[1]+fraction),exponent};
}
function gcd(a,b){while(b){const r=a%b;a=b;b=r;}return a;}
export function exactRiskRatio(d){
 if(!['long-position','short-position'].includes(d?.type))return null;
 const values=[d.a?.price,d.b?.price,d.riskTarget?.price],parts=values.map(decimalParts);
 if(parts.some(p=>!p))return null;
 const exponent=Math.min(...parts.map(p=>p.exponent));
 const [entry,stop,target]=parts.map(p=>p.coefficient*10n**BigInt(p.exponent-exponent));
 const risk=d.type==='long-position'?entry-stop:stop-entry;
 const reward=d.type==='long-position'?target-entry:entry-target;
 if(risk<=0n||reward<=0n)return null;
 const divisor=gcd(risk,reward);
 return Object.freeze({text:(risk/divisor).toString()+':'+(reward/divisor).toString(),ratio:Number(reward)/Number(risk)});
}
