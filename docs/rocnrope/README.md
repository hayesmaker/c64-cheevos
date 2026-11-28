# Roc'n Rope memory map

Roc'n Rope runs from an EasyFlash cartridge. During play it keeps switching the
cart into 16K mode (`$DE02 = $87`, `$01 = $37`) to run the music/streaming code
at `$8000`, called from the main loop and the IRQ. While it is switched in,
`$8000-$BFFF` shows cart ROM and `$E000-$FFFF` shows KERNAL.

The game's own score and lives (`$A980-$A983`) sit underneath cart ROMH. A
CPU-view read (`cpuReadNS` in the web emulator, or the Ultimate's DMA `readmem`)
only sees them when it happens to land outside a cart call. `ramRead` works in
the web emulator but has no Ultimate equivalent.

`RocnRope.js` reads the HUD instead, because it lives in sprite data in VIC bank 1
(`$4000-$7FFF`), which is plain RAM in every mapping the game uses during play.

## Addresses

| Address | Meaning | Notes |
|---|---|---|
| `$A980-$A982` | Score, 24-bit binary, little endian | Under cart ROMH. Not used by the class |
| `$A983` | Lives | Under cart ROMH. Clamped to 9. Not used by the class |
| `$A984-$A985` | Bonus | Under cart ROMH |
| `$1E1D` | Game-over flag | `0` on new-game init (`$0D64`), `1` when the last life is lost (`$1CC4`). Main loop branches to the game-over sequence on it (`$0E3B`) |
| `$1E1F-$1E21` | Next extra-life score threshold | Starts at 20000, +60000 each award |
| `$5AC2 + 3*row` | Lives glyph (sprite `$6B`, column 2, rows 0-7) | Drawn at `$F835` |
| `$5B1E + [0,1,2,$40,$41,$42] + 3*row` | Score glyphs (sprites `$6C`/`$6D`, rows 10-17) | Drawn by `$F92B` when the score changes |
| `$FBC6 + row*10 + digit` | Digit font, row-major | Copied into `RocnRope.js` |

## HUD behaviour

- During the intro, title, menu and game-over screens the HUD sprite blocks hold
  other graphics, so the strict glyph match fails and the class ignores them.
- On a new game the HUD shows lives `3` and score `000000` about 10 seconds after
  start, once the intro has finished.
- Lives are never redrawn as `0`. When the last life goes, the HUD still shows `1`,
  which is why game over is detected from `$1E1D`.
- A read that lands mid-redraw mixes two glyphs, fails the match, and is skipped
  until the next poll.

## Ultimate ranges

- `$5AC0` (length `$C0`): lives and score glyphs in one read
- `$1E1D` (length 1): game-over flag

## Starting a game in VICE without a joystick

The menu loop at `$1061` waits for fire on `$DC00`. Poking `$10EC = $0F` starts
the fade-out and launches a game, which is handy for scripted testing through the
VICE binary monitor.
