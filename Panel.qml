import Quickshell
import Quickshell.Wayland
import Quickshell.Io
import QtQuick
import QtQuick.Shapes
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "FreeCell.js" as FC

// Classic Windows FreeCell (deals 1-32000) for omarchy-shell.
// Toggled in-process through the shell host. All game rules live in FreeCell.js.
Item {
  id: root

  property bool opened: false
  readonly property string selfId: "io.github.advocu.quattrocell"

  property var shell: null
  // If the host rebuilt this instance while the panel was meant to be open,
  // come back open. isPluginOpen is the scoped shell API's own query.
  onShellChanged: {
    if (!root.opened && root.shell && typeof root.shell.isPluginOpen === "function"
        && root.shell.isPluginOpen(root.selfId) === true)
      root.open("{}")
  }

  // ------------------------------------------------------------------ theme
  property color background: Commons.Color.menu.background
  property color foreground: Commons.Color.menu.text
  property color border: Commons.Color.menu.border
  property var borderSpec: Border.surfaceSpec("menu", "border", border, Math.max(1, Style.space(2)))
  property color accent: Commons.Color.accent
  property color urgent: Commons.Color.urgent
  readonly property int cornerRadius: Style.cornerRadius
  property string fontFamily: Style.font.menuFamily
  property int contentMargin: Style.spacing.panelPadding

  function lum(c) { return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b }
  function mix(a, b, t) {
    return Qt.rgba(a.r + (b.r - a.r) * t,
                   a.g + (b.g - a.g) * t,
                   a.b + (b.b - a.b) * t, 1)
  }
  readonly property bool darkSurface: root.lum(root.background) < 0.5
  readonly property color felt: root.mix(root.darkSurface ? Qt.darker(root.background, 1.45)
                                                          : Qt.darker(root.background, 1.10),
                                         root.accent, 0.10)
  readonly property color feltLine: root.mix(root.felt, root.foreground, 0.22)

  // ------------------------------------------------------------- game model
  property var game: null
  property var undoStack: []
  property var autoQueue: []
  property var autoFinal: null
  readonly property bool autoRunning: autoFinal !== null
  Timer { id: autoTimer; interval: 500; repeat: true; onTriggered: root.autoStep() }
  property bool moved: false
  property bool won: false
  property bool lost: false
  property bool needsFreshDeal: false
  property var stats: FC.emptyStats()

  property bool selectOpen: false
  property string selectError: ""
  property bool statsOpen: false
  property bool confirmClear: false

  property int rev: 0
  function touch() { root.rev++ }

  // Suits in FreeCell.js order: 0 clubs, 1 diamonds, 2 hearts, 3 spades.
  readonly property var suitPaths: [
    // club
    "M 50 5 C 61 5 70 14 70 25 C 70 29 69 33 67 36 C 70 34 74 33 78 33"
    + " C 89 33 98 42 98 53 C 98 64 89 73 78 73 C 68 73 60 66 58 57"
    + " C 57 68 60 84 66 95 L 34 95 C 40 84 43 68 42 57 C 40 66 32 73 22 73"
    + " C 11 73 2 64 2 53 C 2 42 11 33 22 33 C 26 33 30 34 33 36"
    + " C 31 33 30 29 30 25 C 30 14 39 5 50 5 Z",
    // diamond
    "M 50 5 L 91 50 L 50 95 L 9 50 Z",
    // heart
    "M 50 92 C 50 92 6 61 6 33 C 6 18 18 8 30 8 C 40 8 47 14 50 21"
    + " C 53 14 60 8 70 8 C 82 8 94 18 94 33 C 94 61 50 92 50 92 Z",
    // spade
    "M 50 6 C 50 6 94 40 94 60 C 94 72 85 80 75 80 C 66 80 58 74 55 66"
    + " C 55 74 58 86 65 94 L 35 94 C 42 86 45 74 45 66 C 42 74 34 80 25 80"
    + " C 15 80 6 72 6 60 C 6 40 50 6 50 6 Z"
  ]

  component SuitPip: Item {
    id: pipRoot
    property int suit: 0
    property color pipColor: "#000000"
    Shape {
      width: 100
      height: 100
      transform: Scale {
        xScale: pipRoot.width / 100
        yScale: pipRoot.height / 100
      }
      ShapePath {
        fillColor: pipRoot.pipColor
        strokeWidth: 0
        strokeColor: "transparent"
        PathSvg { path: root.suitPaths[pipRoot.suit] }
      }
    }
  }

  function abandonIfUnfinished() {
    if (root.game && root.moved && !root.won && !root.lost) {
      root.stats = FC.recordResult(root.stats, false)
      root.moved = false
    }
  }

  function startDeal(dealNum, countAbandon) {
    root.flushAuto()
    if (countAbandon) root.abandonIfUnfinished()
    root.stopCascade()
    root.cancelDrag()
    root.applySession(FC.dealSession(dealNum))
    root.moved = false
    root.won = false
    root.lost = false
    root.needsFreshDeal = false
    root.selectOpen = false
    root.selectError = ""
    root.statsOpen = false
    root.confirmClear = false
    root.touch()
    root.save()
  }

  function newGame() {
    root.startDeal(FC.randomDeal(Math.random()), true)
  }

  function restartGame() {
    var n = root.game ? root.game.deal : FC.randomDeal(Math.random())
    root.startDeal(n, true)
  }

  function submitSelectDeal() {
    var n = FC.parseDeal(dealInput.text)
    if (n < 0) {
      root.selectError = "Enter a number from 1 to 32000"
      return
    }
    root.startDeal(n, true)
    Qt.callLater(function() { keyCatcher.forceActiveFocus() })
  }

  function sessionOf() { return { game: root.game, undo: root.undoStack, queue: root.autoQueue, final: root.autoFinal } }
  function applySession(x) { root.game = x.game; root.undoStack = x.undo; root.autoQueue = x.queue; root.autoFinal = x.final }

  function executeMove(src, dst) {
    root.flushAuto()
    if (!root.game || root.won || root.lost) return false
    var x = FC.moveSession(root.game, src, dst, root.undoStack)
    if (!x) return false
    root.applySession(x)
    root.moved = true
    root.touch()
    if (root.autoQueue.length > 0) autoTimer.restart()
    else root.finishMove()
    return true
  }

  function autoStep() {
    if (root.autoQueue.length === 0) { autoTimer.stop(); root.finishMove(); return }
    root.applySession(FC.stepSession(root.sessionOf()))
    root.touch()
  }

  // Finish any running autoplay instantly (jump to the final state), then settle.
  function flushAuto() {
    if (!root.autoFinal) return
    autoTimer.stop()
    root.finishMove()
  }

  function finishMove() {
    autoTimer.stop()
    root.applySession(FC.settleSession(root.sessionOf()))
    if (FC.isWon(root.game)) {
      root.won = true
      root.undoStack = []
      root.stats = FC.recordResult(root.stats, true)
      root.startCascade()
    } else if (!FC.hasLegalMove(root.game)) {
      root.lost = true
      root.undoStack = []
      root.stats = FC.recordResult(root.stats, false)
    }
    root.touch()
    root.save()
  }

  function undo() {
    root.flushAuto()
    if (root.undoStack.length === 0 || root.won || root.lost) return
    root.cancelDrag()
    var x = FC.undoSession(root.sessionOf())
    if (!x) return
    root.applySession(x)
    root.touch()
    root.save()
  }

  function doubleClickCard(card) {
    root.flushAuto()
    if (!root.game || root.won || root.lost) return
    var info = root.layout.cards[card]
    if (!info || info.pile === "none" || info.pile === "found") return
    var src = null
    if (info.pile === "cell") {
      src = { kind: "cell", i: info.pi, count: 1 }
    } else if (info.pile === "casc") {
      var col = root.game.casc[info.pi]
      if (info.idx !== col.length - 1) return
      src = { kind: "casc", i: info.pi, count: 1 }
    }
    if (!src) return
    var dst = FC.quickTarget(root.game, src)
    if (dst) root.executeMove(src, dst)
  }

  function streakText() {
    var s = root.stats.streak
    if (s > 0) return s + (s === 1 ? " win" : " wins")
    if (s < 0) return (-s) + (s === -1 ? " loss" : " losses")
    return "0"
  }

  // ------------------------------------------------------------- persistence
  // Saved through FileView with atomic writes. FileView creates the state
  // directory itself on the first write, so nothing else runs to make it.
  readonly property string home: Quickshell.env("HOME")
  readonly property string statePath: root.home + "/.local/state/omarchy-quattrocell/state.json"
  property bool stateLoaded: false

  FileView {
    id: stateFile
    path: root.statePath
    atomicWrites: true
    printErrors: false
    onLoaded: root.loadSavedState(stateFile.text())
    onLoadFailed: function(err) { root.loadSavedState("") }
  }

  function writeState() {
    if (!root.stateLoaded) return
    saveTimer.stop()
    var payload = JSON.stringify({
      version: 1,
      stats: root.stats,
      game: (root.game && !root.won && !root.lost) ? {
        state: root.game,
        moved: root.moved,
        undo: root.undoStack
      } : null
    }, null, 2) + "\n"
    stateFile.setText(payload)
  }

  function save() {
    if (!root.stateLoaded) return
    saveTimer.restart()
  }

  Timer {
    id: saveTimer
    interval: 400
    repeat: false
    onTriggered: root.writeState()
  }

  function loadSavedState(raw) {
    if (root.stateLoaded) return
    root.stateLoaded = true
    var st = null
    try { st = JSON.parse(String(raw || "").trim()) } catch (e) {}
    if (st && typeof st === "object") {
      root.stats = FC.cleanStats(st.stats)
      if (st.game && typeof st.game === "object") {
        var valid = FC.validateState(st.game.state)
        if (valid) {
          root.game = valid
          root.moved = st.game.moved === true
          root.won = FC.isWon(valid)
          root.lost = !root.won && !FC.hasLegalMove(valid)
          root.undoStack = (root.won || root.lost) ? [] : FC.restoreUndo(st.game.undo, valid)
          root.needsFreshDeal = root.won || root.lost
          root.touch()
          if (root.opened && (root.needsFreshDeal || !root.game)) {
            root.startDeal(FC.randomDeal(Math.random()), false)
          }
          return
        }
      }
    }
    // Nothing saved: deal on first open rather than writing a file at
    // shell start for a panel nobody has opened yet.
    root.needsFreshDeal = true
    if (root.opened && (root.needsFreshDeal || !root.game)) {
      root.startDeal(FC.randomDeal(Math.random()), false)
    }
  }

  // ------------------------------------------------------------- open/close
  function open(payloadJson) {
    root.opened = true
    if (root.stateLoaded && (root.needsFreshDeal || !root.game)) {
      root.startDeal(FC.randomDeal(Math.random()), false)
    }
    root.selectOpen = false
    root.selectError = ""
    root.statsOpen = false
    root.confirmClear = false
    Qt.callLater(function() { keyCatcher.forceActiveFocus() })
  }

  function close() {
    root.flushAuto()
    if (!root.opened) return
    root.opened = false
    root.cancelDrag()
    root.selectOpen = false
    root.statsOpen = false
    root.confirmClear = false
    if (root.won || root.lost) {
      root.stopCascade()
      root.needsFreshDeal = true
      root.game = null
      root.undoStack = []
      root.moved = false
      root.writeState()
    } else {
      root.writeState()
    }
    if (root.shell && typeof root.shell.hide === "function")
      root.shell.hide(root.selfId)
  }

  function toggle() {
    if (root.opened) root.close()
    else root.open("{}")
  }

  // ------------------------------------------------------------------ layout
  readonly property real tableW: table.width
  readonly property real tableH: table.height

  readonly property int cardW: {
    var byWidth = root.tableW / 9.1
    var byHeight = (root.tableH / 3.25) / 1.4
    return Math.max(20, Math.floor(Math.min(byWidth, byHeight)))
  }
  readonly property int cardH: Math.round(root.cardW * 1.4)

  readonly property var layout: root.computeLayout(root.rev, root.cardW, root.cardH,
                                                   root.tableW, root.tableH)

  function computeLayout(rev, cw, ch, tw, th) {
    var cards = []
    var i
    for (i = 0; i < 52; i++) cards.push({ x: 0, y: 0, z: 0, pile: "none", pi: -1, idx: -1 })

    var gap = Math.max(2, Math.round(cw * 0.14))
    var gridW = 8 * cw + 7 * gap
    var mx = Math.max(0, Math.round((tw - gridW) / 2))
    var colX = []
    for (i = 0; i < 8; i++) colX.push(mx + i * (cw + gap))

    var topY = 0
    var tabY = Math.round(ch * 1.30)
    var colH = [ch, ch, ch, ch, ch, ch, ch, ch]

    if (!root.game) {
      return { cards: cards, colX: colX, colH: colH, topY: topY, tabY: tabY, gap: gap, cw: cw, ch: ch }
    }

    // Free cells, columns 0-3.
    for (i = 0; i < 4; i++) {
      var cc = root.game.cells[i]
      if (cc >= 0) cards[cc] = { x: colX[i], y: topY, z: 100 + i, pile: "cell", pi: i, idx: 0 }
    }

    // Foundations, columns 4-7 (C, D, H, S).
    for (var f = 0; f < 4; f++) {
      var topR = root.game.found[f]
      for (var r = 0; r <= topR; r++) {
        var fc = FC.cardOf(r, f)
        cards[fc] = { x: colX[4 + f], y: topY, z: 200 + f * 20 + r, pile: "found", pi: f, idx: r }
      }
    }

    // Cascades, columns 0-7, all face up.
    var availH = Math.max(ch, th - tabY)
    colH = []
    for (var t = 0; t < 8; t++) {
      var col = root.game.casc[t]
      var uStep = Math.max(3, Math.round(ch * 0.27))
      var need = Math.max(0, col.length - 1) * uStep + ch
      if (need > availH && col.length > 1) {
        uStep = Math.max(2, Math.floor((availH - ch) / (col.length - 1)))
      }
      var y = tabY
      var lastY = tabY
      for (i = 0; i < col.length; i++) {
        var cid = col[i]
        cards[cid] = { x: colX[t], y: y, z: 300 + t * 30 + i, pile: "casc", pi: t, idx: i }
        lastY = y
        y += uStep
      }
      colH.push(Math.max(ch, lastY - tabY + ch))
    }

    return { cards: cards, colX: colX, colH: colH, topY: topY, tabY: tabY, gap: gap, cw: cw, ch: ch }
  }

  // ---------------------------------------------------------------- dragging
  property var dragCards: []
  property var dragBase: []
  property var dragSrc: null
  property real dragDX: 0
  property real dragDY: 0
  property bool dragMoved: false
  readonly property bool dragging: root.dragCards.length > 0

  function dragIndexOf(arr, card) {
    for (var i = 0; i < arr.length; i++) if (arr[i] === card) return i
    return -1
  }

  function beginDrag(card) {
    root.flushAuto()
    if (!root.game || root.won || root.lost) return false
    var info = root.layout.cards[card]
    if (!info || info.pile === "none" || info.pile === "found") return false

    var run = []
    var src = null
    if (info.pile === "cell") {
      run = [card]
      src = { kind: "cell", i: info.pi, count: 1 }
    } else if (info.pile === "casc") {
      var col = root.game.casc[info.pi]
      run = col.slice(info.idx)
      if (!FC.isRun(run)) return false
      var maxOk = FC.maxMovable(FC.emptyCells(root.game), FC.emptyCascades(root.game), false)
      if (run.length > maxOk) return false
      src = { kind: "casc", i: info.pi, count: run.length }
    } else {
      return false
    }

    var base = []
    for (var i = 0; i < run.length; i++) {
      var ri = root.layout.cards[run[i]]
      base.push({ x: ri.x, y: ri.y })
    }

    root.dragCards = run
    root.dragBase = base
    root.dragSrc = src
    root.dragDX = 0
    root.dragDY = 0
    root.dragMoved = false
    return true
  }

  function cancelDrag() {
    root.dragCards = []
    root.dragBase = []
    root.dragSrc = null
    root.dragDX = 0
    root.dragDY = 0
  }

  function overlap(ax, ay, aw, ah, bx, by, bw, bh) {
    var w = Math.min(ax + aw, bx + bw) - Math.max(ax, bx)
    var h = Math.min(ay + ah, by + bh) - Math.max(ay, by)
    return (w > 0 && h > 0) ? w * h : 0
  }

  function dropDrag() {
    if (!root.dragging || !root.dragSrc || !root.game) { root.cancelDrag(); return }

    var rx = root.dragBase[0].x + root.dragDX
    var ry = root.dragBase[0].y + root.dragDY
    var L = root.layout
    var src = root.dragSrc

    var bestScore = 0
    var bestDst = null
    var i, area, dst

    if (root.dragCards.length === 1) {
      for (i = 0; i < 4; i++) {
        dst = { kind: "cell", i: i }
        if (FC.canMove(root.game, src, dst)) {
          area = root.overlap(rx, ry, root.cardW, root.cardH, L.colX[i], L.topY, root.cardW, root.cardH)
          if (area > bestScore) { bestScore = area; bestDst = dst }
        }
        dst = { kind: "found", i: i }
        if (FC.canMove(root.game, src, dst)) {
          area = root.overlap(rx, ry, root.cardW, root.cardH, L.colX[4 + i], L.topY, root.cardW, root.cardH)
          if (area > bestScore) { bestScore = area; bestDst = dst }
        }
      }
    }

    for (i = 0; i < 8; i++) {
      dst = { kind: "casc", i: i }
      if (!FC.canMove(root.game, src, dst)) continue
      area = root.overlap(rx, ry, root.cardW, root.cardH, L.colX[i], L.tabY, root.cardW, L.colH[i])
      if (area > bestScore) { bestScore = area; bestDst = dst }
    }

    if (bestDst) {
      root.executeMove(src, bestDst)
      root.cancelDrag()
    } else {
      root.cancelDrag()
      root.touch()
    }
  }

  // ------------------------------------------------------------- win cascade
  property bool cascading: false
  property var cascadeQueue: []
  property var faller: null

  function startCascade() {
    var q = []
    for (var r = 12; r >= 0; r--)
      for (var f = 0; f < 4; f++)
        q.push(FC.cardOf(r, f))
    root.cascadeQueue = q
    root.faller = null
    root.cascading = true
    cascade.clear()
  }

  function stopCascade() {
    root.cascading = false
    root.cascadeQueue = []
    root.faller = null
    cascade.clear()
  }

  function stepCascade() {
    if (!root.faller) {
      if (root.cascadeQueue.length === 0) { root.cascading = false; return }
      var q = root.cascadeQueue.slice()
      var card = q.shift()
      root.cascadeQueue = q
      var info = root.layout.cards[card]
      var dir = Math.random() < 0.5 ? -1 : 1
      root.faller = {
        card: card,
        x: info ? info.x : root.tableW / 2,
        y: info ? info.y : 0,
        vx: dir * root.cardW * (0.04 + Math.random() * 0.06),
        vy: -root.cardH * 0.02
      }
    }

    var fl = root.faller
    fl.x += fl.vx
    fl.y += fl.vy
    fl.vy += root.cardH * 0.013

    var floor = root.tableH - root.cardH
    if (fl.y > floor) {
      fl.y = floor
      fl.vy = -fl.vy * 0.78
      if (Math.abs(fl.vy) < root.cardH * 0.02) fl.vy = -root.cardH * 0.02
    }

    cascade.paintCard(fl.card, fl.x, fl.y)

    if (fl.x + root.cardW < -root.cardW || fl.x > root.tableW + root.cardW)
      root.faller = null
    else
      root.faller = fl
  }

  Timer {
    id: cascadeTimer
    interval: 16
    repeat: true
    running: root.cascading && root.opened && root.won
    onTriggered: root.stepCascade()
  }

  // --------------------------------------------------------------- card art
  readonly property url tableImage: Qt.resolvedUrl("cards/table.png")
  function cardImage(card) {
    return Qt.resolvedUrl("cards/" + FC.faceName(card) + ".png")
  }

  // ------------------------------------------------------------------- panel
  PanelWindow {
    id: panel
    visible: root.opened
    anchors { top: true; bottom: true; left: true; right: true }
    color: "transparent"
    WlrLayershell.namespace: "omarchy-quattrocell"
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: root.opened ? WlrKeyboardFocus.Exclusive : WlrKeyboardFocus.None
    exclusionMode: ExclusionMode.Ignore

    MouseArea {
      anchors.fill: parent
      onClicked: root.close()
    }

    BorderSurface {
      id: surface
      width: Math.min(Style.space(1060), panel.width - Style.gapsOut * 2)
      height: Math.min(Style.space(760),
                       panel.height - Style.bar.sizeHorizontal - Style.gapsOut * 2)
      anchors.centerIn: parent
      radius: root.cornerRadius
      color: root.background
      borderSpec: root.borderSpec
      padding: root.contentMargin
      clip: true

      MouseArea { anchors.fill: parent; onClicked: {} }

      Item {
        id: keyCatcher
        anchors.fill: parent
        focus: true
        Keys.onPressed: function(event) {
          if (event.key === Qt.Key_Escape) {
            if (root.selectOpen) {
              root.selectOpen = false
              root.selectError = ""
              keyCatcher.forceActiveFocus()
            } else if (root.statsOpen) {
              root.statsOpen = false
              root.confirmClear = false
              keyCatcher.forceActiveFocus()
            } else {
              root.close()
            }
          } else if (event.key === Qt.Key_F2) {
            root.newGame()
          } else if (event.key === Qt.Key_F3) {
            root.statsOpen = false
            root.confirmClear = false
            root.selectOpen = !root.selectOpen
            root.selectError = ""
            if (root.selectOpen) {
              dealInput.text = ""
              Qt.callLater(function() { dealInput.forceActiveFocus() })
            } else {
              keyCatcher.forceActiveFocus()
            }
          } else if (event.key === Qt.Key_F4) {
            root.selectOpen = false
            root.statsOpen = !root.statsOpen
            root.confirmClear = false
          } else if (event.key === Qt.Key_F10) {
            root.undo()
          } else {
            return
          }
          event.accepted = true
        }
      }

      // ------------------------------------------------------------- header
      Item {
        id: header
        anchors.top: parent.top
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.topMargin: surface.contentTopInset
        anchors.leftMargin: surface.contentLeftInset
        anchors.rightMargin: surface.contentRightInset
        height: Math.max(titleRow.implicitHeight, controls.implicitHeight)

        Row {
          id: titleRow
          anchors.left: parent.left
          anchors.verticalCenter: parent.verticalCenter
          spacing: Style.spacing.md

          Text {
            text: "♣  QuattroCell"
            color: root.accent
            font.family: root.fontFamily
            font.pixelSize: Style.font.title
            font.bold: true
            anchors.verticalCenter: parent.verticalCenter
          }

          Text {
            text: root.game ? ("Game #" + root.game.deal) : ""
            color: root.foreground
            opacity: 0.75
            font.family: root.fontFamily
            font.pixelSize: Style.font.body
            anchors.verticalCenter: parent.verticalCenter
          }
        }

        Row {
          id: controls
          anchors.right: parent.right
          anchors.verticalCenter: parent.verticalCenter
          spacing: Style.spacing.sm

          Button {
            text: "New"
            bordered: true
            fontFamily: root.fontFamily
            tooltipText: "Deal a new random game  (F2)"
            onClicked: root.newGame()
          }
          Button {
            text: "Select"
            bordered: true
            selected: root.selectOpen
            fontFamily: root.fontFamily
            tooltipText: "Select deal 1-32000  (F3)"
            onClicked: {
              root.statsOpen = false
              root.confirmClear = false
              root.selectOpen = !root.selectOpen
              root.selectError = ""
              if (root.selectOpen) {
                dealInput.text = ""
                Qt.callLater(function() { dealInput.forceActiveFocus() })
              } else {
                keyCatcher.forceActiveFocus()
              }
            }
          }
          Button {
            text: "Restart"
            bordered: true
            fontFamily: root.fontFamily
            tooltipText: "Restart this deal from the beginning"
            onClicked: root.restartGame()
          }
          Button {
            text: "Undo"
            bordered: true
            fontFamily: root.fontFamily
            tooltipText: "Undo last move  (F10)"
            enabled: root.undoStack.length > 0 && !root.won && !root.lost
            opacity: enabled ? 1 : 0.4
            onClicked: root.undo()
          }
          Button {
            text: "Stats"
            bordered: true
            selected: root.statsOpen
            fontFamily: root.fontFamily
            tooltipText: "View win/loss statistics  (F4)"
            onClicked: {
              root.selectOpen = false
              root.statsOpen = !root.statsOpen
              root.confirmClear = false
            }
          }
        }
      }

      // --------------------------------------------------------- status row
      Item {
        id: statusRow
        anchors.top: header.bottom
        anchors.left: header.left
        anchors.right: header.right
        anchors.topMargin: Style.spacing.xs
        height: statusLeft.implicitHeight + Style.spacing.sm

        Text {
          id: statusLeft
          anchors.left: parent.left
          anchors.verticalCenter: parent.verticalCenter
          text: "Played " + FC.played(root.stats)
            + "   ·   Won " + root.stats.won
            + " (" + FC.winPercent(root.stats) + "%)"
            + "   ·   Streak " + root.streakText()
          color: root.foreground
          opacity: 0.65
          font.family: root.fontFamily
          font.pixelSize: Style.font.caption
        }

        Text {
          anchors.right: parent.right
          anchors.verticalCenter: parent.verticalCenter
          text: "F2 new · F3 select · F4 stats · F10 undo · esc close"
          color: root.foreground
          opacity: 0.4
          font.family: root.fontFamily
          font.pixelSize: Style.font.caption
        }
      }

      // ---------------------------------------------------- select game bar
      Rectangle {
        id: selectBar
        visible: root.selectOpen
        anchors.top: statusRow.bottom
        anchors.left: header.left
        anchors.right: header.right
        anchors.topMargin: Style.spacing.xs
        height: visible ? (selectRow.implicitHeight + Style.spacing.sm * 2) : 0
        radius: Math.max(2, root.cornerRadius * 0.6)
        color: Qt.rgba(root.foreground.r, root.foreground.g, root.foreground.b, 0.06)
        border.width: 1
        border.color: root.selectError !== "" ? root.urgent : root.border

        Row {
          id: selectRow
          anchors.left: parent.left
          anchors.verticalCenter: parent.verticalCenter
          anchors.leftMargin: Style.spacing.md
          spacing: Style.spacing.sm

          Text {
            text: "Deal # (1-32000):"
            color: root.foreground
            font.family: root.fontFamily
            font.pixelSize: Style.font.body
            anchors.verticalCenter: parent.verticalCenter
          }

          Rectangle {
            width: Style.space(110)
            height: dealInput.implicitHeight + Style.spacing.xs * 2
            radius: Math.max(2, root.cornerRadius * 0.4)
            color: root.background
            border.width: 1
            border.color: dealInput.activeFocus ? root.accent : root.border
            anchors.verticalCenter: parent.verticalCenter

            TextInput {
              id: dealInput
              anchors.fill: parent
              anchors.leftMargin: Style.spacing.sm
              anchors.rightMargin: Style.spacing.sm
              verticalAlignment: TextInput.AlignVCenter
              color: root.foreground
              font.family: root.fontFamily
              font.pixelSize: Style.font.body
              maximumLength: 5
              onAccepted: root.submitSelectDeal()
              Keys.onEscapePressed: {
                root.selectOpen = false
                root.selectError = ""
                keyCatcher.forceActiveFocus()
              }
            }
          }

          Button {
            text: "Deal"
            bordered: true
            fontFamily: root.fontFamily
            onClicked: root.submitSelectDeal()
          }

          Button {
            text: "Cancel"
            bordered: true
            fontFamily: root.fontFamily
            onClicked: {
              root.selectOpen = false
              root.selectError = ""
              keyCatcher.forceActiveFocus()
            }
          }

          Text {
            visible: root.selectError !== ""
            text: root.selectError
            color: root.urgent
            font.family: root.fontFamily
            font.pixelSize: Style.font.caption
            anchors.verticalCenter: parent.verticalCenter
          }
        }
      }

      PanelSeparator {
        id: sep
        anchors.top: root.selectOpen ? selectBar.bottom : statusRow.bottom
        anchors.left: header.left
        anchors.right: header.right
        anchors.topMargin: Style.spacing.sm
      }

      // -------------------------------------------------------------- table
      Rectangle {
        id: feltSurface
        anchors.top: sep.bottom
        anchors.left: header.left
        anchors.right: header.right
        anchors.bottom: parent.bottom
        anchors.topMargin: Style.spacing.md
        anchors.bottomMargin: surface.contentBottomInset
        radius: Math.max(2, root.cornerRadius)
        color: root.felt
        clip: true

        Image {
          id: tableTile
          readonly property int tileSize: Math.max(160, Math.round(feltSurface.width * 0.34))

          anchors.fill: parent
          source: root.tableImage
          fillMode: Image.Tile
          sourceSize.width: tableTile.tileSize
          sourceSize.height: tableTile.tileSize
          smooth: true
          cache: true
        }

        Item {
          id: table
          anchors.fill: parent
          anchors.margins: Math.max(Style.spacing.sm, Math.round(feltSurface.width * 0.013))

          // ---------------------------------------------------- empty slots
          // 0-3: free cells, 4-7: foundations (C D H S), 8-15: cascades
          Repeater {
            model: 16
            delegate: Item {
              readonly property int slot: index
              readonly property var lay: root.layout
              width: root.cardW
              height: root.cardH
              z: 0
              x: slot < 8 ? lay.colX[slot] : lay.colX[slot - 8]
              y: slot < 8 ? lay.topY : lay.tabY

              Rectangle {
                anchors.fill: parent
                radius: Math.max(2, root.cardW * 0.09)
                color: "transparent"
                border.width: 1
                border.color: root.feltLine
                opacity: 0.55
              }

              SuitPip {
                anchors.centerIn: parent
                visible: slot >= 4 && slot < 8
                width: Math.max(8, Math.round(root.cardH * 0.30))
                height: width
                suit: (slot >= 4 && slot < 8) ? slot - 4 : 0
                pipColor: root.feltLine
                opacity: 0.5
              }
            }
          }

          // ---------------------------------------------------------- cards
          Repeater {
            model: 52
            delegate: Item {
              id: cardItem

              readonly property int card: index
              readonly property var info: root.layout.cards[card]
              readonly property int heldIdx: root.dragIndexOf(root.dragCards, card)
              readonly property bool held: heldIdx >= 0
              readonly property real baseX: held && root.dragBase.length > heldIdx
                                              ? root.dragBase[heldIdx].x : 0
              readonly property real baseY: held && root.dragBase.length > heldIdx
                                              ? root.dragBase[heldIdx].y : 0

              visible: info.pile !== "none"
              width: root.cardW
              height: root.cardH
              x: held ? baseX + root.dragDX : info.x
              y: held ? baseY + root.dragDY : info.y
              z: held ? 900 + heldIdx : info.z

              Behavior on x {
                enabled: !cardItem.held
                NumberAnimation { duration: root.autoRunning ? 470 : 130; easing.type: Easing.OutCubic }
              }
              Behavior on y {
                enabled: !cardItem.held
                NumberAnimation { duration: root.autoRunning ? 470 : 130; easing.type: Easing.OutCubic }
              }

              Rectangle {
                id: body
                anchors.fill: parent
                radius: Math.max(2, root.cardW * 0.09)
                color: "transparent"
                border.width: 0
                scale: cardItem.held ? 1.04 : 1.0
                Behavior on scale { NumberAnimation { duration: 90 } }

                Image {
                  anchors.fill: parent
                  source: root.cardImage(cardItem.card)
                  fillMode: Image.PreserveAspectFit
                  sourceSize.width: Math.max(64, Math.round(root.cardW * 2))
                  smooth: true
                  mipmap: true
                  asynchronous: true
                  cache: true
                }
              }

              MouseArea {
                id: grab
                anchors.fill: parent
                acceptedButtons: Qt.LeftButton
                cursorShape: cardItem.info.pile !== "found"
                               ? Qt.PointingHandCursor : Qt.ArrowCursor
                property point pressPt: Qt.point(0, 0)
                property bool armed: false

                onPressed: function(mouse) {
                  grab.armed = false
                  if (root.beginDrag(cardItem.card)) {
                    grab.armed = true
                    grab.pressPt = grab.mapToItem(table, mouse.x, mouse.y)
                  }
                }

                onPositionChanged: function(mouse) {
                  if (!grab.armed || !root.dragging) return
                  var p = grab.mapToItem(table, mouse.x, mouse.y)
                  root.dragDX = p.x - grab.pressPt.x
                  root.dragDY = p.y - grab.pressPt.y
                  if (!root.dragMoved
                      && Math.abs(root.dragDX) + Math.abs(root.dragDY) > 4)
                    root.dragMoved = true
                }

                onReleased: function(mouse) {
                  if (!grab.armed) return
                  grab.armed = false
                  if (root.dragMoved) root.dropDrag()
                  else { root.cancelDrag(); root.touch() }
                }

                onDoubleClicked: function(mouse) {
                  grab.armed = false
                  root.cancelDrag()
                  root.doubleClickCard(cardItem.card)
                }

                onCanceled: {
                  grab.armed = false
                  root.cancelDrag()
                  root.touch()
                }
              }
            }
          }

          // ------------------------------------------------- win cascade
          Canvas {
            id: cascade
            anchors.fill: parent
            visible: root.won
            z: 800
            renderStrategy: Canvas.Immediate

            property var pending: null

            function clear() {
              if (!cascade.available) return
              var ctx = cascade.getContext("2d")
              ctx.clearRect(0, 0, cascade.width, cascade.height)
              cascade.markDirty(Qt.rect(0, 0, cascade.width, cascade.height))
            }

            function paintCard(card, x, y) {
              var url = root.cardImage(card)
              if (!cascade.isImageLoaded(url)) {
                if (!cascade.isImageLoading(url)) cascade.loadImage(url)
                return
              }
              cascade.pending = { url: url, x: x, y: y }
              cascade.markDirty(Qt.rect(x - 2, y - 2, root.cardW + 4, root.cardH + 4))
            }

            onPaint: {
              var job = cascade.pending
              if (!job) return
              cascade.pending = null
              var ctx = cascade.getContext("2d")
              ctx.drawImage(job.url, job.x, job.y, root.cardW, root.cardH)
            }
          }

          // ---------------------------------------------------- win banner
          Rectangle {
            visible: root.won
            z: 900
            anchors.horizontalCenter: parent.horizontalCenter
            anchors.top: parent.top
            anchors.topMargin: root.cardH * 0.35
            width: winCol.implicitWidth + Style.spacing.huge * 2
            height: winCol.implicitHeight + Style.spacing.xl * 2
            radius: Math.max(2, root.cornerRadius)
            color: Qt.rgba(root.background.r, root.background.g, root.background.b, 0.92)
            border.width: 1
            border.color: root.accent

            Column {
              id: winCol
              anchors.centerIn: parent
              spacing: Style.spacing.sm

              Text {
                anchors.horizontalCenter: parent.horizontalCenter
                text: "Congratulations, you win!"
                color: root.accent
                font.family: root.fontFamily
                font.pixelSize: Style.font.heading
                font.bold: true
              }
              Button {
                anchors.horizontalCenter: parent.horizontalCenter
                text: "New Game"
                bordered: true
                fontFamily: root.fontFamily
                onClicked: root.newGame()
              }
            }
          }

          // --------------------------------------------------- loss banner
          Rectangle {
            visible: root.lost
            z: 900
            anchors.horizontalCenter: parent.horizontalCenter
            anchors.top: parent.top
            anchors.topMargin: root.cardH * 0.35
            width: lossCol.implicitWidth + Style.spacing.huge * 2
            height: lossCol.implicitHeight + Style.spacing.xl * 2
            radius: Math.max(2, root.cornerRadius)
            color: Qt.rgba(root.background.r, root.background.g, root.background.b, 0.94)
            border.width: 1
            border.color: root.urgent

            Column {
              id: lossCol
              anchors.centerIn: parent
              spacing: Style.spacing.sm

              Text {
                anchors.horizontalCenter: parent.horizontalCenter
                text: "Sorry, you lose. There are no more legal moves."
                color: root.foreground
                font.family: root.fontFamily
                font.pixelSize: Style.font.heading
                font.bold: true
              }
              Row {
                anchors.horizontalCenter: parent.horizontalCenter
                spacing: Style.spacing.sm

                Button {
                  text: "Restart"
                  bordered: true
                  fontFamily: root.fontFamily
                  onClicked: root.restartGame()
                }
                Button {
                  text: "New Game"
                  bordered: true
                  fontFamily: root.fontFamily
                  onClicked: root.newGame()
                }
              }
            }
          }

          // ---------------------------------------------- statistics overlay
          Rectangle {
            visible: root.statsOpen
            z: 950
            anchors.centerIn: parent
            width: Math.max(Style.space(320), statsCol.implicitWidth + Style.spacing.huge * 2)
            height: statsCol.implicitHeight + Style.spacing.xl * 2
            radius: Math.max(2, root.cornerRadius)
            color: Qt.rgba(root.background.r, root.background.g, root.background.b, 0.96)
            border.width: 1
            border.color: root.accent

            Column {
              id: statsCol
              anchors.centerIn: parent
              spacing: Style.spacing.md

              Text {
                anchors.horizontalCenter: parent.horizontalCenter
                text: "Statistics"
                color: root.accent
                font.family: root.fontFamily
                font.pixelSize: Style.font.heading
                font.bold: true
              }

              Grid {
                columns: 2
                columnSpacing: Style.spacing.huge
                rowSpacing: Style.spacing.xs
                anchors.horizontalCenter: parent.horizontalCenter

                Text { text: "Games played"; color: root.foreground; opacity: 0.75; font.family: root.fontFamily; font.pixelSize: Style.font.body }
                Text { text: String(FC.played(root.stats)); color: root.foreground; font.family: root.fontFamily; font.pixelSize: Style.font.body; font.bold: true }

                Text { text: "Games won"; color: root.foreground; opacity: 0.75; font.family: root.fontFamily; font.pixelSize: Style.font.body }
                Text { text: String(root.stats.won); color: root.foreground; font.family: root.fontFamily; font.pixelSize: Style.font.body; font.bold: true }

                Text { text: "Games lost"; color: root.foreground; opacity: 0.75; font.family: root.fontFamily; font.pixelSize: Style.font.body }
                Text { text: String(root.stats.lost); color: root.foreground; font.family: root.fontFamily; font.pixelSize: Style.font.body; font.bold: true }

                Text { text: "Win percentage"; color: root.foreground; opacity: 0.75; font.family: root.fontFamily; font.pixelSize: Style.font.body }
                Text { text: FC.winPercent(root.stats) + "%"; color: root.foreground; font.family: root.fontFamily; font.pixelSize: Style.font.body; font.bold: true }

                Text { text: "Current streak"; color: root.foreground; opacity: 0.75; font.family: root.fontFamily; font.pixelSize: Style.font.body }
                Text { text: root.streakText(); color: root.foreground; font.family: root.fontFamily; font.pixelSize: Style.font.body; font.bold: true }

                Text { text: "Longest winning streak"; color: root.foreground; opacity: 0.75; font.family: root.fontFamily; font.pixelSize: Style.font.body }
                Text { text: String(root.stats.bestWin); color: root.foreground; font.family: root.fontFamily; font.pixelSize: Style.font.body; font.bold: true }

                Text { text: "Longest losing streak"; color: root.foreground; opacity: 0.75; font.family: root.fontFamily; font.pixelSize: Style.font.body }
                Text { text: String(root.stats.bestLoss); color: root.foreground; font.family: root.fontFamily; font.pixelSize: Style.font.body; font.bold: true }
              }

              Row {
                anchors.horizontalCenter: parent.horizontalCenter
                spacing: Style.spacing.sm

                Button {
                  visible: !root.confirmClear
                  text: "Clear"
                  bordered: true
                  fontFamily: root.fontFamily
                  onClicked: root.confirmClear = true
                }
                Button {
                  visible: root.confirmClear
                  text: "Confirm Clear"
                  bordered: true
                  fontFamily: root.fontFamily
                  onClicked: {
                    root.stats = FC.emptyStats()
                    root.confirmClear = false
                    root.save()
                  }
                }
                Button {
                  visible: root.confirmClear
                  text: "Cancel"
                  bordered: true
                  fontFamily: root.fontFamily
                  onClicked: root.confirmClear = false
                }
                Button {
                  text: "Close"
                  bordered: true
                  fontFamily: root.fontFamily
                  onClicked: {
                    root.statsOpen = false
                    root.confirmClear = false
                    keyCatcher.forceActiveFocus()
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}
