// Memasang blur manual (pixelate) ke screenshot di proses utama, tanpa perlu membuka editor.
// Dipakai setelah replay dan sebelum ekspor, supaya dokumen tidak pernah berisi gambar tanpa blur.
const fs = require('fs');
const os = require('os');
const path = require('path');

const PAGE = `<!DOCTYPE html><html><body><canvas id="c"></canvas><script>
window.renderBlur = (src, rects) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => {
    const c = document.getElementById('c');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    for (const r of rects) {
      const k = 12;
      const tw = Math.max(1, Math.round(r.w / k)); const th = Math.max(1, Math.round(r.h / k));
      const t = document.createElement('canvas'); t.width = tw; t.height = th;
      t.getContext('2d').drawImage(c, r.x, r.y, r.w, r.h, 0, 0, tw, th);
      g.imageSmoothingEnabled = false;
      g.drawImage(t, 0, 0, tw, th, r.x, r.y, r.w, r.h);
      g.imageSmoothingEnabled = true;
      g.fillStyle = 'rgba(200,204,212,.35)'; g.fillRect(r.x, r.y, r.w, r.h);
    }
    resolve(c.toDataURL('image/png'));
  };
  img.onerror = () => reject(new Error('gambar tidak bisa dibaca'));
  img.src = src;
});
</script></body></html>`;

let win = null;
let tmpFile = null;

async function getWindow(BrowserWindow) {
  if (win && !win.isDestroyed()) return win;
  tmpFile = path.join(os.tmpdir(), `juknisia-blur-${process.pid}.html`);
  fs.writeFileSync(tmpFile, PAGE, 'utf8');
  win = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: { offscreen: true, partition: 'cetak' } });
  await win.loadFile(tmpFile);
  return win;
}

// step: langkah dari database (punya shot_path dan redactions). Mengembalikan path gambar hasil blur.
async function renderBlurFile(BrowserWindow, db, step) {
  if (!step || !step.shot_path || !fs.existsSync(step.shot_path)) throw new Error('screenshot tidak ada');
  if (!step.redactions || !step.redactions.length) return '';
  const w = await getWindow(BrowserWindow);
  const src = 'data:image/png;base64,' + fs.readFileSync(step.shot_path).toString('base64');
  const dataUrl = await w.webContents.executeJavaScript(`window.renderBlur(${JSON.stringify(src)}, ${JSON.stringify(step.redactions)})`);
  const out = step.shot_path.replace(/\.png$/i, '') + `-r${Date.now()}.png`;
  fs.writeFileSync(out, Buffer.from(dataUrl.split(',')[1], 'base64'));
  if (step.rendered_path && step.rendered_path !== out && fs.existsSync(step.rendered_path)) fs.unlink(step.rendered_path, () => {});
  db.updateStep(step.id, { rendered_path: out });
  return out;
}

function closeBlurWindow() {
  if (win && !win.isDestroyed()) win.destroy();
  win = null;
  if (tmpFile) fs.unlink(tmpFile, () => {});
}

module.exports = { renderBlurFile, closeBlurWindow };
