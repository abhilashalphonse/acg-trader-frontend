// Explicit native chart-only range commands.
const rules=[
 ['FIBONACCI','(?:fibonacci(?: retracements?)?|fib(?: retracements?)?)','Fibonacci retracement drawings'],
 ['PREMIUM','premium zones?','premium zones'],
 ['DISCOUNT','discount zones?','discount zones'],
 ['EQUILIBRIUM','(?:equilibrium(?: levels?)?|50% (?:level|equilibrium))','equilibrium levels'],
 ['PREMIUM_DISCOUNT','(?:premium and discount|discount and premium)(?: zones?)?','premium/discount range drawings'],
 ['SWING_RANGE','(?:swing|dealing) ranges?','swing ranges']
];
const commands=new Map(rules.map(([id,noun,label])=>[id,{pattern:new RegExp('^(?:mark|draw|plot) (?:the )?(?:current |latest |recent |key )?'+noun+'(?: on (?:my|the) chart)?[.!]?$','i'),label}]));
export function swingRangeCommand(question){
 if(typeof question!=='string')return null;
 for(const [id,rule] of commands)if(rule.pattern.test(question))return id;
 return null;
}
export const isSwingRangeCommand=command=>commands.has(command);
export const swingRangeDescription=command=>commands.get(command)?.label??null;
