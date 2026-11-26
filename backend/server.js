const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const {
  verifyPassword,
  hashPassword,
  signToken,
  verifyToken,
  extractToken,
  setSessionCookie,
  clearSessionCookie,
  checkLoginRateLimit,
  recordFailedLogin,
  clearFailedLogins,
  createRequireAuth
} = require('./auth');

const {
  ROOT_DIR,
  ASSETS_DIR,
  ALLOWED_IMAGE_EXTS,
  slugify,
  normalizeAssetUrl,
  ensureStoreInitialized,
  readState,
  writeState,
  scanAssetsDirectory,
  createBackup,
  collectUsedAssetPaths,
  generateUniqueId
} = require('./cms-store');

const app = express();
const PORT = process.env.PORT || 3001;

ensureStoreInitialized();
const requireAuth = createRequireAuth(readState);

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

// Prevent direct web access to backend source/JSON/secret files
app.use('/backend', (_, res) => {
  res.status(403).json({ success: false, message: 'Forbidden' });
});

app.use(express.static(ROOT_DIR));

// ── Image Signature Validation & Upload Helpers ───────────────────────────
function isValidImageSignature(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buf, 0, 12, 0);
    fs.closeSync(fd);
    if (bytesRead < 4) return false;

    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
    // GIF: GIF8
    if (buf.slice(0, 4).toString('ascii') === 'GIF8') return true;
    // WebP: RIFF....WEBP
    if (bytesRead >= 12 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return true;

    return false;
  } catch {
    return false;
  }
}

function makeSafeFilename(prefix, originalName) {
  const ext = path.extname(originalName || '').toLowerCase();
  const safeExt = ALLOWED_IMAGE_EXTS.has(ext) ? ext : '.jpg';
  const base = slugify(path.basename(originalName || 'image', ext)).slice(0, 32);
  const rand = Math.random().toString(36).slice(2, 6);
  return `${prefix}-${base}-${Date.now()}-${rand}${safeExt}`;
}

function createImageUpload(prefixResolver) {
  const storage = multer.diskStorage({
    destination: (_, __, cb) => {
      if (!fs.existsSync(ASSETS_DIR)) fs.mkdirSync(ASSETS_DIR, { recursive: true });
      cb(null, ASSETS_DIR);
    },
    filename: (req, file, cb) => {
      const prefix = typeof prefixResolver === 'function' ? prefixResolver(req, file) : prefixResolver;
      cb(null, makeSafeFilename(prefix, file.originalname));
    }
  });

  return multer({
    storage,
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      if (file.mimetype && file.mimetype.startsWith('image/') && ALLOWED_IMAGE_EXTS.has(ext)) {
        cb(null, true);
      } else {
        cb(new Error('Only JPG, PNG, WebP, and GIF image files are allowed.'));
      }
    }
  });
}

function validateUploadedFiles(files) {
  const list = Array.isArray(files) ? files : (files ? [files] : []);
  for (const f of list) {
    if (!f || !f.path) continue;
    if (!isValidImageSignature(f.path)) {
      list.forEach(item => { try { fs.unlinkSync(item.path); } catch {} });
      throw new Error(`Invalid or corrupted image file: ${f.originalname}`);
    }
  }
}

function registerUploadedMedia(state, files, folder = 'general') {
  const list = Array.isArray(files) ? files : (files ? [files] : []);
  if (!Array.isArray(state.media)) state.media = [];
  list.forEach(f => {
    if (!f) return;
    state.media.unshift({
      id: `media-${slugify(f.filename)}`,
      filename: f.filename,
      url: `./assets/${f.filename}`,
      folder,
      originalName: f.originalname,
      mimeType: f.mimetype,
      size: f.size,
      uploadedAt: new Date().toISOString()
    });
  });
}

function parseJsonField(val, fallback) {
  if (val === undefined || val === null || val === '') return fallback;
  if (typeof val !== 'string') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

function parseListField(val, fallback = []) {
  if (val === undefined || val === null) return fallback;
  if (Array.isArray(val)) return val.map(v => String(v).trim()).filter(Boolean);
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      const parsed = parseJsonField(trimmed, null);
      if (Array.isArray(parsed)) return parsed.map(v => String(v).trim()).filter(Boolean);
    }
    return trimmed.split(/\r?\n/).map(v => v.trim()).filter(Boolean);
  }
  return fallback;
}

function safeUnlinkAsset(url, state) {
  const norm = normalizeAssetUrl(url);
  if (!norm.startsWith('./assets/')) return false;
  const used = collectUsedAssetPaths(state);
  if (used.has(norm)) return false;
  const filename = path.basename(norm);
  const fullPath = path.resolve(ASSETS_DIR, filename);
  if (!fullPath.startsWith(path.resolve(ASSETS_DIR) + path.sep)) return false;
  if (fs.existsSync(fullPath)) {
    fs.unlinkSync(fullPath);
    state.media = (state.media || []).filter(m => m.filename !== filename);
    return true;
  }
  return false;
}

const uploadHero = createImageUpload('hero');
const uploadCategory = createImageUpload('cat');
const uploadYacht = createImageUpload(req => `yacht-${slugify(req.params.id || req.body.name || 'fleet').slice(0, 16)}`);
const uploadMedia = createImageUpload('media');

