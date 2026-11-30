// QuattroCell rules check. Run from the repo root:  node tools/check.mjs
// Exit status 0 only if every fixture passes. No network, no files written.
//
// It loads FreeCell.js, the same file Panel.qml imports, so the check runs the
// shipped rules rather than a copy. The only change made before evaluating it
// is turning the QML-only `.pragma library` line into a comment.
//
// Deal sources (copied in below, nothing is fetched at run time):
// - Deals #1 and #617: the "Order to deal cards" table on Rosetta Code,
//   "Deal cards for FreeCell" (rosettacode.org/wiki/Deal_cards_for_FreeCell),
//   which reproduces Jim Horne's published Microsoft algorithm.
// - Deal #11982: the 11l entry's "Hand 11982" output on the same page,
//   which matches the column layout in the fc-solve FAQ and freecell-spec.md.

import { readFileSync, readdirSync, statSync } from "node:fs"
import { createHash } from "node:crypto"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
import vm from "node:vm"

const here = dirname(fileURLToPath(import.meta.url))
const src = readFileSync(join(here, "..", "FreeCell.js"), "utf8")
if (!/^\.pragma library$/m.test(src)) throw new Error("FreeCell.js lost its .pragma library line")
const sandbox = { module: { exports: {} }, Math, JSON, Array, Number, String, isFinite, parseInt }
vm.runInNewContext(src.replace(/^\.pragma library$/m, "// .pragma library"), sandbox, { filename: "FreeCell.js" })
const FC = sandbox.module.exports

let pass = 0, fail = 0
function check(name, ok, detail) {
  if (ok) { pass++; console.log("PASS  " + name) }
  else { fail++; console.log("FAIL  " + name + (detail ? "\n      " + detail : "")) }
}

// --------------------------------------------------------------- deals

const ROWS = {
  1: `JD 2D 9H JC 5D 7H 7C 5H
      KD KC 9S 5S AD QC KH 3H
      2S KS 9D QD JS AS AH 3C
      4C 5C TS QH 4H AC 4D 7S
      3S TD 4S TH 8H 2C JH 7D
      6D 8S 8D QS 6C 3D 8C TC
      6S 9C 2H 6H`,
  // #617: the whole published line, "Game #617" column of the Rosetta Code
  // "Order to deal cards" table (also printed as "Hand 617" on that page).
  617: `7D AD 5C 3S 5S 8C 2D AH
        TD 7S QD AC 6D 8H AS KH
        TH QC 3H 9D 6S 8D 3D TC
        KD 5H 9S 3C 8S 7H 4D JS
        4C QS 9C 9H 7C 6H 2C 2S
        4S TS 2H 5D JC 6C JH QH
        JD KS KC 4H`,
  11982: `AH AS 4H AC 2D 6S TS JS
          3D 3H QS QC 8S 7H AD KS
          KD 6H 5S 4D 9H JH 9S 3C
          JC 5D 5C 8C 9D TD KH 7C
          6C 2C TH QH 6D TC 4S 7S
          JD 7D 8H 9C 2H QD 4C 5H
          KC 8D 2S 3S`
}

// Column view, top to bottom, from freecell-spec.md (deals #1 and #11982).
const COLUMNS = {
  1: ["JD KD 2S 4C 3S 6D 6S", "2D KC KS 5C TD 8S 9C", "9H 9S 9D TS 4S 8D 2H",
      "JC 5S QD QH TH QS 6H", "5D AD JS 4H 8H 6C", "7H QC AS AC 2C 3D",
      "7C KH AH 4D JH 8C", "5H 3H 3C 7S 7D TC"],
  11982: ["AH 3D KD JC 6C JD KC", "AS 3H 6H 5D 2C 7D 8D", "4H QS 5S 5C TH 8H 2S",
          "AC QC 4D 8C QH 9C 3S", "2D 8S 9H 9D 6D 2H", "6S 7H JH TD TC QD",
          "TS AD 9S KH 4S 4C", "JS KS 3C 7C 7S 5H"]
}

const codes = cards => Array.from(cards, FC.cardCode).join(" ")

