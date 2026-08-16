/* Odd Squad Field Kit — case files.
 *
 * A case here is a SLOT, not a fixed question. Each slot holds one or more
 * variants, and a variant builds its actual numbers from a seeded random
 * generator. The seed is the agent's badge number, so:
 *
 *   - two children sitting next to each other get different problems and
 *     cannot simply copy an answer across,
 *   - the same child reloading the page gets their own problem back, which
 *     matters because progress, hints and the roster all key off case id,
 *   - everyone still gets the same KIND of problem at the same difficulty,
 *     so the ramp stays fair and the leaderboard stays comparable.
 *
 * Slots are ordered easiest to hardest so a mixed-age party self-sorts.
 *
 * House rule for `art`: a ❓ always marks the answer. In a sequence it goes
 * last; in an equation it can sit anywhere, but substituting the answer has
 * to make the equation true. test.mjs enforces this against 200 generated
 * instances of every variant — an earlier hand-written case showed
 * "🥪 → 🥪🥪 → ❓" while accepting 16, and the art pointed at 4.
 */

// ── Seeded randomness ───────────────────────────────────────────────

function hashSeed(str) {
  var h = 2166136261;
  var s = String(str);
  for (var i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h * 16777619) >>> 0;
  }
  return h;
}

function makeRng(seed) {
  var s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    var t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Inclusive on both ends — the readable thing to reach for when picking
// "a number between 3 and 9".
function int(r, lo, hi) { return lo + Math.floor(r() * (hi - lo + 1)); }
function pick(r, arr) { return arr[Math.floor(r() * arr.length)]; }

function shuffle(r, arr) {
  var out = arr.slice();
  for (var i = out.length - 1; i > 0; i--) {
    var j = Math.floor(r() * (i + 1));
    var t = out[i]; out[i] = out[j]; out[j] = t;
  }
  return out;
}

// Distinct picks, used wherever repeats would make a puzzle ambiguous.
function sample(r, arr, n) { return shuffle(r, arr).slice(0, n); }

// ── Flavour pools ───────────────────────────────────────────────────

var THINGS = [
  { one: '🥧', name: 'pie', plural: 'pies' },
  { one: '🧃', name: 'juice box', plural: 'juice boxes' },
  { one: '🥪', name: 'sandwich', plural: 'sandwiches' },
  { one: '🍩', name: 'donut', plural: 'donuts' },
  { one: '🧦', name: 'sock', plural: 'socks' },
  { one: '🎈', name: 'balloon', plural: 'balloons' },
];

var SHAPES = ['🔺', '🟦', '🟡', '🟣', '🟩', '⬛', '🔶'];

var VILLAINS = ['Odd Todd', 'Equal Evan', 'Fladam', 'The Shapeshifter',
                'Dr. O', 'Otto Von Fizzle', 'The Puzzler', 'Madame Wheel'];

// ── The slots ───────────────────────────────────────────────────────

var CASES = [
  {
    id: 'c1',
    number: '13579-A',
    gadget: 'odd-spotter',
    variants: [
      // Tap the odd ones.
      function (r) {
        var odds = sample(r, [1, 3, 5, 7, 9, 11, 13], int(r, 2, 3));
        var evens = sample(r, [2, 4, 6, 8, 10, 12], int(r, 2, 3));
        return {
          kind: 'multi',
          title: 'The Scrambled Juice Boxes',
          dispatch: 'Somebody got into Ms. O\'s juice box fridge and scrambled the labels. Only the ODD-numbered boxes are still good. Tap every odd number.',
          options: shuffle(r, odds.concat(evens)),
          answer: odds,
          hint: 'Odd numbers end in 1, 3, 5, 7 or 9. Even numbers can be split into two equal piles.',
        };
      },
      // Tap the even ones.
      function (r) {
        var evens = sample(r, [2, 4, 6, 8, 10, 12, 14], int(r, 2, 3));
        var odds = sample(r, [1, 3, 5, 7, 9, 11], int(r, 2, 3));
        return {
          kind: 'multi',
          title: 'The Even Steven Situation',
          dispatch: 'A villain called Equal Evan has been in the evidence room. He only ever touches EVEN numbers. Tap everything he touched.',
          options: shuffle(r, odds.concat(evens)),
          answer: evens,
          hint: 'Even numbers can be split into two equal piles. They end in 0, 2, 4, 6 or 8.',
        };
      },
    ],
  },

  {
    id: 'c2',
    number: '13579-B',
    gadget: 'pie-catcher',
    variants: [
      function (r) {
        var thing = pick(r, THINGS);
        var n = int(r, 6, 12);
        return {
          kind: 'number',
          title: thing.name === 'pie' ? 'Pienado on 4th Street' : 'The ' + cap(thing.name) + ' Incident',
          dispatch: 'A ' + thing.name + ' tornado just touched down downtown. Headquarters needs an exact count for the report.',
          art: thing.one.repeat(n),
          artIsCount: true,
          prompt: 'How many ' + thing.plural + ' fell?',
          answer: n,
          hint: 'Touch each one once as you count it out loud. Do not eat the evidence.',
        };
      },
    ],
  },

  {
    id: 'c3',
    number: '13579-C',
    gadget: 'pattern-fin',
    variants: [
      // Two-shape pattern.
      function (r) {
        var s = sample(r, SHAPES, 2);
        var reps = int(r, 2, 3);
        var seq = [];
        for (var i = 0; i < reps; i++) seq.push(s[0], s[1]);
        seq.push(s[0]);
        return patternCase(r, seq, s[1], s);
      },
      // Three-shape pattern, a real step up.
      function (r) {
        var s = sample(r, SHAPES, 3);
        var seq = [s[0], s[1], s[2], s[0], s[1], s[2], s[0]];
        return patternCase(r, seq, s[1], s);
      },
    ],
  },

  {
    id: 'c4',
    number: '13579-D',
    gadget: 'tube-hopper',
    variants: [
      // Counting up.
      function (r) {
        var step = pick(r, [2, 3, 5, 10]);
        var start = step * int(r, 1, 8);
        var seq = [start, start + step, start + step * 2, start + step * 3];
        return {
          kind: 'number',
          title: 'Tube Malfunction',
          dispatch: 'The tube numbers count up in a pattern, but the last one rubbed off the wall and an agent is stuck in there.',
          art: seq.join(' → ') + ' → ❓',
          prompt: 'What number is the missing tube?',
          answer: start + step * 4,
          hint: 'How much does the number jump each time? Add that same jump one more time.',
        };
      },
      // Counting down, which trips up more kids than counting up.
      function (r) {
        var step = pick(r, [2, 3, 5, 10]);
        var start = step * int(r, 6, 9);
        var seq = [start, start - step, start - step * 2, start - step * 3];
        return {
          kind: 'number',
          title: 'The Countdown Tubes',
          dispatch: 'These tubes count DOWN, and the lab says the last one is about to close. Work out which one it is before it does.',
          art: seq.join(' → ') + ' → ❓',
          prompt: 'What number is the last tube?',
          answer: start - step * 4,
          hint: 'The numbers are shrinking. Work out the jump, then take that away one more time.',
        };
      },
    ],
  },

  {
    id: 'c5',
    number: '13579-E',
    gadget: 'missing-piece',
    variants: [
      // Missing addend.
      function (r) {
        var part = int(r, 3, 9);
        var whole = part + int(r, 3, 9);
        var thing = pick(r, THINGS);
        return {
          kind: 'number',
          title: 'The Half-Eaten Report',
          dispatch: 'Someone spilled juice on the evidence report and one number is gone. The total is still readable, so you can work the missing one out.',
          art: '❓ + ' + part + ' = ' + whole,
          prompt: 'What number is missing?',
          answer: whole - part,
          hint: 'Start at ' + part + ' and count up to ' + whole + '. How many steps did that take?',
        };
      },
      // Missing subtrahend, same shape, different thinking.
      function (r) {
        var start = int(r, 10, 18);
        var left = int(r, 2, 7);
        return {
          kind: 'number',
          title: 'The Vanishing Evidence',
          dispatch: 'The evidence locker started full and something took some. The lab knows what is left, but not how many went missing.',
          art: start + ' − ❓ = ' + left,
          prompt: 'How many went missing?',
          answer: start - left,
          hint: 'Count up from ' + left + ' to ' + start + '. That gap is your answer.',
        };
      },
    ],
  },

  {
    id: 'c6',
    number: '13579-F',
    gadget: 'juice-box',
    variants: [
      function (r) {
        var groups = int(r, 3, 5);
        var per = int(r, 2, 4);
        var thing = pick(r, THINGS);
        /* One bag per line. Joining with spaces looked tidier but
           `white-space: pre-line` collapses runs of them, so the grouping
           the question depends on vanished into one undifferentiated row. */
        var art = [];
        for (var i = 0; i < groups; i++) art.push(thing.one.repeat(per));
        return {
          kind: 'number',
          title: 'Ms. O\'s Snack Order',
          dispatch: 'Ms. O wants ' + groups + ' bags with ' + per + ' ' + thing.plural +
                    ' in each one, and she wants them now. Do not get this wrong.',
          art: art.join('\n'),
          artIsCount: true,
          prompt: 'How many ' + thing.plural + ' altogether?',
          answer: groups * per,
          hint: 'Count by ' + per + 's, once for each bag. Or count every single one.',
        };
      },
    ],
  },

  {
    id: 'c7',
    number: '13579-G',
    gadget: 'fair-share',
    variants: [
      function (r) {
        var agents = int(r, 2, 4);
        var each = int(r, 2, 5);
        var thing = pick(r, THINGS);
        return {
          kind: 'number',
          title: 'Share and Share Alike',
          dispatch: 'There are ' + (agents * each) + ' ' + thing.plural + ' and ' + agents +
                    ' agents. Split them so everybody gets exactly the same, or there will be an incident.',
          art: (agents * each) + ' ÷ ' + agents + ' = ❓',
          prompt: 'How many does each agent get?',
          answer: each,
          hint: 'Deal them out one at a time, like cards, until they run out. How many did each agent end up with?',
        };
      },
    ],
  },

  {
    id: 'c8',
    number: '13579-H',
    gadget: 'multiply-two',
    variants: [
      // Doubling.
      function (r) { return zapCase(r, 2, 'Two', 'doubles'); },
      // Tripling — same shape, harder rule.
      function (r) { return zapCase(r, 3, 'Three', 'triples'); },
    ],
  },

  {
    id: 'c9',
    number: '13579-I',
    gadget: 'villain-sniff',
    variants: [
      // Odd and greater than.
      function (r) {
        var names = sample(r, VILLAINS, 3);
        var threshold = pick(r, [30, 40, 50]);
        var guilty = threshold + pick(r, [1, 3, 5, 7, 9]);
        var tooSmall = threshold - pick(r, [1, 3, 5, 7]);
        var even = threshold + pick(r, [2, 4, 6, 8]);
        var rows = shuffle(r, [
          { who: names[0], badge: guilty },
          { who: names[1], badge: tooSmall },
          { who: names[2], badge: even },
        ]);
        return lineupCase(rows, names[0],
          'the villain\'s badge number is ODD, and it is BIGGER than ' + threshold + '.',
          'Check both clues, not just one. Cross out anyone who fails either test.');
      },
      // Even and smaller than.
      function (r) {
        var names = sample(r, VILLAINS, 3);
        var threshold = pick(r, [40, 50, 60]);
        var guilty = threshold - pick(r, [2, 4, 6, 8]);
        var tooBig = threshold + pick(r, [2, 4, 6]);
        var odd = threshold - pick(r, [1, 3, 5, 7]);
        var rows = shuffle(r, [
          { who: names[0], badge: guilty },
          { who: names[1], badge: tooBig },
          { who: names[2], badge: odd },
        ]);
        return lineupCase(rows, names[0],
          'the villain\'s badge number is EVEN, and it is SMALLER than ' + threshold + '.',
          'Two clues, so two tests. Anyone who fails either one is innocent.');
      },
    ],
  },

  {
    id: 'c10',
    number: '13579-J',
    gadget: 'line-em-up',
    variants: [
      // Smallest first.
      function (r) {
        var nums = sample(r, [3, 6, 7, 9, 11, 14, 17, 18, 21, 23, 26, 29, 32], 5);
        return {
          kind: 'order',
          title: 'Evidence Out of Order',
          dispatch: 'The evidence lockers got shuffled. Put the numbers back in order, smallest first, or the whole precinct stays locked.',
          options: nums,
          answer: nums.slice().sort(function (a, b) { return a - b; }),
          hint: 'Find the very smallest number first and tap it. Then find the smallest of what is left.',
        };
      },
      // Biggest first.
      function (r) {
        var nums = sample(r, [4, 8, 12, 15, 19, 22, 25, 28, 31, 35, 40], 5);
        return {
          kind: 'order',
          title: 'Backwards Evidence',
          dispatch: 'This lock runs backwards. Put the numbers in order from BIGGEST down to smallest.',
          options: nums,
          answer: nums.slice().sort(function (a, b) { return b - a; }),
          hint: 'Find the very biggest number first and tap it. Then the biggest of what is left.',
        };
      },
    ],
  },

  {
    id: 'c11',
    number: '13579-★',
    gadget: 'partner-find',
    variants: [
      function () {
        return {
          kind: 'partner',
          title: 'The Partner Case',
          dispatch: 'Final case. Odd Squad agents never close a big one alone. Add YOUR badge digits to YOUR PARTNER\'S badge digits and radio in the total.',
          prompt: 'What is the total?',
          hint: 'Add the two 4-digit badge numbers together, like a stacked addition problem. Paper is allowed. Grown-ups are allowed.',
        };
      },
    ],
  },
];

// ── Shared builders ─────────────────────────────────────────────────

function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

function patternCase(r, seq, answer, palette) {
  // Wrong options have to be shapes that appear in the pattern, otherwise
  // the answer is obvious by elimination.
  var wrong = palette.filter(function (s) { return s !== answer; });
  var extra = SHAPES.filter(function (s) { return palette.indexOf(s) === -1; });
  var options = shuffle(r, wrong.concat(answer, sample(r, extra, 4 - palette.length)));
  return {
    kind: 'choice',
    title: 'The Unfinished Pattern',
    dispatch: 'A villain stopped a pattern halfway through, which is honestly the rudest thing a villain can do. Finish it.',
    art: seq.join(' ') + ' ❓',
    prompt: 'What comes next?',
    options: options,
    answer: answer,
    hint: 'Say the shapes out loud in order. The pattern repeats over and over.',
  };
}

function ordinal(n) {
  return n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');
}

/* A gadget jams and multiplies its contents once per zap. The art shows the
   first few results and the ❓ is the next one, so the number of terms on
   screen is also the zap number being asked for — which is what keeps the
   prompt and the picture agreeing. */
function zapCase(r, factor, word, verb) {
  var thing = pick(r, THINGS);
  var start = int(r, 1, factor === 2 ? 6 : 3);
  var terms = int(r, 3, 4);

  var seq = [];
  for (var i = 0; i < terms; i++) seq.push(start * Math.pow(factor, i));
  var answer = start * Math.pow(factor, terms);

  return {
    kind: 'number',
    title: 'The Multiply-by-' + word + '-inator Sticks',
    dispatch: start + ' ' + (start === 1 ? thing.name : thing.plural) + ' ' + thing.one +
              ' went into the gadget. The button jammed and it zapped ' + terms +
              ' times, and every zap ' + verb + ' whatever is in there. The lab is now mostly ' +
              thing.name + '.',
    art: seq.join(' → ') + ' → ❓',
    prompt: 'How many ' + thing.plural + ' after the ' + ordinal(terms) + ' zap?',
    answer: answer,
    hint: 'Every zap makes it ' + factor + ' times bigger. You can see ' + (terms - 1) +
          ' zaps already, ending at ' + seq[terms - 1] + '. Do one more.',
  };
}

function lineupCase(rows, guilty, clue, hint) {
  return {
    kind: 'choice',
    title: 'The Lineup',
    dispatch: 'Three suspects. One villain. The witness only remembered this: ' + clue,
    art: rows.map(function (x) { return x.who + ' — badge ' + x.badge; }).join('\n'),
    prompt: 'Who did it?',
    options: rows.map(function (x) { return x.who; }),
    answer: guilty,
    hint: hint,
  };
}

/* Builds the concrete case a given agent sees. Same badge and slot always
   produce the same problem, so a reload does not hand a child a different
   question halfway through. */
function buildCase(slot, badge) {
  var r = makeRng(hashSeed(String(badge) + '#' + slot.id));
  var variant = slot.variants[Math.floor(r() * slot.variants.length)];
  var inst = variant(r);
  inst.id = slot.id;
  inst.number = slot.number;
  inst.gadget = slot.gadget;
  return inst;
}

// ── Gadgets, ranks, names ───────────────────────────────────────────

var GADGETS = [
  { id: 'odd-spotter',   name: 'Odd-Spotter-inator',    emoji: '🔦', desc: 'Glows red near anything odd. Also glows red near ketchup.' },
  { id: 'pie-catcher',   name: 'Pie-Catcher-inator',    emoji: '🥧', desc: 'Catches one (1) falling pie. Reload time: four hours.' },
  { id: 'pattern-fin',   name: 'Pattern-Finish-inator', emoji: '🔷', desc: 'Finishes any pattern. Refuses to finish your homework.' },
  { id: 'tube-hopper',   name: 'Tube-Hopper-inator',    emoji: '🛝', desc: 'Skips you three tubes ahead. Slightly upside down.' },
  { id: 'missing-piece', name: 'Missing-Piece-inator',  emoji: '🧩', desc: 'Finds the missing piece. Currently missing a piece.' },
  { id: 'juice-box',     name: 'Juice-Box-inator',      emoji: '🧃', desc: 'Makes one juice box. Ms. O will trade almost anything for it.' },
  { id: 'fair-share',    name: 'Fair-Share-inator',     emoji: '🍰', desc: 'Splits anything into equal parts. Has ended three arguments today.' },
  { id: 'multiply-two',  name: 'Multiply-by-Two-inator',emoji: '✌️', desc: 'Doubles whatever you point it at. Do not point it at itself.' },
  { id: 'villain-sniff', name: 'Villain-Sniffer-inator',emoji: '👃', desc: 'Sniffs out villains. Has never once been wrong about a villain.' },
  { id: 'line-em-up',    name: 'Line-Em-Up-inator',     emoji: '📏', desc: 'Puts things in order, smallest to biggest, including siblings.' },
  { id: 'partner-find',  name: 'Partner-Finder-inator', emoji: '🤝', desc: 'Points at your partner. Points at the snack table if you have no partner.' },
];

/* Thresholds scale with the number of slots, so adding a case cannot
   silently make the top rank unreachable. */
var RANK_NAMES = ['Recruit', 'Junior Agent', 'Agent', 'Senior Agent',
                  'Lead Investigator', 'Director of Precinct 13579'];

var RANKS = RANK_NAMES.map(function (name, i) {
  return {
    name: name,
    at: i === 0 ? 0
      : i === RANK_NAMES.length - 1 ? CASES.length
      : Math.round((CASES.length * i) / (RANK_NAMES.length - 1)),
  };
});

/* Every single employee of Odd Squad has a name starting with O. This is
   never explained and nobody on the show finds it strange. */
var O_NAMES = [
  'Olive', 'Otto', 'Olympia', 'Otis', 'Oona', 'Oscar', 'Orchid', 'Oren',
  'Odelia', 'Opal', 'Omar', 'Oz', 'Ophelia', 'Orson', 'Octavia', 'Owen',
  'Oakley', 'Odette', 'Ollie', 'Onyx', 'Orbit', 'Oswald', 'Ottoline',
  'Oriole', 'Obie', 'Olwen', 'Ozzy', 'Ondine', 'Oberon', 'Orla',
  'Oatmeal', 'Octagon', 'Oboe', 'Olaf', 'Omelette', 'Ovaltine',
];

/* Things the oddness detector finds. All of them are, technically, odd. */
var ODD_FINDINGS = [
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

window.OS_DATA = {
  GADGETS: GADGETS,
  RANKS: RANKS,
  CASES: CASES,
  O_NAMES: O_NAMES,
  ODD_FINDINGS: ODD_FINDINGS,
  buildCase: buildCase,
  makeRng: makeRng,
  hashSeed: hashSeed,
};
