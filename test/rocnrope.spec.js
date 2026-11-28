import { describe, expect, test, vi } from 'vitest'

import RocnRope from '../src/cheevos/RocnRope.js'

const GAME_OVER_FLAG = 0x1e1d
const HUD_LIVES = 0x5ac2
const HUD_SCORE = 0x5b1e
const SCORE_DIGIT_OFFSETS = [0x00, 0x01, 0x02, 0x40, 0x41, 0x42]
const ROW_STRIDE = 3

// The game's digit font at $FBC6.
const FONT = [
  [0x38, 0x6c, 0xc6, 0xc6, 0xc6, 0x6c, 0x38, 0x00],
  [0x18, 0x38, 0x18, 0x18, 0x18, 0x18, 0x3c, 0x00],
  [0x3c, 0x46, 0xc6, 0x0c, 0x70, 0xc0, 0xfe, 0x00],
  [0x3c, 0x66, 0x06, 0x3c, 0x06, 0x66, 0x3c, 0x00],
  [0x0c, 0x1c, 0x3c, 0x6c, 0xcc, 0xfe, 0x0c, 0x00],
  [0xfc, 0xc0, 0xc0, 0x78, 0x0c, 0x0c, 0xf8, 0x00],
  [0x3c, 0x42, 0xc0, 0xfc, 0xc6, 0xc6, 0x7c, 0x00],
  [0x7e, 0x66, 0x66, 0x0c, 0x0c, 0x18, 0x18, 0x00],
  [0x78, 0xc4, 0xe4, 0x78, 0x9e, 0x86, 0x7c, 0x00],
  [0x7c, 0xc6, 0xc6, 0x7e, 0x06, 0x0c, 0x78, 0x00]
]

// Draws a glyph the way the game's HUD routine does: one byte every 3 bytes
// (one sprite row apart).
const drawDigit = (memory, address, digit, rows = 8) => {
  for (let row = 0; row < rows; row++) {
    memory[address + row * ROW_STRIDE] = FONT[digit][row]
  }
}

const drawScore = (memory, score) => {
  String(score).padStart(6, '0').split('').forEach((digit, i) => {
    drawDigit(memory, HUD_SCORE + SCORE_DIGIT_OFFSETS[i], Number(digit))
  })
}

const drawLives = (memory, lives) => drawDigit(memory, HUD_LIVES, lives)

// Title/menu: the HUD sprite blocks hold unrelated graphics.
const menuMemory = () => {
  const memory = { [GAME_OVER_FLAG]: 0 }
  for (let address = 0x5ac0; address < 0x5b80; address++) {
    memory[address] = (address * 37) & 0xff
  }
  return memory
}

const startGame = (memory) => {
  memory[GAME_OVER_FLAG] = 0
  drawScore(memory, 0)
  drawLives(memory, 3)
}

// The last life is lost: the game sets its flag but never redraws lives as 0.
const loseLastLife = (memory) => {
  memory[GAME_OVER_FLAG] = 1
}

const createRocnRope = (memory, overrides = {}) => {
  const game = new RocnRope({
    gameId: 'rocnrope-game',
    user: { id: 'user1', username: 'player1' },
    cheevosSet: { _id: 'set1', cheevos: [] },
    poppedCheevos: [],
    ...overrides
  })
  game.cpuReadNS = vi.fn((addr) => memory[addr] ?? 0)
  return game
}

const listen = (game, event) => {
  const handler = vi.fn()
  game.watcher.on(event, handler)
  return handler
}