// ── AUTHENTICATION ROUTES ─────────────────────────────────────────────────
app.post('/api/auth/login', (req, res) => {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const rate = checkLoginRateLimit(ip);
  if (!rate.allowed) {
    return res.status(429).json({
      success: false,
      message: `Too many login attempts. Try again in ${rate.waitSec} seconds.`
    });
  }

  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  if (!username || !password) {
    return res.status(400).json({ success: false, message: 'Username and password are required.' });
  }

  const state = readState();
  const validUser = state.admin && state.admin.username === username;
  const validPass = validUser && verifyPassword(password, state.admin.passwordHash);

  if (!validUser || !validPass) {
    recordFailedLogin(ip);
    return res.status(401).json({ success: false, message: 'Invalid username or password.' });
  }

  clearFailedLogins(ip);
  const token = signToken({
    username: state.admin.username,
    tokenVersion: state.admin.tokenVersion || 1
  });
  setSessionCookie(res, token);
  res.json({
    success: true,
    user: { username: state.admin.username },
    token
  });
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(res);
  res.json({ success: true, message: 'Logged out.' });
});

app.get('/api/auth/me', (req, res) => {
  const token = extractToken(req);
  const payload = verifyToken(token);
  if (!payload || !payload.username) {
    return res.status(401).json({ success: false, message: 'Not authenticated.' });
  }
  const state = readState();
  if (!state.admin || state.admin.username !== payload.username || payload.tokenVersion !== (state.admin.tokenVersion || 1)) {
    return res.status(401).json({ success: false, message: 'Session expired.' });
  }
  res.json({ success: true, user: { username: state.admin.username } });
});

app.post('/api/auth/change-password', requireAuth, (req, res) => {
  const currentPassword = String(req.body.currentPassword || '');
  const newPassword = String(req.body.newPassword || '');
  const newUsername = req.body.username ? String(req.body.username).trim() : null;

  if (newPassword.length < 8) {
    return res.status(400).json({ success: false, message: 'New password must be at least 8 characters.' });
  }

  const state = readState();
  if (!verifyPassword(currentPassword, state.admin.passwordHash)) {
    return res.status(400).json({ success: false, message: 'Current password is incorrect.' });
  }

  if (newUsername && newUsername.length >= 3) {
    state.admin.username = newUsername;
  }
  state.admin.passwordHash = hashPassword(newPassword);
  state.admin.tokenVersion = (state.admin.tokenVersion || 1) + 1;
  state.admin.updatedAt = new Date().toISOString();
  writeState(state);

  const token = signToken({
    username: state.admin.username,
    tokenVersion: state.admin.tokenVersion
  });
  setSessionCookie(res, token);
  res.json({ success: true, message: 'Credentials updated successfully.', user: { username: state.admin.username }, token });
});

// ── PUBLIC READ ROUTES (Dynamic Website Synchronization) ──────────────────
app.get('/api/site', (req, res) => {
  try {
    const state = readState();
    const categories = (state.categories || [])
      .filter(c => c.enabled !== false)
      .sort((a, b) => (a.order || 0) - (b.order || 0));

    const enabledCategoryIds = new Set(categories.map(c => c.id));
    const catById = new Map(categories.map(c => [c.id, c]));

    const yachts = (state.yachts || [])
      .filter(y => y.active !== false && enabledCategoryIds.has(y.categoryId))
      .sort((a, b) => (a.order || 0) - (b.order || 0))
      .map(y => {
        const cat = catById.get(y.categoryId);
        return {
          ...y,
          category: cat ? cat.name : y.category,
          categorySlug: cat ? cat.slug : y.categorySlug
        };
      });

    res.json({
      success: true,
      data: {
        hero: state.hero,
        categories: categories.map(c => ({
          ...c,
          yachtCount: yachts.filter(y => y.categoryId === c.id).length
        })),
        yachts,
        content: state.content
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to load site data.' });
  }
});

app.get('/api/categories', (req, res) => {
  const state = readState();
  const categories = (state.categories || [])
    .filter(c => c.enabled !== false)
    .sort((a, b) => (a.order || 0) - (b.order || 0));
  const activeYachts = (state.yachts || []).filter(y => y.active !== false);

  res.json({
    success: true,
    data: categories.map(c => ({
      ...c,
      yachtCount: activeYachts.filter(y => y.categoryId === c.id).length
    }))
  });
});

// Backward-compatible hero endpoint
app.get('/api/content', (req, res) => {
  try {
    const state = readState();
    res.json({
      success: true,
      data: {
        heroTitle: state.hero.title,
        heroSubtitle: state.hero.subtitle,
        heroDescription: state.hero.description,
        heroImage: state.hero.backgroundImage,
        imagePosition: state.hero.imagePosition,
        ctaText: state.hero.ctaText,
        ctaUrl: state.hero.ctaUrl,
        enabled: state.hero.enabled !== false
      }
    });
  } catch {
    res.status(500).json({ success: false, message: 'Could not read content.' });
  }
});

// Backward-compatible + enriched yachts endpoint
app.get('/api/yachts', (req, res) => {
  try {
    const state = readState();
    const enabledCatIds = new Set((state.categories || []).filter(c => c.enabled !== false).map(c => c.id));
    const list = (state.yachts || [])
      .filter(y => y.active !== false && enabledCatIds.has(y.categoryId))
      .sort((a, b) => (a.order || 0) - (b.order || 0));
    const map = {};
    list.forEach(y => { map[y.id] = y; });
    res.json({ success: true, data: map, list });
  } catch {
    res.status(500).json({ success: false, message: 'Could not load yachts.' });
  }
});

// ── ADMIN DASHBOARD OVERVIEW & STATE ──────────────────────────────────────
app.get('/api/admin/dashboard', requireAuth, (req, res) => {
  const state = readState();
  const yachts = state.yachts || [];
  const categories = (state.categories || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
  const activeYachts = yachts.filter(y => y.active !== false);
  const inactiveYachts = yachts.filter(y => y.active === false);
  const recentYachts = yachts
    .slice()
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
    .slice(0, 6);

  const categoryBreakdown = categories.map(c => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    enabled: c.enabled !== false,
    count: yachts.filter(y => y.categoryId === c.id).length,
    activeCount: activeYachts.filter(y => y.categoryId === c.id).length
  }));

  res.json({
    success: true,
    data: {
      stats: {
        totalYachts: yachts.length,
        activeYachts: activeYachts.length,
        inactiveYachts: inactiveYachts.length,
        totalCategories: categories.length,
        enabledCategories: categories.filter(c => c.enabled !== false).length,
        totalMedia: (state.media || []).length
      },
      recentYachts,
      categoryBreakdown
    }
  });
});

app.get('/api/admin/state', requireAuth, (req, res) => {
  const state = readState();
  const safeState = {
    hero: state.hero,
    categories: (state.categories || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0)),
    yachts: (state.yachts || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0)),
    content: state.content,
    media: state.media || []
  };
  res.json({ success: true, data: safeState });
});

