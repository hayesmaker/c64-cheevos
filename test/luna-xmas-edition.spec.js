import { readFileSync } from 'node:fs'
import { describe, expect, test, vi } from 'vitest'

import LunaXmasEdition from '../src/cheevos/LunaXmasEdition.js'

const ADDR = {
  title: 0x080e,
  speed: 0x2401,
  power: 0x4b4f,
  fullPower: 0x4b50,
  crashed: 0x4b51,
  wave: 0x50e1,
  score: 0xc3c7
}

// The score is 7 HUD screen codes, '0' = $30.
const setScore = (memory, score) => {
  String(score).padStart(7, '0').split('').forEach((digit, i) => {
    memory[ADDR.score + i] = 0x30 + Number(digit)
  })
}

// Title screen: the bottom row is a text scroller, not the score.
const titleMemory = () => {
  const memory = {
    [ADDR.title]: 1,
    [ADDR.speed]: 2,
    [ADDR.power]: 0,
    [ADDR.fullPower]: 0,
    [ADDR.crashed]: 0,
    [ADDR.wave]: 0
  }
  ;[0x20, 0x0f, 0x12, 0x09, 0x07, 0x09, 0x0e].forEach((b, i) => { memory[ADDR.score + i] = b })
  return memory
}

const startGame = (memory) => {
  memory[ADDR.title] = 0
  memory[ADDR.speed] = 1
  memory[ADDR.power] = 0
  memory[ADDR.fullPower] = 0
  memory[ADDR.crashed] = 0
  memory[ADDR.wave] = 0
  setScore(memory, 0)
}

const crash = (memory) => {
  memory[ADDR.crashed] = 1
}

// The GAME OVER screen sets the speed to 0 and clears the crash flag again.
const gameOverScreen = (memory) => {
  memory[ADDR.speed] = 0
  memory[ADDR.crashed] = 0
}

const backToTitle = (memory) => {
  const title = titleMemory()
  Object.assign(memory, { [ADDR.title]: 1, [ADDR.speed]: 2 })
  for (let i = 0; i < 7; i++) memory[ADDR.score + i] = title[ADDR.score + i]
}

const createLuna = (memory, overrides = {}) => {
  const luna = new LunaXmasEdition({
    gameId: 'luna-game',
    user: { id: 'user1', username: 'player1' },
    cheevosSet: { _id: 'set1', cheevos: [] },
    poppedCheevos: [],
    postScore: vi.fn().mockResolvedValue({}),
    popCheevo: vi.fn().mockResolvedValue({ achievement: { title: 'T', description: 'D' } }),
    ...overrides
  })
  luna.cpuReadNS = (address) => memory[address] ?? 0
  return luna
}

const listen = (luna, event) => {
  const fn = vi.fn()
  luna.watcher.on(event, fn)
  return fn
}

