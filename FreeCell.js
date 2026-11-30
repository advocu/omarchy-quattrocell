.pragma library

// QuattroCell game rules: classic Microsoft (Windows 95-XP) FreeCell.
// Pure functions over plain data, no QML types, so tools/check.mjs runs this
// exact file under node. The rules follow freecell-spec.md; the deal
// generator is Jim Horne's Microsoft C rand() algorithm as published on
// Rosetta Code ("Deal cards for FreeCell").
//
// A card is an integer 0-51 in Microsoft deal order:
//   suit = card % 4       0 clubs, 1 diamonds, 2 hearts, 3 spades
//   rank = card / 4 | 0   0 ace ... 12 king
// A game state is
//   { deal, cells: [4 x card or -1], found: [4 x top rank or -1, by suit],
//     casc: [8 x array of cards, first dealt first, last = exposed] }
// Foundations are indexed by suit. Windows lets an ace land on any empty
// homecell; the panel draws them in the order they arrive (`homeSlot`), but
// the rules only ever need "highest rank home in this suit".

var SUITS = "CDHS"
var RANKS = "A23456789TJQK"
var FACE_RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"]
var MIN_DEAL = 1
var MAX_DEAL = 32000

function suitOf(card) { return card % 4 }
function rankOf(card) { return (card / 4) | 0 }
function isRed(card) { var s = card % 4; return s === 1 || s === 2 }
function cardOf(rank, suit) { return rank * 4 + suit }

// "JD", "TC" — the notation the published deals use.
function cardCode(card) { return RANKS.charAt(rankOf(card)) + SUITS.charAt(suitOf(card)) }

// Bundled face filename stem: "JD", "10C" (the deck spells ten as 10).
function faceName(card) { return FACE_RANKS[rankOf(card)] + SUITS.charAt(suitOf(card)) }

function parseCard(code) {
  var r = RANKS.indexOf(code.charAt(0))
  var s = SUITS.indexOf(code.charAt(1))
  if (code.length !== 2 || r < 0 || s < 0) return -1
  return cardOf(r, s)
}

function isValidDeal(n) {
  return typeof n === "number" && n === Math.floor(n) && n >= MIN_DEAL && n <= MAX_DEAL
}

// Text from a Select Game box -> deal number, or -1.
function parseDeal(text) {
  var t = String(text === undefined || text === null ? "" : text).trim()
  if (!/^[0-9]{1,5}$/.test(t)) return -1
  var n = parseInt(t, 10)
  return isValidDeal(n) ? n : -1
}

// F2: uniform over 1..32000. `r` is a number in [0, 1), Math.random() in the panel.
function randomDeal(r) {
  var n = MIN_DEAL + Math.floor(r * MAX_DEAL)
  return n > MAX_DEAL ? MAX_DEAL : n
}

// The 52 cards in Microsoft deal order (row-major: card k lands in column k % 8).
function dealOrder(n) {
  var deck = []
  var i
  for (i = 0; i < 52; i++) deck.push(i)
  var seed = n
  var out = []
  for (var left = 52; left > 0; left--) {
    // 214013 * seed can exceed 2^53, so multiply in two halves to keep the
    // arithmetic exact; the & 0x7fffffff mask is the mod 2^31.
    var hi = (seed >>> 16) & 0xffff
    var lo = seed & 0xffff
    var prod = ((((hi * 214013) & 0xffff) * 65536) + lo * 214013 + 2531011)
    seed = prod % 2147483648
    if (seed < 0) seed += 2147483648
    var r = Math.floor(seed / 65536)
    var j = r % left
    out.push(deck[j])
    deck[j] = deck[left - 1]
    deck.pop()
  }
  return out
}

function dealCascades(n) {
  var order = dealOrder(n)
  var casc = [[], [], [], [], [], [], [], []]
  for (var k = 0; k < 52; k++) casc[k % 8].push(order[k])
  return casc
}

function newGame(n) {
  return { deal: n, cells: [-1, -1, -1, -1], found: [-1, -1, -1, -1], casc: dealCascades(n) }
}

