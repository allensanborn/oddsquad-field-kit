/* A minimal QR encoder — byte mode, error correction level M, versions 1-15.
 *
 * This exists because a squad invite is a ~220 character URL. No child is
 * typing that, and passing one phone around ten guests does not work either.
 * A QR on the host's screen is the only join flow that actually happens at a
 * party: point camera, tap notification, you are in.
 *
 * Level M (about 15% recovery) rather than L, because the thing being
 * scanned is a phone screen held by a six-year-old, at an angle, possibly
 * with jam on it.
 *
 * Scope is deliberately narrow. No numeric or alphanumeric modes (a URL with
 * a base32 ticket would not benefit), no versions past 15 (v15-M holds 412
 * bytes, comfortably more than any invite we produce). Tables are generated
 * where the maths is cheap and hardcoded only where the spec is arbitrary.
 *
 * Verified by decoding generated codes with the browser's own BarcodeDetector
 * in test-qr.mjs, so this is checked against a real reader, not just itself.
 */

(function () {
  'use strict';

  // [ec codewords per block, blocks in group 1, data codewords in each,
  //  blocks in group 2, data codewords in each] — ECC level M.
  var SPEC = {
    1:  [10, 1, 16, 0, 0],
    2:  [16, 1, 28, 0, 0],
    3:  [26, 1, 44, 0, 0],
    4:  [18, 2, 32, 0, 0],
    5:  [24, 2, 43, 0, 0],
    6:  [16, 4, 27, 0, 0],
    7:  [18, 4, 31, 0, 0],
    8:  [22, 2, 38, 2, 39],
    9:  [22, 3, 36, 2, 37],
    10: [26, 4, 43, 1, 44],
    11: [30, 1, 50, 4, 51],
    12: [22, 6, 36, 2, 37],
    13: [22, 8, 37, 1, 38],
    14: [24, 4, 40, 5, 41],
    15: [24, 5, 41, 5, 42],
  };

  // Centres of the alignment patterns, per version. Purely a lookup in the
  // spec; there is no formula worth deriving.
  var ALIGN = {
    1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
    7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
    11: [6, 30, 54], 12: [6, 32, 58], 13: [6, 34, 62],
    14: [6, 26, 46, 66], 15: [6, 26, 48, 70],
  };

  function dataCodewords(v) {
    var s = SPEC[v];
    return s[1] * s[2] + s[3] * s[4];
  }

  function byteCapacity(v) {
    var lenBits = v >= 10 ? 16 : 8;
    return Math.floor((dataCodewords(v) * 8 - 4 - lenBits) / 8);
  }

  // ── GF(256), primitive polynomial 0x11d ─────────────────────────────

  var EXP = new Uint8Array(512);
  var LOG = new Uint8Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  })();

  function mul(a, b) {
    return (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]];
  }

  // Generator polynomial for n error-correction codewords.
  function generator(n) {
    var poly = [1];
    for (var i = 0; i < n; i++) {
      var next = new Array(poly.length + 1).fill(0);
      for (var j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= mul(poly[j], EXP[i]);
      }
      poly = next;
    }
    return poly;
  }

  function ecBytes(data, n) {
    var gen = generator(n);
    var rem = new Array(n).fill(0);
    for (var i = 0; i < data.length; i++) {
      var factor = data[i] ^ rem[0];
      rem.shift();
      rem.push(0);
      for (var j = 0; j < n; j++) rem[j] ^= mul(gen[j + 1], factor);
    }
    return rem;
  }

  // ── BCH, used for the format and version information ────────────────

  function bch(value, poly, bits) {
    var v = value << bits;
    var polyBits = poly.toString(2).length;
    while (v.toString(2).length >= polyBits) {
      v ^= poly << (v.toString(2).length - polyBits);
    }
    return (value << bits) | v;
  }

  // ── Bit stream ──────────────────────────────────────────────────────

  function buildData(bytes, version) {
    var bits = [];
    var push = function (value, n) {
      for (var i = n - 1; i >= 0; i--) bits.push((value >> i) & 1);
    };

    push(0b0100, 4);                             // byte mode
    push(bytes.length, version >= 10 ? 16 : 8);
    for (var i = 0; i < bytes.length; i++) push(bytes[i], 8);

    var total = dataCodewords(version) * 8;
    for (var t = 0; t < 4 && bits.length < total; t++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    var pad = [0xec, 0x11], p = 0;
    while (bits.length < total) { push(pad[p % 2], 8); p++; }

    var words = [];
    for (var b = 0; b < bits.length; b += 8) {
      var byte = 0;
      for (var k = 0; k < 8; k++) byte = (byte << 1) | bits[b + k];
      words.push(byte);
    }
    return words;
  }

  /* Blocks are interleaved: the first codeword of every block, then the
     second of every block, and so on, with the error-correction blocks
     appended the same way. This is what lets a scanner lose a whole chunk
     of the image and still recover. */
  function interleave(words, version) {
    var s = SPEC[version];
    var ecPer = s[0];
    var blocks = [], at = 0;

    for (var g = 0; g < 2; g++) {
      var count = g === 0 ? s[1] : s[3];
      var size = g === 0 ? s[2] : s[4];
      for (var i = 0; i < count; i++) {
        blocks.push(words.slice(at, at + size));
        at += size;
      }
    }

    var ecs = blocks.map(function (b) { return ecBytes(b, ecPer); });
    var out = [];
    var maxData = Math.max.apply(null, blocks.map(function (b) { return b.length; }));

    for (var c = 0; c < maxData; c++) {
      for (var bi = 0; bi < blocks.length; bi++) {
        if (c < blocks[bi].length) out.push(blocks[bi][c]);
      }
    }
    for (var e = 0; e < ecPer; e++) {
      for (var bj = 0; bj < ecs.length; bj++) out.push(ecs[bj][e]);
    }
    return out;
  }

  // ── Matrix ──────────────────────────────────────────────────────────

  function newMatrix(size) {
    var m = [];
    for (var i = 0; i < size; i++) m.push(new Int8Array(size).fill(-1));
    return m;
  }

  function placeFinder(m, row, col) {
    for (var r = -1; r <= 7; r++) {
      for (var c = -1; c <= 7; c++) {
        var rr = row + r, cc = col + c;
        if (rr < 0 || cc < 0 || rr >= m.length || cc >= m.length) continue;
        var on = (r >= 0 && r <= 6 && (c === 0 || c === 6)) ||
                 (c >= 0 && c <= 6 && (r === 0 || r === 6)) ||
                 (r >= 2 && r <= 4 && c >= 2 && c <= 4);
        m[rr][cc] = on ? 1 : 0;
      }
    }
  }

  function placeFunctions(m, version) {
    var size = m.length;

    placeFinder(m, 0, 0);
    placeFinder(m, 0, size - 7);
    placeFinder(m, size - 7, 0);

    for (var i = 8; i < size - 8; i++) {
      var bit = i % 2 === 0 ? 1 : 0;
      m[6][i] = bit;
      m[i][6] = bit;
    }

    var centres = ALIGN[version];
    var last = centres.length - 1;
    for (var a = 0; a < centres.length; a++) {
      for (var b = 0; b < centres.length; b++) {
        /* Only the three finder corners are skipped. Testing "is this cell
           already set" instead would also skip the alignment patterns that
           legitimately sit on the timing row or column and overwrite it. */
        if ((a === 0 && b === 0) || (a === 0 && b === last) || (a === last && b === 0)) continue;
        var cr = centres[a], cc2 = centres[b];
        for (var dr = -2; dr <= 2; dr++) {
          for (var dc = -2; dc <= 2; dc++) {
            var on = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            m[cr + dr][cc2 + dc] = on ? 1 : 0;
          }
        }
      }
    }

    m[size - 8][8] = 1;                       // the always-dark module

    // Reserve the format areas; real values go in after masking.
    for (var f = 0; f < 9; f++) {
      if (m[8][f] === -1) m[8][f] = 0;
      if (m[f][8] === -1) m[f][8] = 0;
    }
    for (var g = 0; g < 8; g++) {
      if (m[8][size - 1 - g] === -1) m[8][size - 1 - g] = 0;
      if (m[size - 1 - g][8] === -1) m[size - 1 - g][8] = 0;
    }

    if (version >= 7) {
      for (var v = 0; v < 18; v++) {
        var r2 = Math.floor(v / 3), c2 = v % 3;
        m[size - 11 + c2][r2] = 0;
        m[r2][size - 11 + c2] = 0;
      }
    }
  }

  // Which cells are function patterns, computed before any data lands.
  function functionMask(version, size) {
    var probe = newMatrix(size);
    placeFunctions(probe, version);
    var used = [];
    for (var r = 0; r < size; r++) {
      used.push(new Uint8Array(size));
      for (var c = 0; c < size; c++) used[r][c] = probe[r][c] === -1 ? 0 : 1;
    }
    return used;
  }

  function placeData(m, used, words) {
    var size = m.length;
    var bits = [];
    for (var i = 0; i < words.length; i++) {
      for (var b = 7; b >= 0; b--) bits.push((words[i] >> b) & 1);
    }

    var at = 0;
    for (var col = size - 1; col > 0; col -= 2) {
      if (col === 6) col--;                    // the vertical timing column
      // Direction comes from the column index, not from a toggle: skipping
      // column 6 would otherwise flip every subsequent pair.
      var upward = ((col + 1) & 2) === 0;
      for (var step = 0; step < size; step++) {
        var row = upward ? size - 1 - step : step;
        for (var k = 0; k < 2; k++) {
          var c = col - k;
          if (used[row][c]) continue;
          // Past the end of the data are the remainder bits: zero, but
          // still masked like everything else.
          m[row][c] = at < bits.length ? bits[at] : 0;
          at++;
        }
      }
      upward = !upward;
    }
  }

  function maskBit(pattern, r, c) {
    switch (pattern) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    }
  }

  function penalty(m) {
    var size = m.length, score = 0, r, c, run, i;

    // Rule 1: runs of five or more same-coloured modules in a line.
    for (r = 0; r < size; r++) {
      run = 1;
      for (c = 1; c < size; c++) {
        if (m[r][c] === m[r][c - 1]) { run++; if (run === 5) score += 3; else if (run > 5) score++; }
        else run = 1;
      }
    }
    for (c = 0; c < size; c++) {
      run = 1;
      for (r = 1; r < size; r++) {
        if (m[r][c] === m[r - 1][c]) { run++; if (run === 5) score += 3; else if (run > 5) score++; }
        else run = 1;
      }
    }

    // Rule 2: 2x2 blocks of one colour.
    for (r = 0; r < size - 1; r++) {
      for (c = 0; c < size - 1; c++) {
        var v = m[r][c];
        if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3;
      }
    }

    // Rule 3: finder-like 1:1:3:1:1 sequences, which confuse scanners.
    var A = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    var B = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    var matches = function (get, len) {
      var hits = 0;
      for (var s = 0; s + 11 <= len; s++) {
        var okA = true, okB = true;
        for (i = 0; i < 11; i++) {
          if (get(s + i) !== A[i]) okA = false;
          if (get(s + i) !== B[i]) okB = false;
        }
        if (okA) hits++;
        if (okB) hits++;
      }
      return hits;
    };
    for (r = 0; r < size; r++) {
      score += 40 * matches(function (x) { return m[r][x]; }, size);
    }
    for (c = 0; c < size; c++) {
      score += 40 * matches((function (cc) {
        return function (x) { return m[x][cc]; };
      })(c), size);
    }

    // Rule 4: deviation from a 50/50 light/dark split.
    var dark = 0;
    for (r = 0; r < size; r++) for (c = 0; c < size; c++) dark += m[r][c];
    var pct = (dark * 100) / (size * size);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;

    return score;
  }

  function placeFormat(m, mask) {
    var size = m.length;
    // ECC level M is 0b00 in the format field.
    var bitsValue = bch((0b00 << 3) | mask, 0x537, 10) ^ 0x5412;
    var get = function (i) { return (bitsValue >> i) & 1; };

    /* First copy hugs the top-left finder: bits 0-5 run DOWN column 8,
       then the corner, then bits 9-14 run LEFT along row 8. Writing these
       transposed produces a code no scanner will even recognise, which is
       precisely what happened the first time. */
    for (var i = 0; i <= 5; i++) m[i][8] = get(i);
    m[7][8] = get(6);
    m[8][8] = get(7);
    m[8][7] = get(8);
    for (var j = 9; j < 15; j++) m[8][14 - j] = get(j);

    // Second copy: bits 0-7 along row 8 from the right edge, bits 8-14
    // down column 8 from the bottom.
    for (var k = 0; k < 8; k++) m[8][size - 1 - k] = get(k);
    for (var n = 8; n < 15; n++) m[size - 15 + n][8] = get(n);
    m[size - 8][8] = 1;
  }

  function placeVersion(m, version) {
    if (version < 7) return;
    var size = m.length;
    var bitsValue = bch(version, 0x1f25, 12);
    for (var i = 0; i < 18; i++) {
      var bit = (bitsValue >> i) & 1;
      var r = Math.floor(i / 3), c = i % 3;
      m[size - 11 + c][r] = bit;
      m[r][size - 11 + c] = bit;
    }
  }

  // ── Public ──────────────────────────────────────────────────────────

  function encode(text) {
    var bytes = new TextEncoder().encode(String(text));

    var version = 0;
    for (var v = 1; v <= 15; v++) {
      if (byteCapacity(v) >= bytes.length) { version = v; break; }
    }
    if (!version) {
      throw new Error('QR: ' + bytes.length + ' bytes exceeds the ' +
                      byteCapacity(15) + ' this encoder supports');
    }

    var size = version * 4 + 17;
    var words = interleave(buildData(bytes, version), version);
    var used = functionMask(version, size);

    var best = null;
    for (var mask = 0; mask < 8; mask++) {
      var m = newMatrix(size);
      placeFunctions(m, version);
      placeData(m, used, words);
      for (var r = 0; r < size; r++) {
        for (var c = 0; c < size; c++) {
          if (!used[r][c] && maskBit(mask, r, c)) m[r][c] ^= 1;
        }
      }
      placeFormat(m, mask);
      placeVersion(m, version);

      var p = penalty(m);
      if (!best || p < best.penalty) best = { matrix: m, penalty: p, mask: mask };
    }

    return { version: version, size: size, mask: best.mask, modules: best.matrix };
  }

  /* Draws with a quiet zone, which is not decoration: most scanners simply
     will not see a code that runs to the edge of its container. */
  function draw(canvas, text, opts) {
    opts = opts || {};
    var quiet = opts.quiet === undefined ? 4 : opts.quiet;
    var qr = encode(text);
    var total = qr.size + quiet * 2;
    var scale = Math.max(1, Math.floor((opts.px || 320) / total));

    canvas.width = total * scale;
    canvas.height = total * scale;

    var ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = opts.light || '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = opts.dark || '#000000';

    for (var r = 0; r < qr.size; r++) {
      for (var c = 0; c < qr.size; c++) {
        if (qr.modules[r][c] === 1) {
          ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
        }
      }
    }
    return qr;
  }

  window.OS_QR = {
    encode: encode,
    draw: draw,
    byteCapacity: byteCapacity,
    MAX_BYTES: byteCapacity(15),
  };
})();
