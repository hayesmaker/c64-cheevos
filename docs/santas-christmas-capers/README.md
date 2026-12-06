# Santa's Christmas Capers Memory Addresses

Santa's Christmas Capers (Zeppelin Games, 1990). The title screen reads "You are
Santa Claus in Santa's Christmas Capers", and the box says the same. The cartridge
here, `Santa's Christmas Capers.crt`, is a Magic Desk conversion (cartridge type 19,
10 x 8K banks). Copy it to `dumps/santas-christmas-capers.crt` for the commands
below. Addresses come from a disassembly of the running game. By the time a game is
running, the cart is switched off and the game runs from RAM. Every address below
is plain RAM, so the Ultimate's DMA `readmem` sees the same values as the web
emulator.

The game shows its screen at `$4000` (VIC bank 1). The title screen uses the same
screen memory.

| Address | Notes |
|---------|-------|
| `$04D1` | Game state. `0` while playing, set only by the new-game init (`$9055`). Losing the last life sets `2` (`$9570`), and the game-over sequence (`$96E7`) counts it up to `3` and `4`, then returns to the title. It stays `4` on the title, which is also its value at power-on |
| `$0494` | Santa's state: `1` while dying, `2`-`3` for the respawn |
| `$4379`-`$437E` | **Score**: only kept as HUD screen codes, `$21`-`$2A` for `0`-`9`, most significant first. Points are added to the digits directly, carrying by hand (`$BA64`). Every carry into the ten-thousands digit gives an extra life (`$BB32`) |
| `$4394` | **Lives**: only kept as the HUD screen code, `$21` = 0. `5` at the start. `DEC` at `$94B7` when Santa dies, `INC` at `$BB3C` for an extra life. Past 9 it keeps counting into non-digit characters |

On the title screen the HUD row holds other graphics (`$FF`), so the score and
lives don't read as digits there.

## Game flow

- **Title**: `$04D1 = 4`. Fire starts a game. There's no demo mode. The idle title
  stays the same for minutes.
- **New game**: about 320 frames after fire, the HUD is drawn with `000000` and
  lives `5`. About 20 frames later the init sets `$04D1` to `0`. With fire held,
  Santa scores within the first second.
- **Losing a life**: lives go down while Santa crashes (`$0494 = 1`). When the
  count reaches `0` (`$952A`), the game goes to game over (`$9562`).
- **Game over**: `$04D1` goes `2` → `3` → `4` over about 450 frames. The HUD keeps
  the final score until the title redraws the screen. Holding fire on the title
  starts the next game straight away.

## Tracking (`src/cheevos/SantasChristmasCapers.js`)

- New game: `$04D1 = 0` after game over, and the HUD score and lives read as
  digits. The score doesn't have to be `0`, so a slow poll that misses the first
  second still sees the game.
- Score and lives are read from the HUD before the game-over check, so the last
  points before game over count. A read mid-carry can see a lower score or a
  non-digit, so only increases are kept.
- Game over: `$04D1` is no longer `0`, whether a poll sees the game-over sequence
  or only the title after it.
- No achievements yet.

## Ultimate ranges

- `$04D1` (1): game state
- `$4379` (`$1C`): HUD row from the score digits to the lives digit

## Testing with c64-ready

`test/fixtures/santas-christmas-capers-replay.json` holds these ranges sampled from
the real game in c64-ready 3.3.1, every 50 frames (the idle title every 250) for
three scripted runs:

- `fireHeldTwoGames`: fire held through a game ending on 10,200 (with the extra
  life at 10,000), then a second game ending on 4,650.
- `noInputGameThenTitle`: a game with no input, which loses all 5 lives without
  scoring.
- `idleTitle`: the title with no input.

Each scenario's `input` has the matching `c64-agent` input arguments. To check
the same state by hand, for example at the end of the first game:

```sh
npx -y -p c64-ready@3.3.1 c64-agent dumps/santas-christmas-capers.crt --frames 7600 \
  --at 700:joy2=fire --at 710:joy2=none --at 1000:joy2=fire \
  --dump '$04d1:1' --dump '$4379:28' --screenshot /tmp/santa.png
```
