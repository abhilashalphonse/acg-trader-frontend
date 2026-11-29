// Strict chart-only vocabulary; no model output or execution instructions.
const rules=[
 ['SUPPORT','support(?: levels?| lines?)?','support levels'],
 ['RESISTANCE','resistance(?: levels?| lines?)?','resistance levels'],
 ['SUPPORT_RESISTANCE','(?:support and resistance|resistance and support)(?: levels?| lines?)?','support/resistance levels'],
 ['TRENDLINES','trend[ -]?lines?','trendlines'],
 ['ASCENDING_TRENDLINE','(?:ascending|rising|uptrend) trend[ -]?lines?','ascending trendlines'],
 ['DESCENDING_TRENDLINE','(?:descending|falling|downtrend) trend[ -]?lines?','descending trendlines'],
 ['CHANNELS','(?:(?:parallel|price) )?channels?','parallel channel boundaries'],
 ['ASCENDING_CHANNEL','(?:ascending|rising|bullish)(?: parallel| price)? channels?','ascending channel boundaries'],
 ['DESCENDING_CHANNEL','(?:descending|falling|bearish)(?: parallel| price)? channels?','descending channel boundaries'],
 ['HORIZONTAL_CHANNEL','(?:horizontal|sideways)(?: parallel| price)? channels?','horizontal channel boundaries']
];
const commands=new Map(rules.map(([id,noun,label])=>[id,{pattern:new RegExp('^(?:mark|draw|plot) (?:the )?(?:significant |key |current |recent )?'+noun+'(?: on (?:my|the) chart)?[.!]?$','i'),label}]));
export function classicalDrawingCommand(question){
 if(typeof question!=='string')return null;
 for(const [id,rule] of commands)if(rule.pattern.test(question))return id;
 return null;
}
export const isClassicalDrawingCommand=command=>commands.has(command);
export const classicalDrawingDescription=command=>commands.get(command)?.label??null;
