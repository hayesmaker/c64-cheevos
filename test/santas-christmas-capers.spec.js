import { readFileSync } from 'node:fs'
import { describe, expect, test, vi } from 'vitest'

import SantasChristmasCapers from '../src/cheevos/SantasChristmasCapers.js'
import { createCheevos } from '../src/createCheevos.js'

const ADDR = {
  state: 0x04d1,
  score: 0x4379,
  lives: 0x4394
}

const DIGIT_0 = 0x21

// The score is 6 HUD screen codes, '0' = $21.
const setScore = (memory, score) => {
  String(score).padStart(6, '0').split('').forEach((digit, i) => {
    memory[ADDR.score + i] = DIGIT_0 + Number(digit)
  })
}

const setLives = (memory, lives) => {
  memory[ADDR.lives] = DIGIT_0 + lives
}

// Title screen: state 4, and the HUD row holds title graphics ($FF).
const titleMemory = () => {
  const memory = { [ADDR.state]: 4 }
  for (let i = 0; i <= ADDR.lives - ADDR.score; i++) memory[ADDR.score + i] = 0xff
  return memory
}

// The HUD is drawn a few frames before the init sets the state to 0.
const drawHud = (memory) => {
  setScore(memory, 0)
  setLives(memory, 5)
}

const startGame = (memory) => {
  drawHud(memory)
  memory[ADDR.state] = 0
}

const loseLastLife = (memory) => {
  setLives(memory, 0)
  memory[ADDR.state] = 2
}

const backToTitle = (memory) => {
  Object.assign(memory, titleMemory())
}

const createSanta = (memory, overrides = {}) => {
  const santa = new SantasChristmasCapers({
    gameId: 'santa-game',
    user: { id: 'user1', username: 'player1' },
    cheevosSet: { _id: 'set1', cheevos: [] },
    poppedCheevos: [],
    postScore: vi.fn().mockResolvedValue({}),
    popCheevo: vi.fn().mockResolvedValue({ achievement: { title: 'T', description: 'D' } }),
    ...overrides
  })
  santa.cpuReadNS = (address) => memory[address] ?? 0
  return santa
}

const listen = (santa, event) => {
  const fn = vi.fn()
  santa.watcher.on(event, fn)
  return fn
}

describe('SantasChristmasCapers', () => {
  test('is registered as santas-christmas-capers', async () => {
    const santa = await createCheevos('santas-christmas-capers', { gameId: 'g', user: { id: 'u' } })
    expect(santa).toBeInstanceOf(SantasChristmasCapers)
  })

  test('defines Ultimate memory ranges', () => {
    expect(SantasChristmasCapers.ultimateMemoryRanges.map(({ address, length }) => [address, length])).toEqual([
      [0x04d1, 1], [0x4379, 0x1c]
    ])
  })

  test('reads the HUD score and lives, and null on the title', () => {
    const memory = titleMemory()
    const santa = createSanta(memory)
    expect(santa.getScore()).toBeNull()
    expect(santa.getLives()).toBeNull()
    startGame(memory)
    setScore(memory, 123450)
    setLives(memory, 3)
    expect(santa.getScore()).toBe(123450)
    expect(santa.getLives()).toBe(3)
  })

  test('counts lives past 9, where the HUD digit runs into other characters', () => {
    const memory = titleMemory()
    const santa = createSanta(memory)
    setLives(memory, 11)
    expect(santa.getLives()).toBe(11)
  })

  test('the title screen never starts a game', () => {
    const memory = titleMemory()
    const santa = createSanta(memory)
    const newGame = listen(santa, 'newGame')
    for (let i = 0; i < 5; i++) santa.execute()
    expect(newGame).not.toHaveBeenCalled()
    expect(santa.isGameOver).toBe(true)
  })

  test('the HUD drawn before the init clears the state does not start a game yet', () => {
    const memory = titleMemory()
    const santa = createSanta(memory)
    const newGame = listen(santa, 'newGame')
    drawHud(memory)
    santa.execute()
    expect(newGame).not.toHaveBeenCalled()
    memory[ADDR.state] = 0
    santa.execute()
    expect(newGame).toHaveBeenCalledTimes(1)
  })

  test('starts a game, tracks score and lives, and submits once on game over', () => {
    const memory = titleMemory()
    const postScore = vi.fn().mockResolvedValue({})
    const santa = createSanta(memory, { postScore })
    const gameOver = listen(santa, 'gameOver')
    const livesChange = listen(santa, 'livesChange')

    santa.execute()
    startGame(memory)
    santa.execute()
    expect(santa.lives).toBe(5)

    setScore(memory, 1350)
    setLives(memory, 4)
    santa.execute()
    expect(santa.score).toBe(1350)
    expect(livesChange).toHaveBeenLastCalledWith({ lives: 4 })

    setScore(memory, 2400)
    loseLastLife(memory)
    santa.execute()
    expect(gameOver).toHaveBeenCalledWith({ score: 2400, highScore: 2400 })
    expect(postScore).toHaveBeenCalledWith('santa-game', 2400, 'user1', 'player1')

    memory[ADDR.state] = 3
    santa.execute()
    memory[ADDR.state] = 4
    santa.execute()
    backToTitle(memory)
    santa.execute()
    expect(gameOver).toHaveBeenCalledTimes(1)
    expect(postScore).toHaveBeenCalledTimes(1)
  })

  test('a read mid-carry (a non-digit or a lower score) never lowers the score or ends the game', () => {
    const memory = titleMemory()
    const santa = createSanta(memory)
    const gameOver = listen(santa, 'gameOver')
    startGame(memory)
    santa.execute()
    setScore(memory, 1950)
    santa.execute()

    // 1950 + 100: the hundreds digit goes past '9', is reset to '0', then the thousands carry.
    memory[ADDR.score + 3] = DIGIT_0 + 10
    santa.execute()
    setScore(memory, 1050)
    santa.execute()
    expect(santa.score).toBe(1950)
    expect(gameOver).not.toHaveBeenCalled()

    setScore(memory, 2050)
    santa.execute()
    expect(santa.score).toBe(2050)
  })

  test('a slow poll that first sees the game after Santa has scored still starts it', () => {
    const memory = titleMemory()
    const santa = createSanta(memory)
    const newGame = listen(santa, 'newGame')
    const gameOver = listen(santa, 'gameOver')

    santa.execute()
    startGame(memory)
    setScore(memory, 150)
    santa.execute()
    expect(newGame).toHaveBeenCalledTimes(1)
    expect(santa.score).toBe(150)

    loseLastLife(memory)
    santa.execute()
    expect(gameOver).toHaveBeenCalledWith({ score: 150, highScore: 150 })
  })

  test('a poll that only sees the title after the game still ends it', () => {
    const memory = titleMemory()
    const santa = createSanta(memory)
    const gameOver = listen(santa, 'gameOver')

    startGame(memory)
    santa.execute()
    setScore(memory, 900)
    santa.execute()
    backToTitle(memory)
    santa.execute()
    expect(gameOver).toHaveBeenCalledWith({ score: 900, highScore: 900 })
  })

  test('only reports a new high score when it is beaten', () => {
    const memory = titleMemory()
    const santa = createSanta(memory)
    const gameOver = listen(santa, 'gameOver')

    const playTo = (score) => {
      startGame(memory)
      santa.execute()
      setScore(memory, score)
      santa.execute()
      loseLastLife(memory)
      santa.execute()
      backToTitle(memory)
      santa.execute()
    }

    playTo(500)
    playTo(200)
    playTo(800)
    expect(gameOver.mock.calls.map(([e]) => e)).toEqual([
      { score: 500, highScore: 500 },
      { score: 200, highScore: 0 },
      { score: 800, highScore: 800 }
    ])
  })
})

