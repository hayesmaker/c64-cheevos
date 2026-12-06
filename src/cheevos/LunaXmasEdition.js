import signal from 'signal-js'
import { camelize } from '../helpers/string-utils.js'

// Luna XMAS Edition (orig. code: Shallan, xmas edition by Stepz).
// Runs from dumps/luna-xmas-edition.prg, built from the Excess crack with the
// cracktro, trainer and high-score saver removed (docs/luna-xmas-edition/build-prg.py).
//
// TODO: every address below is a placeholder. Fill them in from the debugger,
// then implement the TODOs in the readers and checks underneath.
const MEM_SCORE = 0x0000          // TODO: score (HUD shows 7 digits: "score:0000000")
const SCORE_LENGTH = 7            // TODO: number of bytes the score uses
const MEM_LIVES = 0x0000          // TODO: lives / ships left
const MEM_WAVE = 0x0000           // TODO: wave number (HUD "wave:001", 000 before the first wave starts)
const MEM_POWER = 0x0000          // TODO: power (HUD "power:")
const MEM_GAME_STATE = 0x0000     // TODO: something that tells title / attract mode apart from a game

class LunaXmasEdition {
  static ultimate = {
    pollIntervalMs: 500,
    // TODO: one range per address used above (merge neighbours into one range).
    memoryRanges: [
      { address: MEM_SCORE, length: SCORE_LENGTH, label: 'Score' },
      { address: MEM_LIVES, length: 1, label: 'Lives' },
      { address: MEM_WAVE, length: 1, label: 'Wave' },
      { address: MEM_POWER, length: 1, label: 'Power' },
      { address: MEM_GAME_STATE, length: 1, label: 'Game state' }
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
    this.lives = 0
    this.wave = 0
    this.isGameOver = true
  }

  newGameVars() {
    this.isGameOver = false
    this.score = this.getScore()
    this.lives = this.getLives()
    this.wave = this.getWave()
    console.log(`${this.name}::Start New Game`, this.score, this.lives)
  }

  getScore() {
    // TODO: decode the score bytes at MEM_SCORE (screen codes, one digit per
    // byte, BCD...). See Penetrator.readDigits or convertMemToScoreDigits.
    return 0
  }

  getLives() {
    // TODO
    return this.cpuReadNS(MEM_LIVES)
  }

  getWave() {
    // TODO
    return this.cpuReadNS(MEM_WAVE)
  }

  getPower() {
    // TODO
    return this.cpuReadNS(MEM_POWER)
  }

  getIsPlaying() {
    // TODO: true only during a real game (not the title screen or attract mode)
    return false
  }

  newGameCheck() {
    // TODO: e.g. playing, score 0 and lives at their starting value
    return this.isGameOver && this.getIsPlaying()
  }

  gameOverCheck() {
    // TODO: e.g. lives gone, or no longer playing (the GAME OVER screen / title)
    return !this.isGameOver && false
  }

  execute() {
    if (this.newGameCheck()) {
      this.newGameVars()
      this.watcher.dispatch('newGame', {})
    }

    if (this.isGameOver) {
      return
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

    const currentScore = this.getScore()
    if (currentScore !== this.score) {
      this.score = currentScore
    }

    const currentLives = this.getLives()
    if (currentLives !== this.lives) {
      this.lives = currentLives
      this.watcher.dispatch('livesChange', { lives: this.lives })
    }

    this.wave = this.getWave()

    this.checkCheevos()
  }

  buildCheevosMap(cheevos, poppedCheevos) {
    return cheevos.map((c) => {
      const hasPopped = poppedCheevos.some((p) => p.achievement._id === c._id)
      let checkFn = () => false

      // TODO: add cases keyed by camelize(c.title), for example:
      //   case 'reachWave5':
      //     checkFn = () => this.wave >= 5
      //     break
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