function cloneState(s) {
  var casc = []
  for (var i = 0; i < 8; i++) casc.push(s.casc[i].slice())
  return { deal: s.deal, cells: s.cells.slice(), found: s.found.slice(), casc: casc }
}

function topOf(col) { return col.length ? col[col.length - 1] : -1 }

function emptyCells(s) {
  var n = 0
  for (var i = 0; i < 4; i++) if (s.cells[i] < 0) n++
  return n
}

function emptyCascades(s) {
  var n = 0
  for (var i = 0; i < 8; i++) if (s.casc[i].length === 0) n++
  return n
}

function cardsHome(s) {
  var n = 0
  for (var i = 0; i < 4; i++) n += s.found[i] + 1
  return n
}

function isWon(s) { return cardsHome(s) === 52 }

function canGoHome(s, card) { return s.found[suitOf(card)] === rankOf(card) - 1 }

// `onto` is the exposed card of the destination, or -1 for an empty cascade.
function canStack(card, onto) {
  if (onto < 0) return true
  return isRed(card) !== isRed(onto) && rankOf(card) === rankOf(onto) - 1
}

function isRun(cards) {
  for (var i = 1; i < cards.length; i++) if (!canStack(cards[i], cards[i - 1])) return false
  return true
}

// Supermove budget. An empty destination is the target, not a helper.
function maxMovable(freeCells, freeCascades, destEmpty) {
  var helpers = destEmpty ? freeCascades - 1 : freeCascades
  if (helpers < 0) helpers = 0
  return (freeCells + 1) * Math.pow(2, helpers)
}

// Card(s) a source would hand over. src = { kind: "cell"|"casc", i, count }
function pick(s, src) {
  if (src.kind === "cell") {
    var c = s.cells[src.i]
    return (c >= 0 && (src.count || 1) === 1) ? [c] : null
  }
  if (src.kind === "casc") {
    var col = s.casc[src.i]
    var n = src.count || 1
    if (n < 1 || n > col.length) return null
    return col.slice(col.length - n)
  }
  return null   // never from a foundation: no worrying back
}

// Is the move legal? dst = { kind: "cell"|"found"|"casc", i }
function canMove(s, src, dst) {
  var cards = pick(s, src)
  if (!cards) return false
  if (src.kind === dst.kind && src.i === dst.i) return false
  var lead = cards[0]
  if (dst.kind === "found") return cards.length === 1 && canGoHome(s, lead)
  if (dst.kind === "cell") return cards.length === 1 && s.cells[dst.i] < 0
  if (dst.kind !== "casc") return false
  var dcol = s.casc[dst.i]
  if (!canStack(lead, topOf(dcol))) return false
  if (cards.length === 1) return true
  if (!isRun(cards)) return false
  return cards.length <= maxMovable(emptyCells(s), emptyCascades(s), dcol.length === 0)
}

// Applies one legal move to a copy; returns null if illegal.
function applyMove(s, src, dst) {
  if (!canMove(s, src, dst)) return null
  var t = cloneState(s)
  var cards = pick(t, src)
  if (src.kind === "cell") t.cells[src.i] = -1
  else t.casc[src.i].splice(t.casc[src.i].length - cards.length, cards.length)
  if (dst.kind === "found") t.found[suitOf(cards[0])] = rankOf(cards[0])
  else if (dst.kind === "cell") t.cells[dst.i] = cards[0]
  else for (var k = 0; k < cards.length; k++) t.casc[dst.i].push(cards[k])
  return t
}

// Microsoft autoplay. Aces always; twos once their own ace is home (which is
// simply "it fits"); rank R >= 3 only once both opposite-colour cards of rank
// R-1 are home.
function autoSafe(s, card) {
  if (!canGoHome(s, card)) return false
  var r = rankOf(card)
  if (r <= 1) return true
  var a, b
  if (isRed(card)) { a = 0; b = 3 } else { a = 1; b = 2 }
  return s.found[a] >= r - 1 && s.found[b] >= r - 1
}

