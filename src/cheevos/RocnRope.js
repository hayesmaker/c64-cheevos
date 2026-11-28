import signal from 'signal-js'

// Roc'n Rope runs from an EasyFlash cartridge and keeps banking the cart into
// $8000-$BFFF (16K mode) during play to stream music data. The real score and
// lives live at $A980-$A983, underneath cart ROMH, so any CPU-view read (web
// emulator cpuReadNS, Ultimate DMA readmem) only sees RAM there by luck of
// timing.
//
// Instead we read the HUD. The game draws score and lives as 8x8 digit glyphs
// into sprite data in VIC bank 1 ($4000-$7FFF), which is plain RAM in every
// banking mode the game uses during play. See docs/rocnrope/README.md.

// Lives digit: sprite $6B ($5AC0), byte column 2, sprite rows 0-7.
const HUD_LIVES = 0x5ac2
// Score digits: sprites $6C ($5B00) and $6D ($5B40), byte columns 0-2, sprite rows 10-17.
const HUD_SCORE = 0x5b1e
const HUD_SCORE_DIGIT_OFFSETS = [0x00, 0x01, 0x02, 0x40, 0x41, 0x42]
const HUD_ROW_STRIDE = 3
const GLYPH_ROWS = 8

// Set when the last life is lost; cleared when a new game initialises.
const MEM_GAME_OVER = 0x1e1d

const START_LIVES = 3

// The game's digit font (copied from $FBC6, stored row-major there).
const DIGIT_GLYPHS = [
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
const GLYPH_TO_DIGIT = new Map(DIGIT_GLYPHS.map((glyph, digit) => [glyph.join(','), digit]))

class RocnRope {
  static ultimate = {
    pollIntervalMs: 1000,
    memoryRanges: [
      // $5AC0-$5B7F covers the lives glyph and all six score glyphs in one read.
      { address: 0x5ac0, length: 0xc0, label: 'HUD sprites' },
      { address: MEM_GAME_OVER, length: 1, label: 'Game over' }
    ]
  }

  static get ultimateMemoryRanges() {
    return this.ultimate.memoryRanges
  }

  constructor({
                gameId,
                user,
                cheevosSet = { cheevos: [] },
                poppedCheevos = [],
                popCheevo = async () => {},
                postScore = async () => ({})
              }) {
    this.name = 'RocnRope'
    console.log(`${this.name} - DEV`, gameId)
    this._popCheevo = popCheevo
    this.postScore = postScore
    this.user = user
    this.gameId = gameId
    this.watcher = signal()
    this.resetGameVars()
    this.cheevosSet = cheevosSet
    this.cheevosMap = cheevosSet.cheevos.map((c) => {
      const hasPopped = poppedCheevos.some((p) => {
        return p.achievement._id === c._id
      })
      let checkFn
      return {
        title: c.title,
        message: c.description,
        isPopped: hasPopped,
        check: checkFn || (() => false),
        cheevoId: c._id
      }
    })

    console.log('CheevosMap::', this.cheevosMap)
  }

  resetGameVars() {
    this.score = 0
    this.lives = 0
    this.isGameOver = true
    this.isGameInProgress = false
    this.scoreSubmitted = false
  }

  newGameVars(hud) {
    this.isGameOver = false
    this.isGameInProgress = true
    this.score = hud.score
    this.lives = hud.lives
    this.scoreSubmitted = false
    console.log('Started New Game', this.score, this.lives)
  }

  // Returns the glyph's digit, or null if the 8 bytes don't match the font
  // (HUD not on screen, sprite memory reused, or a read that tore mid-redraw).
  readDigit(address) {
    const rows = []
    for (let row = 0; row < GLYPH_ROWS; row++) {
      rows.push(this.cpuReadNS(address + row * HUD_ROW_STRIDE))
    }
    return GLYPH_TO_DIGIT.get(rows.join(',')) ?? null
  }

  // Returns { score, lives } from the HUD, or null unless every digit decodes.
  readHud() {
    const lives = this.readDigit(HUD_LIVES)
    if (lives === null) return null

    let score = 0
    for (const offset of HUD_SCORE_DIGIT_OFFSETS) {
      const digit = this.readDigit(HUD_SCORE + offset)
      if (digit === null) return null
      score = score * 10 + digit
    }
    return { score, lives }
  }

  getIsGameOverFlag() {
    return this.cpuReadNS(MEM_GAME_OVER) !== 0
  }

  newGameCheck(hud) {
    return this.isGameOver &&
      !this.getIsGameOverFlag() &&
      hud !== null &&
      hud.lives === START_LIVES &&
      hud.score === 0
  }

  // The HUD never redraws lives as 0, so game over comes from the game's flag.
  endGameCheck() {
    return this.isGameInProgress && this.getIsGameOverFlag()
  }

  execute() {
    const hud = this.readHud()

    if (this.newGameCheck(hud)) {
      this.newGameVars(hud)
      this.watcher.dispatch('newGame', {})
    }

    if (this.isGameInProgress && hud) {
      if (hud.lives !== this.lives) {
        this.lives = hud.lives
        console.log(`${this.name}.lives=`, this.lives)
      }
      if (hud.score !== this.score) {
        this.score = hud.score
      }
    }

    if (this.endGameCheck()) {
      this.isGameOver = true
      this.isGameInProgress = false
      if (this.scoreSubmitted) return
      this.scoreSubmitted = true
      this.watcher.dispatch('gameOver', {
        score: this.score
      })
      this.postScore(
        this.gameId,
        this.score,
        this.user.id,
        this.user.username
      ).then(res => {
        console.log('Score posted successfully', res)

        this.watcher.dispatch('cheevo', {
          title: `Score Submit Success`,
          message: `Your score of ${this.score} has been submitted to the ${this.name} Leaderboard!`
        })
      })
    }

    if (this.isGameOver) return

    this.checkCheevos()
  }

  checkCheevos(filter = () => true) {
    this.cheevosMap.forEach(c => {
      if (!filter(c)) return
      if (!c.isPopped && c.check()) {
        c.isPopped = true
        console.log('Pop Cheevo::', c.title, c.message)
        this.popCheevo(c.cheevoId)
      }
    })
  }

  async popCheevo(cId) {
    const res = await this._popCheevo(this.cheevosSet._id, this.user.id, cId)
    console.log('res popCheevo', res)
    this.watcher.dispatch('cheevo', {
      title: res.achievement.title,
      message: res.achievement.description,
      thumbnailUrl: res.thumbnailUrl
    })
  }
}

export default RocnRope
