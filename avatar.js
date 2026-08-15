/* Procedural pixel-art agent portraits.
 *
 * These are drawn from scratch, not traced or downscaled from the show. What
 * actually reads as "Odd Squad" is the uniform — a kid in a dark suit with a
 * bright tie and an earpiece — so that is what the template encodes, and the
 * variation lives in palette and features. Nothing here is a derivative of
 * anybody's copyrighted character art.
 *
 * Every agent gets a portrait for free: the parameters derive from the badge
 * number, so a portrait costs zero bytes to share and two phones independently
 * draw the same face for the same agent. Customising overrides that with a
 * packed 17-bit integer, which is the only thing that has to travel.
 */

(function () {
  'use strict';

  var W = 16, H = 16;

  /* Palette slots. '.' is transparent.
     O outline  H hair   S skin   E eye   M mouth
     J jacket   W shirt  T tie    G glasses frame
     B earpiece C cap                                        */
  var BASE = [
    '................',
    '................',
    '...OOOOOOOOOO...',
    '..OHHHHHHHHHHO..',
    '..OHSSSSSSSSHO..',
    '..OSSSSSSSSSSO..',
    '..OSEESSSSEESO..',
    '..OSSSSSSSSSSO..',
    '..OSSSSMMSSSSO..',
    '..OSSSSSSSSSSO..',
    '...OSSSSSSSSO...',
    '....OWWWWWWO....',
    '.OJJJWWTTWWJJJO.',
    'OJJJJWWTTWWJJJJO',
    'OJJJJJJTTJJJJJJO',
    'OJJJJJJTTJJJJJJO',
  ];

  // Overlays only paint their non-'.' cells, so they compose over BASE.
  var HAIRSTYLES = [
    { id: 'crop', name: 'Regulation crop', rows: {} },
    {
      id: 'tall', name: 'Tall hair', rows: {
        1: '....HHHHHHHH....',
        2: '...HHHHHHHHHH...',
      },
    },
    {
      id: 'long', name: 'Long hair', rows: {
        5: '.HH..........HH.',
        6: '.HH..........HH.',
        7: '.HH..........HH.',
        8: '.HH..........HH.',
        9: '.HH..........HH.',
      },
    },
    {
      id: 'cap', name: 'Squad cap', rows: {
        2: '...CCCCCCCCCC...',
        3: '..CCCCCCCCCCCC..',
        4: '..OOOOOOOOOOOO..',
      },
    },
  ];

  var GLASSES_ROW = '..OGEEGSSGEEGO..';
  var EARPIECE_ROW = '.............B..';
  var SMILE_ROW = '..OSSSMMMMSSSO..';

  var SKIN = ['#f7d9b8', '#eaba8d', '#d59b6c', '#ad744c', '#7f5134', '#573622'];
  var HAIR = ['#2b1d12', '#4a2c17', '#8a5a2b', '#c99a4e', '#e3c76d',
              '#8e3b2f', '#15161a', '#7c7f88', '#b04a8a'];
  var TIE = ['#f5b921', '#e8543f', '#3ddc8c', '#4aa3f0',
             '#b06bd6', '#ff8fc7', '#f2f4f8', '#2ec4c4'];
  var JACKET = ['#1d2536', '#2c2c31', '#3a2f4a', '#153039'];

  var FIXED = {
    O: '#0b0e14', E: '#12161d', M: '#8d5a4a',
    W: '#eef2f8', G: '#cbd3df', B: '#f5b921',
  };

  // ── Parameters ──────────────────────────────────────────────────────

  /* Packed layout, 17 bits total. Kept deliberately small: it rides along
     in the roster wire format, where every character is read aloud or
     squeezed into a QR code. */
  var FIELDS = [
    ['skin', 3, SKIN.length],
    ['hair', 4, HAIR.length],
    ['style', 2, HAIRSTYLES.length],
    ['tie', 3, TIE.length],
    ['jacket', 2, JACKET.length],
    ['glasses', 1, 2],
    ['earpiece', 1, 2],
    ['smile', 1, 2],
  ];

  function pack(p) {
    var out = 0, shift = 0;
    for (var i = 0; i < FIELDS.length; i++) {
      var f = FIELDS[i];
      var v = Math.min(f[2] - 1, Math.max(0, p[f[0]] | 0));
      out |= v << shift;
      shift += f[1];
    }
    return out;
  }

  function unpack(n) {
    n = Math.max(0, n | 0);
    var p = {}, shift = 0;
    for (var i = 0; i < FIELDS.length; i++) {
      var f = FIELDS[i];
      var mask = (1 << f[1]) - 1;
      // A field can hold more slots than exist (3 bits, 6 palettes), so
      // clamp rather than trusting the wire.
      p[f[0]] = ((n >> shift) & mask) % f[2];
      shift += f[1];
    }
    return p;
  }

  // Small deterministic PRNG so a badge always yields the same portrait.
  function rng(seed) {
    var s = (seed | 0) ^ 0x5f3a9c1b;
    return function () {
      s ^= s << 13; s |= 0;
      s ^= s >>> 17;
      s ^= s << 5; s |= 0;
      return (s >>> 0) / 4294967296;
    };
  }

  function fromSeed(seed) {
    var r = rng(seed);
    var p = {};
    for (var i = 0; i < FIELDS.length; i++) {
      var f = FIELDS[i];
      p[f[0]] = Math.floor(r() * f[2]);
    }
    // Most agents wear the earpiece; it is the one prop everybody on the
    // squad has, so leaving it to a coin flip made portraits look off-duty.
    if (r() < 0.75) p.earpiece = 1;
    return p;
  }

  function fromBadge(badge) {
    var n = 0;
    var s = String(badge);
    for (var i = 0; i < s.length; i++) n = (n * 31 + s.charCodeAt(i)) | 0;
    return fromSeed(n);
  }

  // ── Drawing ─────────────────────────────────────────────────────────

  function buildGrid(p) {
    var rows = BASE.slice();
    var style = HAIRSTYLES[p.style % HAIRSTYLES.length];

    Object.keys(style.rows).forEach(function (idx) {
      var overlay = style.rows[idx];
      var base = rows[idx];
      var merged = '';
      for (var x = 0; x < W; x++) {
        merged += overlay[x] === '.' ? base[x] : overlay[x];
      }
      rows[idx] = merged;
    });

    if (p.smile) rows[8] = SMILE_ROW;
    if (p.glasses) rows[6] = GLASSES_ROW;
    if (p.earpiece) {
      var r7 = rows[7], out = '';
      for (var x2 = 0; x2 < W; x2++) {
        out += EARPIECE_ROW[x2] === '.' ? r7[x2] : EARPIECE_ROW[x2];
      }
      rows[7] = out;
    }
    return rows;
  }

  function colorFor(ch, p) {
    if (FIXED[ch]) return FIXED[ch];
    if (ch === 'S') return SKIN[p.skin % SKIN.length];
    if (ch === 'H') return HAIR[p.hair % HAIR.length];
    if (ch === 'T') return TIE[p.tie % TIE.length];
    if (ch === 'C') return TIE[p.tie % TIE.length];
    if (ch === 'J') return JACKET[p.jacket % JACKET.length];
    return null;
  }

  function draw(canvas, p, scale) {
    scale = scale || 8;
    canvas.width = W * scale;
    canvas.height = H * scale;
    var ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    var rows = buildGrid(p);
    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        var col = colorFor(rows[y][x], p);
        if (!col) continue;
        ctx.fillStyle = col;
        ctx.fillRect(x * scale, y * scale, scale, scale);
      }
    }
    return canvas;
  }

  function toDataURL(p, scale) {
    var c = document.createElement('canvas');
    draw(c, p, scale || 16);
    return c.toDataURL('image/png');
  }

  /* Six hand-picked portraits, so a kid who does not want to fiddle with
     the randomiser still gets a real choice. Named for the job, not for
     anybody on television. */
  var PRESETS = [
    { name: 'Field agent', params: { skin: 1, hair: 0, style: 0, tie: 0, jacket: 0, glasses: 0, earpiece: 1, smile: 1 } },
    { name: 'Lab tech', params: { skin: 0, hair: 4, style: 1, tie: 2, jacket: 1, glasses: 1, earpiece: 0, smile: 0 } },
    { name: 'The rookie', params: { skin: 2, hair: 2, style: 2, tie: 3, jacket: 0, glasses: 0, earpiece: 1, smile: 1 } },
    { name: 'Director', params: { skin: 4, hair: 6, style: 0, tie: 1, jacket: 2, glasses: 1, earpiece: 1, smile: 0 } },
    { name: 'Tube engineer', params: { skin: 3, hair: 8, style: 3, tie: 4, jacket: 3, glasses: 0, earpiece: 1, smile: 1 } },
    { name: 'Night shift', params: { skin: 5, hair: 7, style: 1, tie: 7, jacket: 1, glasses: 1, earpiece: 1, smile: 0 } },
  ];

  window.OS_AVATAR = {
    W: W, H: H,
    pack: pack,
    unpack: unpack,
    fromSeed: fromSeed,
    fromBadge: fromBadge,
    draw: draw,
    toDataURL: toDataURL,
    PRESETS: PRESETS,
    HAIRSTYLES: HAIRSTYLES,
    randomParams: function () {
      return fromSeed(Math.floor(Math.random() * 0x7fffffff));
    },
  };
})();
