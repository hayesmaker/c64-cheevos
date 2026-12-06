import { readFileSync } from 'node:fs'
import { describe, expect, test, vi } from 'vitest'

import Penetrator from '../src/cheevos/Penetrator.js'

const ADDR = {
  score: 0x00d5,
  stage: 0x00ed,
  savedP1: 0x18bd,
  savedP2: 0x18c4,
  endOfWorld: 0x18cb,
  player: 0x18d7,
  livesP1: 0x18d8,
  livesP2: 0x18d9,
  aliveP1: 0x18da,
  aliveP2: 0x18db,
  players: 0x18dc,
  training: 0x18dd,
  lastKey: 0x2693,
  recorder: 0x5306
}

const NO_KEY = 0xff
const KEY_1 = 0x31
const KEY_2 = 0x32

// Writes a score as one decimal digit per byte, least significant first.
const setDigits = (memory, address, score) => {
  String(score).padStart(6, '0').split('').reverse().forEach((digit, i) => {
    memory[address + i] = Number(digit)
  })
}

// Memory on the title screen after power-on: the score bytes hold junk.
const titleMemory = () => {
  const memory = {
    [ADDR.stage]: 0,
    [ADDR.player]: 1,
    [ADDR.livesP1]: 2,
    [ADDR.livesP2]: 2,
    [ADDR.aliveP1]: 1,
    [ADDR.aliveP2]: 0,
    [ADDR.players]: 1,
    [ADDR.training]: 0,
    [ADDR.lastKey]: NO_KEY,
    [ADDR.recorder]: 1
  }
  ;[0x0d, 0x02, 0x03, 0x12, 0x13, 0x01].forEach((b, i) => { memory[ADDR.score + i] = b })
  setDigits(memory, ADDR.savedP1, 0)
  setDigits(memory, ADDR.savedP2, 0)
  return memory
}

const startGame = (memory, players = 1) => {
  setDigits(memory, ADDR.score, 0)
  memory[ADDR.stage] = 1
  memory[ADDR.players] = players
  memory[ADDR.aliveP1] = 1
  memory[ADDR.aliveP2] = players === 2 ? 1 : 0
  memory[ADDR.recorder] = players === 2 ? 0 : 1
  memory[ADDR.lastKey] = players === 2 ? KEY_2 : KEY_1
}

// The last ship has gone and the game is back on the title screen.
const backToTitle = (memory) => {
  memory[ADDR.stage] = 0
  memory[ADDR.players] = 1
  memory[ADDR.recorder] = 1
  memory[ADDR.livesP1] = 2
  memory[ADDR.livesP2] = 2
  memory[ADDR.aliveP1] = 1
  memory[ADDR.aliveP2] = 0
  memory[ADDR.lastKey] = NO_KEY
}

const createPenetrator = (memory, overrides = {}) => {
  const penetrator = new Penetrator({
    gameId: 'penetrator-game',
    user: { id: 'user1', username: 'player1' },
    cheevosSet: { _id: 'set1', cheevos: [] },
    poppedCheevos: [],
    ...overrides
  })
  penetrator.cpuReadNS = vi.fn((addr) => memory[addr] ?? 0)
  return penetrator
}

const listen = (penetrator, event) => {
  const handler = vi.fn()
  penetrator.watcher.on(event, handler)
  return handler
}

