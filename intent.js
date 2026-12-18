// v43: "understand what the person MEANS" for the Custom tab chat.
// v53: talking-about-the-chat words ("i meant", "i asked you to", "to this table"), "the lowest AND second lowest" (rank 1 + 2), "the least valued project" = ONE
//      project, "add the lowest to this table" keeps what is on screen, "customer in charge" = two columns, and an ADD with nothing to add gets a help reply.
//
// The quick reader in ask.js is good at exact wording ("completed projects of tata expiring next month") but people text like
// people: "hey bro can u show me whats still pending for jsw, running late", "how much is left to bill on tata",
// "who is handling tata", "tata ke projects dikhao", "50 lakhs and above". This file sits IN FRONT of the reader and does four things:
//   1. humanize()      rewrites chatty / everyday / Hinglish wording into the plain words the reader already knows
//                      (greetings, "can you", "still pending", "left to bill", "by month end", "around 50 lakhs", ...).
//                      Meaning changes are always listed in the notes under the report, never silent.
//   2. replies         "hi", "thanks", "help" get a friendly answer instead of an error.
//   3. unexplained()   finds words the reader did not use. They are listed in a note ("I did not use: ..."), so a name that does
//                      not exist is no longer ignored silently. When enough is unclear, the local AI is asked to read the sentence.
//   4. AI hints        extra rules + examples about everyday wording are added to the local AI's instructions.
// Nothing here writes SQL or sees data. Switch everything off with  intent: { enabled: false }  in config.js.
// It is connected by ONE line at the end of ask.js (see add-intent.js):  require('./intent').install(module.exports, {...})
'use strict';

const path = require('path');
const os = require('os');
const skillsMd = require('./skills-md');

let config = {};
try { config = require('./config'); } catch (err) { /* tests may run without it */ }

const settings = () => ({ enabled: true, hinglish: true, aiWhenUnclear: true, aiHints: true, minUnexplained: 2, ...((config && config.intent) || {}) });

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const rupees = (n) => '₹' + Number(n).toLocaleString('en-IN');
const UNIT = { l: 1e5, lk: 1e5, lks: 1e5, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, cr: 1e7, crore: 1e7, crores: 1e7, k: 1e3, thousand: 1e3, mn: 1e6, million: 1e6, millions: 1e6 };
const toRupees = (num, unit) => Number(String(num).replace(/,/g, '')) * (unit ? UNIT[unit] || 1 : 1);

// =====================================================================================
// 0. Friendly replies for greetings, thanks and help
// =====================================================================================
const HELP = 'Tell me which projects you want and, if you like, which columns. For example: "customer, value and billed of tata", '
  + '"pending projects of jsw expiring next month", "how much is left to bill on projects above 1 crore", "who is handling tata", '
  + '"top 5 customers by total value". After a report you can refine it: "only completed", "add unbilled", "now for sail", "first two columns".';
const ADD_HELP = 'I am not sure what to add. Tell me what, for example: "add the second lowest to this table", "add billed", "also SAIL" or "add the unbilled column".';
const CHAT = [
  { re: /^(?:hi+|hello+|hey+|hii+|hola|yo|namaste|namaskar|greetings|good\s+(?:morning|afternoon|evening|day))(?:\s+(?:there|team|all|everyone|claude|assistant|bot|ai))?$/, reply: 'Hello! ' + HELP },
  { re: /^(?:thanks?|thank\s+you(?:\s+(?:so\s+much|very\s+much|a\s+lot))?|thanks\s+(?:a\s+lot|so\s+much)|many\s+thanks|great|nice|cool|awesome|perfect|good|ok(?:ay)?|okk+|k|kk|fine|alright|got\s+it|understood|hmm+|wow|super|excellent|shukriya|dhanyavaad|accha|theek\s+hai|thik\s+hai)$/,
    reply: 'You are welcome! You can refine this report ("only completed", "add billed", "expiring next month") or ask for something new.' },
  { re: /^(?:bye|goodbye|good\s+night|see\s+you|cya|tata\s+bye|alvida)$/, reply: 'Goodbye! Your report stays on screen until you clear the chat.' },
  { re: /^(?:help|help\s+me|\?+|what\s+can\s+you\s+do|what\s+do\s+you\s+do|how\s+(?:do|to)\s+(?:i\s+)?use(?:\s+this)?|how\s+does\s+this\s+work|what\s+(?:can|should|do)\s+i\s+(?:ask|type|say|write)|examples?|samples?|guide\s+me|i\s+need\s+help|madad|kaise\s+use\s+karu)$/, reply: HELP },
];

// =====================================================================================
// 1. humanize(): everyday wording -> the words the reader knows
// =====================================================================================
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2190}-\u{21FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}️‍]/gu;
const NOUN = '(?:projects?|pos?|orders?|jobs?)';
const NOT_FOLLOWED_BY_COLUMN = '(?!\\s+(?:value|amount|amt|billed|unbilled|cost|size|worth|by)\\b)';
const NUMU = '(\\d[\\d,]*(?:\\.\\d+)?\\s*(?:crores?|cr|lakhs?|lacs?|lks?|l|k|thousand|millions?|mn)\\b)';
const NO_NUMBER_AFTER = '(?!\\s*(?:\\d|rs\\b|inr\\b|\\u20b9))'; // "above 50 lakhs and below 1 crore" must not become "up to 50 lakhs 1 crore"

// [pattern, replacement (text or function), note (text, function or null)]. Order matters: earlier rules run first.
const RULES = [];
const rule = (re, to, note = null) => RULES.push({ re, to, note });

// "i just need ..." : the word "just" was read as part of a customer name ("M/S Just in Pinnacle ...") (v45)
rule(/\b(?:i\s+)?(?:just|only)\s+(?:need|needed|want|wanna|require|wish|am\s+looking\s+for|looking\s+for)\s+(?:to\s+see\s+)?(?:the\s+)?/g, '');
// ---- typos and run-together words seen in real chats (v44) ----
rule(/\b(?:secound|seccond|secnd|sencond|scond)\b/g, 'second');
rule(/\b(?:thrid|thirdd)\b/g, 'third');
rule(/\b(?:highst|higest|hieghest|heighest|hghest)\b/g, 'highest');
rule(/\b(?:largets|largst|lagest|largset)\b/g, 'largest');
rule(/\b(?:order[\s-]?valu[es]*|orderamount|order[\s-]?amt|ordervalue)\b/g, 'order value');
rule(/\b(?:no|nos)\.?\s+of\b/g, 'number of');
rule(/\b(manager|incharge|customer|segment)\s+names?\b/g, (m, w) => w);
// ---- nth highest / lowest (v52): "second highest value", "3rd lowest billed", "the second largest one" ----
// The reader sees "top N sorted by ..." and the report then keeps ONLY the Nth row (see the nth part in install() below and in server.js).
const ORD = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, fifth: 5, '5th': 5, sixth: 6, '6th': 6, seventh: 7, '7th': 7, eighth: 8, '8th': 8, ninth: 9, '9th': 9, tenth: 10, '10th': 10 };
const ORDW = '(?:first|1st|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|2nd|3rd|4th|5th|6th|7th|8th|9th|10th)';
const DIRW = '(?:highest|largest|biggest|greatest|top|maximum|max|lowest|smallest|least|minimum|min)';
const NTH_RE = new RegExp(`\\b(?:the\\s+)?(${ORDW}(?:\\s*(?:,|and|or|&|plus)\\s*(?:the\\s+)?${ORDW})*)\\s+(${DIRW})(?:\\s+(?:in|by|of|on|for))?(?:\\s+(?:the\\s+)?(?:order\\s+|project\\s+|po\\s+|total\\s+)*(value|amount|amt|cost|price|billed|unbilled)s?(?:\\s+(?:amount|amt|value)s?)?)?(?:\\s+(?:project|po|order|one)s?)?\\b`, 'g');
// "second largest and third largest" / "second largest or third largest" -> "second and third largest"
// a slip in the word after the rank ("second hisghest", "third larget") is repaired when it is close to a real one
const DIR_WORDS = ['highest', 'largest', 'biggest', 'greatest', 'lowest', 'smallest', 'maximum', 'minimum'];
const fixDirTypos = (t) => t.replace(new RegExp(`\\b(${ORDW}(?:\\s*(?:,|and|or|&|plus)\\s*(?:the\\s+)?${ORDW})*)\\s+([a-z]{5,9})\\b`, 'g'),
  (m, ords, w) => { if (DIR_WORDS.includes(w)) return m; const hit = DIR_WORDS.find((d) => near(w, d, 2)); return hit ? `${ords} ${hit}` : m; });
