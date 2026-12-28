// Menyiapkan profil browser Juknisia: pengelola kata sandi Chrome dimatikan. Tanpa ini Chrome bisa
// memunculkan "Simpan kata sandi?" atau peringatan kata sandi bocor yang menelan klik berikutnya
// (dan pengecekan kebocoran itu menghubungi server Google).
const fs = require('fs');
const path = require('path');

function siapkanProfil(dir) {
  const f = path.join(dir, 'Default', 'Preferences');
  let p = {};
  if (fs.existsSync(f)) { try { p = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return; } }
  p.credentials_enable_service = false;
  p.credentials_enable_autosignin = false;
  p.profile = { ...p.profile, password_manager_enabled: false, password_manager_leak_detection: false };
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(p));
}

module.exports = { siapkanProfil };
