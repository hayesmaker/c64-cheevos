import signal from 'signal-js'
import { camelize } from '../helpers/string-utils.js'

// Addresses from a disassembly of Penetrator (Melbourne House, 1983) running from
// the StatMat Magic Desk cartridge conversion (dumps/Penetrator.crt). The cartridge
// copies the game into RAM, switches itself off and jumps to $274F, so everything
// here is plain RAM and readable by the Ultimate's DMA. See docs/penetrator/README.md.
const MEM_SCORE = 0x00d5          // 6 bytes, one decimal digit (0-9) per byte, least significant first
const SCORE_DIGITS = 6
const MEM_STAGE = 0x00ed          // 0 on the title screen, 1-5 while flying (demo included)
const MEM_SAVED_SCORES = 0x18bd   // per-player score copies, 6 digits each, P1 at $18BD, P2 at $18C4
const SAVED_SCORE_STRIDE = 7
const MEM_END_OF_WORLD = 0x18cb   // 1 once the landscape stops scrolling at the neutron bomb base
const MEM_PLAYER = 0x18d7         // current player, 1 or 2
const MEM_LIVES = 0x18d8          // spare ships per player (P1, P2). $FF once the last ship is lost
const MEM_PLAYERS = 0x18dc        // number of players, 1 or 2
const MEM_ALIVE = 0x18da          // per-player still-in-the-game flags (P1, P2)
const MEM_TRAINING = 0x18dd       // 1 in training mode (no score, no game over)
const MEM_LAST_KEY = 0x2693       // last key read by the title menu, see KEY_1 / KEY_2
const MEM_RECORDER = 0x5306       // joystick recorder: 2 = demo playback, 1 = recording (1-player game/title), 0 = off

const RECORDER_DEMO = 2
const MAX_LIVES = 9
// The title menu's key scanner ($2694) leaves the key it read here: $FF on the
// title, or the '1' / '2' that started the game. Nothing else calls the scanner
// (only the training stage prompt), so it keeps that key for the whole game.
const KEY_1 = 0x31
const KEY_2 = 0x32

class Penetrator {
  static ultimate = {
    pollIntervalMs: 500,
    memoryRanges: [
      { address: MEM_SCORE, length: SCORE_DIGITS, label: 'Score' },
      { address: MEM_STAGE, length: 1, label: 'Stage' },
      // $18BD-$18DF: saved scores, end-of-world flag, player, lives, alive flags, players, training.
      { address: MEM_SAVED_SCORES, length: 0x23, label: 'Player state' },
      { address: MEM_LAST_KEY, length: 1, label: 'Title menu key' },
      { address: MEM_RECORDER, length: 1, label: 'Demo recorder mode' }
    ]
  }

  static get ultimateMemoryRanges() {
    return this.ultimate.memoryRanges
  }

  constructor({ gameId, user, cheevosSet = { cheevos: [] }, poppedCheevos = [], popCheevo = async () => {}, postScore = async () => ({}) }) {
    this.name = 'Penetrator'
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
    this.stage = 0
    this.reachedBase = false
    this.isGameOver = true
  }

  newGameVars() {
    this.isGameOver = false
    this.score = this.getScore() ?? 0
    this.lives = this.getLives()
    this.stage = this.getStage()
    this.reachedBase = false
    console.log(`${this.name}::Start New Game`, this.score, this.lives)
  }

  // Reads 6 one-digit bytes, least significant first. Returns null if any byte
  // isn't a digit (the score bytes hold junk until the first game starts).
  readDigits(address) {
    let score = 0
    for (let i = SCORE_DIGITS - 1; i >= 0; i--) {
      const digit = this.cpuReadNS(address + i)
      if (digit > 9) return null
      score = score * 10 + digit
    }
    return score
  }

  // The current player's score. In a 2-player game this swaps between players.
  getScore() {
    return this.readDigits(MEM_SCORE)
  }

  // Each player's score is copied to their slot every time they lose a ship, so
  // once the game is over the slots hold every player's final score.
  getSavedScores() {
    const players = this.getPlayers()
    const scores = []
    for (let p = 0; p < players; p++) {
      scores.push(this.readDigits(MEM_SAVED_SCORES + p * SAVED_SCORE_STRIDE) ?? 0)
    }
    return scores
  }

  getPlayers() {
    return this.cpuReadNS(MEM_PLAYERS) === 2 ? 2 : 1
  }

  getPlayer() {
    return this.cpuReadNS(MEM_PLAYER) === 2 ? 2 : 1
  }

  // Spare ships for the current player (2 at the start, so 3 ships in all).
  getLives() {
    const lives = this.cpuReadNS(MEM_LIVES + this.getPlayer() - 1)
    return lives > MAX_LIVES ? 0 : lives
  }

  getStage() {
    return this.cpuReadNS(MEM_STAGE)
  }

  getIsDemo() {
    return this.cpuReadNS(MEM_RECORDER) === RECORDER_DEMO
  }

  getIsTraining() {
    return this.cpuReadNS(MEM_TRAINING) !== 0
  }

  getIsEndOfWorld() {
    return this.cpuReadNS(MEM_END_OF_WORLD) !== 0
  }

  getAllPlayersOut() {
    return this.cpuReadNS(MEM_ALIVE) === 0 && this.cpuReadNS(MEM_ALIVE + 1) === 0
  }

  // A stage is set (1-5) only while flying. The demo also flies, but with the
  // recorder in playback, and training mode never ends, so both are ignored.
  getIsFlying() {
    const stage = this.getStage()
    return stage >= 1 && stage <= 5 && !this.getIsDemo() && !this.getIsTraining()
  }

  newGameCheck() {
    return this.isGameOver && this.getIsFlying() && this.getScore() === 0
  }

  // Destroying the neutron bomb ends the loop: after the fireworks the game sets
  // the stage to 0 for about 15 frames ($4ED0) while it redraws stage 1. The title
  // also has stage 0, but there the menu has read the keyboard, so the last key is
  // no longer the '1' / '2' that started the game.
  getIsBetweenLoops() {
    const key = this.cpuReadNS(MEM_LAST_KEY)
    return this.getStage() === 0 && (key === KEY_1 || key === KEY_2)
  }

  // Losing the last ship clears the player's alive flag, then the game drops back
  // to the title screen, which sets the stage to 0. A slow poll may only see the
  // title (or the demo, after it), so that counts too. Quitting to the title
  // mid-game counts too.
  gameOverCheck() {
    return !this.isGameOver &&
      (this.getAllPlayersOut() || (!this.getIsFlying() && !this.getIsBetweenLoops()))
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
      this.score = Math.max(this.score, ...this.getSavedScores())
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

    // In a 2-player game the score bytes swap to the other player between ships,
    // so keep the best of them as the run's score.
    const currentScore = this.getScore()
    if (currentScore !== null && currentScore > this.score) {
      this.score = currentScore
    }

    const currentLives = this.getLives()
    if (currentLives !== this.lives) {
      this.lives = currentLives
      this.watcher.dispatch('livesChange', { lives: this.lives })
    }

    this.stage = this.getStage()
    if (this.getIsEndOfWorld()) {
      this.reachedBase = true
    }

    this.checkCheevos()
  }

  buildCheevosMap(cheevos, poppedCheevos) {
    return cheevos.map((c) => {
      const hasPopped = poppedCheevos.some((p) => p.achievement._id === c._id)
      let checkFn = () => false

      // No achievements yet: add cases here keyed by camelize(title).
      // this.stage (1-5) and this.reachedBase are tracked for them.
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

export default Penetrator
