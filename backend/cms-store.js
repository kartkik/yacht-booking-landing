const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { hashPassword } = require('./auth');

const ROOT_DIR = path.join(__dirname, '..');
const CMS_FILE = path.join(__dirname, 'cms.json');
const DATA_FILE = path.join(__dirname, 'data.json');
const YACHTS_FILE = path.join(__dirname, 'yachts.json');
const YACHTS_DATA_JS = path.join(ROOT_DIR, 'yachts-data.js');
const ASSETS_DIR = path.join(ROOT_DIR, 'assets');
const BACKUPS_DIR = path.join(__dirname, 'backups');

const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'item';
}

function normalizeAssetUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('/assets/')) return '.' + trimmed;
  if (trimmed.startsWith('assets/')) return './' + trimmed;
  return trimmed;
}

function loadLegacyYachtsData() {
  if (!fs.existsSync(YACHTS_DATA_JS)) return [];
  try {
    const code = fs.readFileSync(YACHTS_DATA_JS, 'utf8');
    const sandbox = {};
    vm.createContext(sandbox);
    vm.runInContext(code + '\n;this.__YACHTS__ = typeof YACHTS_DATA !== "undefined" ? YACHTS_DATA : [];', sandbox);
    return Array.isArray(sandbox.__YACHTS__) ? sandbox.__YACHTS__ : [];
  } catch {
    return [];
  }
}

function loadLegacyHero() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    }
  } catch {}
  return {
    heroTitle: 'Yacht Rental Dubai.',
    heroDescription: 'Elite Rentals Kerala Ranks #1 for Luxury Maritime Charters. Cruise the tranquil backwaters, Vembanad Lake, and the Arabian Sea aboard our hand-selected fleet of Category-A yachts.',
    heroImage: './assets/hero-kerala-yacht.jpg'
  };
}

function loadLegacyYachtOverrides() {
  try {
    if (fs.existsSync(YACHTS_FILE)) {
      return JSON.parse(fs.readFileSync(YACHTS_FILE, 'utf8') || '{}');
    }
  } catch {}
  return {};
}

function scanAssetsDirectory(existingMedia = []) {
  if (!fs.existsSync(ASSETS_DIR)) fs.mkdirSync(ASSETS_DIR, { recursive: true });
  const existingMap = new Map(existingMedia.map(m => [m.filename, m]));
  const files = fs.readdirSync(ASSETS_DIR);
  const result = [];

  for (const filename of files) {
    const full = path.join(ASSETS_DIR, filename);
    const stat = fs.statSync(full);
    if (!stat.isFile()) continue;
    const ext = path.extname(filename).toLowerCase();
    if (!ALLOWED_IMAGE_EXTS.has(ext)) continue;

    const prev = existingMap.get(filename);
    let folder = prev?.folder || 'general';
    if (!prev) {
      if (filename.includes('logo')) folder = 'branding';
      else if (filename.startsWith('hero')) folder = 'hero';
      else if (filename.includes('yacht') || filename.includes('catamaran') || filename.startsWith('yacht-')) folder = 'yachts';
    }

    result.push({
      id: prev?.id || `media-${slugify(filename)}`,
      filename,
      url: `./assets/${filename}`,
      folder,
      originalName: prev?.originalName || filename,
      mimeType: ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : (ext === '.gif' ? 'image/gif' : 'image/jpeg')),
      size: stat.size,
      uploadedAt: prev?.uploadedAt || stat.mtime.toISOString()
    });
  }

  return result.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
}

