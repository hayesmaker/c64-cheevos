# Luna XMAS Edition Memory Addresses

Luna XMAS Edition (original code Shallan, xmas edition by Stepz, audio by Stepz).
The disk here, `Luna_XMAS_+3H_[Excess].d64`, is an Excess crack with an intro, a
trainer menu and a high-score saver. `build-prg.py` turns it into a plain
single-file `dumps/luna-xmas-edition.prg` with all three removed (instructions at
the top of the script). Addresses come from a disassembly of that game.
Everything is plain RAM, so the Ultimate's DMA `readmem` sees the same values as
the web emulator.

The game runs in VIC bank 3: screen `$C000`, charset `$C800`, sprites and graphics
up to `$E5FF`. It has no lives: one crash ends the game.

| Address | Notes |
|---------|-------|
| `$0014` | Frame counter |
| `$0015` | Joystick port 2 (`$DC00`) as last read. Bit 4 clear = fire |
| `$0016` | Set once a frame by the IRQ. The main loops wait on it |
| `$0017`-`$002F` | Bullets: active flags (`$17`-`$1E`), columns (`$1F`-`$26`), rows (`$27`-`$2E`), next slot (`$2F`, 0-7) |
| `$080E` | `1` on the title screen (set at `$634F`), `0` from pressing fire (`$64F1`) until back on the title |
| `$2401` | Landscape scroll speed. `2` on the title, `1`-`7` in a game (`wave / 4 + 1`, set at `$5170`), `0` on the GAME OVER screen (`$656C`, `$6757`) |
| `$4B4F` | Power, `0`-`$24`. +1 per kill (`$4FD9`). Drawn as a bar from `$C3D5` |
| `$4B50` | `1` while power is full: faster fire, the power bar flashes. Power then drains back to 0 (`$4FC4`) |
| `$4B51` | `1` when the sleigh crashes (`$4D02`). Cleared at game start (`$4B86`) and again on the GAME OVER screen (`$6797`) |
| `$50E0` | Kills in the current wave. The 6th kill gives a bonus |
| `$50E1` | Wave. `0` at the start, +1 at `$5146` as each wave starts. Drawn at `$C3E4` as 3 digits |
| `$68A2`-`$68A8` | High score, 7 screen codes like the score. Copied from the score at game over if beaten (`$69EA`) |
| `$68B5` | `1` if the last game set a new high score |
| `$C3C7`-`$C3CD` | **Score**: only kept as HUD screen codes, `$30`-`$39`, most significant first. `$4F69` adds to the digits directly. On the title this row is a text scroller |

## Game flow

- **Title** (`$630C`, loop `$63B0`): `$080E = 1`, speed `2`. Left/right toggle `$0828`
  (picks the in-game audio). Fire starts a game. There's no demo mode.
- **New game** (`$64E1`): `$080E = 0`, the HUD row is redrawn with score `0000000`
  and `wave:000`, speed `1`, power and crash flag `0`.
- **Scoring** (`$530F`): each kill scores `wave / 4 + 1` points and adds 1 power.
  Killing all 6 enemies of a wave scores 10 times that as a bonus (`$5337`).
- **Crash**: `$4B51 = 1`, and the game loop (`$6545`) goes to the GAME OVER screen.
- **GAME OVER** (`$6565`): speed `0`, the high score is updated (`$69EA`), and the
  crash flag is cleared again. The score stays on the HUD. Fire (after about a
  second) goes back to the title, which overwrites the HUD row with the scroller.

## Tracking (`src/cheevos/LunaXmasEdition.js`)

- Playing: `$080E = 0`, speed not `0` and not crashed.
- New game: playing after game over, and the HUD score reads `0`.
- Game over: no longer playing (crashed, the GAME OVER screen, or the title if a
  poll missed the rest). The score submitted is the best HUD score seen in the
  run, since the title replaces the HUD with scroller text.
- `this.wave`, `this.power` and `getHasFullPower()` are tracked for future
  achievements. There are none yet.

## Ultimate ranges

- `$080E` (1): title flag
- `$2401` (1): scroll speed
- `$4B4F` (3): power, full power, crash flag
- `$50E1` (1): wave
- `$C3C7` (7): score digits

## Testing with c64-ready

`test/fixtures/luna-xmas-edition-replay.json` holds these ranges sampled every 50
frames from the real game in `c64-agent` (c64-ready 3.3.1): a game that crashes in
wave 2 with 1 point, the GAME OVER screen, the title, and a second game, plus the
idle title. Each scenario's `input` has the `c64-agent` arguments, for example:

```sh
npx -y -p c64-ready@3.3.1 c64-agent dumps/luna-xmas-edition.prg --frames 1700 \
  --at 400:joy2=fire --at 420:joy2=none \
  --dump '$080e:1' --dump '$2401:1' --dump '$4b4f:3' --dump '$50e1:1' --dump '$c3c7:7'
```
