// Pembaca dan penulis ZIP kecil untuk file .docx (hanya memakai zlib bawaan Node, tanpa library tambahan).
const zlib = require('zlib');

const MAKS_ISI = 200 * 1024 * 1024;   // batas total setelah dibuka, supaya file rusak tidak menghabiskan memori

function bacaZip(buf) {
  let e = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('bukan zip');
  const out = Object.create(null);
  let pos = buf.readUInt32LE(e + 16); let total = 0;
  for (let k = buf.readUInt16LE(e + 10); k > 0; k--) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) throw new Error('zip rusak');
    const cara = buf.readUInt16LE(pos + 10); const padat = buf.readUInt32LE(pos + 20); const asli = buf.readUInt32LE(pos + 24);
    const n = buf.readUInt16LE(pos + 28); const x = buf.readUInt16LE(pos + 30); const c = buf.readUInt16LE(pos + 32); const lokal = buf.readUInt32LE(pos + 42);
    const nama = buf.toString('utf8', pos + 46, pos + 46 + n).replace(/\\/g, '/');
    pos += 46 + n + x + c;
    if (nama.endsWith('/')) continue;
    total += asli; if (total > MAKS_ISI) throw new Error('isi zip terlalu besar');
    const mulai = lokal + 30 + buf.readUInt16LE(lokal + 26) + buf.readUInt16LE(lokal + 28);
    const data = buf.subarray(mulai, mulai + padat);
    if (cara === 0) out[nama] = Buffer.from(data);
    else if (cara === 8) out[nama] = zlib.inflateRawSync(data, { maxOutputLength: Math.max(1, asli) });
    else throw new Error('kompresi zip tidak didukung');
  }
  return out;
}

const TABEL = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABEL[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

function tulisZip(files) {
  const isi = []; const pusat = []; let pos = 0; let jumlah = 0;
  for (const [nama, data] of Object.entries(files)) {
    const n = Buffer.from(nama, 'utf8'); const padat = zlib.deflateRawSync(data);
    const h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x0800, 2); h.writeUInt16LE(8, 4); h.writeUInt16LE(0, 6); h.writeUInt16LE(0x21, 8);
    h.writeUInt32LE(crc32(data), 10); h.writeUInt32LE(padat.length, 14); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(n.length, 22);
    isi.push(Buffer.from([0x50, 0x4b, 3, 4]), h, n, padat);
    const p = Buffer.alloc(16); p.writeUInt32LE(pos, 12);
    pusat.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), h, Buffer.from(p.subarray(2)), n);
    pos += 30 + n.length + padat.length; jumlah++;
  }
  const dir = Buffer.concat(pusat); const akhir = Buffer.alloc(22);
  akhir.writeUInt32LE(0x06054b50, 0); akhir.writeUInt16LE(jumlah, 8); akhir.writeUInt16LE(jumlah, 10); akhir.writeUInt32LE(dir.length, 12); akhir.writeUInt32LE(pos, 16);
  return Buffer.concat([...isi, dir, akhir]);
}

module.exports = { bacaZip, tulisZip };