// ── CATEGORIES CRUD (Protected) ───────────────────────────────────────────
app.get('/api/admin/categories', requireAuth, (req, res) => {
  const state = readState();
  const yachts = state.yachts || [];
  const categories = (state.categories || [])
    .slice()
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .map(c => ({
      ...c,
      yachtCount: yachts.filter(y => y.categoryId === c.id).length
    }));
  res.json({ success: true, data: categories });
});

app.post('/api/admin/categories', requireAuth, uploadCategory.single('image'), (req, res) => {
  try {
    if (req.file) validateUploadedFiles([req.file]);
    const state = readState();
    const name = String(req.body.name || '').trim();
    if (!name) {
      if (req.file) try { fs.unlinkSync(req.file.path); } catch {}
      return res.status(400).json({ success: false, message: 'Category name is required.' });
    }

    const slug = slugify(req.body.slug || name);
    const duplicate = (state.categories || []).find(
      c => c.name.toLowerCase() === name.toLowerCase() || c.slug === slug
    );
    if (duplicate) {
      if (req.file) try { fs.unlinkSync(req.file.path); } catch {}
      return res.status(409).json({ success: false, message: `Category "${duplicate.name}" already exists.` });
    }

    const now = new Date().toISOString();
    const existingIds = new Set((state.categories || []).map(c => c.id));
    let id = `cat-${slug}`;
    if (existingIds.has(id)) id = generateUniqueId('cat', existingIds);

    const imageUrl = req.file
      ? `./assets/${req.file.filename}`
      : normalizeAssetUrl(req.body.imageUrl || './assets/kochi-yacht-sunset.jpg');

    if (req.file) registerUploadedMedia(state, [req.file], 'categories');

    const maxOrder = (state.categories || []).reduce((m, c) => Math.max(m, c.order || 0), 0);
    const newCat = {
      id,
      name,
      slug,
      description: String(req.body.description || '').trim(),
      image: imageUrl,
      order: req.body.order !== undefined && req.body.order !== '' ? Number(req.body.order) : maxOrder + 1,
      enabled: req.body.enabled === undefined ? true : (req.body.enabled === true || req.body.enabled === 'true'),
      createdAt: now,
      updatedAt: now
    };

    state.categories.push(newCat);
    writeState(state);
    res.status(201).json({ success: true, data: { ...newCat, yachtCount: 0 } });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.put('/api/admin/categories/reorder', requireAuth, (req, res) => {
  const orderedIds = Array.isArray(req.body.orderedIds) ? req.body.orderedIds : [];
  if (!orderedIds.length) {
    return res.status(400).json({ success: false, message: 'orderedIds array is required.' });
  }
  const state = readState();
  const orderMap = new Map(orderedIds.map((id, idx) => [id, idx + 1]));
  let nextFallback = orderedIds.length + 1;
  state.categories.forEach(c => {
    c.order = orderMap.has(c.id) ? orderMap.get(c.id) : nextFallback++;
  });
  state.categories.sort((a, b) => a.order - b.order);
  writeState(state);
  res.json({ success: true, data: state.categories });
});

app.put('/api/admin/categories/:id', requireAuth, uploadCategory.single('image'), (req, res) => {
  try {
    if (req.file) validateUploadedFiles([req.file]);
    const state = readState();
    const cat = (state.categories || []).find(c => c.id === req.params.id);
    if (!cat) {
      if (req.file) try { fs.unlinkSync(req.file.path); } catch {}
      return res.status(404).json({ success: false, message: 'Category not found.' });
    }

    const nextName = req.body.name !== undefined ? String(req.body.name).trim() : cat.name;
    if (!nextName) {
      if (req.file) try { fs.unlinkSync(req.file.path); } catch {}
      return res.status(400).json({ success: false, message: 'Category name cannot be empty.' });
    }
    const nextSlug = req.body.slug ? slugify(req.body.slug) : (req.body.name !== undefined ? slugify(nextName) : cat.slug);

    const conflict = state.categories.find(
      c => c.id !== cat.id && (c.name.toLowerCase() === nextName.toLowerCase() || c.slug === nextSlug)
    );
    if (conflict) {
      if (req.file) try { fs.unlinkSync(req.file.path); } catch {}
      return res.status(409).json({ success: false, message: `Another category "${conflict.name}" already uses that name/slug.` });
    }

    cat.name = nextName;
    cat.slug = nextSlug;
    if (req.body.description !== undefined) cat.description = String(req.body.description).trim();
    if (req.body.order !== undefined && req.body.order !== '') cat.order = Number(req.body.order);
    if (req.body.enabled !== undefined) cat.enabled = (req.body.enabled === true || req.body.enabled === 'true');
    if (req.file) {
      cat.image = `./assets/${req.file.filename}`;
      registerUploadedMedia(state, [req.file], 'categories');
    } else if (req.body.imageUrl) {
      cat.image = normalizeAssetUrl(req.body.imageUrl);
    }
    cat.updatedAt = new Date().toISOString();

    // Propagate updated category name/slug to all assigned yachts
    (state.yachts || []).forEach(y => {
      if (y.categoryId === cat.id) {
        y.category = cat.name;
        y.categorySlug = cat.slug;
      }
    });

    writeState(state);
    const yachtCount = (state.yachts || []).filter(y => y.categoryId === cat.id).length;
    res.json({ success: true, data: { ...cat, yachtCount } });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.delete('/api/admin/categories/:id', requireAuth, (req, res) => {
  const state = readState();
  const idx = (state.categories || []).findIndex(c => c.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: 'Category not found.' });
  }
  const cat = state.categories[idx];
  const associated = (state.yachts || []).filter(y => y.categoryId === cat.id);
  const mode = String(req.query.mode || req.body?.mode || '');
  const targetCategoryId = String(req.query.targetCategoryId || req.body?.targetCategoryId || '');

  if (associated.length > 0 && !mode) {
    return res.status(409).json({
      success: false,
      requiresResolution: true,
      message: `Category "${cat.name}" contains ${associated.length} yacht(s). Choose to reassign them or delete them.`,
      yachtCount: associated.length,
      yachts: associated.map(y => ({ id: y.id, name: y.name }))
    });
  }

  if (associated.length > 0) {
    if (mode === 'reassign') {
      const target = state.categories.find(c => c.id === targetCategoryId && c.id !== cat.id);
      if (!target) {
        return res.status(400).json({ success: false, message: 'A valid target category is required to reassign yachts.' });
      }
      state.yachts.forEach(y => {
        if (y.categoryId === cat.id) {
          y.categoryId = target.id;
          y.category = target.name;
          y.categorySlug = target.slug;
          y.updatedAt = new Date().toISOString();
        }
      });
    } else if (mode === 'delete_yachts') {
      createBackup(`before-delete-cat-${cat.slug}`);
      state.yachts = state.yachts.filter(y => y.categoryId !== cat.id);
    } else {
      return res.status(400).json({ success: false, message: 'Invalid deletion mode.' });
    }
  }

  state.categories.splice(idx, 1);
  writeState(state);
  res.json({ success: true, message: `Category "${cat.name}" deleted.` });
});

// ── YACHTS / FLEET CRUD (Protected) ───────────────────────────────────────
app.get('/api/admin/yachts', requireAuth, (req, res) => {
  const state = readState();
  let list = (state.yachts || []).slice();
  const { search, categoryId, status, sort } = req.query;

  if (search) {
    const q = String(search).toLowerCase().trim();
    list = list.filter(y =>
      y.name.toLowerCase().includes(q) ||
      (y.description || '').toLowerCase().includes(q) ||
      (y.category || '').toLowerCase().includes(q)
    );
  }
  if (categoryId && categoryId !== 'all') {
    list = list.filter(y => y.categoryId === categoryId);
  }
  if (status === 'active') {
    list = list.filter(y => y.active !== false);
  } else if (status === 'inactive') {
    list = list.filter(y => y.active === false);
  }

  if (sort === 'price_asc') list.sort((a, b) => (a.priceINR || 0) - (b.priceINR || 0));
  else if (sort === 'price_desc') list.sort((a, b) => (b.priceINR || 0) - (a.priceINR || 0));
  else if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
  else if (sort === 'newest') list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  else list.sort((a, b) => (a.order || 0) - (b.order || 0));

  res.json({ success: true, data: list });
});

const yachtUploadFields = uploadYacht.fields([
  { name: 'coverImage', maxCount: 1 },
  { name: 'galleryImages', maxCount: 15 }
]);

app.post('/api/admin/yachts', requireAuth, yachtUploadFields, (req, res) => {
  try {
    const allFiles = [...(req.files?.coverImage || []), ...(req.files?.galleryImages || [])];
    validateUploadedFiles(allFiles);

    const state = readState();
    const name = String(req.body.name || '').trim();
    if (!name) {
      allFiles.forEach(f => { try { fs.unlinkSync(f.path); } catch {} });
      return res.status(400).json({ success: false, message: 'Yacht name is required.' });
    }

    const dup = (state.yachts || []).find(y => y.name.toLowerCase() === name.toLowerCase());
    if (dup) {
      allFiles.forEach(f => { try { fs.unlinkSync(f.path); } catch {} });
      return res.status(409).json({ success: false, message: `A yacht named "${dup.name}" already exists.` });
    }

    const cat = (state.categories || []).find(c => c.id === req.body.categoryId || c.slug === req.body.categorySlug) || state.categories[0];
    if (!cat) {
      allFiles.forEach(f => { try { fs.unlinkSync(f.path); } catch {} });
      return res.status(400).json({ success: false, message: 'Create a category before adding a yacht.' });
    }

    const existingIds = new Set((state.yachts || []).map(y => y.id));
    const id = generateUniqueId('yacht', existingIds);

    const uploadedGallery = (req.files?.galleryImages || []).map(f => `./assets/${f.filename}`);
    const existingGallery = parseListField(req.body.existingGallery).map(normalizeAssetUrl);
    let coverImage = req.files?.coverImage?.[0]
      ? `./assets/${req.files.coverImage[0].filename}`
      : normalizeAssetUrl(req.body.coverImageUrl || existingGallery[0] || uploadedGallery[0] || './assets/kochi-yacht-sunset.jpg');

    const gallery = Array.from(new Set([coverImage, ...existingGallery, ...uploadedGallery].filter(Boolean)));
    registerUploadedMedia(state, allFiles, 'yachts');

    const guestCapacity = Math.max(1, Number(req.body.guestCapacity) || 12);
    const lengthRaw = String(req.body.length || '20 m').trim();
    const priceINR = Math.max(0, Number(req.body.priceINR) || 25000);
    const features = parseListField(req.body.features);
    const amenities = parseListField(req.body.amenities);
    const specs = parseJsonField(req.body.specifications, {});
    const maxOrder = (state.yachts || []).reduce((m, y) => Math.max(m, y.order || 0), 0);
    const now = new Date().toISOString();

    const yacht = {
      id,
      name,
      categoryId: cat.id,
      categorySlug: cat.slug,
      category: cat.name,
      description: String(req.body.description || '').trim(),
      coverImage,
      gallery,
      length: lengthRaw,
      guestCapacity,
      guests: `${guestCapacity} guests`,
      priceINR,
      photosCount: Number(req.body.photosCount) || Math.max(gallery.length, 12),
      speed: String(req.body.speed || specs.speed || '22 Knots').trim(),
      cabins: String(req.body.cabins || specs.cabins || '2 Luxury Staterooms').trim(),
      bathrooms: String(req.body.bathrooms || specs.bathrooms || '2 En-suite Bathrooms').trim(),
      berth: String(req.body.berth || specs.berth || 'Dubai Harbour Yacht Club').trim(),
      features,
      amenities: amenities.length ? amenities : (state.content?.yachtFeatures || []),
      specifications: {
        length: lengthRaw,
        capacity: `${guestCapacity} Guests`,
        speed: String(req.body.speed || specs.speed || '22 Knots').trim(),
        cabins: String(req.body.cabins || specs.cabins || '2 Luxury Staterooms').trim(),
        ...specs
      },
      order: req.body.order !== undefined && req.body.order !== '' ? Number(req.body.order) : maxOrder + 1,
      active: req.body.active === undefined ? true : (req.body.active === true || req.body.active === 'true'),
      createdAt: now,
      updatedAt: now
    };

    state.yachts.push(yacht);
    writeState(state);
    res.status(201).json({ success: true, data: yacht });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.put('/api/admin/yachts/reorder', requireAuth, (req, res) => {
  const orderedIds = Array.isArray(req.body.orderedIds) ? req.body.orderedIds : [];
  if (!orderedIds.length) {
    return res.status(400).json({ success: false, message: 'orderedIds array is required.' });
  }
  const state = readState();
  const orderMap = new Map(orderedIds.map((id, idx) => [id, idx + 1]));
  let nextFallback = orderedIds.length + 1;
  state.yachts.forEach(y => {
    y.order = orderMap.has(y.id) ? orderMap.get(y.id) : nextFallback++;
  });
  state.yachts.sort((a, b) => a.order - b.order);
  writeState(state);
  res.json({ success: true, data: state.yachts });
});

app.put('/api/admin/yachts/:id', requireAuth, yachtUploadFields, (req, res) => {
  try {
    const allFiles = [...(req.files?.coverImage || []), ...(req.files?.galleryImages || [])];
    validateUploadedFiles(allFiles);

    const state = readState();
    const yacht = (state.yachts || []).find(y => y.id === req.params.id);
    if (!yacht) {
      allFiles.forEach(f => { try { fs.unlinkSync(f.path); } catch {} });
      return res.status(404).json({ success: false, message: 'Yacht not found.' });
    }

    if (req.body.name !== undefined) {
      const nextName = String(req.body.name).trim();
      if (!nextName) {
        allFiles.forEach(f => { try { fs.unlinkSync(f.path); } catch {} });
        return res.status(400).json({ success: false, message: 'Yacht name cannot be empty.' });
      }
      const dup = state.yachts.find(y => y.id !== yacht.id && y.name.toLowerCase() === nextName.toLowerCase());
      if (dup) {
        allFiles.forEach(f => { try { fs.unlinkSync(f.path); } catch {} });
        return res.status(409).json({ success: false, message: `Another yacht named "${dup.name}" already exists.` });
      }
      yacht.name = nextName;
    }

    if (req.body.categoryId || req.body.categorySlug) {
      const cat = state.categories.find(c => c.id === req.body.categoryId || c.slug === req.body.categorySlug);
      if (cat) {
        yacht.categoryId = cat.id;
        yacht.categorySlug = cat.slug;
        yacht.category = cat.name;
      }
    }

    if (req.body.description !== undefined) yacht.description = String(req.body.description).trim();
    if (req.body.length !== undefined) yacht.length = String(req.body.length).trim();
    if (req.body.guestCapacity !== undefined && req.body.guestCapacity !== '') {
      yacht.guestCapacity = Math.max(1, Number(req.body.guestCapacity));
      yacht.guests = `${yacht.guestCapacity} guests`;
    }
    if (req.body.priceINR !== undefined && req.body.priceINR !== '') {
      yacht.priceINR = Math.max(0, Number(req.body.priceINR));
    }
    if (req.body.speed !== undefined) yacht.speed = String(req.body.speed).trim();
    if (req.body.cabins !== undefined) yacht.cabins = String(req.body.cabins).trim();
    if (req.body.bathrooms !== undefined) yacht.bathrooms = String(req.body.bathrooms).trim();
    if (req.body.berth !== undefined) yacht.berth = String(req.body.berth).trim();
    if (req.body.order !== undefined && req.body.order !== '') yacht.order = Number(req.body.order);
    if (req.body.active !== undefined) yacht.active = (req.body.active === true || req.body.active === 'true');
    if (req.body.features !== undefined) yacht.features = parseListField(req.body.features);
    if (req.body.amenities !== undefined) yacht.amenities = parseListField(req.body.amenities);

    const extraSpecs = parseJsonField(req.body.specifications, null);
    yacht.specifications = {
      ...(yacht.specifications || {}),
      ...(extraSpecs || {}),
      length: yacht.length,
      capacity: `${yacht.guestCapacity} Guests`,
      speed: yacht.speed || yacht.specifications?.speed || '22 Knots',
      cabins: yacht.cabins || yacht.specifications?.cabins || '2 Luxury Staterooms'
    };

    if (req.files?.coverImage?.[0]) {
      yacht.coverImage = `./assets/${req.files.coverImage[0].filename}`;
    } else if (req.body.coverImageUrl) {
      yacht.coverImage = normalizeAssetUrl(req.body.coverImageUrl);
    }

    const uploadedGallery = (req.files?.galleryImages || []).map(f => `./assets/${f.filename}`);
    let baseGallery = yacht.gallery || [];
    if (req.body.existingGallery !== undefined) {
      baseGallery = parseListField(req.body.existingGallery).map(normalizeAssetUrl);
    }
    const mergedGallery = Array.from(new Set([...baseGallery, ...uploadedGallery].filter(Boolean)));
    if (yacht.coverImage && !mergedGallery.includes(yacht.coverImage)) {
      mergedGallery.unshift(yacht.coverImage);
    }
    yacht.gallery = mergedGallery.length ? mergedGallery : [yacht.coverImage];
    yacht.photosCount = Math.max(Number(req.body.photosCount) || yacht.photosCount || 12, yacht.gallery.length);

    registerUploadedMedia(state, allFiles, 'yachts');
    yacht.updatedAt = new Date().toISOString();
    writeState(state);
    res.json({ success: true, data: yacht });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.post('/api/admin/yachts/:id/duplicate', requireAuth, (req, res) => {
  const state = readState();
  const source = (state.yachts || []).find(y => y.id === req.params.id);
  if (!source) {
    return res.status(404).json({ success: false, message: 'Yacht not found.' });
  }
  const existingIds = new Set(state.yachts.map(y => y.id));
  const id = generateUniqueId('yacht', existingIds);

  let copyName = `${source.name} (Copy)`;
  let counter = 2;
  while (state.yachts.some(y => y.name.toLowerCase() === copyName.toLowerCase())) {
    copyName = `${source.name} (Copy ${counter++})`;
  }

  const now = new Date().toISOString();
  const maxOrder = state.yachts.reduce((m, y) => Math.max(m, y.order || 0), 0);
  const duplicated = {
    ...JSON.parse(JSON.stringify(source)),
    id,
    name: copyName,
    order: maxOrder + 1,
    active: false,
    createdAt: now,
    updatedAt: now
  };
  state.yachts.push(duplicated);
  writeState(state);
  res.status(201).json({ success: true, data: duplicated });
});

app.delete('/api/admin/yachts/:id', requireAuth, (req, res) => {
  const state = readState();
  const idx = (state.yachts || []).findIndex(y => y.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: 'Yacht not found.' });
  }
  const [removed] = state.yachts.splice(idx, 1);
  const cleanupImages = req.query.cleanupImages === 'true';
  const candidateImages = [removed.coverImage, ...(removed.gallery || [])];
  writeState(state);

  const deletedFiles = [];
  if (cleanupImages) {
    const freshState = readState();
    candidateImages.forEach(img => {
      if (safeUnlinkAsset(img, freshState)) {
        deletedFiles.push(img);
      }
    });
    if (deletedFiles.length) writeState(freshState);
  }

  res.json({ success: true, message: `Yacht "${removed.name}" deleted.`, deletedFiles });
});

// ── HERO MANAGEMENT (Protected) ───────────────────────────────────────────
app.put('/api/admin/hero', requireAuth, uploadHero.single('backgroundImage'), (req, res) => {
  try {
    if (req.file) validateUploadedFiles([req.file]);
    const state = readState();
    const h = state.hero;

    if (req.body.enabled !== undefined) h.enabled = (req.body.enabled === true || req.body.enabled === 'true');
    if (req.body.title !== undefined) h.title = String(req.body.title).trim();
    if (req.body.subtitle !== undefined) h.subtitle = String(req.body.subtitle).trim();
    if (req.body.description !== undefined) h.description = String(req.body.description).trim();
    if (req.body.imagePosition !== undefined) h.imagePosition = String(req.body.imagePosition).trim();
    if (req.body.ctaText !== undefined) h.ctaText = String(req.body.ctaText).trim();
    if (req.body.ctaUrl !== undefined) h.ctaUrl = String(req.body.ctaUrl).trim();
    if (req.body.secondaryCtaText !== undefined) h.secondaryCtaText = String(req.body.secondaryCtaText).trim();
    if (req.body.secondaryCtaUrl !== undefined) h.secondaryCtaUrl = String(req.body.secondaryCtaUrl).trim();
    if (req.body.features !== undefined) h.features = parseListField(req.body.features);

    if (req.file) {
      h.backgroundImage = `./assets/${req.file.filename}`;
      registerUploadedMedia(state, [req.file], 'hero');
    } else if (req.body.backgroundImageUrl) {
      h.backgroundImage = normalizeAssetUrl(req.body.backgroundImageUrl);
    }

    writeState(state);
    res.json({ success: true, data: h });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Protected legacy endpoints (kept compatible if old scripts call them with auth)
app.post('/api/content', requireAuth, uploadHero.single('heroImage'), (req, res) => {
  try {
    if (req.file) validateUploadedFiles([req.file]);
    const state = readState();
    if (req.body.heroTitle !== undefined) state.hero.title = String(req.body.heroTitle).trim();
    if (req.body.heroDescription !== undefined) state.hero.description = String(req.body.heroDescription).trim();
    if (req.file) {
      state.hero.backgroundImage = `./assets/${req.file.filename}`;
      registerUploadedMedia(state, [req.file], 'hero');
    }
    writeState(state);
    res.json({
      success: true,
      data: {
        heroTitle: state.hero.title,
        heroDescription: state.hero.description,
        heroImage: state.hero.backgroundImage
      }
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.post('/api/yacht/:id', requireAuth, yachtUploadFields, (req, res) => {
  try {
    const allFiles = [...(req.files?.coverImage || []), ...(req.files?.galleryImages || [])];
    validateUploadedFiles(allFiles);
    const state = readState();
    const yacht = (state.yachts || []).find(y => y.id === req.params.id);
    if (!yacht) {
      allFiles.forEach(f => { try { fs.unlinkSync(f.path); } catch {} });
      return res.status(404).json({ success: false, message: 'Yacht not found.' });
    }
    if (req.body.name && req.body.name.trim()) yacht.name = req.body.name.trim();
    if (req.files?.coverImage?.[0]) yacht.coverImage = `./assets/${req.files.coverImage[0].filename}`;
    const uploaded = (req.files?.galleryImages || []).map(f => `./assets/${f.filename}`);
    if (uploaded.length || req.files?.coverImage?.[0]) {
      yacht.gallery = Array.from(new Set([yacht.coverImage, ...uploaded]));
    }
    registerUploadedMedia(state, allFiles, 'yachts');
    yacht.updatedAt = new Date().toISOString();
    writeState(state);
    res.json({ success: true, data: yacht });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// ── WEBSITE CONTENT & SETTINGS (Protected) ────────────────────────────────
const VALID_CONTENT_SECTIONS = new Set([
  'seo', 'whyChooseUs', 'about', 'services', 'yachtFeatures',
  'vipBanner', 'reviews', 'faqs', 'marinas', 'contact', 'footer'
]);

app.put('/api/admin/content/:section', requireAuth, (req, res) => {
  const { section } = req.params;
  if (!VALID_CONTENT_SECTIONS.has(section)) {
    return res.status(400).json({ success: false, message: `Unknown content section: ${section}` });
  }
  const state = readState();
  const payload = req.body.data !== undefined ? req.body.data : req.body;
  if (payload === undefined || payload === null) {
    return res.status(400).json({ success: false, message: 'Content payload is required.' });
  }
  state.content[section] = payload;
  writeState(state);
  res.json({ success: true, data: state.content[section] });
});

// ── MEDIA MANAGER (Protected) ─────────────────────────────────────────────
app.get('/api/admin/media', requireAuth, (req, res) => {
  const state = readState();
  const usedMap = new Map();
  const trackUsage = (url, label) => {
    const norm = normalizeAssetUrl(url);
    if (!norm.startsWith('./assets/')) return;
    if (!usedMap.has(norm)) usedMap.set(norm, []);
    usedMap.get(norm).push(label);
  };

  trackUsage(state.hero?.backgroundImage, 'Hero Section');
  trackUsage(state.content?.seo?.ogImage, 'SEO OG Image');
  trackUsage(state.content?.vipBanner?.backgroundImage, 'VIP Banner');
  trackUsage(state.content?.footer?.brandLogo, 'Brand Logo');
  (state.content?.about?.cards || []).forEach((c, i) => trackUsage(c.image, `About Card #${i + 1}`));
  (state.categories || []).forEach(c => trackUsage(c.image, `Category: ${c.name}`));
  (state.yachts || []).forEach(y => {
    trackUsage(y.coverImage, `Yacht Cover: ${y.name}`);
    (y.gallery || []).forEach(g => trackUsage(g, `Yacht Gallery: ${y.name}`));
  });

  const media = scanAssetsDirectory(state.media || []).map(item => {
    const usedBy = Array.from(new Set(usedMap.get(item.url) || []));
    return { ...item, inUse: usedBy.length > 0, usedBy };
  });

  res.json({ success: true, data: media });
});

app.post('/api/admin/media/upload', requireAuth, uploadMedia.array('images', 20), (req, res) => {
  try {
    const files = req.files || [];
    if (!files.length) {
      return res.status(400).json({ success: false, message: 'No image files uploaded.' });
    }
    validateUploadedFiles(files);
    const folder = slugify(req.body.folder || 'general');
    const state = readState();
    registerUploadedMedia(state, files, folder);
    writeState(state);
    res.status(201).json({
      success: true,
      data: files.map(f => ({
        filename: f.filename,
        url: `./assets/${f.filename}`,
        folder,
        size: f.size,
        mimeType: f.mimetype
      }))
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.post('/api/admin/media/replace/:filename', requireAuth, uploadMedia.single('image'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Replacement image file is required.' });
    }
    validateUploadedFiles([req.file]);
    const targetName = path.basename(req.params.filename);
    const targetPath = path.resolve(ASSETS_DIR, targetName);
    if (!targetPath.startsWith(path.resolve(ASSETS_DIR) + path.sep) || !fs.existsSync(targetPath)) {
      try { fs.unlinkSync(req.file.path); } catch {}
      return res.status(404).json({ success: false, message: 'Target media file not found.' });
    }

    fs.copyFileSync(req.file.path, targetPath);
    fs.unlinkSync(req.file.path);

    const state = readState();
    const stat = fs.statSync(targetPath);
    const existing = (state.media || []).find(m => m.filename === targetName);
    if (existing) {
      existing.size = stat.size;
      existing.uploadedAt = new Date().toISOString();
    }
    writeState(state);
    res.json({ success: true, message: `Replaced ${targetName}.`, data: { filename: targetName, url: `./assets/${targetName}`, size: stat.size } });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.patch('/api/admin/media/:filename', requireAuth, (req, res) => {
  const filename = path.basename(req.params.filename);
  const state = readState();
  const item = (state.media || []).find(m => m.filename === filename);
  if (!item) {
    return res.status(404).json({ success: false, message: 'Media record not found.' });
  }
  if (req.body.folder) item.folder = slugify(req.body.folder);
  writeState(state);
  res.json({ success: true, data: item });
});

app.delete('/api/admin/media/:filename', requireAuth, (req, res) => {
  const filename = path.basename(req.params.filename);
  const fullPath = path.resolve(ASSETS_DIR, filename);
  if (!fullPath.startsWith(path.resolve(ASSETS_DIR) + path.sep) || !fs.existsSync(fullPath)) {
    return res.status(404).json({ success: false, message: 'File not found.' });
  }

  const state = readState();
  const url = `./assets/${filename}`;
  const used = collectUsedAssetPaths(state);
  if (used.has(url) && req.query.force !== 'true') {
    return res.status(409).json({
      success: false,
      message: 'This image is currently used on the website. Remove references before deleting.'
    });
  }

  fs.unlinkSync(fullPath);
  state.media = (state.media || []).filter(m => m.filename !== filename);
  writeState(state);
  res.json({ success: true, message: `Deleted ${filename}.` });
});

// ── BACKUPS (Protected) ───────────────────────────────────────────────────
app.get('/api/admin/backup', requireAuth, (req, res) => {
  const state = readState();
  const exportPayload = {
    exportedAt: new Date().toISOString(),
    version: state.version,
    hero: state.hero,
    categories: state.categories,
    yachts: state.yachts,
    content: state.content
  };
  res.setHeader('Content-Disposition', 'attachment; filename="dream-weaver-cms-backup.json"');
  res.json(exportPayload);
});

app.post('/api/admin/backup/create', requireAuth, (req, res) => {
  const filename = createBackup(req.body?.reason || 'manual');
  res.json({ success: true, message: `Backup created: ${filename}`, filename });
});

// ── Error Handler ─────────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  if (err) {
    return res.status(400).json({ success: false, message: err.message || 'Request failed.' });
  }
  next();
});

app.listen(PORT, () => {
  console.log(`\n🚢  Dream Weaver CMS backend running at http://localhost:${PORT}`);
  console.log(`   Frontend : http://localhost:${PORT}/index.html`);
  console.log(`   Admin CMS: http://localhost:${PORT}/admin.html`);
  console.log(`   Site API : http://localhost:${PORT}/api/site\n`);
});