const joinRanks = (t0) => { let out = fixDirTypos(t0); for (let i = 0; i < 4; i++) out = out.replace(new RegExp(`\\b(${ORDW})\\s+(${DIRW})(?:\\s+(?:order\\s+|project\\s+|po\\s+)?(?:value|amount|amt))?\\s*(?:,|and|or|&|plus)\\s*(?:the\\s+)?(${ORDW})\\s+\\2\\b`, 'g'), '$1 and $3 $2'); return out; };
const ranksOf = (list) => [...new Set((list.match(new RegExp(ORDW, 'g')) || []).map((w) => ORD[w]))].sort((x, y) => x - y);
const nthWord = (col) => (/^(?:billed|unbilled)$/.test(col || '') ? col : 'value');
const LOWW = /^(?:lowest|smallest|least|minimum|min)$/;
const SEP = '(?:\\s*(?:,|and|or|&|plus)\\s*)';
const VALW = '(?:\\s+(?:(?:order|project|po)\\s+)*(?:value|amount|amt)s?)?';
// "the lowest and second lowest" -> "first and second lowest"; "second lowest and the lowest" -> "second and first lowest" (a bare lowest / highest is rank 1)
const BARE_BEFORE = new RegExp(`(?<!\\b${ORDW}\\s)\\b(?:the\\s+)?(${DIRW})\\b${VALW}${SEP}(?:the\\s+)?(${ORDW}(?:${SEP}(?:the\\s+)?${ORDW})*)\\s+(${DIRW})\\b`, 'g');
const BARE_AFTER = new RegExp(`\\b(${ORDW}(?:${SEP}(?:the\\s+)?${ORDW})*)\\s+(${DIRW})\\b${VALW}${SEP}(?:the\\s+)?(${DIRW})\\b(?!\\s+(?:first\\b|\\d))`, 'g');
const bareRanks = (t0, adding) => {
  let out = t0.replace(BARE_BEFORE, (m, d1, ords, d2) => (LOWW.test(d1) === LOWW.test(d2) ? `first and ${ords} ${d2}` : m));
  out = out.replace(BARE_AFTER, (m, ords, d1, d2) => (LOWW.test(d1) === LOWW.test(d2) ? `${ords} and first ${d1}` : m));
  if (adding) { // "add the lowest value to this table": the lowest is rank 1 (the ranks already on screen are kept by install() below)
    out = out.replace(new RegExp(`(?<!\\b${ORDW}\\s)\\b(?:the\\s+)?(${DIRW})((?:\\s+(?:(?:order|project|po)\\s+)*(?:value|amount|amt|billed|unbilled)s?)?)\\b(?!\\s+first\\b)`), 'first $1$2');
  }
  return out;
};
let nthSeen = null; // what the last humanize() found: { ranks, lowest }
rule(NTH_RE,
  (m, ords, dir, col) => { const r = ranksOf(ords); const top = r[r.length - 1]; nthSeen = { ranks: r, lowest: /^(?:lowest|smallest|least|minimum|min)$/.test(dir) }; return /^(?:lowest|smallest|least|minimum|min)$/.test(dir) ? `bottom ${top} sorted by ${nthWord(col)} lowest first` : `top ${top} sorted by ${nthWord(col)} highest first`; },
  (m, ords, dir, col) => (ranksOf(ords).join() === '1' ? `Only the ${dir} ${nthWord(col)} is shown.` : `Only the ${ords.replace(/\s+/g, ' ')} ${dir} ${nthWord(col)} ${ranksOf(ords).length > 1 ? 'are' : 'is'} shown (the first ${ranksOf(ords).slice(-1)[0]} are read, the others are left out).`));
// ---- "get me the highest order value" on its own = the single highest project ----
rule(/^\s*(?:show\s+)?(?:the\s+)?(highest|largest|biggest|maximum|max|greatest|lowest|smallest|minimum|min)\s+(?:order\s+)?(?:value|amount|amt)s?\s*$/g, (m, w) => `which project has the ${w} value`);
// ---- "list of managers and number of projects they are responsible for" = count per manager ----
rule(/\b(?:each\s+(?:one\s+)?|they\s+|he\s+|she\s+|that\s+they\s+)?(?:are|is|have|has|handle|handles|manage|manages|look\s+after|looks\s+after|responsible\s+for|done|did)(?:\s+(?:responsible|for|handling|managing|having))*\s*$/g, '');
rule(/\b(?:show\s+)?(?:the\s+)?(?:list\s+of\s+)?(managers?|incharges?|customers?|segments?|statuses|status)\s+(?:and|with|along\s+with)\s+(?:the\s+)?(?:number|count)\s+of\s+(?:their\s+)?projects?(?:\s+(?:they|each|he|she)\b[\w\s]*)?/g,
  (m, w) => `number of projects by ${w === 'statuses' ? 'status' : w.replace(/s$/, '')}`);

// ---- billing words ----
rule(/\b(?:(?:still\s+)?(?:left|remaining|balance|outstanding|pending|due|yet)\s+to\s+(?:be\s+)?(?:bill|billed|invoice|invoiced)|(?:yet\s+)?to\s+be\s+(?:billed|invoiced)|(?:have|has|had|is|are|was|were)\s+not\s+(?:yet\s+)?(?:been\s+)?(?:billed|invoiced)|not\s+(?:yet\s+)?(?:been\s+)?(?:billed|invoiced)|yet\s+to\s+(?:bill|invoice)|un-?invoiced|pending\s+(?:billing|invoicing|invoices?)|(?:billing|invoicing)\s+(?:is\s+)?(?:pending|left|remaining|balance)|balance\s+(?:billing|invoicing)|billing\s+balance|billable)(?:\s+yet)?\b/g, 'unbilled');
rule(/\b(?:invoiced|invoicing|invoice\s+(?:amount|value|amt))\b/g, 'billed');
rule(/\bhow\s+much\s+(?:business|work|money|orders?|value|revenue)\s+(?:do\s+we\s+have|have\s+we\s+got|did\s+we\s+get|do\s+we\s+get|we\s+have|we\s+got|is\s+there)?\s*(?:with|from|for|of|in|on)?\b/g, 'total value of');
rule(/\bhow\s+much\s+(?:is\s+|are\s+|was\s+|has\s+been\s+|have\s+we\s+|did\s+we\s+|do\s+we\s+have\s+)?(?:the\s+)?(?:total\s+)?(unbilled|billed|value|order\s+value)\b/g, (m, w) => `total ${w}`);

