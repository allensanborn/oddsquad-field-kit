/* Odd Squad Field Kit — case files.
   Ordered easiest to hardest so a mixed-age party self-sorts: little kids
   clear the first few, big kids run the whole chain. Nothing here can be
   failed, only re-tried, and every case has a hint from Ms. O. */

const GADGETS = [
  { id: 'odd-spotter',   name: 'Odd-Spotter-inator',    emoji: '🔦', desc: 'Glows red near anything odd. Also glows red near ketchup.' },
  { id: 'pie-catcher',   name: 'Pie-Catcher-inator',    emoji: '🥧', desc: 'Catches one (1) falling pie. Reload time: four hours.' },
  { id: 'pattern-fin',   name: 'Pattern-Finish-inator', emoji: '🔷', desc: 'Finishes any pattern. Refuses to finish your homework.' },
  { id: 'tube-hopper',   name: 'Tube-Hopper-inator',    emoji: '🛝', desc: 'Skips you three tubes ahead. Slightly upside down.' },
  { id: 'juice-box',     name: 'Juice-Box-inator',      emoji: '🧃', desc: 'Makes one juice box. Ms. O will trade almost anything for it.' },
  { id: 'multiply-two',  name: 'Multiply-by-Two-inator',emoji: '✌️', desc: 'Doubles whatever you point it at. Do not point it at itself.' },
  { id: 'villain-sniff', name: 'Villain-Sniffer-inator',emoji: '👃', desc: 'Sniffs out villains. Has never once been wrong about a villain.' },
  { id: 'line-em-up',    name: 'Line-Em-Up-inator',     emoji: '📏', desc: 'Puts things in order, smallest to biggest, including siblings.' },
  { id: 'partner-find',  name: 'Partner-Finder-inator', emoji: '🤝', desc: 'Points at your partner. Points at the snack table if you have no partner.' },
];

const RANKS = [
  { at: 0, name: 'Recruit' },
  { at: 2, name: 'Junior Agent' },
  { at: 4, name: 'Agent' },
  { at: 6, name: 'Senior Agent' },
  { at: 8, name: 'Lead Investigator' },
  { at: 9, name: 'Director of Precinct 13579' },
];

