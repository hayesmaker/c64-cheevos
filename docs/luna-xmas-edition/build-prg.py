# Builds a single-file Luna XMAS Edition prg from a RAM image taken when the
# Excess crack calls its trainer ($c000), with the trainer and the high-score
# disk saver removed. The game itself is the original $0801 prg (SYS 25282)
# plus data at $C400-$E5FF and the zero page, which a small mover in the unused
# $0F80 gap copies into place before jumping to the game's entry at $62C2.
#
# Usage: get a snapshot of the cracked disk stopped at the trainer, then build:
#   npx -y -p c64-ready@3.3.1 c64-agent 'Luna_XMAS_+3H_[Excess].d64' --frames 6000 \
#     --at 3000:hold=space --at 3020:release=space --break '$c000' --save-snapshot luna.c64
#   python3 build-prg.py luna.c64 luna-xmas-edition.prg
import sys
snap = open(sys.argv[1], 'rb').read()
assert snap[:3] == b'lvl', 'not a c64-ready snapshot'
# Find the 64K RAM block by the game's BASIC line at $0801: 10 SYS25282
stub = snap.find(bytes([0x0c, 0x08, 0x0a, 0x00]) + b'\x9e25282')
assert stub > 0, 'game not found in snapshot'
ram = bytearray(snap[stub - 0x0801:stub - 0x0801 + 0x10000])
out = sys.argv[2]
assert ram[0x62c2:0x62c5] == bytes([0x20, 0x00, 0xc0])   # JSR trainer
assert ram[0x65b4:0x65b7] == bytes([0x20, 0x00, 0xcf])   # JSR high-score saver
ram[0x62c2:0x62c5] = bytes([0x78, 0xa9, 0x7f])           # SEI / LDA #$7F
ram[0x65b4:0x65b7] = bytes([0x8d, 0x57, 0x64])           # STA $6457
assert ram[0x0805:0x080b] == b'\x9e25282'
ram[0x0806:0x080b] = b' 3968'                            # SYS to the mover at $0F80
assert not any(ram[0x0f80:0x1000]) and not any(ram[0x6c0d:0xc000])
# The game expects the zero page the crack's depacker left (the bullet index
# at $2F has to be 0-7, for one), so a copy of it goes at the end of the prg.
mover = bytes([
    0x78,                   # SEI
    0xa9, 0x34, 0x85, 0x01, # LDA #$34 / STA $01 (all RAM)
    0xa2, 0x00,             # LDX #0
    0xbd, 0x0d, 0x6c,       # copy: LDA $6C0D,X
    0x9d, 0x00, 0xc4,       # STA $C400,X
    0xe8, 0xd0, 0xf7,       # INX / BNE copy
    0xee, 0x89, 0x0f,       # INC copy src hi
    0xee, 0x8c, 0x0f,       # INC copy dst hi
    0xad, 0x8c, 0x0f,       # LDA dst hi
    0xc9, 0xe6, 0xd0, 0xea, # CMP #$E6 / BNE copy
    0xa2, 0x02,             # LDX #2
    0xbd, 0x0b, 0x8e,       # zp: LDA $8E0B,X  (zero page image at $8E0D)
    0x95, 0x00,             # STA $00,X
    0xe8, 0xd0, 0xf8,       # INX / BNE zp
    0xa9, 0x00,             # LDA #0
    0xa2, 0xf3,             # LDX #$F3
    0x9d, 0x0c, 0x6c,       # clr1: STA $6C0C,X  ($6C0D-$6CFF)
    0xca, 0xd0, 0xfa,       # DEX / BNE clr1
    0x9d, 0x00, 0x6d,       # clr2: STA $6D00,X  ($6D00-$BFFF)
    0xe8, 0xd0, 0xfa,       # INX / BNE clr2
    0xee, 0xb3, 0x0f,       # INC clr2 hi
    0xac, 0xb3, 0x0f,       # LDY clr2 hi
    0xc0, 0xc0, 0xd0, 0xf0, # CPY #$C0 / BNE clr2
    0xa9, 0x37, 0x85, 0x01, # LDA #$37 / STA $01
    0x4c, 0xc2, 0x62,       # JMP $62C2
])
assert len(mover) == 0x48
ram[0x0f80:0x0f80 + len(mover)] = mover
data = bytes([0x01, 0x08]) + ram[0x0801:0x6c0d] + ram[0xc400:0xe600] + ram[0x02:0x100]
assert 0x0801 + len(data) - 2 == 0x8f0b
open(out, 'wb').write(data)
print(out, len(data), 'bytes, ends at', hex(0x0801 + len(data) - 2))