for (const n of [1, 617, 11982]) {
  const want = ROWS[n].trim().split(/\s+/).join(" ")
  const got = codes(FC.dealOrder(n))
  check(`deal #${n}: row-major order matches Rosetta Code`, got === want, `want ${want}\n      got  ${got}`)
  const g = FC.newGame(n)
  const lens = g.casc.map(c => c.length).join(",")
  check(`deal #${n}: cascades are 7,7,7,7,6,6,6,6`, lens === "7,7,7,7,6,6,6,6", lens)
  if (COLUMNS[n]) {
    const gotCols = g.casc.map(codes)
    const bad = COLUMNS[n].map((c, i) => c === gotCols[i] ? null : `col ${i + 1}: want ${c} got ${gotCols[i]}`).filter(Boolean)
    check(`deal #${n}: column layout matches the published cascades`, bad.length === 0, bad.join("; "))
  }
  const all = new Set(FC.dealOrder(n))
  check(`deal #${n}: 52 distinct cards`, all.size === 52 && [...all].every(c => c >= 0 && c <= 51))
}

check("deal #11982: start position is not declared lost", FC.hasLegalMove(FC.newGame(11982)))

// Range and parsing.
check("deal range is 1..32000 (rejects 0, -1, -2, 32001, 1000000)", FC.MIN_DEAL === 1 && FC.MAX_DEAL === 32000 &&
  FC.isValidDeal(1) && FC.isValidDeal(32000) && !FC.isValidDeal(0) && !FC.isValidDeal(32001) &&
  !FC.isValidDeal(-1) && !FC.isValidDeal(-2) && !FC.isValidDeal(1000000) && !FC.isValidDeal(1.5))
check("Select Game parses only 1..32000", FC.parseDeal(" 617 ") === 617 && FC.parseDeal("32000") === 32000 &&
  FC.parseDeal("0") === -1 && FC.parseDeal("32001") === -1 && FC.parseDeal("-1") === -1 &&
  FC.parseDeal("-2") === -1 && FC.parseDeal("1000000") === -1 &&
  FC.parseDeal("1e3") === -1 && FC.parseDeal("") === -1 && FC.parseDeal("abc") === -1)
check("New Game maps [0,1) onto 1..32000", FC.randomDeal(0) === 1 && FC.randomDeal(0.9999999999) === 32000)
let allDealsOk = true
for (let n = 1; n <= 32000; n++) {
  const d = FC.dealOrder(n)
  if (d.length !== 52 || new Set(d).size !== 52) { allDealsOk = false; break }
}
check("every deal 1..32000 is a full 52-card deck", allDealsOk)
check("face filenames use 10, not T", FC.faceName(FC.parseCard("TS")) === "10S" &&
  FC.faceName(FC.parseCard("AC")) === "AC" && FC.faceName(FC.parseCard("KH")) === "KH")

// ----------------------------------------------------- supermove budget

const budget = [
  ["4 cells, 0 cascades, occupied dest", 4, 0, false, 5],
  ["4 cells, 1 cascade, occupied dest", 4, 1, false, 10],
  ["4 cells, 1 cascade, dest is that cascade", 4, 1, true, 5],
  ["0 cells, 0 cascades", 0, 0, false, 1],
  ["4 cells, 2 cascades, occupied dest", 4, 2, false, 20],
  ["4 cells, 2 cascades, empty dest", 4, 2, true, 10],
  ["2 cells, 1 cascade, empty dest (N+1)", 2, 1, true, 3],
  ["0 cells, 1 cascade, empty dest", 0, 1, true, 1],
]
for (const [name, c, k, e, want] of budget) {
  const got = FC.maxMovable(c, k, e)
  check(`budget: ${name} = ${want}`, got === want, `got ${got}`)
}

// Build a position from codes. Unlisted cards are parked on foundations
// only when consistent; fixtures below spell out everything they use.
function pos({ cells = [], found = {}, casc = [] }) {
  const s = { deal: 1, cells: [-1, -1, -1, -1], found: [-1, -1, -1, -1], casc: [[], [], [], [], [], [], [], []] }
  cells.forEach((c, i) => { s.cells[i] = c ? FC.parseCard(c) : -1 })
  for (const [suit, top] of Object.entries(found)) s.found[FC.SUITS.indexOf(suit)] = FC.RANKS.indexOf(top)
  casc.forEach((c, i) => { s.casc[i] = c ? c.split(" ").map(FC.parseCard) : [] })
  return s
}
const C = (i, count = 1) => ({ kind: "casc", i, count })
const CELL = i => ({ kind: "cell", i })
const HOME = i => ({ kind: "found", i })