const CASES = [
  {
    id: 'c1',
    number: '13579-A',
    title: 'The Scrambled Juice Boxes',
    dispatch: "Somebody got into Ms. O's juice box fridge and scrambled the labels. Only the ODD-numbered boxes are still good. Tap every odd number.",
    kind: 'multi',
    options: [3, 4, 7, 8, 10, 5],
    answer: [3, 7, 5],
    hint: 'Odd numbers end in 1, 3, 5, 7 or 9. Even numbers can be split into two equal piles.',
    gadget: 'odd-spotter',
  },
  {
    id: 'c2',
    number: '13579-B',
    title: 'Pienado on 4th Street',
    dispatch: 'A pienado just touched down downtown. Headquarters needs an exact pie count for the report. Count them.',
    kind: 'number',
    art: '🥧'.repeat(9),
    prompt: 'How many pies fell?',
    answer: 9,
    hint: 'Touch each pie once as you count it out loud. Do not eat the evidence.',
    gadget: 'pie-catcher',
  },
  {
    id: 'c3',
    number: '13579-C',
    title: 'The Unfinished Pattern',
    dispatch: 'A villain stopped a pattern halfway through, which is honestly the rudest thing a villain can do. Finish it.',
    kind: 'choice',
    art: '🔺 🟦 🔺 🟦 🔺 ❓',
    prompt: 'What comes next?',
    options: ['🔺', '🟦', '🟡', '⬛'],
    answer: '🟦',
    hint: 'Say the shapes out loud in order. The pattern repeats over and over.',
    gadget: 'pattern-fin',
  },
  {
    id: 'c4',
    number: '13579-D',
    title: 'Tube Malfunction',
    dispatch: 'The tube numbers are counting up in a pattern, but tube 5 rubbed off the wall. An agent is stuck in there. Which tube is it?',
    kind: 'number',
    art: '5 → 10 → 15 → 20 → ❓',
    prompt: 'What number is the missing tube?',
    answer: 25,
    hint: 'How much does the number jump each time? Add that same jump one more time.',
    gadget: 'tube-hopper',
  },
  {
    id: 'c5',
    number: '13579-E',
    title: "Ms. O's Snack Order",
    dispatch: 'Ms. O wants 4 juice boxes and she wants them now. Each juice box costs 3 tokens. Do not get this wrong.',
    kind: 'number',
    art: '🧃🧃🧃🧃',
    prompt: 'How many tokens total?',
    answer: 12,
    hint: 'Count by 3s, one time for each juice box: 3, 6, …',
    gadget: 'juice-box',
  },
  {
    id: 'c6',
    number: '13579-F',
    title: 'The Multiply-by-Two-inator Sticks',
    dispatch: 'One sandwich 🥪 went into the gadget. The button jammed and it zapped 4 times, and every zap doubles whatever is in there. The lab is now mostly sandwich.',
    kind: 'number',
    /* Same shape as the tube case on purpose: that one is a jump of +5 every
       step, this one is a jump of x2. The contrast is the lesson. Note the
       ❓ sits where the answer goes, which is the rule for every case art —
       an earlier version showed only "🥪 → 🥪🥪 → ❓", which reads as "what
       comes next" and points straight at 4 instead of 16. */
    art: '1 → 2 → 4 → 8 → ❓',
    prompt: 'How many sandwiches after the 4th zap?',
    answer: 16,
    hint: 'Every zap doubles it. Zap 1 made 2, zap 2 made 4, zap 3 made 8. Do one more zap.',
    gadget: 'multiply-two',
  },
  {
    id: 'c7',
    number: '13579-G',
    title: 'The Lineup',
    dispatch: 'Three suspects. One villain. The witness only remembered this: the villain’s badge number is ODD, and it is BIGGER than 40.',
    kind: 'choice',
    art: 'Odd Todd — badge 41\nEqual Evan — badge 38\nFladam — badge 52',
    prompt: 'Who did it?',
    options: ['Odd Todd', 'Equal Evan', 'Fladam'],
    answer: 'Odd Todd',
    hint: 'Check both clues, not just one. Cross out anyone who fails either test.',
    gadget: 'villain-sniff',
  },
  {
    id: 'c8',
    number: '13579-H',
    title: 'Evidence Out of Order',
    dispatch: 'The evidence lockers got shuffled. Put the numbers back in order, smallest first, or the whole precinct stays locked.',
    kind: 'order',
    options: [14, 7, 23, 9, 18],
    answer: [7, 9, 14, 18, 23],
    hint: 'Find the very smallest number first and tap it. Then find the smallest of what is left.',
    gadget: 'line-em-up',
  },
  {
    id: 'c9',
    number: '13579-★',
    title: 'The Partner Case',
    dispatch: 'Final case. Odd Squad agents never close a big one alone. Add YOUR badge digits to YOUR PARTNER’S badge digits and radio in the total.',
    kind: 'partner',
    prompt: 'What is the total?',
    hint: 'Add the two 4-digit badge numbers together, like a stacked addition problem. Paper is allowed. Grown-ups are allowed.',
    gadget: 'partner-find',
  },
];

/* Every single employee of Odd Squad has a name starting with O. This is
   never explained and nobody on the show finds it strange. */
const O_NAMES = [
  'Olive', 'Otto', 'Olympia', 'Otis', 'Oona', 'Oscar', 'Orchid', 'Oren',
  'Odelia', 'Opal', 'Omar', 'Oz', 'Ophelia', 'Orson', 'Octavia', 'Owen',
  'Oakley', 'Odette', 'Ollie', 'Onyx', 'Orbit', 'Oswald', 'Ottoline',
  'Oriole', 'Obie', 'Olwen', 'Ozzy', 'Ondine', 'Oberon', 'Orla',
  'Oatmeal', 'Octagon', 'Oboe', 'Olaf', 'Omelette', 'Ovaltine',
];

/* Things the oddness detector finds. All of them are, technically, odd. */
const ODD_FINDINGS = [
  'A sandwich that is somehow still warm from 1987.',
  'Someone in this room has an odd number of shoes on.',
  'A door that only opens if you are thinking about pancakes.',
  'This chair has been counted twice. Both times it was one chair.',
  'A pigeon holding a tiny briefcase. It made eye contact.',
  'The number 7, but it feels weird about it.',
  'A juice box that refills itself. Do NOT tell Ms. O.',
  'Everything here is fine, which is the oddest reading yet.',
  'Someone nearby is about to become the birthday person.',
  'A sock. Just one. The lab has been looking for it for years.',
];

window.OS_DATA = { GADGETS, RANKS, CASES, O_NAMES, ODD_FINDINGS };
