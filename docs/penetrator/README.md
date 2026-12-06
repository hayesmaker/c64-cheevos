# Penetrator Memory Addresses

Penetrator (Melbourne House, 1983; Beam Software). Addresses come from a
disassembly of the running game in `Penetrator.crt`, a StatMat 2023 Magic Desk
conversion (cartridge type 19, 10 x 8K banks). The cartridge copies the game into
RAM, writes `$80` to `$DE00` to switch itself off, and jumps to `$274F`. Every
address below is plain RAM, so the Ultimate's DMA `readmem` sees the same values
as the web emulator.

The game runs with `$01 = $3D` (KERNAL and BASIC out). Screen RAM is at `$E800`
(VIC bank 3), and HUD digits are drawn as screen codes `$7A + digit`.

| Address | Notes |
|---------|-------|
| `$00D5`-`$00DA` | Current player's score, one decimal digit (`00`-`09`) per byte, **least significant first** (`$DA` is the leftmost digit). Junk (values above 9) from power-on until the first game. Added to at `$1DE2` only when not in training, not in the demo and not mid-crash (`$18DE`). Drawn at `$1D81` with leading zeros blanked |
| `$00ED` | Stage, `1`-`5`. Set to `0` by the title setup (`$2E8F`), so it's `0` on the title screen and `1`+ while flying (the demo too). Advanced at `$1F72` |
| `$1899`-`$189E` | High score, same digit order. Updated by `$1DA0` |
| `$18BD`-`$18C2` | Player 1's saved score. Copied from `$D5` every time P1 loses a ship (`$19BE`), cleared by `$30B4` |
| `$18C4`-`$18C9` | Player 2's saved score, same |
| `$18CB` | `1` once the landscape stops scrolling at the end of stage 5 (the neutron bomb base). Cleared at `$1BAC` / `$2CFC` |
| `$18D0`-`$18D1` | Saved stage per player |
| `$18D7` | Current player, `1` or `2` |
| `$18D8`-`$18D9` | Spare ships per player. `2` at the start (3 ships in all), decremented at `$1939`, `$FF` after the last ship. Drawn at `$E825` |
| `$18DA`-`$18DB` | Player still in the game. Cleared when their lives go below 0. When both are 0, `$1951` jumps to the title setup (`$2752`) |
| `$18DC` | Number of players |
| `$18DD` | `1` in training mode. Training skips scoring and never ends the game |
| `$18DE` | `1` while the ship is crashing |
| `$2693` | Last key read by the keyboard scanner at `$2694`, which only the title menu (`$2EE3`) and the training stage prompt (`$3006`) call. `$FF` on the title with no key held. In a game it keeps the key that started it, `$31` ('1') or `$32` ('2'), until the title is back |
| `$4C06`-`$4C08` | Neutron bomb hit / loop-end state. Cleared by the loop restart at `$4ED0` |
| `$5306` | Joystick recorder mode: `2` = demo playback, `1` = recording (title screen and 1-player games), `0` = off (2-player games, landscape editor) |

## Game flow

- **Title** (`$2E84`, menu loop `$2ED0`): stage `0`, recorder `1`. Keys: `1`/`2`
  start a game (`$2F78`), `T` is training (asks for a stage 1-5, `$3006`), `E` is
  the landscape editor, `L` loads a landscape. After about 6 seconds idle the
  recorder switches to `2` and the demo flies stage 1.
- **New game**: stage becomes `1` and the score bytes are `0`. Lives `2`, alive
  flags set for each player.
- **Lose a ship** (`$1917`): the score is copied to the player's saved slot, lives
  are decremented, then the next player (or the same one) waits on a `PLAYER n`
  screen for fire.
- **Neutron bomb**: destroying it plays the fireworks (`$4E7C`), then `$4ED0`
  sets the stage to `0` and the landscape position back to the start. The stage
  stays `0` for about 15 frames (0.3s) while stage 1 is redrawn, then goes to `1`.
  Score, lives, alive flags and recorder are untouched. Only `$2693` tells it apart
  from the title screen: it still holds the `1` / `2` that started the game.
- **Game over**: when every player is out the game goes straight back to the
  title setup (stage `0`). `$D5` and the saved slots still hold the final scores
  on the title screen, until the next game starts.

## Tracking (`src/cheevos/Penetrator.js`)

- In a game: stage `1`-`5`, recorder not `2`, not training.
- New game: in a game after game over, and the score is `0`.
- Between loops: stage `0` and `$2693` is `$31` or `$32`. This doesn't count as
  leaving the game.
- Game over: both alive flags `0`, or no longer in a game and not between loops
  (the title, or the demo after it). The submitted
  score is the best of the tracked score and each player's saved slot, so a
  2-player game submits the higher of the two scores.
- `this.stage` and `this.reachedBase` (`$18CB`) are tracked for future
  achievements. There are none yet.

## Ultimate ranges

- `$00D5` (6): score
- `$00ED` (1): stage
- `$18BD` (`$23`): saved scores, end-of-landscape flag, player, lives, alive flags,
  players, training
- `$2693` (1): last title menu key
- `$5306` (1): demo recorder mode

## Testing with c64-ready

`test/fixtures/penetrator-replay.json` holds these ranges sampled once a second
from the real game in `c64-agent` (c64-ready 3.3.1) for four scripted runs: a
1-player game with fire held (game over at 170, then a second game), a 2-player
game (170 / 180), training mode, and the idle title and demo. Each entry's `input`
field has the `c64-agent` arguments that produced it, for example:

```sh
npx -y -p c64-ready@3.3.1 c64-agent dumps/Penetrator.crt --frames 2100 \
  --at 150:press=1 --at 200:joy2=fire \
  --dump '$00d5:6' --dump '$00ed:1' --dump '$18bd:35' --dump '$2693:1' --dump '$5306:1'
```