// A 6-card run 9S..4H on column 0, a red 10 to land on in column 1, every
// other column occupied, cells empty: budget 5, so the 6-run is refused.
{
  const base = {
    casc: ["KD 9S 8H 7C 6D 5S 4H", "TH", "2C", "2D", "2H", "2S", "3C", "3D"],
    found: { C: "A", D: "A", H: "A", S: "A" }
  }
  const s = pos(base)
  check("supermove: 6-card run refused with 4 cells / 0 cascades", !FC.canMove(s, C(0, 6), C(1)))
  check("supermove: 5-card tail of it is refused (8H on TH is not a stack)", !FC.canMove(s, C(0, 5), C(1)))
  const s2 = pos({ ...base, casc: ["KD TC 9H 8C 7D 6S 5H", "JD", "2C", "2D", "2H", "2S", "3C", "3D"] })
  check("supermove: 6-card run TC..5H onto JD refused at budget 5", !FC.canMove(s2, C(0, 6), C(1)))
  check("supermove: 5-card run 9H..5H refused onto JD (rank mismatch)", !FC.canMove(s2, C(0, 5), C(1)))
  const s3 = pos({ ...base, casc: ["KD JC TH 9C 8D 7S", "QH", "2C", "2D", "2H", "2S", "3C", "3D"] })
  check("supermove: 5-card run JC..7S onto QH allowed at budget 5", !!FC.applyMove(s3, C(0, 5), C(1)))
  const s4 = pos({ ...base, cells: ["KC"], casc: ["KD JC TH 9C 8D 7S", "QH", "2C", "2D", "2H", "2S", "3C", "3D"] })
  check("supermove: same run refused with one cell full (budget 4)", !FC.canMove(s4, C(0, 5), C(1)))
  const s5 = pos({ ...base, casc: ["KD JC TH 9C 8D 7S", "", "2C", "2D", "2H", "2S", "3C", "3D"] })
  check("supermove: 5-run into the only empty cascade allowed (budget 5)", !!FC.applyMove(s5, C(0, 5), C(1)))
  const s6 = pos({ ...base, casc: ["KD QS JD TC 9D 8C 7D", "", "2C", "2D", "2H", "2S", "3C", "3D"] })
  check("supermove: 6-run into the only empty cascade refused (halved budget 5)", !FC.canMove(s6, C(0, 6), C(1)))
  const s7 = pos({ ...base, casc: ["KD QS JD TC 9D 8C 7D", "KH", "", "2D", "2H", "2S", "3C", "3D"] })
  check("supermove: 6-run onto KH with one spare empty cascade allowed (budget 10)", !!FC.applyMove(s7, C(0, 6), C(1)))
  check("supermove: a non-run is never moved as a unit", !FC.canMove(pos({ casc: ["5H 4H", "6S"] }), C(0, 2), C(1)))
  check("empty cascade accepts any card, not only a king", !!FC.applyMove(pos({ casc: ["KD 3C", ""] }), C(0), C(1)))
  check("cascade needs alternating colour, one lower", !FC.canMove(pos({ casc: ["5S", "6C"] }), C(0), C(1)) &&
    !FC.canMove(pos({ casc: ["4H", "6C"] }), C(0), C(1)) && FC.canMove(pos({ casc: ["5H", "6C"] }), C(0), C(1)))
  check("free cell holds one card", !FC.canMove(pos({ cells: ["2C"], casc: ["5H"] }), C(0), CELL(0)) &&
    FC.canMove(pos({ cells: ["2C"], casc: ["5H"] }), C(0), CELL(1)))
  check("runs never go to a cell or foundation", !FC.canMove(pos({ casc: ["3S 2H"] }), C(0, 2), CELL(0)))
  check("no worrying back: foundation is never a source",
    FC.pick(pos({ found: { H: "5" } }), { kind: "found", i: 2 }) === null)
}