function buildInitialState() {
  const now = new Date().toISOString();
  const legacyHero = loadLegacyHero();
  const legacyOverrides = loadLegacyYachtOverrides();
  const legacyYachts = loadLegacyYachtsData();

  const defaultCategories = [
    {
      id: 'cat-essential',
      name: 'Essential Yachts',
      slug: 'essential',
      description: 'Intimate luxury cruisers (16m–20m) ideal for sunset outings, family charters, and small celebrations.',
      image: './assets/kochi-yacht-sunset.jpg',
      order: 1,
      enabled: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'cat-select',
      name: 'Select Yachts',
      slug: 'select',
      description: 'Spacious heritage teak yachts and double-hull catamarans (22m–30m) crafted for elevated comfort.',
      image: './assets/alleppey-heritage-yacht.jpg',
      order: 2,
      enabled: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'cat-elite',
      name: 'Elite Yachts',
      slug: 'elite',
      description: 'Tri-deck flybridge vessels (26m–29m) with wet bars, jacuzzis, and dedicated hospitality crews.',
      image: './assets/bolgatty-marina-yacht.jpg',
      order: 3,
      enabled: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'cat-ultra-luxury',
      name: 'Ultra-Luxury Superyachts',
      slug: 'ultra-luxury',
      description: 'Flagship superyachts and mega event vessels (34m–48m) for royal receptions and grand banquets.',
      image: './assets/arabian-sea-superyacht.jpg',
      order: 4,
      enabled: true,
      createdAt: now,
      updatedAt: now
    }
  ];

  const catBySlug = new Map(defaultCategories.map(c => [c.slug, c]));

  const yachts = legacyYachts.map((y, idx) => {
    const ov = legacyOverrides[y.id] || {};
    const slug = catBySlug.has(y.categorySlug) ? y.categorySlug : 'essential';
    const cat = catBySlug.get(slug);
    const lenNum = parseInt(y.length, 10) || 20;
    const gallery = (Array.isArray(ov.gallery) && ov.gallery.length > 0 ? ov.gallery : (y.gallery || [y.coverImage]))
      .map(normalizeAssetUrl)
      .filter(Boolean);
    const coverImage = normalizeAssetUrl(ov.coverImage || y.coverImage || gallery[0] || './assets/kochi-yacht-sunset.jpg');

    return {
      id: y.id,
      name: ov.name || y.name,
      categoryId: cat.id,
      categorySlug: cat.slug,
      category: cat.name,
      description: y.description || '',
      coverImage,
      gallery: gallery.length ? gallery : [coverImage],
      length: y.length || `${lenNum} m`,
      guestCapacity: Number(y.guestCapacity) || 15,
      guests: y.guests || `${Number(y.guestCapacity) || 15} guests`,
      priceINR: Number(y.priceINR) || 25000,
      photosCount: Number(y.photosCount) || Math.max(gallery.length, 12),
      speed: lenNum >= 30 ? '26 Knots' : (lenNum >= 20 ? '22 Knots' : '18 Knots'),
      cabins: lenNum >= 35 ? '4-5 VIP Staterooms' : (lenNum >= 25 ? '3 Luxury Staterooms' : '2 Luxury Staterooms'),
      bathrooms: lenNum >= 35 ? '4 En-suite Bathrooms' : (lenNum >= 25 ? '3 En-suite Bathrooms' : '2 En-suite Bathrooms'),
      berth: 'Dubai Harbour Yacht Club',
      features: Array.isArray(y.features) ? y.features : [],
      amenities: [
        'Professional Certified Marine Captain',
        'Uniformed Marine Stewards & Deck Crew',
        'Full Marine Fuel for Scheduled Route',
        'Chilled Refreshments & Ice',
        'Air Conditioned Saloon & Master Suite',
        'Bluetooth Surround Sound Audio',
        'Teak Sunbeds & Flybridge Deck',
        'Certified Life Jackets & Safety Gear'
      ],
      specifications: {
        length: y.length || `${lenNum} m`,
        capacity: `${Number(y.guestCapacity) || 15} Guests`,
        speed: lenNum >= 30 ? '26 Knots' : (lenNum >= 20 ? '22 Knots' : '18 Knots'),
        cabins: lenNum >= 35 ? '4-5 VIP Staterooms' : (lenNum >= 25 ? '3 Luxury Staterooms' : '2 Staterooms')
      },
      order: idx + 1,
      active: true,
      createdAt: now,
      updatedAt: now
    };
  });

  const defaultUser = process.env.ADMIN_USER || 'admin';
  const defaultPass = process.env.ADMIN_PASS || 'DreamWeaver@2026';

  return {
    version: 2,
    admin: {
      username: defaultUser,
      passwordHash: hashPassword(defaultPass),
      tokenVersion: 1,
      updatedAt: now
    },
    hero: {
      enabled: true,
      title: legacyHero.heroTitle || 'Yacht Rental Dubai.',
      subtitle: 'Exclusive Yacht Branding · Dubai Harbour & Marina',
      description: legacyHero.heroDescription || 'Dream Weaver Yacht Charter Ranks #1 for Luxury Maritime Charters. Cruise Dubai Harbour, Palm Jumeirah, and the Arabian Sea aboard our hand-selected fleet.',
      backgroundImage: normalizeAssetUrl(legacyHero.heroImage || './assets/hero-kerala-yacht.jpg'),
      imagePosition: 'center 38%',
      ctaText: 'See our Yachts',
      ctaUrl: '#fleet-section',
      secondaryCtaText: 'Instant WhatsApp Quote',
      secondaryCtaUrl: 'https://wa.me/971585079941?text=Hi%20Dream%20Weaver%20Yacht%20Charter%2C%20I%20would%20like%20to%20inquire%20about%20a%20yacht%20booking%20in%20Dubai.',
      features: [
        'Sail in Luxury, Experience Dubai.',
        'Your Journey, Our Yacht.'
      ]
    },
    categories: defaultCategories,
    yachts,
    content: {
      seo: {
        title: 'Yacht Rental Dubai | Private Luxury Charter Fleet | Dream Weaver Yacht Charter',
        description: 'Charter a private luxury yacht in Dubai from our curated fleet at Dubai Harbour, Dubai Marina Walk, and Dubai Marina Mall.',
        keywords: 'yacht rental dubai, dubai harbour yacht charter, luxury yacht dubai, dream weaver yacht charter',
        ogTitle: 'Yacht Rental Dubai | Private Luxury Charter Fleet | Dream Weaver Yacht Charter',
        ogDescription: 'Charter a private luxury yacht in Dubai from our hand-selected fleet across Dubai Harbour and Dubai Marina.',
        ogImage: normalizeAssetUrl(legacyHero.heroImage || './assets/hero-kerala-yacht.jpg')
      },
      whyChooseUs: [
        { title: 'One Contact, Endless Possibilities', subtitle: 'Connect with our dedicated yacht concierge team for all your yacht rental enquiries and bookings.' },
        { title: 'Your Yacht, Your Choice', subtitle: "Tell us your preferred date, duration, and occasion. We'll help you find the perfect available yacht." },
        { title: 'Transparent Pricing, No Surprises', subtitle: 'Enjoy clear rental rates, detailed inclusions, and additional charges before confirming your booking.' },
        { title: 'Discover Dubai from the Sea', subtitle: 'Explore Dubai Marina, Palm Jumeirah, Burj Al Arab, and the Arabian Gulf aboard our luxury yacht collection.' }
      ],
      about: {
        eyebrow: 'Unmatched Distinction',
        title: 'The standard you feel the moment you step aboard.',
        description: 'Our exclusive Category A Diamond Yachts provide a bespoke charter experience crafted for unforgettable moments on the water.',
        cards: [
          {
            title: 'Golden Hour Sunset Cruises',
            description: 'Sunset cruises gliding past iconic waterfront skylines with ambient lighting and chilled refreshments.',
            image: './assets/kochi-yacht-sunset.jpg'
          },
          {
            title: 'Panoramic Catamaran Expeditions',
            description: 'Spacious twin-hull luxury catamarans cruising calm coastal waters with 360° views and zero vibration.',
            image: './assets/vembanad-catamaran.jpg'
          },
          {
            title: 'Arabian Sea Coastal Charters',
            description: 'Cruise sun-kissed coastlines with modern flybridges, teak swim platforms, and deep-sea swimming.',
            image: './assets/marari-coastal-yacht.jpg'
          },
          {
            title: 'Private Chef & Gourmet Dining',
            description: 'Enjoy live BBQ grills, custom multi-course seafood banquets, and bespoke celebration catering onboard.',
            image: './assets/kerala-yacht-dining.jpg'
          }
        ]
      },
      services: [
        { title: 'Private Chef & Seafood Catering', description: 'Live coastal grill and bespoke onboard dining.', href: '#experience-section' },
        { title: 'Water Sports & Jet Ski Tenders', description: 'Seabobs, jet skis, and speedboat transfers.', href: '#experience-section' },
        { title: 'VIP Chauffeur & Heli Transfers', description: 'Seamless luxury arrival directly to the pier.', href: '#experience-section' },
        { title: 'Sunset & Celebration Packages', description: 'Tailored yacht decor, music, and photography.', href: '#experience-section' }
      ],
      yachtFeatures: [
        'Professional Certified Marine Captain',
        'Uniformed Marine Stewards & Deck Crew',
        'Full Marine Fuel for Scheduled Route',
        'Unlimited Chilled Refreshments & Ice',
        'Air Conditioned Glass Saloon & Master Suite',
        'Bluetooth Surround Sound Audio',
        'Teak Sunbeds & Flybridge Observation Deck',
        'Hydraulic Swimming Platform & Ladder',
        'Certified Life Jackets & Marine Safety Gear',
        'Full Marine Liability Insurance & Port Clearance'
      ],
      vipBanner: {
        tag: 'Sister VIP Experience',
        title: 'VIP Chauffeur & Bespoke Concierge Transfers',
        description: 'Complete your luxury maritime journey with seamless chauffeur transfers, private event styling, and dedicated dockside concierge.',
        buttonText: 'Explore VIP Concierge Fleet',
        buttonUrl: 'https://wa.me/971585079941?text=Hi%20Dream%20Weaver%20Yacht%20Charter%2C%20I%20would%20like%20to%20inquire%20about%20a%20yacht%20booking%20in%20Dubai.',
        backgroundImage: './assets/bolgatty-marina-yacht.jpg'
      },
      reviews: [
        {
          id: 'rev-1',
          author: 'Priya & Rohan Menon',
          initials: 'PM',
          yacht: 'Azura 65 Motor Yacht',
          quote: 'Incredible 3 hours cruising at sunset! The crew treated us like royalty from dockside welcome to farewell. Truly 5-star service!',
          rating: 5
        },
        {
          id: 'rev-2',
          author: 'Dr. Thomas Kurian',
          initials: 'TK',
          yacht: 'Alleppey Pearl Heritage Yacht',
          quote: 'We celebrated our 25th wedding anniversary aboard. The luxury teak deck and private chef serving fresh seafood was unforgettable!',
          rating: 5
        },
        {
          id: 'rev-3',
          author: 'Siddharth Singhania',
          initials: 'SS',
          yacht: 'Vembanad Pearl Catamaran',
          quote: 'Took our corporate leadership team out on the catamaran. Zero engine noise, spotless interior, and exceptional hospitality.',
          rating: 5
        }
      ],
      faqs: [
        {
          id: 'faq-1',
          question: '1. How can I book a yacht with Dreamweaver Yachts?',
          answer: 'Booking is easy! Contact us through WhatsApp, choose your preferred yacht, date, and duration, and our team will assist you throughout the booking process.'
        },
        {
          id: 'faq-2',
          question: '2. How much advance payment is required to confirm a booking?',
          answer: 'You can secure your yacht booking by paying just 35% of the total charter amount as an advance payment. The remaining balance can be paid according to the agreed booking terms.'
        },
        {
          id: 'faq-3',
          question: '3. What types of yacht rental services do you offer?',
          answer: 'We offer private yacht rentals for birthday parties, corporate events, family gatherings, romantic celebrations, sightseeing, and special occasions in Dubai.'
        },
        {
          id: 'faq-4',
          question: '4. Can I arrange a birthday party on a private yacht?',
          answer: 'Absolutely! Celebrate your special day on a luxury yacht with friends and family. We can arrange decorations, cakes, catering, music, and other party arrangements upon request.'
        },
        {
          id: 'faq-5',
          question: '5. Do you provide corporate yacht rental packages?',
          answer: 'Yes! We offer yacht rental services for corporate meetings, business gatherings, team-building activities, client entertainment, and company celebrations.'
        },
        {
          id: 'faq-6',
          question: '6. How many guests can a yacht accommodate?',
          answer: 'Guest capacity depends on the selected yacht. We offer different yacht options to accommodate various group sizes. Contact us on WhatsApp to find the right yacht for your group.'
        },
        {
          id: 'faq-7',
          question: '7. Can we arrange food, drinks, and decorations onboard?',
          answer: 'Yes! Food, beverages, birthday decorations, catering, and additional arrangements can be organised based on your requirements and selected package.'
        },
        {
          id: 'faq-8',
          question: '8. What happens if I need to change or cancel my booking?',
          answer: 'For booking changes or cancellations, please contact our team through WhatsApp as early as possible. Our team will guide you according to the applicable booking and cancellation policy.'
        }
      ],
      marinas: [
        {
          id: 'dubai-harbour',
          name: 'Dubai Harbour Yacht Club',
          tag: 'Primary Superyacht Hub',
          title: 'Dubai Harbour Marina Yacht Club',
          address: 'Dubai Harbour Yacht Club, 57545, Dubai, UAE',
          coords: '25.0919° N, 55.1413° E',
          hours: '06:00 AM – 11:30 PM Daily',
          mapUrl: 'https://maps.google.com/maps?q=25.091880798339844,55.141300201416016&hl=en&z=17&output=embed',
          navUrl: "https://maps.google.com/maps/search/L'Amo%20Bistro%20del%20Mare/@25.091880798339844,55.141300201416016,17z?hl=en"
        },
        {
          id: 'marina-walk',
          name: 'Dubai Marina Walk',
          tag: 'Waterfront Promenade Dock',
          title: 'Dubai Marina Walk',
          address: 'Dubai Marina Walk, 2344, Dubai, UAE',
          coords: '25.0856° N, 55.1478° E',
          hours: '06:00 AM – 11:30 PM Daily',
          mapUrl: 'https://maps.google.com/maps?q=25.085561752319336,55.147804260253906&hl=en&z=17&output=embed',
          navUrl: 'https://maps.google.com/maps/search/Dubai%20Marina%20Walk/@25.085561752319336,55.147804260253906,17z?hl=en'
        },
        {
          id: 'marina-mall',
          name: 'Dubai Marina Mall',
          tag: 'Luxury Pier & Valet Hub',
          title: 'Dubai Marina Mall Pier',
          address: 'Dubai Marina Mall, Dubai Marina, Dubai, UAE',
          coords: '25.0764° N, 55.1405° E',
          hours: '06:00 AM – 11:30 PM Daily',
          mapUrl: 'https://maps.google.com/maps?q=25.076383590698242,55.14051055908203&hl=en&z=17&output=embed',
          navUrl: 'https://maps.google.com/maps/search/Dubai%20Marina%20Mall/@25.076383590698242,55.14051055908203,17z?hl=en'
        }
      ],
      contact: {
        phone: '+971 58 507 9941',
        whatsapp: '971585079941',
        email: 'info.dreamweaveryachts.com',
        address: 'Marina Pearl 3rd Floor, 312 Alseba Street, Dubai Marina P.O. Box 215373',
        instagramUrl: 'https://www.instagram.com/dreamweaverdxb?lqvp=c3A0Zm5vZjZkbzBh',
        instagramLabel: 'Instagram · 1k+',
        googleUrl: 'https://www.google.com/maps',
        tripadvisorUrl: 'https://www.tripadvisor.com'
      },
      footer: {
        brandTitle: 'Dream Weaver',
        brandAccent: 'Yacht Charter',
        brandLogo: './assets/dream-weaver-logo.jpg',
        brandSubtitle: 'Yacht Charter',
        bio: 'Dreamweaver Yachts offers premium luxury yacht rental experiences in Dubai for birthday parties, corporate events, private celebrations, and special occasions. Enjoy unforgettable moments on the water with exceptional service, customized packages, and easy WhatsApp booking.',
        copyright: '© 2026 Dreamweaver Yachts. All rights reserved.',
        accreditation1: 'Dubai Maritime Certified',
        accreditation2: 'Top Luxury Charter 2024-2026'
      }
    },
    media: scanAssetsDirectory([])
  };
}

