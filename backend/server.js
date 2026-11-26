const express = require('express');
const cors    = require('cors');
const multer  = require('multer');
const path    = require('path');
const fs      = require('fs');

const app  = express();
const PORT = 3001;

const DATA_FILE   = path.join(__dirname, 'data.json');
const YACHTS_FILE = path.join(__dirname, 'yachts.json');
const UPLOADS_DIR = path.join(__dirname, '..', 'assets');

if (!fs.existsSync(YACHTS_FILE)) fs.writeFileSync(YACHTS_FILE, '{}', 'utf8');

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..')));

// ── Multer: hero image ────────────────────────────────────────────────────
const heroStorage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, UPLOADS_DIR),
  filename: (_, file, cb) => cb(null, 'hero-' + Date.now() + path.extname(file.originalname))
});
const uploadHero = multer({
  storage: heroStorage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_, f, cb) => f.mimetype.startsWith('image/') ? cb(null, true) : cb(new Error('Images only'))
});

// ── Multer: yacht images ──────────────────────────────────────────────────
const yachtStorage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const id  = (req.params.id || 'yacht').replace(/[^a-z0-9-]/gi, '');
    const rnd = Math.random().toString(36).slice(2, 6);
    cb(null, `${id}-${Date.now()}-${rnd}${path.extname(file.originalname)}`);
  }
});
const uploadYacht = multer({
  storage: yachtStorage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_, f, cb) => f.mimetype.startsWith('image/') ? cb(null, true) : cb(new Error('Images only'))
});

// ── GET  /api/content ─────────────────────────────────────────────────────
app.get('/api/content', (req, res) => {
  try   { res.json({ success: true, data: JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) }); }
  catch { res.status(500).json({ success: false, message: 'Could not read data file.' }); }
});

// ── POST /api/content ─────────────────────────────────────────────────────
app.post('/api/content', uploadHero.single('heroImage'), (req, res) => {
  try {
    const d = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (req.body.heroTitle       !== undefined) d.heroTitle       = req.body.heroTitle.trim();
    if (req.body.heroDescription !== undefined) d.heroDescription = req.body.heroDescription.trim();
    if (req.file) d.heroImage = './assets/' + req.file.filename;
    fs.writeFileSync(DATA_FILE, JSON.stringify(d, null, 2), 'utf8');
    res.json({ success: true, data: d });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// ── GET  /api/yachts ──────────────────────────────────────────────────────
app.get('/api/yachts', (req, res) => {
  try   { res.json({ success: true, data: JSON.parse(fs.readFileSync(YACHTS_FILE, 'utf8') || '{}') }); }
  catch { res.json({ success: true, data: {} }); }
});

// ── POST /api/yacht/:id ───────────────────────────────────────────────────
app.post('/api/yacht/:id',
  uploadYacht.fields([
    { name: 'coverImage',    maxCount: 1  },
    { name: 'galleryImages', maxCount: 10 }
  ]),
  (req, res) => {
    try {
      const id = req.params.id;
      let yachts = {};
      try { yachts = JSON.parse(fs.readFileSync(YACHTS_FILE, 'utf8') || '{}'); } catch {}
      if (!yachts[id]) yachts[id] = {};

      if (req.body.name && req.body.name.trim()) yachts[id].name = req.body.name.trim();
      if (req.files?.coverImage?.[0])
        yachts[id].coverImage = './assets/' + req.files.coverImage[0].filename;

      const gallery = [];
      if (yachts[id].coverImage) gallery.push(yachts[id].coverImage);
      (req.files?.galleryImages || []).forEach(f => {
        const p = './assets/' + f.filename;
        if (!gallery.includes(p)) gallery.push(p);
      });
      if (gallery.length) yachts[id].gallery = gallery;

      fs.writeFileSync(YACHTS_FILE, JSON.stringify(yachts, null, 2), 'utf8');
      res.json({ success: true, data: yachts[id] });
    } catch (err) { res.status(500).json({ success: false, message: err.message }); }
  }
);

// ── Start ─────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🚢  Yacht admin backend running at http://localhost:${PORT}`);
  console.log(`   Frontend : http://localhost:${PORT}/index.html`);
  console.log(`   Admin    : http://localhost:${PORT}/admin.html`);
  console.log(`   Hero API : http://localhost:${PORT}/api/content`);
  console.log(`   Fleet API: http://localhost:${PORT}/api/yachts\n`);
});