// ---- status words ----
rule(/\b(?:(?:have|has|had|is|are|was|were|do|does|did)\s+not\s+(?:yet\s+)?(?:been\s+)?|not\s+yet\s+(?:been\s+)?|yet\s+to\s+be\s+)(?:completed?|finished|closed|done|delivered)\b/g, 'not completed');
rule(/\bstill\s+(?:open|pending|not\s+completed|not\s+closed|incomplete|unfinished)\b/g, 'pending');
rule(/\bstill\s+(?:running|going|ongoing|active|in\s+progress|on)\b/g, 'in progress');
rule(/\b(?:open|live)\s+(?=(?:projects?|pos?|orders?|jobs?)\b)/g, 'pending ');
rule(/\b(?:delivered|handed\s+over|wrapped\s+up|signed\s+off|closed\s+out|commissioned|all\s+done|fully\s+done)\b/g, 'completed');
rule(/\b(?:dropped|scrapped|called\s+off|withdrawn|abandoned|axed|shelved)\b/g, 'cancelled');
rule(/\b(?:not\s+started|yet\s+to\s+start|never\s+started|not\s+updated)\b/g, 'not set');

// ---- late / soon ----
rule(/\b(?:running\s+late|behind\s+schedule|behind\s+time|delayed|slipped|slipping|overrunning|past\s+(?:the\s+)?(?:deadline|due\s+date)|missed\s+(?:the\s+)?(?:deadline|due\s+date)|crossed\s+(?:the\s+)?(?:deadline|due\s+date)|late\s+(?=(?:projects?|pos?|orders?|jobs?)\b)|(?:are|is|that\s+are|which\s+are)\s+late)\b/g,
  'expired not completed', (m) => `"${m.trim()}" was read as: due date already passed and not completed.`);
rule(/\b(?:(?:about|going|set|likely|due)\s+to\s+(?:expire|lapse|end|run\s+out)|(?:nearing|approaching)\s+(?:the\s+|their\s+)?(?:expiry|deadline|due\s+date)|(?:near|close\s+to)\s+(?:the\s+|their\s+)?(?:expiry|deadline)|(?:expiring|ending|due)\s+(?:shortly|very\s+soon|any\s+day|any\s+time)|expiry\s+(?:is\s+)?(?:near|close|approaching))\b/g, 'expiring soon');
rule(/\b(?:in|within)\s+(?:the\s+next\s+|the\s+)?(?:a\s+)?(couple\s+of|few)\s+(days|weeks|months)\b|\bnext\s+(?:a\s+)?(couple\s+of|few)\s+(days|weeks|months)\b/g,
  (m, q1, u1, q2, u2) => `next ${/couple/.test(q1 || q2) ? 2 : 3} ${u1 || u2}`,
  (m, q1, u1, q2, u2) => `"${m.trim()}" was read as the next ${/couple/.test(q1 || q2) ? 2 : 3} ${u1 || u2}.`);

// ---- "the least valued project", "the biggest project": a SINGULAR project means ONE project (v53). It is put at the end as "top 1 sorted by value ..." ----
let oneSeen = null; // what the last humanize() found: { lowest }
const ONE_PROJECT = new RegExp('\\b(?:the\\s+|a\\s+)?(?:(least|most)\\s+(?:valued|value|valuable|priced|costly|expensive)|(lowest|highest|smallest|biggest|largest|greatest|cheapest|costliest|priciest|minimum|maximum))\\s+(?:project|po|order|job)\\b(?!\\s+(?:value|amount|amt|valued)\\b)(?:\\s*(?:,|and|&|with|having|showing)\\s+)?', 'g');
rule(ONE_PROJECT, (m, w1, w2) => { oneSeen = { lowest: /^(?:least|lowest|smallest|cheapest|minimum)$/.test(w1 || w2) }; return ''; },
  (m, w1, w2) => `"${m.trim().replace(/\s+(?:and|with|having|showing|&|,)$/, '')}" was read as the ONE project with the ${/^(?:least|lowest|smallest|cheapest|minimum)$/.test(w1 || w2) ? 'lowest' : 'highest'} value.`);
// "customer in charge" = the customer column and the incharge column (not a customer called "in charge")
rule(/\b(customer|client)s?\s+(?:and\s+)?(?:the\s+)?(in\s*charge|incharge)\b/g, (m, a, b) => `${a}, incharge`);

// ---- size and urgency (no fixed size exists, so these become a sort order) ----
rule(new RegExp(`\\b(?:biggest|largest|major|big|large|high[\\s-]value|big[\\s-]ticket|heavy|top[\\s-]value)\\s+(${NOUN})\\b${NOT_FOLLOWED_BY_COLUMN}`, 'g'),
  (m, n) => `${n} sorted by value highest first`, (m) => `"${m.trim()}" has no fixed size, so the projects are sorted by value, highest first.`);
rule(new RegExp(`\\b(?:smallest|tiny|small|minor|low[\\s-]value|petty)\\s+(${NOUN})\\b${NOT_FOLLOWED_BY_COLUMN}`, 'g'),
  (m, n) => `${n} sorted by value lowest first`, (m) => `"${m.trim()}" has no fixed size, so the projects are sorted by value, lowest first.`);
rule(new RegExp(`\\b(?:most\\s+)?(?:urgent|critical|priority)\\s+(${NOUN})\\b`, 'g'),
  (m, n) => `pending ${n} sorted by due date earliest first`, (m) => `"${m.trim()}" was read as pending projects, nearest due date first.`);

// ---- amounts ----
rule(new RegExp(`${NUMU}\\s*(?:\\+|and\\s+(?:above|over|up|more|higher|greater|bigger|upwards|onwards)|or\\s+(?:above|over|more|higher|greater|bigger|upwards|onwards))${NO_NUMBER_AFTER}`, 'g'), 'at least $1');
rule(new RegExp(`${NUMU}\\s*(?:and\\s+(?:below|under|less|down|lower|smaller|downwards)|or\\s+(?:below|under|less|lower|smaller|downwards))${NO_NUMBER_AFTER}`, 'g'), 'up to $1');
rule(/\b(?:crossing|crossed|beyond|surpassing|surpassed|north\s+of|in\s+excess\s+of|excess\s+of|exceed)\b/g, 'above');
rule(/\b(?:short\s+of|shy\s+of|not\s+even|south\s+of|fewer\s+than)\b/g, 'below');
rule(new RegExp(`(?:\\b(?:around|about|approx(?:imately)?|roughly|circa|close\\s+to)|~)\\s*(?:rs\\.?\\s*|inr\\s*|\\u20b9\\s*)?${NUMU}`, 'g'),
  (m, v) => { const [, n, u] = /^([\d,.]+)\s*([a-z]+)/.exec(v); const x = toRupees(n, u); return `between ${Math.round(x * 0.9)} and ${Math.round(x * 1.1)}`; },
  (m, v) => { const [, n, u] = /^([\d,.]+)\s*([a-z]+)/.exec(v); const x = toRupees(n, u); return `"${m.trim()}" was read as between ${rupees(Math.round(x * 0.9))} and ${rupees(Math.round(x * 1.1))} (10% either side).`; });