// One autoplay move, or null. Free cells first, then cascades left to right.
function nextAutoMove(s) {
  var i
  for (i = 0; i < 4; i++) {
    var c = s.cells[i]
    if (c >= 0 && autoSafe(s, c)) return { src: { kind: "cell", i: i }, dst: { kind: "found", i: suitOf(c) }, card: c }
  }
  for (i = 0; i < 8; i++) {
    var t = topOf(s.casc[i])
    if (t >= 0 && autoSafe(s, t)) return { src: { kind: "casc", i: i, count: 1 }, dst: { kind: "found", i: suitOf(t) }, card: t }
  }
  return null
}

// Runs autoplay to a fixed point. Returns { state, moves }.
function autoplay(s) {
  var moves = []
  var m = nextAutoMove(s)
  while (m) {
    s = applyMove(s, m.src, m.dst)
    moves.push(m)
    m = nextAutoMove(s)
  }
  return { state: s, moves: moves }
}

// A player move plus the autoplay that follows it: the unit that each Undo
// takes back. Returns null if the move is illegal.
function play(s, src, dst) {
  var t = applyMove(s, src, dst)
  if (!t) return null
  var a = autoplay(t)
  return { state: a.state, auto: a.moves }
}

// A move session: the position on screen, the undo stack, the autoplay
// moves still to glide, and the settled position they lead to.
function moveSession(s, src, dst, stack) {
  var r = play(s, src, dst)
  if (!r) return null
  return { game: applyMove(s, src, dst), undo: (stack || []).concat([s]), queue: r.auto.slice(), final: r.state }
}

// One autoplay glide step. The undo stack is carried through untouched.
function stepSession(x) {
  if (!x.queue.length) return x
  var m = x.queue[0]
  var g = applyMove(x.game, m.src, m.dst)
  if (!g) return settleSession(x)
  return { game: g, undo: x.undo, queue: x.queue.slice(1), final: x.final }
}

// Finish any glide instantly. The undo stack is carried through untouched.
function settleSession(x) {
  return { game: x.final || x.game, undo: x.undo, queue: [], final: null }
}

// Undo: settle first, then pop the top position from the stack. null if empty.
function undoSession(x) {
  x = settleSession(x)
  if (!x.undo || !x.undo.length) return null
  return { game: x.undo[x.undo.length - 1], undo: x.undo.slice(0, x.undo.length - 1), queue: [], final: null }
}

function dealSession(n) { return { game: newGame(n), undo: [], queue: [], final: null } }

function restoreUndo(saved, game) {
  if (!game || saved === null || saved === undefined) return []
  var list = Array.isArray(saved) ? saved : [saved]   // a single object is the old one-step save
  var out = []
  for (var i = 0; i < list.length; i++) {
    var v = validateState(list[i])
    if (!v || v.deal !== game.deal) return []
    out.push(v)
  }
  return out
}

// Double-click: a foundation if the card fits there, else the first empty cell.
function quickTarget(s, src) {
  var cards = pick(s, src)
  if (!cards || cards.length !== 1) return null
  if (canGoHome(s, cards[0])) return { kind: "found", i: suitOf(cards[0]) }
  if (src.kind === "cell") return null
  for (var i = 0; i < 4; i++) if (s.cells[i] < 0) return { kind: "cell", i: i }
  return null
}

// Windows' "no more legal moves": true only when no single-card move is
// left anywhere. Not a solver; a hopeless loop still counts as "moves left".
function hasLegalMove(s) {
  if (isWon(s)) return false
  var i, j
  var srcs = []
  for (i = 0; i < 4; i++) if (s.cells[i] >= 0) srcs.push({ kind: "cell", i: i, count: 1 })
  for (i = 0; i < 8; i++) if (s.casc[i].length) srcs.push({ kind: "casc", i: i, count: 1 })
  for (i = 0; i < srcs.length; i++) {
    var src = srcs[i]
    var card = pick(s, src)[0]
    if (canGoHome(s, card)) return true
    if (src.kind === "casc" && emptyCells(s) > 0) return true
    for (j = 0; j < 8; j++) {
      if (src.kind === "casc" && src.i === j) continue
      if (canStack(card, topOf(s.casc[j]))) return true
    }
  }
  return false
}