function ensureStoreInitialized() {
  if (!fs.existsSync(CMS_FILE)) {
    const initial = buildInitialState();
    writeState(initial);
    return initial;
  }
  return readState();
}

function readState() {
  if (!fs.existsSync(CMS_FILE)) {
    return ensureStoreInitialized();
  }
  const raw = fs.readFileSync(CMS_FILE, 'utf8');
  const parsed = JSON.parse(raw);
  // Keep media index synchronized with disk assets
  parsed.media = scanAssetsDirectory(parsed.media || []);
  return parsed;
}

function writeState(state) {
  const tmpFile = CMS_FILE + '.tmp';
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpFile, CMS_FILE);
  syncLegacyFiles(state);
}

/**
 * Keep legacy data.json and yachts.json mirrored for backward compatibility.
 */
function syncLegacyFiles(state) {
  try {
    const heroLegacy = {
      heroImage: state.hero?.backgroundImage || './assets/hero-kerala-yacht.jpg',
      heroTitle: state.hero?.title || 'Yacht Rental Dubai.',
      heroDescription: state.hero?.description || ''
    };
    fs.writeFileSync(DATA_FILE, JSON.stringify(heroLegacy, null, 2), 'utf8');

    const yachtsLegacy = {};
    (state.yachts || []).forEach(y => {
      yachtsLegacy[y.id] = {
        name: y.name,
        coverImage: y.coverImage,
        gallery: y.gallery || []
      };
    });
    fs.writeFileSync(YACHTS_FILE, JSON.stringify(yachtsLegacy, null, 2), 'utf8');
  } catch (err) {
    console.warn('Warning: failed to sync legacy JSON files:', err.message);
  }
}