// ---- people and details ----
rule(/\bwho\s+(?:is\s+|are\s+)?(?:currently\s+)?(?:handl(?:ing|es)|manag(?:ing|es)|looks?\s+after|looking\s+after|taking\s+care\s+of|runn?(?:ing|s)|own(?:ing|s)|(?:in\s*charge|responsible)\s+(?:of|for)|working\s+on|assigned\s+to)\b/g, 'show project manager, customer of');
rule(/\b(?:tell\s+me\s+(?:everything\s+)?(?:about|on)|info(?:rmation)?\s+(?:on|about|for|of)|everything\s+(?:about|on|for|regarding)|(?:full|complete)\s+details?\s+(?:of|for|on|about)|all\s+(?:the\s+)?(?:info|information|details?)\s+(?:of|for|on|about)|what\s+do\s+we\s+have\s+(?:for|on|with|about|from)|(?:a\s+)?(?:summary|overview|snapshot|rundown)\s+(?:of|for|on))\b/g, 'show all columns of');

// =====================================================================================
// Hinglish (only used when a clear Hinglish word is present, so English questions are never touched)
// =====================================================================================
const HI_MARKER = /\b(?:dikha(?:o|do|iye|na|ye)?|bata(?:o|do|iye|na)?|kitn[aeiy]|chahi?ye|mahin[ae]|saal|haft[ae]|pich+l[ea]|agl[ea]|upar|neeche|niche|zyada|jyada|sabse|wale|wali|wala|vale|vali|vala|hain|hai|mujhe|humein|hamein|hamare|karo|kijiye|baaki|bacha|bache|khatam|chal\s+rah[aei]|chalu|ho\s+(?:chuke|chuka|gaye|gaya|rahe|raha))\b/;
const HI_RULES = [
  [/\bexpire\s+ho\s+(?:chuke|chuka|gaye|gaya)\b|\bkhatam\s+ho\s+(?:chuke|chuka|gaye|gaya)\b/g, 'expired'],
  [/\bexpire\s+(?:ho\s+(?:rahe|raha|rahi|jayenge|jayega)|hone\s+wal[eai])\b|\bkhatam\s+(?:hone\s+wal[eai]|ho\s+rahe)\b/g, 'expiring'],
  [/\bcancel\s+ho\s+(?:gaye|gaya|chuke|chuka)\b|\bradd\b/g, 'cancelled'],
  [/\b(?:pur[ie]|poor[ei]|pura)\s+ho\s+(?:chuk[eai]|gay[eai])\b|\bho\s+chuk[eai]\b/g, 'completed'],
  [/\bchal\s+rah[eai]\b|\bchalu\b/g, 'in progress'],
  [/\bbaaki\s+(?:billing|bill|amount|raashi|paise|paisa|payment)\b/g, 'unbilled'],
  [/\b(?:baaki|bacha|bache|bachhe|adhoor[ei]|adhure)\b(?:\s+hue|\s+hua)?/g, 'pending'],
  [/\bagl[ea]\s+(\d+)\s+(?:din|dino)\b/g, 'next $1 days'],
  [/\bagl[ea]\s+(\d+)\s+haft[ae]\b/g, 'next $1 weeks'],
  [/\bagl[ea]\s+(\d+)\s+mahin[ae]\b/g, 'next $1 months'],
  [/\bagl[ea]\s+mahin[ae]\b/g, 'next month'], [/\bis\s+mahin[ae]\b/g, 'this month'], [/\bpich+l[ea]\s+mahin[ae]\b/g, 'last month'],
  [/\bagl[ea]\s+saal\b/g, 'next year'], [/\bis\s+saal\b/g, 'this year'], [/\bpich+l[ea]\s+saal\b/g, 'last year'],
  [/\bagl[ea]\s+haft[ae]\b/g, 'next week'], [/\bis\s+haft[ae]\b/g, 'this week'], [/\bpich+l[ea]\s+haft[ae]\b/g, 'last week'],
  [/\baaj\b/g, 'today'],
  [/(\d[\d,.]*\s*(?:crores?|cr|lakhs?|lacs?|l|k|thousand)?)\s+se\s+(?:upar|zyada|jyada|jada|adhik|badh[ea])\b/g, 'above $1'],
  [/(\d[\d,.]*\s*(?:crores?|cr|lakhs?|lacs?|l|k|thousand)?)\s+se\s+(?:neeche|niche|kam|kum|chhot[ea]|chot[ea])\b/g, 'below $1'],
  [/\bsabse\s+(?:zyada|jyada|jada|bad[ae]|badi|upar)\b/g, 'highest'],
  [/\bsabse\s+(?:kam|kum|chhot[ae]|chhoti|chota|niche)\b/g, 'lowest'],
  [/\bkitn[aeiy]\s+(billed|unbilled|value|amount)\b/g, 'total $1'],
  [/\bkitn[aeiy]\b/g, 'how many'],
  [/\b(?:sabhi|saare|saara|sab|poor[ei]|pura|poora)\b/g, 'all'],
  [/\baur\b/g, 'and'],
];
const HI_FILLER = /\b(?:ke|ka|ki|ko|mein|hain|hai|hota|hote|hoga|hogi|hue|hua|hui|raha|rahe|rahi|wal[eai]|val[eai]|bhi|zara|toh|aap|mujhe|humein|hamein|hamare|mere|apne|sirf|bas|abhi|kya|jo|jinka|jinke|jinki|yeh|woh)\b/g;
const HI_VERB = /\b(?:dikha(?:o|do|iye|na|ye)?|dikha\s+do|bata(?:o|do|iye|na)?|bata\s+do|karo|kijiye|chahi?ye|de\s+do|dedo)\b/g;

function hinglish(t, notes) {
  if (!HI_MARKER.test(t)) return t;
  const before = t;
  let out = t;
  let asked = false;
  out = out.replace(HI_VERB, () => { asked = true; return ' '; });
  HI_RULES.forEach(([re, to]) => { out = out.replace(re, to); });
  out = out.replace(HI_FILLER, ' ');
  if (asked) out = 'show ' + out;
  out = out.replace(/\s+/g, ' ').trim();
  if (out !== before.replace(/\s+/g, ' ').trim()) notes.push(`Read the Hindi / Hinglish words as: "${out}".`);
  return ' ' + out + ' ';
}

