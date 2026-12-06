import { describe, expect, test } from 'vitest'

import { ActionBiker, CheevoTemplate, RainbowIslands, RocnRope, SantasChristmasCapers, Uridium, createCheevos } from '../src/index.js'

describe('createCheevos', () => {
  test('loads a registered cheevos class by detector id', async () => {
    const cheevos = await createCheevos('uridium', {
      gameId: 'game1',
      user: { id: 'user1', username: 'player1' },
      cheevosSet: { _id: 'set1', cheevos: [] }
    })

    expect(cheevos).toBeInstanceOf(Uridium)
  })

  test('loads Rainbow Islands by detector id', async () => {
    const cheevos = await createCheevos('rainbow-islands', {
      gameId: 'game1',
      user: { id: 'user1', username: 'player1' },
      cheevosSet: { _id: 'set1', cheevos: [] }
    })

    expect(cheevos).toBeInstanceOf(RainbowIslands)
  })

  test('normalises detector id before lookup', async () => {
    const cheevos = await createCheevos('Action Biker', {
      gameId: 'game1',
      user: { id: 'user1', username: 'player1' },
      cheevosSet: { _id: 'set1', cheevos: [] }
    })

    expect(cheevos).toBeInstanceOf(ActionBiker)
  })

  test.each([
    ["Santa's Christmas Capers", SantasChristmasCapers],
    ['Santa\u2019s Christmas Capers', SantasChristmasCapers],
    ["Roc'n Rope", RocnRope]
  ])('resolves the title %s with an apostrophe', async (title, CheevosClass) => {
    const cheevos = await createCheevos(title, {
      gameId: 'game1',
      user: { id: 'user1', username: 'player1' },
      cheevosSet: { _id: 'set1', cheevos: [] }
    })

    expect(cheevos).toBeInstanceOf(CheevosClass)
  })

  test('falls back to generic template for unknown detector id', async () => {
    const cheevos = await createCheevos('unknown-game', {
      gameId: 'game1',
      user: { id: 'user1', username: 'player1' },
      cheevosSet: { _id: 'set1', cheevos: [] }
    })

    expect(cheevos).toBeInstanceOf(CheevoTemplate)
  })
})