describe('Penetrator', () => {
  test('can be constructed before a memory reader is attached', () => {
    expect(() => new Penetrator({
      gameId: 'penetrator-game',
      user: { id: 'user1', username: 'player1' }
    })).not.toThrow()
  })

  test('only reads memory inside the declared Ultimate ranges', () => {
    const ranges = Penetrator.ultimateMemoryRanges
    const inRange = (addr) => ranges.some(({ address, length }) => addr >= address && addr < address + length)
    const memory = titleMemory()
    const penetrator = createPenetrator(memory)

    penetrator.execute()
    startGame(memory)
    penetrator.execute()
    setDigits(memory, ADDR.score, 250)
    memory[ADDR.livesP1] = 1
    memory[ADDR.endOfWorld] = 1
    penetrator.execute()
    backToTitle(memory)
    penetrator.execute()

    const reads = penetrator.cpuReadNS.mock.calls.map(([addr]) => addr)
    expect(reads.filter((addr) => !inRange(addr))).toEqual([])
  })

  test('ignores the demo and training mode', () => {
    const memory = titleMemory()
    const penetrator = createPenetrator(memory)
    const newGame = listen(penetrator, 'newGame')

    penetrator.execute()
    setDigits(memory, ADDR.score, 0)
    memory[ADDR.stage] = 1
    memory[ADDR.recorder] = 2 // demo playback
    penetrator.execute()

    memory[ADDR.recorder] = 0
    memory[ADDR.training] = 1
    penetrator.execute()

    expect(newGame).not.toHaveBeenCalled()
    expect(penetrator.isGameOver).toBe(true)
  })

  test('detects a new game and tracks score, lives and stage', () => {
    const memory = titleMemory()
    const penetrator = createPenetrator(memory)
    const newGame = listen(penetrator, 'newGame')
    const livesChange = listen(penetrator, 'livesChange')

    penetrator.execute()
    startGame(memory)
    penetrator.execute()

    expect(newGame).toHaveBeenCalledTimes(1)
    expect(penetrator.lives).toBe(2)
    expect(penetrator.stage).toBe(1)

    setDigits(memory, ADDR.score, 123450)
    memory[ADDR.livesP1] = 1
    memory[ADDR.stage] = 3
    penetrator.execute()

    expect(penetrator.score).toBe(123450)
    expect(livesChange).toHaveBeenLastCalledWith({ lives: 1 })
    expect(penetrator.stage).toBe(3)
    expect(penetrator.reachedBase).toBe(false)

    memory[ADDR.stage] = 5
    memory[ADDR.endOfWorld] = 1
    penetrator.execute()
    expect(penetrator.reachedBase).toBe(true)
  })

  test('reports the last ship as 0 lives rather than $FF', () => {
    const memory = titleMemory()
    const penetrator = createPenetrator(memory)

    penetrator.execute()
    startGame(memory)
    penetrator.execute()
    memory[ADDR.livesP1] = 0xff
    memory[ADDR.aliveP1] = 0
    memory[ADDR.players] = 2
    memory[ADDR.aliveP2] = 1 // the other player is still going
    penetrator.execute()

    expect(penetrator.lives).toBe(0)
    expect(penetrator.isGameOver).toBe(false)
  })

  test('submits the score once when the game returns to the title screen', () => {
    const postScore = vi.fn().mockResolvedValue({})
    const memory = titleMemory()
    const penetrator = createPenetrator(memory, { postScore })
    const gameOver = listen(penetrator, 'gameOver')

    penetrator.execute()
    startGame(memory)
    penetrator.execute()
    setDigits(memory, ADDR.score, 2100)
    penetrator.execute()
    setDigits(memory, ADDR.savedP1, 2100)
    backToTitle(memory)
    penetrator.execute()
    penetrator.execute()

    expect(gameOver).toHaveBeenCalledTimes(1)
    expect(gameOver).toHaveBeenCalledWith({ score: 2100, highScore: 2100 })
    expect(postScore).toHaveBeenCalledTimes(1)
    expect(postScore).toHaveBeenCalledWith('penetrator-game', 2100, 'user1', 'player1')
  })

  // Destroying the neutron bomb shows fireworks, then the game sets the stage to 0
  // for about 15 frames ($4ED0) before starting the next loop at stage 1, keeping
  // the score, lives and the key that started the game. Seen in c64-agent.
  test('keeps playing through the loop restart after the neutron bomb', () => {
    for (const players of [1, 2]) {
      const postScore = vi.fn().mockResolvedValue({})
      const memory = titleMemory()
      const penetrator = createPenetrator(memory, { postScore })
      const gameOver = listen(penetrator, 'gameOver')

      penetrator.execute()
      startGame(memory, players)
      penetrator.execute()
      setDigits(memory, ADDR.score, 23450)
      memory[ADDR.stage] = 5
      memory[ADDR.endOfWorld] = 1
      penetrator.execute()

      memory[ADDR.stage] = 0
      memory[ADDR.endOfWorld] = 0
      penetrator.execute()
      memory[ADDR.stage] = 1
      setDigits(memory, ADDR.score, 24000)
      penetrator.execute()

      expect(gameOver, `${players} players`).not.toHaveBeenCalled()
      expect(postScore, `${players} players`).not.toHaveBeenCalled()
      expect(penetrator.isGameOver).toBe(false)
      expect(penetrator.score).toBe(24000)

      backToTitle(memory)
      penetrator.execute()
      expect(gameOver, `${players} players`).toHaveBeenCalledWith({ score: 24000, highScore: 24000 })
    }
  })

  test('ends the game as soon as every player is out', () => {
    const memory = titleMemory()
    const penetrator = createPenetrator(memory)
    const gameOver = listen(penetrator, 'gameOver')

    penetrator.execute()
    startGame(memory)
    penetrator.execute()
    setDigits(memory, ADDR.score, 400)
    setDigits(memory, ADDR.savedP1, 400)
    memory[ADDR.livesP1] = 0xff
    memory[ADDR.aliveP1] = 0
    penetrator.execute()

    expect(gameOver).toHaveBeenCalledWith({ score: 400, highScore: 400 })
  })

  test('only reports a high score when the run beats the previous one', () => {
    const memory = titleMemory()
    const penetrator = createPenetrator(memory)
    const gameOver = listen(penetrator, 'gameOver')

    penetrator.execute()
    startGame(memory)
    penetrator.execute()
    setDigits(memory, ADDR.score, 2100)
    penetrator.execute()
    backToTitle(memory)
    penetrator.execute()

    startGame(memory)
    penetrator.execute()
    setDigits(memory, ADDR.score, 500)
    setDigits(memory, ADDR.savedP1, 500)
    penetrator.execute()
    backToTitle(memory)
    penetrator.execute()

    expect(gameOver).toHaveBeenLastCalledWith({ score: 500, highScore: 0 })
  })

  test('submits the best player score from a 2-player game', () => {
    const postScore = vi.fn().mockResolvedValue({})
    const memory = titleMemory()
    const penetrator = createPenetrator(memory, { postScore })

    penetrator.execute()
    startGame(memory, 2)
    penetrator.execute()
    setDigits(memory, ADDR.score, 300)
    penetrator.execute()
    memory[ADDR.player] = 2
    setDigits(memory, ADDR.score, 900)
    penetrator.execute()
    setDigits(memory, ADDR.savedP1, 300)
    setDigits(memory, ADDR.savedP2, 900)
    backToTitle(memory)
    penetrator.execute()

    expect(postScore).toHaveBeenCalledWith('penetrator-game', 900, 'user1', 'player1')
  })
})