// ------------------------------------------------------------- autoplay

{
  // Aces always go.
  const a = FC.autoplay(pos({ casc: ["KD AS", "QC"] }))
  check("autoplay: an exposed ace goes home", a.state.found[3] === 0 && a.moves.length === 1)

  // A two goes once its own ace is home, without waiting for the other colour.
  const b = FC.autoplay(pos({ found: { H: "A" }, casc: ["KD 2H", "QC"] }))
  check("autoplay: 2H goes with only AH home", b.state.found[2] === 1)

  // 3H waits for both black twos.
  const c1 = FC.autoplay(pos({ found: { H: "2", C: "2", S: "A" }, casc: ["KD 3H", "QC 2S"] }))
  check("autoplay: 2S then 3H once AS joins and both black twos are home",
    c1.state.found[3] === 1 && c1.state.found[2] === 2)
  const c2 = FC.autoplay(pos({ found: { H: "2", C: "2" }, casc: ["KD 3H", "QC 2S"] }))
  check("autoplay: 3H stays while 2S is still in play", c2.state.found[2] === 1 && c2.moves.length === 0)

  // The FAQ case: 7D goes once both black sixes are home, even with red
  // cards still in play below it (5H here cannot go home: 4H is out).
  const R = code => FC.RANKS.indexOf(code)   // "6" -> 5 (ace is 0)
  const d1 = FC.autoplay(pos({ found: { D: "6", C: "6", S: "6", H: "3" }, casc: ["5H 7D", "4H KC"] }))
  check("autoplay: 7D goes once both black sixes are home, red 4H/5H still out",
    d1.state.found[1] === R("7") && d1.state.found[2] === R("3") && d1.moves.length === 1)
  const d2 = FC.autoplay(pos({ found: { D: "6", C: "6", S: "5", H: "6" }, casc: ["7D", "6S KC"] }))
  check("autoplay: 7D waits while 6S is still in play",
    d2.state.found[1] === R("6") && d2.moves.length === 0)
  // The rejected, more aggressive rule: "R is safe once both opposite-colour
  // R-2 cards and the same-colour other-suit R-3 card are home" (7D: both black
  // fives and 4H). Written out here only to prove the fixture is a case where
  // that rule WOULD autoplay and Microsoft's rule does not.
  const aggressiveSafe = (s, card) => {
    if (!FC.canGoHome(s, card)) return false
    const r = FC.rankOf(card)
    if (r <= 1) return true
    const opp = FC.isRed(card) ? [0, 3] : [1, 2]
    const same = FC.isRed(card) ? (FC.suitOf(card) === 1 ? 2 : 1) : (FC.suitOf(card) === 0 ? 3 : 0)
    return s.found[opp[0]] >= r - 2 && s.found[opp[1]] >= r - 2 && s.found[same] >= r - 3
  }
  const d3pos = pos({ found: { D: "6", C: "5", S: "5", H: "4" }, casc: ["7D", "KC"] })
  const d3 = FC.autoplay(d3pos)
  check("autoplay: aggressive rule WOULD send 7D (both black fives + 4H home)", aggressiveSafe(d3pos, FC.parseCard("7D")))
  check("autoplay: Microsoft rule does NOT send 7D in that position",
    !FC.autoSafe(d3pos, FC.parseCard("7D")) && d3.state.found[1] === R("6") && d3.moves.length === 0)
  const twoPos = pos({ found: { H: "A" }, casc: ["KD 2H", "QC"] })
  check("autoplay: 2H is not delayed until both black aces are home",
    twoPos.found[0] === -1 && twoPos.found[3] === -1 && FC.autoSafe(twoPos, FC.parseCard("2H")))

  // Cells autoplay too, and chains run to a fixed point.
  const e = FC.autoplay(pos({ cells: ["AC"], casc: ["KD 2C", "QH"] }))
  check("autoplay: from a free cell, and chains AC then 2C", e.state.found[0] === 1 && e.state.cells[0] === -1 && e.moves.length === 2)

  // A 3 of clubs must wait for both red twos.
  const f = FC.autoplay(pos({ found: { C: "2", D: "2", H: "A" }, casc: ["3C", "KD"] }))
  check("autoplay: 3C waits for 2H", f.state.found[0] === 1)
}