describe('RocnRope', () => {
  test('does not start a game while the menu is showing', () => {
    const memory = menuMemory()
    const game = createRocnRope(memory)
    const onNewGame = listen(game, 'newGame')

    game.execute()
    game.execute()

    expect(onNewGame).not.toHaveBeenCalled()
    expect(game.isGameOver).toBe(true)
  })

  test('starts a game when the HUD shows 3 lives and a zero score', () => {
    const memory = menuMemory()
    const game = createRocnRope(memory)
    const onNewGame = listen(game, 'newGame')

    game.execute()
    startGame(memory)
    game.execute()

    expect(onNewGame).toHaveBeenCalledTimes(1)
    expect(game.isGameInProgress).toBe(true)
    expect(game.lives).toBe(3)
    expect(game.score).toBe(0)
  })

  test('reads score and lives from the HUD sprites', () => {
    const memory = menuMemory()
    const game = createRocnRope(memory)

    startGame(memory)
    game.execute()

    drawScore(memory, 123456)
    drawLives(memory, 5)
    game.execute()
    expect(game.score).toBe(123456)
    expect(game.lives).toBe(5)

    drawScore(memory, 987650)
    drawLives(memory, 9)
    game.execute()
    expect(game.score).toBe(987650)
    expect(game.lives).toBe(9)
  })

  test('ignores a HUD read that tore mid-redraw', () => {
    const memory = menuMemory()
    const game = createRocnRope(memory)

    startGame(memory)
    game.execute()
    drawScore(memory, 4500)
    game.execute()

    // Redraw caught halfway: the first 4 rows of the tens digit are new.
    drawDigit(memory, HUD_SCORE + SCORE_DIGIT_OFFSETS[4], 8, 4)
    game.execute()
    expect(game.score).toBe(4500)

    drawScore(memory, 4580)
    game.execute()
    expect(game.score).toBe(4580)
  })

  test('holds the last score while the HUD is off screen', () => {
    const memory = menuMemory()
    const game = createRocnRope(memory)

    startGame(memory)
    game.execute()
    drawScore(memory, 25000)
    game.execute()

    Object.assign(memory, menuMemory())
    game.execute()

    expect(game.score).toBe(25000)
    expect(game.isGameInProgress).toBe(true)
  })

  test('submits the final score once when the game over flag is set', async () => {
    const memory = menuMemory()
    const postScore = vi.fn(async () => ({ ok: true }))
    const game = createRocnRope(memory, { postScore })
    const onGameOver = listen(game, 'gameOver')
    const onCheevo = listen(game, 'cheevo')

    startGame(memory)
    game.execute()
    drawScore(memory, 31250)
    drawLives(memory, 1)
    game.execute()

    loseLastLife(memory)
    game.execute()
    game.execute()

    expect(onGameOver).toHaveBeenCalledTimes(1)
    expect(onGameOver).toHaveBeenCalledWith({ score: 31250 })
    expect(postScore).toHaveBeenCalledTimes(1)
    expect(postScore).toHaveBeenCalledWith('rocnrope-game', 31250, 'user1', 'player1')

    await vi.waitFor(() => expect(onCheevo).toHaveBeenCalledTimes(1))
    expect(onCheevo.mock.calls[0][0].title).toBe('Score Submit Success')
  })

  test('does not restart from the stale HUD left after game over', () => {
    const memory = menuMemory()
    const game = createRocnRope(memory)
    const onNewGame = listen(game, 'newGame')

    startGame(memory)
    game.execute()
    drawScore(memory, 1200)
    drawLives(memory, 1)
    game.execute()
    loseLastLife(memory)
    game.execute()

    // Back to the menu: the flag is cleared but the HUD still shows the old run.
    memory[GAME_OVER_FLAG] = 0
    game.execute()
    expect(onNewGame).toHaveBeenCalledTimes(1)

    startGame(memory)
    game.execute()
    expect(onNewGame).toHaveBeenCalledTimes(2)
    expect(game.score).toBe(0)
  })

  test('only reads memory covered by its Ultimate ranges', () => {
    const memory = menuMemory()
    const ranges = RocnRope.ultimateMemoryRanges
    const inRange = (addr) => ranges.some(({ address, length }) => addr >= address && addr < address + length)
    const game = createRocnRope(memory)
    const reads = new Set()
    game.cpuReadNS = (addr) => {
      reads.add(addr)
      return memory[addr] ?? 0
    }

    game.execute()
    startGame(memory)
    game.execute()
    drawScore(memory, 999999)
    game.execute()
    loseLastLife(memory)
    game.execute()

    const outside = [...reads].filter((addr) => !inRange(addr))
    expect(outside).toEqual([])
  })
})