// Memory traces recorded from the real game in c64-ready (c64-agent), sampling the
// Ultimate ranges once a second. See docs/penetrator/README.md.
describe('Penetrator replays', () => {
  const replay = JSON.parse(readFileSync(new URL('./fixtures/penetrator-replay.json', import.meta.url)))

  const play = (name) => {
    const postScore = vi.fn().mockResolvedValue({})
    const memory = {}
    const penetrator = createPenetrator(memory, { postScore })
    const events = {
      newGame: listen(penetrator, 'newGame'),
      gameOver: listen(penetrator, 'gameOver'),
      livesChange: listen(penetrator, 'livesChange')
    }
    for (const { mem } of replay.scenarios[name].frames) {
      for (const [start, hex] of Object.entries(mem)) {
        const address = parseInt(start, 16)
        hex.match(/../g).forEach((byte, i) => { memory[address + i] = parseInt(byte, 16) })
      }
      penetrator.execute()
    }
    return { penetrator, postScore, events }
  }

  test('1-player game, game over, then a second game', () => {
    const { penetrator, postScore, events } = play('onePlayer')

    expect(events.newGame).toHaveBeenCalledTimes(2)
    expect(events.gameOver).toHaveBeenCalledTimes(1)
    expect(events.gameOver).toHaveBeenCalledWith({ score: 170, highScore: 170 })
    expect(postScore).toHaveBeenCalledWith('penetrator-game', 170, 'user1', 'player1')
    expect(events.livesChange.mock.calls.map(([e]) => e.lives)).toEqual([1, 0])
    expect(penetrator.lives).toBe(2)
    expect(penetrator.isGameOver).toBe(false)
    expect(penetrator.score).toBe(0)
  })

  test('2-player game submits the better score', () => {
    const { postScore, events } = play('twoPlayer')

    expect(events.newGame).toHaveBeenCalledTimes(1)
    expect(events.gameOver).toHaveBeenCalledTimes(1)
    expect(postScore).toHaveBeenCalledWith('penetrator-game', 180, 'user1', 'player1')
  })

  test('training mode and the demo never start a game', () => {
    for (const name of ['trainingThenDemo', 'idleTitleAndDemo']) {
      const { postScore, events } = play(name)
      expect(events.newGame, name).not.toHaveBeenCalled()
      expect(postScore, name).not.toHaveBeenCalled()
    }
  })
})