// ------------------------------ play + its autoplay come back as a unit

{
  // Moving 5S off AH exposes the ace; the autoplay that follows is part of
  // the same play() result, so Undo restoring `before` takes both back.
  const before = pos({ casc: ["KD AH 5S", "6H"] })
  const snapshot = JSON.stringify(before)
  const r = FC.play(before, C(0), C(1))
  check("play: move plus its autoplay comes back as one unit",
    r && r.auto.length === 1 && r.state.found[2] === 0 && codes(r.state.casc[1]) === "6H 5S")
  check("play: the pre-move state is untouched (Undo restores it whole)", JSON.stringify(before) === snapshot)
  check("play: an illegal move returns null", FC.play(before, C(0), C(0)) === null)
}

// ------------------------------- move session (the panel's undo path)
{
  // The panel runs moveSession -> stepSession per glide -> settleSession,
  // and undoSession for Undo. Undo must land exactly on the pre-move position.
  const before = pos({ casc: ["KD AH 5S", "6H"] })
  const snap = JSON.stringify(before)
  let x = FC.moveSession(before, C(0), C(1))
  check("session: a move that sets off autoplay queues it", x && x.queue.length === 1 && x.undo.length === 1 && x.undo[0] === before)
  while (x.queue.length) x = FC.stepSession(x)
  x = FC.settleSession(x)
  check("session: gliding the queue ends on play()'s position", JSON.stringify(x.game) === JSON.stringify(FC.play(before, C(0), C(1)).state))
  check("session: the undo snapshot survives every glide step", x.undo.length === 1 && x.undo[0] === before)
  const u = FC.undoSession(x)
  check("session: move, autoplay, undo = exactly the pre-move position", u && JSON.stringify(u.game) === snap && u.undo.length === 0)
  check("session: a second undo is refused", FC.undoSession(u) === null)
  const y = FC.undoSession(FC.moveSession(before, C(0), C(1)))
  check("session: undo mid-glide also lands on the pre-move position", y && JSON.stringify(y.game) === snap)
  const d2 = FC.newGame(2)
  let z = FC.moveSession(d2, { kind: "casc", i: 0, count: 1 }, { kind: "cell", i: 0 })
  while (z.queue.length) z = FC.stepSession(z)
  z = FC.settleSession(z)
  const saved = JSON.parse(JSON.stringify({ state: z.game, undo: z.undo }))
  check("session: saved state + undo snapshot round-trip through validateState (deal #2)",
    JSON.stringify(FC.validateState(saved.state)) === JSON.stringify(z.game) && JSON.stringify(FC.restoreUndo(saved.undo, FC.validateState(saved.state))) === JSON.stringify([d2]))
}

// ------------------- undo on the first move (fresh, Select, Restart, restore)
{
  // The panel starts every game with undo = [] (startDeal) or with the saved
  // stack (restore), then runs moveSession -> stepSession... -> undoSession.
  const first = (start, label) => {
    const snap = JSON.stringify(start)
    let x = FC.moveSession(start, { kind: "casc", i: 0, count: 1 }, { kind: "cell", i: 0 })
    check(`first move ${label}: undo is available before autoplay finishes`, x && x.undo.length === 1 && x.undo[0] === start)
    while (x.queue.length) x = FC.stepSession(x)
    const u = FC.undoSession(FC.settleSession(x))
    check(`first move ${label}: undo restores the starting position exactly`, u && JSON.stringify(u.game) === snap)
  }
  first(FC.newGame(2), "after a fresh deal (#2, sets off autoplay)")
  first(FC.newGame(617), "after Select Game #617")
  // Restart: some moves on #2, then the same deal again from scratch.
  let r = FC.moveSession(FC.newGame(2), { kind: "casc", i: 1, count: 1 }, { kind: "cell", i: 1 })
  r = FC.settleSession(r)
  first(FC.newGame(r.game.deal), "after Restart")
  // Restore: a saved fresh game (undo null) and a saved mid-game (with undo).
  const fresh = JSON.parse(JSON.stringify({ state: FC.newGame(11982), undo: null }))
  first(FC.validateState(fresh.state), "after restoring a fresh game")
  let m = FC.settleSession(FC.moveSession(FC.newGame(2), { kind: "casc", i: 1, count: 1 }, { kind: "cell", i: 1 }))
  const mid = JSON.parse(JSON.stringify({ state: m.game, undo: m.undo }))
  const back = FC.undoSession({ game: FC.validateState(mid.state), undo: FC.restoreUndo(mid.undo, FC.validateState(mid.state)), queue: [], final: null })
  check("restore: the saved undo snapshot still undoes the last move", back && JSON.stringify(back.game) === JSON.stringify(FC.newGame(2)))
  first(FC.validateState(mid.state), "after restoring a mid-game")
}

