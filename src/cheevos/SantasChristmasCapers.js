import signal from 'signal-js'
import { camelize } from '../helpers/string-utils.js'

// Santa's Christmas Capers (Zeppelin Games, 1990), running from the Magic Desk
// cartridge (docs/santas-christmas-capers). The game runs from RAM with the cart
// switched off. Addresses come from a disassembly of the running game, see
// docs/santas-christmas-capers/README.md. Everything here is plain RAM, so the
// Ultimate's DMA sees the same values.
const MEM_STATE = 0x04d1          // 0 while playing. 2, 3, 4 through the game-over sequence, stays 4 on the title
const MEM_SCORE = 0x4379          // score: only kept as 6 HUD screen codes, '0'-'9' = $21-$2A, most significant first
const SCORE_DIGITS = 6
const MEM_LIVES = 0x4394          // lives: only kept as one HUD screen code, '0' = $21. 5 at the start
const HUD_LENGTH = MEM_LIVES - MEM_SCORE + 1

const DIGIT_0 = 0x21
const DIGIT_9 = 0x2a
const STATE_PLAYING = 0

class SantasChristmasCapers {
  static ultimate = {
    pollIntervalMs: 500,
    memoryRanges: [
      { address: MEM_STATE, length: 1, label: 'Game state' },
      // $4379-$4394: score digits to lives digit on the HUD row
      { address: MEM_SCORE, length: HUD_LENGTH, label: 'HUD score and lives' }
    ]
  }

  static get ultimateMemoryRanges() {
    return this.ultimate.memoryRanges
  }

  constructor({ gameId, user, cheevosSet = { cheevos: [] }, poppedCheevos = [], popCheevo = async () => {}, postScore = async () => ({}) }) {
    this.name = "Santa's Christmas Capers"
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
    this.isGameOver = true
  }

  newGameVars() {
    this.isGameOver = false
    this.score = this.getScore() ?? 0
    this.lives = this.getLives() ?? 0
    console.log(`${this.name}::Start New Game`, this.score, this.lives)
  }

  // The score only exists as HUD digits. The title screen uses the same screen
  // memory for other things, so this returns null when they aren't all digits.
  getScore() {
    let score = 0
    for (let i = 0; i < SCORE_DIGITS; i++) {
      const code = this.cpuReadNS(MEM_SCORE + i)
      if (code < DIGIT_0 || code > DIGIT_9) return null
      score = score * 10 + code - DIGIT_0
    }
    return score
  }

  // The game counts lives on the HUD digit itself (DEC/INC $4394), so past 9 the
  // byte keeps counting into non-digit characters. Null when it's not a count.
  getLives() {
    const lives = this.cpuReadNS(MEM_LIVES) - DIGIT_0
    return lives >= 0 && lives < 0x40 ? lives : null
  }

  getIsPlaying() {
    return this.cpuReadNS(MEM_STATE) === STATE_PLAYING
  }

  // The new-game init ($9055) is the only code that sets the state to 0, so the
  // score doesn't have to be 0: with fire held Santa scores within a second,
  // before a slow poll sees the game. The HUD must be digits, which rules out
  // memory before the game is set up.
  newGameCheck() {
    return this.isGameOver && this.getIsPlaying() && this.getScore() !== null && this.getLives() !== null
  }

  // Losing the last life sets the state to 2 ($9570). It counts up to 4 and
  // stays there on the title, so a slow poll that misses the sequence still
  // sees it.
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

    // Read the HUD before the game-over check: it still shows the final score
    // through the game-over sequence (it's gone once the title is back).
    // The game adds to the HUD digits one at a time, carrying by hand ($BA64), so
    // a read mid-carry can see a lower score or a non-digit. Only take increases.
    const currentScore = this.getScore()
    if (currentScore !== null && currentScore > this.score) {
      this.score = currentScore
    }

    const currentLives = this.getLives()
    if (currentLives !== null && currentLives !== this.lives) {
      this.lives = currentLives
      this.watcher.dispatch('livesChange', { lives: this.lives })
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

    this.checkCheevos()
  }

  buildCheevosMap(cheevos, poppedCheevos) {
    return cheevos.map((c) => {
      const hasPopped = poppedCheevos.some((p) => p.achievement._id === c._id)
      let checkFn = () => false

      // No achievements yet: add cases here keyed by camelize(title).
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

export default SantasChristmasCapers
