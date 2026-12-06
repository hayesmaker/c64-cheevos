import signal from 'signal-js'
import { camelize } from '../helpers/string-utils.js'

// Luna XMAS Edition (orig. code: Shallan, xmas edition by Stepz).
// Runs from dumps/luna-xmas-edition.prg, built from the Excess crack with the
// cracktro, trainer and high-score saver removed (docs/luna-xmas-edition/build-prg.py).
// Addresses come from a disassembly of the game, see docs/luna-xmas-edition/README.md.
// Everything is plain RAM, so the Ultimate's DMA sees the same values.
const MEM_TITLE = 0x080e          // 1 on the title screen, 0 from pressing fire until back on the title
const MEM_SPEED = 0x2401          // scroll speed: 2 on the title, 1-7 in a game, 0 on the GAME OVER screen
const MEM_POWER = 0x4b4f          // power bar, 0-$24
const MEM_FULL_POWER = 0x4b50     // 1 while power is full (rapid fire)
const MEM_CRASHED = 0x4b51        // 1 when the sleigh hits anything (the game has no lives)
const MEM_WAVE = 0x50e1           // wave, 0 until the first wave starts
const MEM_SCORE = 0xc3c7          // score: only kept as 7 HUD screen codes, '0'-'9' = $30-$39
const SCORE_DIGITS = 7

const DIGIT_0 = 0x30
const SPEED_GAME_OVER = 0
const MAX_POWER = 0x24

class LunaXmasEdition {
  static ultimate = {
    pollIntervalMs: 500,
    memoryRanges: [
      { address: MEM_TITLE, length: 1, label: 'Title screen' },
      { address: MEM_SPEED, length: 1, label: 'Scroll speed' },
      // $4B4F-$4B51: power, full power, crashed
      { address: MEM_POWER, length: 3, label: 'Power and crash' },
      { address: MEM_WAVE, length: 1, label: 'Wave' },
      { address: MEM_SCORE, length: SCORE_DIGITS, label: 'Score (HUD)' }
    ]
  }

  static get ultimateMemoryRanges() {
    return this.ultimate.memoryRanges
  }

  constructor({ gameId, user, cheevosSet = { cheevos: [] }, poppedCheevos = [], popCheevo = async () => {}, postScore = async () => ({}) }) {
    this.name = 'Luna XMAS Edition'
    console.log(`${this.name}::Loaded`, gameId)
    this._popCheevo = popCheevo
    this.postScore = postScore
    this.user = user
    this.gameId = gameId
    this.watcher = signal()
    this.cheevosSet = cheevosSet
    this.cheevosMap = this.buildCheevosMap(cheevosSet.cheevos, poppedCheevos)
    this.resetGameVars()
  }

  resetGameVars() {
    this.score = 0
    this.highScore = 0
    this.wave = 0
    this.power = 0
    this.isGameOver = true
  }

  newGameVars() {
    this.isGameOver = false
    this.score = 0
    this.wave = this.getWave()
    this.power = this.getPower()
    console.log(`${this.name}::Start New Game`)
  }

  // The score only exists as HUD digits on the bottom screen row. On the title
  // screen that row is a scroller, so this returns null when it isn't all digits.
  getScore() {
    let score = 0
    for (let i = 0; i < SCORE_DIGITS; i++) {
      const digit = this.cpuReadNS(MEM_SCORE + i) - DIGIT_0
      if (digit < 0 || digit > 9) return null
      score = score * 10 + digit
    }
    return score
  }

  getWave() {
    return this.cpuReadNS(MEM_WAVE)
  }

  getPower() {
    return Math.min(this.cpuReadNS(MEM_POWER), MAX_POWER)
  }

  getHasFullPower() {
    return this.cpuReadNS(MEM_FULL_POWER) !== 0
  }

  getIsTitle() {
    return this.cpuReadNS(MEM_TITLE) !== 0
  }

  getIsGameOverScreen() {
    return !this.getIsTitle() && this.cpuReadNS(MEM_SPEED) === SPEED_GAME_OVER
  }

  getHasCrashed() {
    return this.cpuReadNS(MEM_CRASHED) !== 0
  }

  // Flying: past the title, not crashed and not on the GAME OVER screen.
  getIsPlaying() {
    return !this.getIsTitle() && !this.getIsGameOverScreen() && !this.getHasCrashed()
  }

  newGameCheck() {
    return this.isGameOver && this.getIsPlaying() && this.getScore() === 0
  }

  // One crash ends the game. The crash flag is cleared again on the GAME OVER
  // screen, so a slow poll may only see that screen (or the title after it).
  gameOverCheck() {
    return !this.isGameOver && !this.getIsPlaying()
  }

  execute() {
    if (this.newGameCheck()) {
      this.newGameVars()
      this.watcher.dispatch('newGame', {})
    }

    if (this.isGameOver) {
      return
    }

    // Score is still on the HUD after a crash and on the GAME OVER screen.
    const currentScore = this.getScore()
    if (currentScore !== null && currentScore > this.score) {
      this.score = currentScore
    }

    if (this.gameOverCheck()) {
      this.isGameOver = true
      const newHighScore = this.score > this.highScore ? this.score : 0
      if (newHighScore) {
        this.highScore = this.score
      }

      this.watcher.dispatch('gameOver', {
        score: this.score,
        highScore: newHighScore
      })

      const score = this.score
      this.postScore(this.gameId, score, this.user.id, this.user.username).then(() => {
        this.watcher.dispatch('cheevo', {
          title: 'Score Submit Success',
          message: `Your score of ${score} has been submitted to the ${this.name} Leaderboard!`
        })
      })
      return
    }

    this.wave = this.getWave()
    this.power = this.getPower()

    this.checkCheevos()
  }

  buildCheevosMap(cheevos, poppedCheevos) {
    return cheevos.map((c) => {
      const hasPopped = poppedCheevos.some((p) => p.achievement._id === c._id)
      let checkFn = () => false

      // No achievements yet: add cases here keyed by camelize(c.title), e.g.
      //   case 'reachWave5': checkFn = () => this.wave >= 5; break
      // this.score, this.wave, this.power and getHasFullPower() are available.
      switch (camelize(c.title)) {
      }

      return {
        title: c.title,
        message: c.description,
        isPopped: hasPopped,
        check: checkFn,
        cheevoId: c._id
      }
    })
  }

  checkCheevos() {
    this.cheevosMap.forEach((c) => {
      if (!c.isPopped && c.check()) {
        c.isPopped = true
        this.popCheevo(c.cheevoId)
      }
    })
  }

  async popCheevo(cId) {
    const res = await this._popCheevo(this.cheevosSet._id, this.user.id, cId)
    this.watcher.dispatch('cheevo', {
      title: res.achievement.title,
      message: res.achievement.description,
      thumbnailUrl: res.thumbnailUrl
    })
  }
}

export default LunaXmasEdition