// ------------------------------ unlimited undo, back to the deal
{
  const legal = s => {          // first legal move in a fixed order (deterministic)
    for (let i = 0; i < 8; i++) {
      if (!s.casc[i].length) continue
      for (let j = 0; j < 8; j++) if (j !== i && FC.canMove(s, C(i), C(j))) return [C(i), C(j)]
      for (let c = 0; c < 4; c++) if (FC.canMove(s, C(i), { kind: "cell", i: c })) return [C(i), { kind: "cell", i: c }]
    }
    return null
  }
  let x = FC.dealSession(2)
  check("unlimited: Undo is disabled at the deal", x.undo.length === 0 && FC.undoSession(x) === null)
  const seen = [JSON.stringify(x.game)]
  let autoSteps = 0
  for (let k = 0; k < 8; k++) {
    const mv = legal(x.game)
    if (!mv) break
    x = FC.moveSession(x.game, mv[0], mv[1], x.undo)
    if (x.queue.length) autoSteps++
    while (x.queue.length) x = FC.stepSession(x)
    x = FC.settleSession(x)
    seen.push(JSON.stringify(x.game))
  }
  const n = seen.length - 1
  check(`unlimited: ${n} moves stack ${n} undo steps`, n >= 6 && x.undo.length === n)
  check("unlimited: at least one of those moves set off autoplay", autoSteps >= 1)
  const saved = JSON.parse(JSON.stringify({ state: x.game, undo: x.undo }))
  let ok = true
  for (let k = n - 1; k >= 0; k--) {
    x = FC.undoSession(x)
    if (!x || JSON.stringify(x.game) !== seen[k]) { ok = false; break }
  }
  check("unlimited: each undo takes back one move plus its autoplay, in order", ok)
  check("unlimited: undo walks back to exactly the deal, then is disabled", ok && seen[0] === JSON.stringify(FC.newGame(2)) && x.undo.length === 0 && FC.undoSession(x) === null)
  // After restore: the saved stack undoes several steps back to the deal.
  let r = { game: FC.validateState(saved.state), undo: FC.restoreUndo(saved.undo, FC.validateState(saved.state)), queue: [], final: null }
  check("unlimited: the full stack survives a save and restore", r.undo.length === n)
  let rok = true
  for (let k = n - 1; k >= 0; k--) { r = FC.undoSession(r); if (!r || JSON.stringify(r.game) !== seen[k]) { rok = false; break } }
  check("unlimited: after restore, several undos walk back to the deal", rok && r.undo.length === 0)
  check("unlimited: a saved stack from another deal is dropped", FC.restoreUndo(saved.undo, FC.newGame(3)).length === 0)
  check("unlimited: the old single-step save still restores as one step", FC.restoreUndo(saved.undo[0], FC.validateState(saved.state)).length === 1)
  // New, Select and Restart all start from dealSession: an empty stack.
  check("unlimited: New Game clears the stack", FC.dealSession(FC.randomDeal(0.5)).undo.length === 0)
  check("unlimited: Select Game clears the stack", FC.dealSession(617).undo.length === 0)
  check("unlimited: Restart clears the stack", FC.dealSession(x.game.deal).undo.length === 0)
}

// --------------------------------------------- double-click target