// Restores a saved game, or null if it is not a full, unduplicated deck.
function validateState(g) {
  if (!g || typeof g !== "object") return null
  if (!isValidDeal(g.deal)) return null
  if (!Array.isArray(g.cells) || g.cells.length !== 4) return null
  if (!Array.isArray(g.found) || g.found.length !== 4) return null
  if (!Array.isArray(g.casc) || g.casc.length !== 8) return null
  var seen = []
  var i, j
  for (i = 0; i < 52; i++) seen.push(false)
  function claim(c) {
    if (typeof c !== "number" || c !== Math.floor(c) || c < 0 || c > 51 || seen[c]) return false
    seen[c] = true
    return true
  }
  for (i = 0; i < 4; i++) {
    var f = g.found[i]
    if (typeof f !== "number" || f !== Math.floor(f) || f < -1 || f > 12) return null
    for (j = 0; j <= f; j++) if (!claim(cardOf(j, i))) return null
  }
  for (i = 0; i < 4; i++) if (g.cells[i] !== -1 && !claim(g.cells[i])) return null
  for (i = 0; i < 8; i++) {
    if (!Array.isArray(g.casc[i])) return null
    for (j = 0; j < g.casc[i].length; j++) if (!claim(g.casc[i][j])) return null
  }
  for (i = 0; i < 52; i++) if (!seen[i]) return null
  return cloneState(g)
}

// ------------------------------------------------------------- statistics
// Windows FreeCell's record: wins, losses, streaks. `streak` is signed:
// +3 = three wins in a row, -2 = two losses in a row.

function emptyStats() {
  return { won: 0, lost: 0, streak: 0, bestWin: 0, bestLoss: 0 }
}

function cleanStats(o) {
  var s = emptyStats()
  if (!o || typeof o !== "object") return s
  function n(v) { v = Number(v); return isFinite(v) ? Math.floor(v) : 0 }
  s.won = Math.max(0, n(o.won))
  s.lost = Math.max(0, n(o.lost))
  s.streak = n(o.streak)
  s.bestWin = Math.max(0, n(o.bestWin))
  s.bestLoss = Math.max(0, n(o.bestLoss))
  return s
}

function recordResult(st, won) {
  var s = cleanStats(st)
  if (won) {
    s.won++
    s.streak = s.streak > 0 ? s.streak + 1 : 1
    if (s.streak > s.bestWin) s.bestWin = s.streak
  } else {
    s.lost++
    s.streak = s.streak < 0 ? s.streak - 1 : -1
    if (-s.streak > s.bestLoss) s.bestLoss = -s.streak
  }
  return s
}

function played(st) { return st.won + st.lost }
function winPercent(st) { var p = played(st); return p ? Math.round(100 * st.won / p) : 0 }

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    SUITS: SUITS, RANKS: RANKS, MIN_DEAL: MIN_DEAL, MAX_DEAL: MAX_DEAL,
    suitOf: suitOf, rankOf: rankOf, isRed: isRed, cardOf: cardOf, cardCode: cardCode,
    faceName: faceName, parseCard: parseCard, isValidDeal: isValidDeal, parseDeal: parseDeal,
    randomDeal: randomDeal, dealOrder: dealOrder, dealCascades: dealCascades, newGame: newGame,
    cloneState: cloneState, topOf: topOf, emptyCells: emptyCells, emptyCascades: emptyCascades,
    cardsHome: cardsHome, isWon: isWon, canGoHome: canGoHome, canStack: canStack, isRun: isRun,
    maxMovable: maxMovable, pick: pick, canMove: canMove, applyMove: applyMove, autoSafe: autoSafe,
    nextAutoMove: nextAutoMove, autoplay: autoplay, play: play,
    moveSession: moveSession, stepSession: stepSession, settleSession: settleSession, undoSession: undoSession,
    dealSession: dealSession, restoreUndo: restoreUndo,
    quickTarget: quickTarget,
    hasLegalMove: hasLegalMove, validateState: validateState, emptyStats: emptyStats,
    cleanStats: cleanStats, recordResult: recordResult, played: played, winPercent: winPercent
  }
}