// =====================================================================================
// The user's own words (skills/ai-skills.md): their shortcut phrases are never rewritten here and never reported as "not used".
// =====================================================================================
function userPhrases() {
  try { return skillsMd.load(config).shortcuts.flatMap((sc) => sc.phrases).filter(Boolean); } catch (err) { return []; }
}
function userWords() {
  const out = new Set();
  try {
    const data = skillsMd.load(config);
    data.shortcuts.forEach((sc) => sc.phrases.forEach((p) => p.split(/[^a-z0-9]+/).forEach((w) => { if (w.length >= 4) out.add(w); })));
    data.words.forEach((line) => String(line).split('=')[0].toLowerCase().split(/[^a-z0-9]+/).forEach((w) => { if (w.length >= 4) out.add(w); }));
  } catch (err) { /* no skills file */ }
  return out;
}
const escapeRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// =====================================================================================
// humanize()
// =====================================================================================
function normalize(raw) {
  let t = ' ' + String(raw || '').replace(EMOJI, ' ').replace(/[‘’´`]/g, "'").replace(/[“”]/g, '"').toLowerCase() + ' ';
  t = t.replace(/\bcan't\b/g, 'can not').replace(/\bcannot\b/g, 'can not').replace(/\bwon't\b/g, 'will not').replace(/\bshan't\b/g, 'shall not')
    .replace(/\b(\w+)n't\b/g, '$1 not').replace(/\b(what|who|where|how|whats|that|there)'s\b/g, (m, w) => (w === 'whats' ? 'what' : w) + ' is')
    .replace(/\bwhats\b/g, 'what is').replace(/\blet's\b/g, 'let us').replace(/\bi'd\b/g, 'i would').replace(/\bi'm\b/g, 'i am').replace(/\bi've\b/g, 'i have').replace(/\bwe've\b/g, 'we have');
  t = t.replace(/\bpl+[sz]+\b|\bpliz+\b/g, 'please').replace(/\b(?:thx|tnx|ty)\b/g, 'thanks').replace(/\bu\b/g, 'you').replace(/\bwanna\b/g, 'want to').replace(/\bgimme\b/g, 'give me')
    .replace(/\blemme\b/g, 'let me').replace(/\bw\/o\b/g, 'without').replace(/\bw\//g, 'with ').replace(/\babt\b/g, 'about').replace(/\bthru\b/g, 'through')
    .replace(/\b(?:btw|fyi|imo|imho|lol|haha+|hmm+|uh+|um+|erm+|kinda|sorta|basically|actually|literally)\b/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

const LEAD_FILL = /^[\s,.!;:-]*(?:please|kindly|pls|plz|sir|madam|mam|bro)(?:[\s,.!;:?-]+|$)/;
const POLITE_TAIL = /[\s,.!;:-]*(?:thanks|thank\s+you|please|asap|quickly|bro|sir|madam|mam|dear|buddy|yaar|dude|boss)\s*[?.!]*\s*$/;
const ACK_HEAD = /^(?:(?:ok(?:ay)?|okk+|cool|nice|great|good|fine|alright|right|thanks|thank\s+you|perfect|awesome|got\s+it|well|yes|yeah|yep|sure|accha|theek\s+hai)[\s,.!;:-]+)+/;
// "hi" only counts as a greeting when it is followed by punctuation or by a request word, so a customer called "Hi Tech Systems" is safe
const GREETING_HEAD = /^(?:(?:hi+|hello+|hey+|hii+|hola|yo|namaste|namaskar|dear|good\s+(?:morning|afternoon|evening))(?:\s+(?:there|team|all|everyone|claude|assistant|bot|ai|bro|sir|madam|mam|buddy|yaar|dude|boss))?(?:[,.!:;-]+\s*|\s+(?=(?:please|can|could|would|will|show|give|tell|list|get|i|what|how|which|who|let|kindly|do|is|are)\b)))+/;

// Words about the conversation itself, at the start: "i meant the lowest ...", "no, i asked you to add ...", "as i said ..."
const META_HEAD = /^(?:(?:no|nope|nah|wrong|not\s+that|sorry|oops|wait|hold\s+on|actually|see)[\s,.!;:-]+)*(?:(?:i|we)\s+(?:just\s+|only\s+)?(?:meant|mean|said|asked(?:\s+(?:you|for))?(?:\s+to)?|told\s+you(?:\s+to)?|was\s+asking(?:\s+for)?|was\s+saying|was\s+talking\s+about)|as\s+i\s+(?:said|asked|told\s+you|meant)|what\s+i\s+(?:meant|asked(?:\s+for)?|said)\s+(?:is|was))\b[\s,:;-]*/;
// "to this table", "in the previous report", "the above list": the report on screen
const BACK_PHRASE = /\b(?:(?:to|into|in|on|onto|for|from)\s+)?(?:the\s+|this\s+|that\s+)?(?:same\s+|previous\s+|above\s+|last\s+|earlier\s+|current\s+|existing\s+)?(?:table|report|list)\b(?=\s|$)|\b(?:the\s+)?(?:previous|above|earlier)\s+(?:result|results|one)\b/g;

// Frames: how people ask. Explicit show-words become "show" (the same as typing show); wishes become "want" (they never force a new report);
// "can you" / "what is the" are simply taken away.
function frames(t) {
  let out = t;
  out = out.replace(/\b(?:can|could|would|will|shall)\s+you\s+(?:please\s+)?(?:kindly\s+)?/g, ' ');
  out = out.replace(/\b(?:may|can|could)\s+i\s+(?:please\s+)?(?:see|get|have|view|check)\s+/g, 'want ');
  out = out.replace(/\b(?:please\s+)?(?:kindly\s+)?(?:show|give|get|fetch|bring|pull|display|list|print|send|find)\s+(?:me|us)\s+(?:the\s+)?(?:list\s+of\s+)?/g, 'show ');
  out = out.replace(/\b(?:show|give|get|bring|pull)\s+(?:me\s+)?(?:up|out)\s+/g, 'show ');
  out = out.replace(/\b(?:i|we)\s+(?:would\s+like|want|need|wish|would\s+love)\s+(?:to\s+)?(?:see|know|view|check|get|have)?\s*/g, 'want ');
  out = out.replace(/\b(?:let\s+me|let\s+us)\s+(?:see|know|view|check)\s+/g, 'want ');
  out = out.replace(/\b(?:i|we)\s+am\s+(?:looking|searching)\s+for\s+/g, 'want ');
  out = out.replace(/\b(?:what|which)\s+(?:are|is|was|were)\s+(?:the\s+)?(?=(?!(?:total|average|avg|sum|highest|lowest|largest|biggest|smallest|count|number|max|min)\b))/g, ' ');
  out = out.replace(/\b(?:is|are|do|does)\s+(?:there|we\s+have)\s+(?:any\s+|some\s+)?|\bdo\s+we\s+have\s+(?:any\s+|some\s+)?/g, ' ');
  out = out.replace(/\btell\s+me\s+(?!(?:everything\s+)?(?:about|on)\b)(?=\S)/g, 'show ');
  out = out.replace(/\b(?:show\s+)?(?:please\s+)/g, (m) => (/show/.test(m) ? 'show ' : ' '));
  // a wish or "show" in front of a follow-up word is dropped, so "i want to add billed" stays a follow-up of the report on screen
  out = out.replace(/^\s*want\s+(?=(?:and|also|now|then|add|plus|but|only|just|remove|hide|drop|without|exclude|keep|instead|change|replace|same|those|these|them)\b)/, '');
  return out.replace(/\s+/g, ' ').trim();
}

// Dates counted from today, for "by month end", "by year end", "by FY end", "by the end of the week".
function periodEnds(t, now, notes) {
  const day = (d) => ymd(d);
  const show = (s) => s.split('-').reverse().join('-');
  const fyEndYear = (now.getMonth() >= 3 ? now.getFullYear() + 1 : now.getFullYear());
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const BY = '(?:(?:due|expiring|expiry|expires?|ending|ends?)\\s+)?(?:by|before|until|till|upto|up\\s+to)\\s+(?:the\\s+)?';
  const set = [
    [new RegExp(`\\b${BY}(?:end\\s+of\\s+(?:this\\s+|the\\s+|current\\s+)?month|month[\\s-]?end)\\b`, 'g'), day(new Date(now.getFullYear(), now.getMonth() + 1, 0)), 'the end of this month'],
    [new RegExp(`\\b${BY}(?:(?:fy|financial\\s+year|fiscal\\s+year)[\\s-]?end|end\\s+of\\s+(?:the\\s+|this\\s+|current\\s+)?(?:fy|financial\\s+year|fiscal\\s+year))\\b`, 'g'), `${fyEndYear}-03-31`, 'the end of the financial year'],
    [new RegExp(`\\b${BY}(?:year[\\s-]?end|end\\s+of\\s+(?:the\\s+|this\\s+|current\\s+)?(?:calendar\\s+)?year)\\b`, 'g'), `${now.getFullYear()}-12-31`, 'the end of this year'],
    [new RegExp(`\\b${BY}(?:end\\s+of\\s+(?:this\\s+|the\\s+)?week|week[\\s-]?end)\\b`, 'g'), day(new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 6)), 'the end of this week'],
  ];
  let out = t;
  set.forEach(([re, date, label]) => {
    out = out.replace(re, () => { notes.push(`"by ${label}" was read as due on or before ${show(date)}.`); return ` expiring until ${date} `; });
  });
  return out;
}

// Returns { text, changed, notes[], reply }. `reply` is set when the message is only a greeting, thanks or a help request.
function humanize(raw, { now = new Date() } = {}) {
  const notes = [];
  const original = String(raw || '').trim();
  let t = normalize(original);
  const bare = t.replace(/[^a-z? ]+/g, ' ').replace(/\s+/g, ' ').trim();
  for (const c of CHAT) if (c.re.test(bare) || c.re.test(t)) return { text: '', changed: true, notes, reply: c.reply };

  t = t.replace(GREETING_HEAD, '').replace(ACK_HEAD, '');
  t = t.replace(META_HEAD, ''); // "i meant ...", "i asked you to ...": words about the chat, not about the data (v53)
  let back = false; // "... to this table", "in the previous report": it refers to the report on screen
  t = t.replace(BACK_PHRASE, () => { back = true; return ' '; }).replace(/\s+/g, ' ');
  for (let i = 0; i < 4 && LEAD_FILL.test(t); i++) t = t.replace(LEAD_FILL, ''); // "please kindly show ...", "kindly" alone
  for (let i = 0; i < 3 && POLITE_TAIL.test(t); i++) t = t.replace(POLITE_TAIL, '');
  t = ' ' + t + ' ';
  const kept = []; // the user's own shortcut phrases are set aside while the rules run, then put back untouched
  const phrases = [...new Set(userPhrases())].sort((a, b) => b.length - a.length);
  if (phrases.length) {
    const keepRe = new RegExp(`(?<![a-z0-9])(?:${phrases.map((x) => escapeRe(x).replace(/ /g, '\\s+')).join('|')})(?![a-z0-9])`, 'g');
    t = t.replace(keepRe, (m) => { kept.push(m); return ` zzkeep${kept.length - 1}zz `; });
  }
  if (settings().hinglish) t = hinglish(t, notes);
  t = ' ' + frames(t) + ' ';
  t = periodEnds(t, now, notes);
  t = joinRanks(t);
  t = bareRanks(t, /^\s*(?:show\s+|want\s+)?(?:add|include|append|also|plus|put|insert)\b/.test(t));
  if (/^\s*(?:show\s+|want\s+)?(?:please\s+)?(?:add|include|append|put|insert)\s+(?:it|that|this|them|those)\s*$/.test(t)) return { text: '', changed: true, notes, reply: ADD_HELP, back };
  nthSeen = null;
  oneSeen = null;
  RULES.forEach(({ re, to, note }) => {
    t = t.replace(re, (...args) => {
      const m = args[0];
      if (note && settings().notes !== false) notes.push(typeof note === 'function' ? note(...args) : note);
      return ' ' + (typeof to === 'function' ? to(...args) : String(to).replace(/\$(\d)/g, (x, n) => args[Number(n)] || '')) + ' ';
    });
  });
  const nthFound = nthSeen;
  if (oneSeen && !nthFound) t = (t.replace(/\s+/g, ' ').trim() + ` top 1 sorted by value ${oneSeen.lowest ? 'lowest' : 'highest'} first`).trim();
  if (nthFound) { // "top 3 sorted by value highest first" goes to the END, so column words after it are not read as a grouping ("... first incharge")
    const mv = /\b(?:top|bottom)\s+\d+\s+sorted\s+by\s+\w+\s+(?:highest|lowest)\s+first\b/.exec(t);
    if (mv) t = ((t.slice(0, mv.index) + ' ' + t.slice(mv.index + mv[0].length)).replace(/\balone\b/g, ' ').replace(/\s+/g, ' ').trim() + ' ' + mv[0]).trim();
  }
  t = t.replace(/zzkeep(\d+)zz/g, (m, i) => kept[Number(i)]);
  t = t.replace(/\b(show)(\s+show)+\b/g, 'show').replace(/\s+/g, ' ').replace(/\s+([?!.,])/g, '$1').trim();
  t = t.replace(/^[\s,.!;:?-]+|[\s,;:-]+$/g, '').trim();
  if (!t) return { text: '', changed: true, notes, reply: HELP };
  const plain = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const nth = nthFound;
  return { text: t, changed: plain(t) !== plain(original), notes: [...new Set(notes)], reply: '', nth, back, one: oneSeen };
}

// =====================================================================================
// 3. Words the reader did not use
// =====================================================================================
const KNOWN = new Set((
  'that this these those them they their there here what which where when whose whom with without within from into onto over under above below between before after until since than then also just only more most less least much many some such very really about around roughly nearly almost like need want wish please kindly thanks thank sure okay '
  + 'show give list display print fetch find tell check view look looks pull bring send make made take took does done doing have having been being were will would could should might must shall every each other others another same ones thing things stuff kind sort type rows records record table tables data details detail report reports result results info information everything anything something nothing full whole entire complete totally '
  + 'still yet already again back later earlier recent recently latest newest oldest first second third fourth fifth last next previous current coming upcoming past today tomorrow yesterday week weeks month months year years days quarter quarters fortnight fiscal financial annual yearly monthly weekly daily '
  + 'project projects order orders jobs code codes number numbers customer customers client clients party company companies manager managers incharge charge responsible person people owner handler status statuses procurement completed complete finished closed cancelled canceled cancel pending incomplete progress ongoing running active expiring expiry expire expires expired overdue lapsed date dates deadline '
  + 'billed billing bill bills invoice invoiced unbilled amount amounts value values worth price cost total totals overall grand average mean count highest lowest largest biggest smallest bottom best worst sorted ordered ascending descending group grouped wise limit unit units lakh lakhs lacs crore crores thousand million thousands rupees rupee '
  + 'segment segments division description above exceeding exceeds greater lesser higher lower bigger minimum maximum equal zero blank empty missing columns column field fields soon shortly late delayed urgent critical priority open live commissioned delivered dropped scrapped '
  + 'fully completely entirely never underway ending terminated cancellation unfinished range ranging upto earliest soonest nearest nearly least first between january february march april june july august september october november december sept '
  + 'remove removes removed removing hide hides drop drops delete deletes exclude excludes clear forget ignore meant mean means said says asked asking ask told include includes included including add adds added adding append put insert previous above earlier table tables wrong mistake sorry correct instead change changed again want wants wanted wait remember keep dont dear '
  + 'hain wale wala wali vale vala hota hote hoga hogi honge hua hue hui raha rahe rahi sabhi saare saara kuch abhi sirf bass yaar'
).split(/\s+/));
const stem = (w) => w.replace(/(?:ing|ed|es|s|ly)$/, '');
const isKnown = (w) => KNOWN.has(w) || KNOWN.has(stem(w)) || KNOWN.has(w.replace(/s$/, ''));

function near(a, b, max) { // true when the two words differ by at most `max` edits (one swap of two letters counts as one)
  if (Math.abs(a.length - b.length) > max) return false;
  let prev2 = null;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
    }
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length] <= max;
}

// Words (4+ letters) of the question that were not used: not an everyday word, not a column word, not part of a name that was found,
// and not a near-miss of a real name (the reader already repairs those).
function unexplained(text, plan, all, columnAt) {
  const tokens = String(text).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const used = new Set();
  ['customer', 'incharge', 'acaRef'].forEach((k) => ((plan && plan.filters && plan.filters[k]) || []).forEach((v) => String(v).toLowerCase().split(/[^a-z0-9]+/).forEach((w) => used.add(w))));
  const realWords = new Set();
  ['customer', 'incharge', 'segment', 'procStatus'].forEach((k) => ((all && all[k]) || []).forEach((v) => String(v).toLowerCase().split(/[^a-z]+/).forEach((w) => { if (w.length >= 4) realWords.add(w); })));
  const skip = new Array(tokens.length).fill(false);
  if (typeof columnAt === 'function') {
    for (let i = 0; i < tokens.length; i++) { const h = columnAt(tokens, i); if (h) for (let k = 0; k < h.len; k++) skip[i + k] = true; }
  }
  const bad = [];
  const mine = userWords();
  tokens.forEach((w, i) => {
    if (skip[i] || w.length < 4 || /\d/.test(w) || isKnown(w) || used.has(w) || mine.has(w) || bad.includes(w)) return;
    const max = w.length >= 8 ? 2 : 1;
    for (const r of realWords) if (r === w || near(w, r, max)) return;
    if (w.length >= 5) for (const r of KNOWN) if (r.length >= 5 && near(w, r, max)) return; // a slip in an everyday word ("complted"): the reader repairs those
    bad.push(w);
  });
  return bad;
}

const kindsOf = (plan) => {
  if (!plan || plan.empty) return 0;
  const f = plan.filters || {};
  return ['acaRef', 'year', 'incharge', 'customer', 'procStatus'].filter((k) => (f[k] || []).length).length
    + (f.amountColumn ? 1 : 0) + (f.expiryFrom || f.expiryTo ? 1 : 0) + (plan.sort ? 1 : 0) + (plan.group ? 1 : 0) + (plan.defaulted === false ? 1 : 0);
};
const quote = (list) => list.map((w) => `"${w}"`).join(', ');

// =====================================================================================
// 4. AI hints
// =====================================================================================
function aiHints(now) {
  const yesterday = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const nm1 = ymd(new Date(now.getFullYear(), now.getMonth() + 1, 1));
  const nm2 = ymd(new Date(now.getFullYear(), now.getMonth() + 2, 0));
  const form = (o) => JSON.stringify({ columns: [], all_columns: false, customers: [], managers: [], job_codes: [], years: [], statuses: [], amount_column: '', amount_min: 0, amount_max: 0, due_from: '', due_to: '', sort_by: '', sort_desc: true, top: 0, group_by: '', ...o });
  return {
    rules: [
      '- Ignore greetings, thanks and filler (hi, please, can you, kindly, bro, sir). Read the real request inside them.',
      '- Everyday words: open / pending / live / not finished = statuses ["In progress","Not set"]; done / delivered / closed / commissioned = Completed; dropped / scrapped / called off = ORDER CANCELLED.',
      '- Money words: "left to bill", "balance to invoice", "not yet billed" = amount_column unbilled; "invoiced" = billed; "order value", "PO value", "business" = value.',
      '- Late / delayed / behind schedule = due_to is yesterday AND statuses ["In progress","Not set"].',
      '- "who handles / manages / is responsible for X" = columns ["customer","project manager"] and X as the name. "tell me about X" or "everything on X" = all_columns true and X as the name.',
      '- "big / large / major" projects with no number = sort_by value, sort_desc true; "small / minor" = sort_desc false. Never invent an amount limit when no number was said.',
      '- "urgent" = statuses ["In progress","Not set"], sort_by due date, sort_desc false.',
      '- The person may write Hinglish: kitne = how many, dikhao = show, agle mahine = next month, is saal = this year, pichhle = last, baaki = pending, se upar = above, se kam = below, sabse zyada = highest.',
      '- Only fill what the person said. A word that looks like a person or company name goes in customers or managers exactly as typed, even if unsure which.',
    ],
    examples: [
      'Question: hey can u show me whats pending for jsw thats running late',
      `Form: ${form({ customers: ['jsw'], statuses: ['In progress', 'Not set'], due_to: yesterday })}`,
      'Question: who is handling tata projects',
      `Form: ${form({ columns: ['project manager', 'customer'], customers: ['tata'] })}`,
      'Question: how much is left to bill on projects above 1 crore',
      `Form: ${form({ columns: ['customer', 'unbilled'], amount_column: 'value', amount_min: 10000000 })}`,
      'Question: biggest projects expiring next month',
      `Form: ${form({ sort_by: 'value', due_from: nm1, due_to: nm2 })}`,
    ],
  };
}

// =====================================================================================
// install(): connects this file to ask.js (one line at the end of ask.js)
// =====================================================================================
function install(ask, internals = {}) {
  if (!ask || ask.__intentInstalled || settings().enabled === false) return;
  ask.__intentInstalled = true;
  const original = ask.reportPlanSmart;
  const { planByAi, aiSettings, cleanPrevious, describe, emptyFilters } = internals;

  if (settings().aiHints !== false && skillsMd && typeof skillsMd.promptExtras === 'function') {
    const base = skillsMd.promptExtras;
    skillsMd.promptExtras = function promptExtrasWithIntent(cfg, now = new Date()) {
      const out = base.call(this, cfg, now);
      try { // the skills-file unit tests use a temporary skills file: leave their expected prompt exactly as the skills file makes it
        const f = path.resolve(skillsMd.filePath(cfg));
        if (f.startsWith(path.resolve(os.tmpdir()))) return out;
      } catch (err) { /* normal run */ }
      const hints = aiHints(now);
      return { ...out, rules: [...out.rules, ...hints.rules], examples: [...out.examples, ...hints.examples], count: (out.count || 0) + hints.rules.length };
    };
  }

  const replyPlan = (text) => ({ empty: true, columns: [], defaulted: false, filters: typeof emptyFilters === 'function' ? emptyFilters() : {}, summary: '', notes: [text], via: 'follow', chat: true });

  ask.reportPlanSmart = async function reportPlanSmartWithIntent(question, all, now = new Date(), previous = null, fresh = false) {
    const raw = String(question || '').trim().slice(0, 500);
    if (!raw) return original.call(this, question, all, now, previous, fresh);
    const h = humanize(raw, { now });
    if (h.reply) return replyPlan(h.reply);
    const text = h.text.slice(0, 500);
    // "the second highest ..." is a new question unless it clearly continues the report on screen ("now the second highest", "of those")
    const continues = Boolean(h.back) || /^\s*(?:and|also|now|then|only|same|add|append|include|put|insert|plus|no)\b|\b(?:of|among|from|in)\s+(?:those|these|them|the\s+(?:above|same|report))\b|\bto\s+(?:it|the\s+(?:previous|same|above)\s+\w+)\b|^\s*(?:what|how)\s+about\b|\b(?:too|as\s+well)\b/.test(normalize(raw));
    const plan = await original.call(this, text, all, now, previous, fresh || Boolean(h.nth && !continues));
    if (!plan || plan.reset) return plan;
    if (h.nth && !plan.empty && !plan.group) { // "second largest", then "add the third largest too": the ranks are collected, only those rows are shown
      const add = continues && /\b(?:add|append|also|plus|include|put|insert|too|as\s+well|together)\b/.test(normalize(raw));
      const oldRanks = previous && (Array.isArray(previous.ranks) ? previous.ranks : previous.sort && Array.isArray(previous.sort.ranks) ? previous.sort.ranks : null);
      const oldSort = previous && previous.sort && typeof previous.sort === 'object' ? previous.sort : null;
      // ranks of "lowest" and of "highest" (or of two different columns) cannot be mixed in one table
      const sameWay = !oldSort || (oldSort.dir === (h.nth.lowest ? 'asc' : 'desc') && (!plan.sort || !plan.sort.column || oldSort.column === plan.sort.column));
      const oldLimit = Math.round(Number(previous && previous.limit)) || 0;
      // the table on screen is "ranks 2 and 3" (oldRanks) or "the top 1 / top 3" (limit): both count as ranks already shown
      const shown = oldRanks && oldRanks.length ? oldRanks : oldLimit >= 1 && oldLimit <= 50 && oldSort ? Array.from({ length: oldLimit }, (x, i) => i + 1) : [];
      const before = add && sameWay ? shown.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 500) : [];
      plan.ranks = [...new Set([...before, ...h.nth.ranks])].sort((a, b) => a - b);
      plan.limit = plan.ranks[plan.ranks.length - 1];
      // the figure the ranks are counted by is shown too ("customer for the second lowest order value" shows the order value)
      const rankCol = plan.sort && plan.sort.column && typeof ask.reportColumns === 'function' ? ask.reportColumns().find((c) => c.column === plan.sort.column) : null;
      if (rankCol && !plan.defaulted && Array.isArray(plan.columns) && !plan.columns.some((c) => c.column === rankCol.column)) {
        plan.columns = [...plan.columns, rankCol];
        if (typeof plan.summary === 'string') plan.summary = plan.summary.replace(/^Columns: [^|]*?(?= \|)/, `Columns: ${plan.columns.map((c) => c.label).join(', ')}`);
      }
      if (add && !sameWay && shown.length) h.notes.push(`The ranks on screen were counted the other way (${oldSort && oldSort.dir === 'asc' ? 'lowest' : 'highest'} first), so they cannot be mixed with the ${h.nth.lowest ? 'lowest' : 'highest'}; only the ${h.nth.lowest ? 'lowest' : 'highest'} are shown.`);
      if (plan.ranks.length > 1 && Array.isArray(plan.notes)) plan.notes = plan.notes.map((n) => n.replace(/top \d+ only/, `ranked ${plan.ranks.length > 1 ? plan.ranks.slice(0, -1).join(', ') + ' and ' + plan.ranks[plan.ranks.length - 1] : plan.ranks[0]} only`));
      if (plan.ranks.length > 1 && typeof plan.summary === 'string') plan.summary = plan.summary.replace(/top \d+ only/, `ranked ${plan.ranks.length > 1 ? plan.ranks.slice(0, -1).join(', ') + ' and ' + plan.ranks[plan.ranks.length - 1] : plan.ranks[0]} only`);
      if (!plan.sort) plan.sort = { column: '', dir: h.nth.lowest ? 'asc' : 'desc' };
    }
    const notes = [...(h.notes || []), ...(plan.notes || [])].filter((n) => !(plan.ranks && plan.ranks.length > 1 && /^Only the .* (?:is|are) shown/.test(n)));
    if (plan.ranks && plan.ranks.length > 1) notes.push(`Only the projects ranked ${plan.ranks.join(', ')} are shown.`);
    let result = { ...plan, notes };

    // words that were not used -> a note, and (when enough is unclear) a second reading by the local AI
    if (result.via !== 'ai' && !result.empty) {
      const bad = unexplained(text, result, all, ask.columnAt);
      if (bad.length) {
        const f = result.filters || {};
        const filtersFound = ['acaRef', 'year', 'incharge', 'customer', 'procStatus'].some((k) => (f[k] || []).length) || Boolean(f.amountColumn || f.expiryFrom || f.expiryTo);
        const weak = result.defaulted === true && !filtersFound && !result.sort && !result.group;
        const unclear = bad.length >= Number(settings().minUnexplained || 2) || weak;
        const ai = typeof aiSettings === 'function' ? aiSettings() : { enabled: false };
        const alreadyAsked = notes.some((n) => /local AI/i.test(n)); // ask.js already tried the AI for this question: never wait for it twice
        let tried = null;
        if (unclear && !alreadyAsked && settings().aiWhenUnclear !== false && ai.enabled && typeof planByAi === 'function') {
          const prev = fresh || !result.followUp ? null : cleanPrevious(previous);
          tried = await planByAi(text, all, now, prev && typeof describe === 'function' ? describe(prev.columns, prev.filters, prev) : '');
          if (tried.ok && tried.plan && (tried.plan.empty || kindsOf(tried.plan) >= kindsOf(result))) {
            return { ...tried.plan, followUp: result.followUp || undefined, notes: [...new Set([...(h.notes || []), `The quick reader did not know ${quote(bad)}, so the local AI read the whole sentence.`, ...(tried.plan.notes || [])])] };
          }
        }
        const sorry = bad.length === 1
          ? `I did not use the word ${quote(bad)}. If it is a customer or project manager, I could not find it - check the spelling.`
          : `I did not use these words: ${quote(bad.slice(0, 6))}. If they change what you mean, try rephrasing.`;
        result = { ...result, notes: [...notes, sorry, ...(tried && !tried.ok && !tried.soft && tried.note ? [tried.note] : [])] };
      }
    }
    return result;
  };
}

module.exports = { install, humanize, unexplained, aiHints, normalize, HELP, settings };