describe('LunaXmasEdition', () => {
  test('defines Ultimate memory ranges', () => {
    expect(LunaXmasEdition.ultimateMemoryRanges.map(({ address, length }) => [address, length])).toEqual([
      [0x080e, 1], [0x2401, 1], [0x4b4f, 3], [0x50e1, 1], [0xc3c7, 7]
    ])
  })

  test('reads the HUD score, and null on the title scroller', () => {
    const memory = titleMemory()
    const luna = createLuna(memory)
    expect(luna.getScore()).toBeNull()
    startGame(memory)
    setScore(memory, 1234567)
    expect(luna.getScore()).toBe(1234567)
  })

  test('the title screen never starts a game', () => {
    const memory = titleMemory()
    const luna = createLuna(memory)
    const newGame = listen(luna, 'newGame')
    for (let i = 0; i < 5; i++) luna.execute()
    expect(newGame).not.toHaveBeenCalled()
    expect(luna.isGameOver).toBe(true)
  })

  test('starts a game, tracks score and wave, and submits on the crash', () => {
    const memory = titleMemory()
    const postScore = vi.fn().mockResolvedValue({})
    const luna = createLuna(memory, { postScore })
    const newGame = listen(luna, 'newGame')
    const gameOver = listen(luna, 'gameOver')

    luna.execute()
    startGame(memory)
    luna.execute()
    expect(newGame).toHaveBeenCalledTimes(1)

    memory[ADDR.wave] = 3
    memory[ADDR.power] = 0x10
    setScore(memory, 42)
    luna.execute()
    expect(luna.score).toBe(42)
    expect(luna.wave).toBe(3)
    expect(luna.power).toBe(0x10)

    crash(memory)
    luna.execute()
    expect(gameOver).toHaveBeenCalledWith({ score: 42, highScore: 42 })
    expect(postScore).toHaveBeenCalledWith('luna-game', 42, 'user1', 'player1')

    gameOverScreen(memory)
    luna.execute()
    backToTitle(memory)
    luna.execute()
    expect(gameOver).toHaveBeenCalledTimes(1)
    expect(postScore).toHaveBeenCalledTimes(1)
  })

  test('a slow poll that only sees the GAME OVER screen still ends the game', () => {
    const memory = titleMemory()
    const luna = createLuna(memory)
    const gameOver = listen(luna, 'gameOver')

    startGame(memory)
    luna.execute()
    setScore(memory, 7)
    gameOverScreen(memory)
    luna.execute()
    expect(gameOver).toHaveBeenCalledWith({ score: 7, highScore: 7 })
  })

  test('a poll that only sees the title after the game still ends it', () => {
    const memory = titleMemory()
    const luna = createLuna(memory)
    const gameOver = listen(luna, 'gameOver')

    startGame(memory)
    setScore(memory, 0)
    luna.execute()
    setScore(memory, 9)
    luna.execute()
    backToTitle(memory)
    luna.execute()
    expect(gameOver).toHaveBeenCalledWith({ score: 9, highScore: 9 })
  })

  test('only reports a new high score when it is beaten', () => {
    const memory = titleMemory()
    const luna = createLuna(memory)
    const gameOver = listen(luna, 'gameOver')

    const playTo = (score) => {
      startGame(memory)
      luna.execute()
      setScore(memory, score)
      luna.execute()
      crash(memory)
      luna.execute()
      backToTitle(memory)
      luna.execute()
    }

    playTo(50)
    playTo(20)
    playTo(80)
    expect(gameOver.mock.calls.map(([e]) => e)).toEqual([
      { score: 50, highScore: 50 },
      { score: 20, highScore: 0 },
      { score: 80, highScore: 80 }
    ])
  })
})

describe('LunaXmasEdition replays', () => {
  const replay = JSON.parse(readFileSync(new URL('./fixtures/luna-xmas-edition-replay.json', import.meta.url)))

  const play = (name) => {
    const postScore = vi.fn().mockResolvedValue({})
    const memory = {}
    const luna = createLuna(memory, { postScore })
    const events = {
      newGame: listen(luna, 'newGame'),
      gameOver: listen(luna, 'gameOver')
    }
    for (const { mem } of replay.scenarios[name].frames) {
      for (const [start, hex] of Object.entries(mem)) {
        const address = parseInt(start, 16)
        hex.match(/../g).forEach((byte, i) => { memory[address + i] = parseInt(byte, 16) })
      }
      luna.execute()
    }
    return { luna, postScore, events }
  }

  test('crash in wave 2, back to the title, then a second game', () => {
    const { postScore, events } = play('crashThenSecondGame')

    expect(events.newGame).toHaveBeenCalledTimes(2)
    expect(events.gameOver.mock.calls.map(([e]) => e)).toEqual([
      { score: 1, highScore: 1 },
      { score: 0, highScore: 0 }
    ])
    expect(postScore).toHaveBeenNthCalledWith(1, 'luna-game', 1, 'user1', 'player1')
  })

  test('the idle title never starts a game', () => {
    const { postScore, events } = play('idleTitle')

    expect(events.newGame).not.toHaveBeenCalled()
    expect(postScore).not.toHaveBeenCalled()
  })
})