{
  const s = pos({ found: { H: "A" }, casc: ["KD 2H", "QC 7S"] })
  const t1 = FC.quickTarget(s, C(0))
  check("double-click: foundation first", t1 && t1.kind === "found" && t1.i === 2)
  const t2 = FC.quickTarget(s, C(1))
  check("double-click: else first empty free cell", t2 && t2.kind === "cell" && t2.i === 0)
  const t3 = FC.quickTarget(pos({ cells: ["7S", "", "", ""], casc: ["KD"] }), CELL(0))
  check("double-click: a free-cell card with nowhere home stays", t3 === null)
}

// ----------------------------------------- "no more legal moves"

{
  // Cells full, no empty cascade, nothing goes home, nothing stacks.
  const stuck = pos({
    cells: ["KH", "KD", "KS", "KC"],
    casc: ["QH", "QD", "JH", "JD", "TH", "TD", "9H", "9D"]
  })
  check("no-moves: detected when no single-card move remains", !FC.hasLegalMove(stuck))
  const oneCell = FC.cloneState(stuck); oneCell.cells[3] = -1
  check("no-moves: an empty free cell means a move exists", FC.hasLegalMove(oneCell))
  const oneStack = pos({ cells: ["KH", "KD", "KS", "KC"], casc: ["QH", "JC", "JH", "JD", "TH", "TD", "9H", "9D"] })
  check("no-moves: one legal stack (JC on QH) means a move exists", FC.hasLegalMove(oneStack))
  // A loop (5H bouncing between two black 6s) is not a loss.
  const loop = pos({ cells: ["KH", "KD", "KS", "KC"], casc: ["6S 5H", "6C", "JH", "JD", "TH", "TD", "9H", "9D"] })
  check("no-moves: a hopeless back-and-forth still counts as a move", FC.hasLegalMove(loop))
}

// --------------------------------------------------------- statistics

{
  let s = FC.emptyStats()
  for (const w of [true, true, false, false, false, true]) s = FC.recordResult(s, w)
  check("stats: won/lost/streaks", s.won === 3 && s.lost === 3 && s.streak === 1 && s.bestWin === 2 && s.bestLoss === 3,
    JSON.stringify(s))
  check("stats: win percentage", FC.winPercent(s) === 50 && FC.winPercent(FC.emptyStats()) === 0)
}

// ------------------------------------------------------- save restore

{
  const g = FC.newGame(617)
  check("restore: a dealt game round-trips", JSON.stringify(FC.validateState(JSON.parse(JSON.stringify(g)))) === JSON.stringify(g))
  const bad = FC.cloneState(g); bad.casc[0].push(bad.casc[1][0])
  check("restore: a duplicated card is refused", FC.validateState(bad) === null)
  const bad2 = FC.cloneState(g); bad2.deal = 40000
  check("restore: an out-of-range deal is refused", FC.validateState(bad2) === null)
}

// ----------------------------------------------- shipped files vs back

// The upstream card back is derived from a vulturetone wallpaper with no
// redistribution grant (quattrolitaire-probe.md). Its sha256 is
// cbe024dd3c377af487e6af9f1e366f1231082125c5c391836fdd11d4ff3ccff9.
// No file in this tree may match it, by full hash, prefix, or suffix.
{
  const root = join(here, "..")
  const files = []
  const walk = d => {
    for (const name of readdirSync(d)) {
      if (name === ".git") continue
      const p = join(d, name)
      if (statSync(p).isDirectory()) walk(p); else files.push(p)
    }
  }
  walk(root)
  const bad = files.filter(p => {
    const h = createHash("sha256").update(readFileSync(p)).digest("hex")
    return h.startsWith("cbe024dd") || h.endsWith("ccff9")
  })
  check(`no shipped file is the vulturetone-derived back (${files.length} files hashed)`, bad.length === 0, bad.join(", "))
  const back = readFileSync(join(root, "cards", "back.png"))
  check("cards/back.png is a 400x560 PNG", back.readUInt32BE(16) === 400 && back.readUInt32BE(20) === 560)
}

console.log(`\n${pass} passed, ${fail} failed`)
process.exitCode = fail ? 1 : 0
