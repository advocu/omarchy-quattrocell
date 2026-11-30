# QuattroCell

Classic Windows FreeCell (deals 1–32000) for `omarchy-shell`.

## Install

```bash
omarchy plugin add <pushed-repo-url> --enable
```

## Remove

```bash
omarchy plugin remove io.github.advocu.quattrocell
```

## Keybinding

You can bind a key to toggle the panel:

```bash
omarchy-shell shell toggle io.github.advocu.quattrocell
```

Note: `omarchy plugin enable` only writes the bar layout entry for a `panel` +
`bar-widget` plugin (upstream Omarchy PR #6510, still open), so this toggle
command may do nothing if you remove the bar icon.

## Controls

- `F2`: New Game (random deal 1–32000)
- `F3`: Select Game (enter a deal number 1–32000)
- `F4`: Statistics
- `F10`: Undo, one move at a time, back to the deal
- `Esc`: Close panel

## Statistics

Statistics follow Windows FreeCell: games played, won, lost, win percentage,
current streak, and the longest winning and losing streaks. A deal counts once
you have made a move. After that, New Game, Select Game or Restart before the
game is finished counts as a loss. Closing the panel does not: the game in
progress, including its full undo history, is saved and comes back when you
open the panel again. Clear in the Statistics view resets the record after you
confirm.

## Saved state

Game state and statistics are saved to `~/.local/state/omarchy-quattrocell/state.json`.
Delete that file to reset your saved game and statistics; `omarchy plugin remove`
leaves it in place.

## Offline

It starts no programs and makes no network requests.

## Rules check

```bash
node tools/check.mjs
```

## Development

After editing QML on a dev symlink, use `omarchy-restart-shell` (never
`omarchy-refresh-shell`, which resets `shell.json`).

## Credits and thanks

Thank you to Gavin Nugent for Quattrolitaire (https://github.com/28allday/Quattrolitaire), on which this plugin is based. Under the MIT licence, QuattroCell reuses the table QML as a starting point, the 52 card faces, and the felt table tile. See [cards/CREDITS.md](cards/CREDITS.md) for card and table artwork credits.

## License

MIT. See [LICENSE](LICENSE).