function createBackup(reason = 'manual') {
  if (!fs.existsSync(BACKUPS_DIR)) fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  const state = readState();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeReason = slugify(reason);
  const filePath = path.join(BACKUPS_DIR, `cms-${stamp}-${safeReason}.json`);
  // Omit passwordHash from downloadable/stored backup? Keep full backup for restore, or keep admin intact.
  fs.writeFileSync(filePath, JSON.stringify(state, null, 2), 'utf8');

  // Retain only last 20 backups
  const files = fs.readdirSync(BACKUPS_DIR)
    .filter(f => f.endsWith('.json'))
    .sort()
    .reverse();
  files.slice(20).forEach(old => {
    try { fs.unlinkSync(path.join(BACKUPS_DIR, old)); } catch {}
  });
  return path.basename(filePath);
}

/**
 * Collect all normalized asset URLs referenced anywhere in CMS state.
 */
function collectUsedAssetPaths(state) {
  const used = new Set();
  const add = (u) => {
    if (!u || typeof u !== 'string') return;
    const norm = normalizeAssetUrl(u);
    if (norm.startsWith('./assets/')) {
      used.add(norm);
    }
  };

  add(state.hero?.backgroundImage);
  (state.categories || []).forEach(c => add(c.image));
  (state.yachts || []).forEach(y => {
    add(y.coverImage);
    (y.gallery || []).forEach(add);
  });
  add(state.content?.seo?.ogImage);
  add(state.content?.vipBanner?.backgroundImage);
  add(state.content?.footer?.brandLogo);
  (state.content?.about?.cards || []).forEach(card => add(card.image));

  return used;
}

function generateUniqueId(prefix, existingIds) {
  const set = existingIds instanceof Set ? existingIds : new Set(existingIds);
  let i = set.size + 1;
  while (set.has(`${prefix}-${i}`)) i++;
  return `${prefix}-${i}`;
}

module.exports = {
  ROOT_DIR,
  ASSETS_DIR,
  CMS_FILE,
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
};