describe('SantasChristmasCapers replays', () => {
  const replay = JSON.parse(readFileSync(new URL('./fixtures/santas-christmas-capers-replay.json', import.meta.url)))

  // step > 1 keeps every step-th sample, like a slower poll.
  const play = (name, step = 1, offset = 0) => {
    const postScore = vi.fn().mockResolvedValue({})
    const memory = {}
    const santa = createSanta(memory, { postScore })
    const events = {
      newGame: listen(santa, 'newGame'),
      gameOver: listen(santa, 'gameOver'),
      livesChange: listen(santa, 'livesChange')
    }
    const frames = replay.scenarios[name].frames.filter((_, i) => i % step === offset)
    for (const { mem } of frames) {
      for (const [start, hex] of Object.entries(mem)) {
        const address = parseInt(start, 16)
        hex.match(/../g).forEach((byte, i) => { memory[address + i] = parseInt(byte, 16) })
      }
      santa.execute()
    }
    return { santa, postScore, events }
  }

  test('fire held: two full games, with an extra life at 10,000 in the first', () => {
    const { postScore, events } = play('fireHeldTwoGames')

    expect(events.gameOver.mock.calls.map(([e]) => e)).toEqual([
      { score: 10200, highScore: 10200 },
      { score: 4650, highScore: 0 }
    ])
    expect(postScore).toHaveBeenNthCalledWith(1, 'santa-game', 10200, 'user1', 'player1')
    expect(postScore).toHaveBeenNthCalledWith(2, 'santa-game', 4650, 'user1', 'player1')
    // The extra life at 10,000 shows up as lives going back up.
    const lives = events.livesChange.mock.calls.map(([e]) => e.lives)
    expect(lives.some((n, i) => i > 0 && n > lives[i - 1])).toBe(true)
  })

  test.each([[2, 0], [2, 1], [4, 0], [4, 3]])('fire held, polled every %i samples (offset %i), still sees both games', (step, offset) => {
    const { events } = play('fireHeldTwoGames', step, offset)

    expect(events.gameOver.mock.calls.map(([e]) => e.score)).toEqual([10200, 4650])
  })

  test('no input: five lives lost without scoring, then the title', () => {
    const { postScore, events } = play('noInputGameThenTitle')

    expect(events.newGame).toHaveBeenCalledTimes(1)
    expect(events.gameOver.mock.calls.map(([e]) => e)).toEqual([{ score: 0, highScore: 0 }])
    expect(events.livesChange.mock.calls.map(([e]) => e.lives)).toEqual([4, 3, 2, 1, 0])
    expect(postScore).toHaveBeenCalledTimes(1)
  })

  test('the idle title never starts a game', () => {
    const { postScore, events } = play('idleTitle')

    expect(events.newGame).not.toHaveBeenCalled()
    expect(postScore).not.toHaveBeenCalled()
  })
})
