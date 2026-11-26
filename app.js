/* ==========================================================================
   ELITE RENTALS KERALA - APPLICATION JAVASCRIPT
   Interactivity, Currency Conversion, Live Booking Calculator, Search & Filters
   ========================================================================== */

(function () {
  'use strict';

  // --- Currency Configuration (Base: INR ₹) ---
  const CURRENCY_RATES = {
    INR: { symbol: '₹', rate: 1.0, format: (val) => `₹${Math.round(val).toLocaleString('en-IN')}` },
    USD: { symbol: '$', rate: 0.012, format: (val) => `$${Math.round(val * 0.012).toLocaleString()}` },
    AED: { symbol: 'AED', rate: 0.044, format: (val) => `AED ${Math.round(val * 0.044).toLocaleString()}` },
    EUR: { symbol: '€', rate: 0.011, format: (val) => `€${Math.round(val * 0.011).toLocaleString()}` },
    GBP: { symbol: '£', rate: 0.0094, format: (val) => `£${Math.round(val * 0.0094).toLocaleString()}` }
  };

  let currentCurrency = localStorage.getItem('erk_currency') || 'INR';
  let activeYachtForModal = null;
  let currentGuestCount = 2;
  let siteContact = {
    phone: '+971 58 507 9941',
    whatsapp: '971585079941',
    brandName: 'Dream Weaver Yacht Charter'
  };

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // --- DOM Elements ---
  const currencyBtn = document.getElementById('currency-btn');
  const currencyMenu = document.getElementById('currency-menu');
  const currencyDisplay = document.getElementById('current-currency-display');
  const mobileMenuToggle = document.getElementById('mobile-menu-toggle');
  const mobileDrawer = document.getElementById('mobile-drawer');
  const mobileDrawerClose = document.getElementById('mobile-drawer-close');
  const bookingModal = document.getElementById('booking-modal');
  const bookingModalClose = document.getElementById('booking-modal-close');

  // --- Initialize App ---
  document.addEventListener('DOMContentLoaded', () => {
    initHeaderScroll();
    initCurrencySwitcher();
    initCharterTypeSwitch();
    initGuestSteppers();
    initSiteCMS();
    initSearchFilter();
    initFAQAccordion();
    initMobileDrawer();
    initBookingCalculator();
    initMarinaMapTabs();
  });

  // ==========================================================================
  // 0. TRANSPARENT-TO-WHITE HEADER ON SCROLL
  // ==========================================================================
  function initHeaderScroll() {
    const header = document.getElementById('site-header');
    if (!header || !header.classList.contains('header-transparent')) return;

    const updateHeader = () => {
      header.classList.toggle('scrolled', window.scrollY > 40);
    };

    updateHeader();
    window.addEventListener('scroll', updateHeader, { passive: true });
  }

  // ==========================================================================
  // 1. CURRENCY SWITCHER
  // ==========================================================================
  function initCurrencySwitcher() {
    if (currencyDisplay) currencyDisplay.textContent = currentCurrency;

    function applyCurrency(curr) {
      if (!curr || !CURRENCY_RATES[curr]) return;
      currentCurrency = curr;
      localStorage.setItem('erk_currency', currentCurrency);
      if (currencyDisplay) currencyDisplay.textContent = currentCurrency;

      // Update desktop menu
      document.querySelectorAll('.currency-option').forEach(o => {
        o.classList.toggle('active', o.getAttribute('data-curr') === curr);
      });

      // Update mobile pills
      document.querySelectorAll('.mobile-curr-pill').forEach(p => {
        p.classList.toggle('active', p.getAttribute('data-curr') === curr);
      });

      if (currencyMenu) currencyMenu.classList.remove('open');
      updateAllDisplayedPrices();
    }

    if (currencyBtn && currencyMenu) {
      currencyBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        currencyMenu.classList.toggle('open');
      });

      document.addEventListener('click', (e) => {
        if (!currencyMenu.contains(e.target) && e.target !== currencyBtn) {
          currencyMenu.classList.remove('open');
        }
      });

      const options = currencyMenu.querySelectorAll('.currency-option');
      options.forEach((opt) => {
        opt.addEventListener('click', () => {
          applyCurrency(opt.getAttribute('data-curr'));
        });
      });
    }

    // Mobile drawer currency pills
    document.querySelectorAll('.mobile-curr-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        applyCurrency(pill.getAttribute('data-curr'));
      });
    });

    // Back to top button
    const backToTopBtn = document.getElementById('btn-back-to-top');
    if (backToTopBtn) {
      window.addEventListener('scroll', () => {
        if (window.scrollY > 400) {
          backToTopBtn.classList.add('visible');
        } else {
          backToTopBtn.classList.remove('visible');
        }
      }, { passive: true });

      backToTopBtn.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }
  }

  function formatPrice(inrAmount) {
    const config = CURRENCY_RATES[currentCurrency] || CURRENCY_RATES.INR;
    return config.format(inrAmount);
  }

  function updateAllDisplayedPrices() {
    document.querySelectorAll('[data-inr-price], [data-aed-price]').forEach((el) => {
      const inr = parseFloat(el.getAttribute('data-inr-price') || el.getAttribute('data-aed-price')) || 0;
      el.textContent = formatPrice(inr);
    });

    if (activeYachtForModal) {
      recalculateModalTotal();
    }
  }

  // ==========================================================================
  // 2. CHARTER TYPE & SEARCH PILL
  // ==========================================================================
  function initCharterTypeSwitch() {
    const typeButtons = document.querySelectorAll('.charter-type-btn');
    typeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        typeButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });
  }

  function initGuestSteppers() {
    const decBtn = document.getElementById('guest-dec-btn');
    const incBtn = document.getElementById('guest-inc-btn');
    const countDisplay = document.getElementById('guest-count-display');

    if (decBtn && incBtn && countDisplay) {
      decBtn.addEventListener('click', () => {
        if (currentGuestCount > 1) {
          currentGuestCount--;
          countDisplay.textContent = currentGuestCount;
        }
      });
      incBtn.addEventListener('click', () => {
        if (currentGuestCount < 100) {
          currentGuestCount++;
          countDisplay.textContent = currentGuestCount;
        }
      });
    }
  }

  function initSearchFilter() {
    const searchBtn = document.getElementById('btn-search-fleet');
    const priceFilter = document.getElementById('search-price-filter');

    if (searchBtn) {
      searchBtn.addEventListener('click', () => {
        const targetPriceVal = priceFilter ? parseInt(priceFilter.value, 10) : 0;

        // Filter fleet cards
        const allCards = document.querySelectorAll('.yacht-card');
        let matchedCount = 0;

        allCards.forEach((card) => {
          const cardPrice = parseInt(card.getAttribute('data-price-inr') || card.getAttribute('data-price-aed'), 10) || 0;
          const cardCap = parseInt(card.getAttribute('data-guest-cap'), 10) || 100;

          let matchesPrice = true;
          if (targetPriceVal === 1) matchesPrice = cardPrice < 25000;
          else if (targetPriceVal === 2) matchesPrice = cardPrice >= 25000 && cardPrice <= 50000;
          else if (targetPriceVal === 3) matchesPrice = cardPrice > 50000 && cardPrice <= 100000;
          else if (targetPriceVal === 4) matchesPrice = cardPrice > 100000 && cardPrice <= 200000;
          else if (targetPriceVal === 5) matchesPrice = cardPrice > 200000;

          const matchesGuests = cardCap >= currentGuestCount;

          if (matchesPrice && matchesGuests) {
            card.style.display = '';
            matchedCount++;
          } else {
            card.style.display = 'none';
          }
        });

        // Smooth scroll down to first fleet section
        const fleetSection = document.getElementById('fleet-section');
        if (fleetSection) {
          fleetSection.scrollIntoView({ behavior: 'smooth' });
        }
      });
    }
  }

  // ==========================================================================
  // 3. DYNAMIC CMS SYNCHRONIZATION & FLEET CAROUSELS
  // ==========================================================================
  function initSiteCMS() {
    fetch('/api/site')
      .then(r => r.json())
      .then(json => {
        if (!json.success || !json.data) throw new Error('Invalid CMS response');
        const { hero, categories, yachts, content } = json.data;
        if (content) applyContentSections(content);
        if (hero) applyHeroConfig(hero);
        applyDynamicCategoriesAndFleet(categories || [], yachts || []);
      })
      .catch(() => {
        renderStaticFallbackFleet();
        initCarouselScrollArrows();
      });
  }

  function applyHeroConfig(hero) {
    const heroSection = document.getElementById('hero-section');
    const header = document.getElementById('site-header');
    if (heroSection) {
      const enabled = hero.enabled !== false;
      heroSection.style.display = enabled ? '' : 'none';
      if (header) {
        if (!enabled) {
          header.classList.remove('header-transparent');
          header.classList.add('scrolled');
        } else {
          header.classList.add('header-transparent');
        }
      }
      const searchWrapper = document.querySelector('.search-bar-wrapper');
      if (searchWrapper && !enabled) {
        searchWrapper.style.marginTop = '5.5rem';
      }
    }

    const bg = document.getElementById('hero-img-bg');
    const srcMobile = document.getElementById('hero-src-mobile');
    if (hero.backgroundImage) {
      if (bg) bg.src = hero.backgroundImage;
      if (srcMobile) srcMobile.srcset = hero.backgroundImage;
    }
    if (bg && hero.imagePosition) {
      bg.style.objectPosition = hero.imagePosition;
    }

    const eyebrowEl = document.getElementById('hero-eyebrow-el');
    if (eyebrowEl) {
      if (hero.subtitle && hero.subtitle.trim()) {
        eyebrowEl.textContent = hero.subtitle.trim();
        eyebrowEl.style.display = 'inline-block';
      } else {
        eyebrowEl.style.display = 'none';
      }
    }

    const titleEl = document.getElementById('hero-title-el');
    if (titleEl && hero.title) {
      const parts = hero.title.trim().split(' ');
      const first = escapeHtml(parts.shift());
      const rest = parts.length ? ' ' + escapeHtml(parts.join(' ')) : '';
      titleEl.innerHTML = `<span class="text-gold">${first}</span>${rest}`;
    }

    const descEl = document.getElementById('hero-subtitle-el');
    if (descEl && hero.description !== undefined) {
      descEl.textContent = hero.description;
    }

    const primaryCta = document.getElementById('hero-primary-cta');
    if (primaryCta) {
      if (hero.ctaText) primaryCta.textContent = hero.ctaText;
      if (hero.ctaUrl) primaryCta.href = hero.ctaUrl;
    }

    const secondaryCta = document.getElementById('hero-secondary-cta');
    if (secondaryCta) {
      const span = secondaryCta.querySelector('span');
      if (hero.secondaryCtaText && span) span.textContent = hero.secondaryCtaText;
      if (hero.secondaryCtaUrl) secondaryCta.href = hero.secondaryCtaUrl;
    }

    const featList = document.getElementById('hero-features-list');
    if (featList && Array.isArray(hero.features) && hero.features.length) {
      featList.innerHTML = hero.features.map(f => `
        <li class="hero-feat-item">
          <span class="hero-feat-icon">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="20 6 9 17 4 12"></polyline></svg>
          </span>
          ${escapeHtml(f)}
        </li>
      `).join('');
    }
  }

  function applyDynamicCategoriesAndFleet(categories, yachts) {
    const container = document.getElementById('fleet-categories-container');
    const fleetDropdown = document.getElementById('fleet-dropdown-menu');
    const mobileFleetLinks = document.getElementById('mobile-fleet-links');
    const footerCats = document.getElementById('footer-categories-list');

    const sortedCats = categories.slice().sort((a, b) => (a.order || 0) - (b.order || 0));

    if (container) {
      container.innerHTML = '';
      if (!sortedCats.length) {
        container.innerHTML = '<p style="text-align:center;color:var(--gray);padding:2rem 0;">No active fleet categories configured.</p>';
      }

      sortedCats.forEach((cat, idx) => {
        const catYachts = yachts
          .filter(y => y.categoryId === cat.id || y.categorySlug === cat.slug)
          .sort((a, b) => (a.order || 0) - (b.order || 0));

        const secId = `cat-${cat.slug}-sec`;
        const trackId = `track-${cat.slug}`;
        const num = String(idx + 1).padStart(2, '0');

        const block = document.createElement('div');
        block.className = 'category-block';
        block.id = secId;
        block.innerHTML = `
          <div class="category-header">
            <div>
              <span class="category-badge-count">${num} · EXCLUSIVE YACHT BRANDING</span>
              <h2 class="category-title">${escapeHtml(cat.name)}</h2>
              ${cat.description ? `<p style="font-size:0.82rem;color:var(--gray);margin-top:0.25rem;max-width:64ch;">${escapeHtml(cat.description)}</p>` : ''}
            </div>
            <div class="category-header-controls">
              <a href="#${secId}" class="btn-pill-filter">See all (${catYachts.length})</a>
              <button type="button" class="carousel-arrow-btn prev" data-target-track="${trackId}" aria-label="Previous">
                <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 5l-5 5 5 5"/></svg>
              </button>
              <button type="button" class="carousel-arrow-btn next" data-target-track="${trackId}" aria-label="Next">
                <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M8 5l5 5-5 5"/></svg>
              </button>
            </div>
          </div>
          <div class="yacht-carousel-track" id="${trackId}"></div>
        `;
        container.appendChild(block);

        const track = block.querySelector(`#${trackId}`);
        if (catYachts.length === 0) {
          track.innerHTML = '<p style="font-size:0.85rem;color:var(--gray);padding:1rem 0;">No active yachts in this category yet.</p>';
        } else {
          catYachts.forEach(yacht => track.appendChild(createYachtCard(yacht)));
        }
      });
    }

    if (fleetDropdown) {
      fleetDropdown.innerHTML = sortedCats.map(cat => {
        const count = yachts.filter(y => y.categoryId === cat.id || y.categorySlug === cat.slug).length;
        return `<a href="#cat-${cat.slug}-sec" class="nav-dropdown-link">${escapeHtml(cat.name)} <span>${count} yachts</span></a>`;
      }).join('');
    }

    if (mobileFleetLinks) {
      mobileFleetLinks.innerHTML = sortedCats.map(cat =>
        `<a href="#cat-${cat.slug}-sec" class="mobile-nav-link">${escapeHtml(cat.name)}</a>`
      ).join('');
      mobileFleetLinks.querySelectorAll('.mobile-nav-link').forEach(link => {
        link.addEventListener('click', () => {
          if (mobileDrawer) {
            mobileDrawer.classList.remove('open');
            document.body.style.overflow = '';
          }
        });
      });
    }

    if (footerCats) {
      footerCats.innerHTML = sortedCats.map(cat =>
        `<li><a href="#cat-${cat.slug}-sec" class="footer-link">${escapeHtml(cat.name)}</a></li>`
      ).join('');
    }

    initCarouselScrollArrows();
  }

  function renderStaticFallbackFleet() {
    if (typeof YACHTS_DATA === 'undefined' || !Array.isArray(YACHTS_DATA)) return;
    const categories = [
      { id: 'essential',    containerId: 'track-essential'    },
      { id: 'select',       containerId: 'track-select'       },
      { id: 'elite',        containerId: 'track-elite'        },
      { id: 'ultra-luxury', containerId: 'track-ultra-luxury' }
    ];
    categories.forEach(({ id, containerId }) => {
      const container = document.getElementById(containerId);
      if (!container) return;
      const yachts = YACHTS_DATA.filter(y => y.categorySlug === id);
      container.innerHTML = '';
      yachts.forEach(yacht => container.appendChild(createYachtCard(yacht)));
    });
  }

  function applyContentSections(content) {
    if (content.seo) {
      if (content.seo.title) document.title = content.seo.title;
      const setMeta = (sel, val) => {
        const el = document.querySelector(sel);
        if (el && val) el.setAttribute('content', val);
      };
      setMeta('meta[name="description"]', content.seo.description);
      setMeta('meta[name="keywords"]', content.seo.keywords);
      setMeta('meta[property="og:title"]', content.seo.ogTitle || content.seo.title);
      setMeta('meta[property="og:description"]', content.seo.ogDescription || content.seo.description);
      setMeta('meta[property="og:image"]', content.seo.ogImage);
    }

    const trustGrid = document.getElementById('trust-grid');
    if (trustGrid && Array.isArray(content.whyChooseUs) && content.whyChooseUs.length) {
      const icons = [
        '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2 3 7v6c0 5 4 8 9 9 5-1 9-4 9-9V7l-9-5z"/><path d="m9 12 2 2 4-4"/></svg>',
        '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M3 12h18M3 18h12"/></svg>',
        '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>',
        '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>'
      ];
      trustGrid.innerHTML = content.whyChooseUs.map((item, i) => `
        <div class="trust-card">
          <div class="trust-icon-box">${icons[i % icons.length]}</div>
          <div class="trust-text-col">
            <span class="trust-card-title">${escapeHtml(item.title)}</span>
            <span class="trust-card-sub">${escapeHtml(item.subtitle)}</span>
          </div>
        </div>
      `).join('');
    }

    const servicesMenu = document.getElementById('services-dropdown-menu');
    if (servicesMenu && Array.isArray(content.services) && content.services.length) {
      servicesMenu.innerHTML = content.services.map(s =>
        `<a href="${escapeHtml(s.href || '#experience-section')}" class="nav-dropdown-link">${escapeHtml(s.title)}</a>`
      ).join('');
    }

    if (content.about) {
      const eyebrow = document.getElementById('exp-eyebrow');
      const title = document.getElementById('exp-title');
      const desc = document.getElementById('exp-desc');
      const grid = document.getElementById('exp-grid');
      if (eyebrow && content.about.eyebrow) eyebrow.textContent = content.about.eyebrow;
      if (title && content.about.title) title.textContent = content.about.title;
      if (desc && content.about.description) desc.textContent = content.about.description;
      if (grid && Array.isArray(content.about.cards) && content.about.cards.length) {
        grid.innerHTML = content.about.cards.map(c => `
          <div class="exp-card">
            <div class="exp-img-wrap">
              <img src="${escapeHtml(c.image || './assets/kochi-yacht-sunset.jpg')}" alt="${escapeHtml(c.title)}" class="exp-img" loading="lazy" />
            </div>
            <div class="exp-card-body">
              <h3 class="exp-card-title">${escapeHtml(c.title)}</h3>
              <p class="exp-card-desc">${escapeHtml(c.description)}</p>
            </div>
          </div>
        `).join('');
      }
    }

    if (content.vipBanner) {
      const vb = content.vipBanner;
      const img = document.getElementById('vip-bg-img');
      const tag = document.getElementById('vip-tag');
      const title = document.getElementById('vip-title');
      const desc = document.getElementById('vip-desc');
      const btn = document.getElementById('vip-btn');
      if (img && vb.backgroundImage) img.src = vb.backgroundImage;
      if (tag && vb.tag) tag.textContent = vb.tag;
      if (title && vb.title) title.textContent = vb.title;
      if (desc && vb.description) desc.textContent = vb.description;
      if (btn) {
        if (vb.buttonText) btn.textContent = vb.buttonText;
        if (vb.buttonUrl) btn.href = vb.buttonUrl;
      }
    }

    const reviewsGrid = document.getElementById('reviews-grid');
    if (reviewsGrid && Array.isArray(content.reviews) && content.reviews.length) {
      reviewsGrid.innerHTML = content.reviews.map(r => `
        <div class="review-card">
          <div class="review-stars">${'★'.repeat(Math.max(1, Math.min(5, Number(r.rating) || 5)))}</div>
          <p class="review-quote">"${escapeHtml(r.quote)}"</p>
          <div class="review-author-row">
            <div class="author-avatar">${escapeHtml(r.initials || (r.author || 'DW').slice(0, 2).toUpperCase())}</div>
            <div class="author-meta">
              <span class="author-name">${escapeHtml(r.author)}</span>
              <span class="author-yacht">Chartered: ${escapeHtml(r.yacht)}</span>
            </div>
          </div>
        </div>
      `).join('');
    }

    const faqList = document.getElementById('faq-list');
    if (faqList && Array.isArray(content.faqs) && content.faqs.length) {
      faqList.innerHTML = content.faqs.map(f => `
        <div class="faq-card">
          <button type="button" class="faq-question-btn">
            <span>${escapeHtml(f.question)}</span>
            <svg class="faq-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"></polyline></svg>
          </button>
          <div class="faq-answer-pane">
            <div class="faq-answer-inner">${escapeHtml(f.answer)}</div>
          </div>
        </div>
      `).join('');
      initFAQAccordion();
    }

    const pillsNav = document.getElementById('map-pills-nav');
    if (pillsNav && Array.isArray(content.marinas) && content.marinas.length) {
      pillsNav.innerHTML = content.marinas.map((m, idx) => `
        <button type="button" class="map-pill ${idx === 0 ? 'active' : ''}"
          data-marina="${escapeHtml(m.id)}"
          data-tag="${escapeHtml(m.tag)}"
          data-title="${escapeHtml(m.title)}"
          data-address="${escapeHtml(m.address)}"
          data-coords="${escapeHtml(m.coords)}"
          data-hours="${escapeHtml(m.hours)}"
          data-map-url="${escapeHtml(m.mapUrl)}"
          data-nav-url="${escapeHtml(m.navUrl)}">
          <span class="pill-dot"></span>
          <span>${escapeHtml(m.name)}</span>
        </button>
      `).join('');
      initMarinaMapTabs();
      const firstPill = pillsNav.querySelector('.map-pill');
      if (firstPill) firstPill.click();
    }

    if (content.contact) {
      const c = content.contact;
      if (c.phone) siteContact.phone = c.phone;
      if (c.whatsapp) siteContact.whatsapp = String(c.whatsapp).replace(/\D/g, '') || siteContact.whatsapp;

      const telHref = 'tel:' + String(siteContact.phone).replace(/\s+/g, '');
      const defaultWaMsg = encodeURIComponent('Hi Dream Weaver Yacht Charter, I would like to inquire about a yacht booking in Dubai.');
      const waHref = `https://wa.me/${siteContact.whatsapp}?text=${defaultWaMsg}`;

      document.querySelectorAll('.whatsapp-header-btn, .btn-floating-wa, .mobile-bar-wa-btn, .mobile-drawer .btn-modal-whatsapp').forEach(a => { a.href = waHref; });
      document.querySelectorAll('.mobile-bar-call-btn, #footer-phone-link').forEach(a => { a.href = telHref; });

      const phoneText = document.getElementById('footer-phone-text');
      const emailLink = document.getElementById('footer-email-link');
      const emailText = document.getElementById('footer-email-text');
      const addrText = document.getElementById('footer-address-text');
      if (phoneText && c.phone) phoneText.textContent = c.phone;
      if (emailLink && c.email) {
        emailLink.href = c.email.includes('@')
          ? `mailto:${c.email}`
          : (c.email.startsWith('http') ? c.email : `https://${c.email}`);
      }
      if (emailText && c.email) emailText.textContent = c.email;
      if (addrText && c.address) addrText.textContent = c.address;

      const igLink = document.getElementById('hero-instagram-link');
      const igLabel = document.getElementById('hero-instagram-label');
      const gLink = document.getElementById('hero-google-link');
      if (igLink && c.instagramUrl) igLink.href = c.instagramUrl;
      if (igLabel && c.instagramLabel) igLabel.textContent = c.instagramLabel;
      if (gLink && c.googleUrl) gLink.href = c.googleUrl;
    }

    if (content.footer) {
      const f = content.footer;
      if (f.brandTitle) siteContact.brandName = `${f.brandTitle} ${f.brandSubtitle || ''}`.trim();
      document.querySelectorAll('.brand-emblem').forEach(img => {
        if (f.brandLogo) img.src = f.brandLogo;
      });
      if (f.brandTitle) {
        const parts = f.brandTitle.trim().split(' ');
        const first = escapeHtml(parts.shift());
        const rest = parts.length ? ` <span class="text-gold">${escapeHtml(parts.join(' '))}</span>` : '';
        document.querySelectorAll('.brand-title, #footer-brand-title').forEach(el => {
          el.innerHTML = `${first}${rest}`;
        });
      }
      if (f.brandSubtitle) {
        document.querySelectorAll('.brand-sub').forEach(el => { el.textContent = f.brandSubtitle; });
      }
      const bio = document.getElementById('footer-bio');
      const acc1 = document.getElementById('footer-acc-1');
      const acc2 = document.getElementById('footer-acc-2');
      const copy = document.getElementById('footer-copyright');
      if (bio && f.bio) bio.textContent = f.bio;
      if (acc1 && f.accreditation1) acc1.textContent = f.accreditation1;
      if (acc2 && f.accreditation2) acc2.textContent = f.accreditation2;
      if (copy && f.copyright) copy.textContent = f.copyright;
    }
  }

  function createYachtCard(yacht) {
    const card = document.createElement('div');
    card.className = 'yacht-card';
    card.setAttribute('data-id', yacht.id);
    const price = yacht.priceINR || yacht.priceAED || 25000;
    card.setAttribute('data-price-inr', price);
    card.setAttribute('data-price-aed', price);
    card.setAttribute('data-guest-cap', yacht.guestCapacity);

    let currentPhotoIdx = 0;
    const gallery = (yacht.gallery && yacht.gallery.length > 0) ? yacht.gallery : [yacht.coverImage];

    card.innerHTML = `
      <div class="yacht-media-container">
        <img src="${gallery[0]}" alt="${yacht.name}" class="yacht-img" loading="lazy">
        
        <button type="button" class="card-nav-arrow prev" aria-label="Previous Photo">
          <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 5l-5 5 5 5"></path></svg>
        </button>
        <button type="button" class="card-nav-arrow next" aria-label="Next Photo">
          <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M8 5l5 5-5 5"></path></svg>
        </button>

        <div class="card-dots">
          ${gallery.map((_, i) => `<span class="card-dot ${i === 0 ? 'active' : ''}"></span>`).join('')}
        </div>

        <button type="button" class="yacht-share-btn" title="Share ${yacht.name}">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v13M7 8l5-5 5 5M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg>
        </button>

        <span class="yacht-photo-count">${yacht.photosCount} photos</span>
      </div>

      <div class="yacht-info-wrap">
        <div class="yacht-name-row">
          <h4 class="yacht-card-title"><a href="yacht-detail.html?id=${yacht.id}" style="color:inherit; text-decoration:none;">${yacht.name}</a></h4>
          <span class="yacht-card-cat">${yacht.category}</span>
        </div>
        <p class="yacht-card-specs">${yacht.length} · ${yacht.guests}</p>
        
        <div class="yacht-card-price-row">
          <span class="yacht-price-text">
            <span class="from-label">from</span> 
            <span class="yacht-price-val" data-inr-price="${price}">${formatPrice(price)}</span> 
            <small style="color:var(--gray);font-weight:600">/ hour</small>
          </span>
          <span class="yacht-vat-note">· All taxes included</span>
        </div>

        <div class="yacht-card-actions">
          <button type="button" class="btn-card-quote" data-quote-btn="${yacht.id}">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M20.52 3.48A11.87 11.87 0 0 0 12 0a11.94 11.94 0 0 0-10.3 17.94L0 24l6.24-1.63A11.93 11.93 0 0 0 12 23.94c6.63 0 12-5.37 12-12a11.87 11.87 0 0 0-3.48-8.46zM12 22.02a10.06 10.06 0 0 1-5.14-1.4l-.37-.22-3.7.97.99-3.61-.24-.37A10.05 10.05 0 1 1 22.05 12 10 10 0 0 1 12 22.02z"/></svg>
            Quick Quote
          </button>
          <a href="yacht-detail.html?id=${yacht.id}" class="btn-card-details" style="text-align:center; text-decoration:none;">
            Details
          </a>
        </div>
      </div>
    `;

    // Photo Nav handlers
    const imgEl = card.querySelector('.yacht-img');
    const dots = card.querySelectorAll('.card-dot');
    const prevBtn = card.querySelector('.card-nav-arrow.prev');
    const nextBtn = card.querySelector('.card-nav-arrow.next');

    function updateCardPhoto(newIdx) {
      currentPhotoIdx = (newIdx + gallery.length) % gallery.length;
      imgEl.src = gallery[currentPhotoIdx];
      dots.forEach((dot, idx) => {
        dot.classList.toggle('active', idx === currentPhotoIdx);
      });
    }

    if (prevBtn) {
      prevBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        updateCardPhoto(currentPhotoIdx - 1);
      });
    }

    if (nextBtn) {
      nextBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        updateCardPhoto(currentPhotoIdx + 1);
      });
    }

    // Share button
    const shareBtn = card.querySelector('.yacht-share-btn');
    if (shareBtn) {
      shareBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (navigator.share) {
          navigator.share({
            title: yacht.name,
            text: `Check out ${yacht.name} on ${siteContact.brandName}!`,
            url: window.location.href
          }).catch(() => { });
        } else {
          navigator.clipboard.writeText(window.location.href);
          alert(`Link to ${yacht.name} copied to clipboard!`);
        }
      });
    }

    // Quick Quote button opens modal
    const quoteBtn = card.querySelector(`[data-quote-btn="${yacht.id}"]`);
    if (quoteBtn) {
      quoteBtn.addEventListener('click', () => openBookingModal(yacht));
    }

    return card;
  }

  function initCarouselScrollArrows() {
    document.querySelectorAll('.carousel-arrow-btn').forEach((btn) => {
      if (btn.dataset.carouselBound) return;
      btn.dataset.carouselBound = '1';
      btn.addEventListener('click', () => {
        const targetTrackId = btn.getAttribute('data-target-track');
        const track = document.getElementById(targetTrackId);
        if (!track) return;

        const isNext = btn.classList.contains('next');
        const scrollAmount = track.clientWidth * 0.75;
        track.scrollBy({
          left: isNext ? scrollAmount : -scrollAmount,
          behavior: 'smooth'
        });
      });
    });
  }

  // ==========================================================================
  // 4. BOOKING CALCULATOR & MODAL
  // ==========================================================================
  function openBookingModal(yacht) {
    activeYachtForModal = yacht;
    if (!bookingModal) return;

    // Populate modal fields
    const titleEl = document.getElementById('modal-yacht-name');
    const imgEl = document.getElementById('modal-gallery-img');
    const lengthEl = document.getElementById('modal-yacht-length');
    const capEl = document.getElementById('modal-yacht-capacity');
    const descEl = document.getElementById('modal-yacht-description');

    if (titleEl) titleEl.textContent = yacht.name;
    if (imgEl) imgEl.src = yacht.coverImage;
    if (lengthEl) lengthEl.textContent = `Length: ${yacht.length}`;
    if (capEl) capEl.textContent = `Guests: up to ${yacht.guestCapacity}`;
    if (descEl) descEl.textContent = yacht.description;

    // Set today's date in picker
    const dateInput = document.getElementById('modal-charter-date');
    if (dateInput) {
      const today = new Date().toISOString().split('T')[0];
      dateInput.value = today;
      dateInput.min = today;
    }

    // Reset duration to 3 hours
    const durationInput = document.getElementById('modal-charter-duration');
    if (durationInput) durationInput.value = '3';

    // Reset checkboxes
    document.querySelectorAll('.addon-check').forEach(c => c.checked = false);

    recalculateModalTotal();

    bookingModal.classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  function closeBookingModal() {
    if (bookingModal) {
      bookingModal.classList.remove('open');
      document.body.style.overflow = '';
      activeYachtForModal = null;
    }
  }

  function initBookingCalculator() {
    if (bookingModalClose) {
      bookingModalClose.addEventListener('click', closeBookingModal);
    }

    if (bookingModal) {
      bookingModal.addEventListener('click', (e) => {
        if (e.target === bookingModal) closeBookingModal();
      });
    }

    // Listen to changes in duration, guests, add-ons
    const durationInput = document.getElementById('modal-charter-duration');
    const guestsInput = document.getElementById('modal-charter-guests');
    const addonChecks = document.querySelectorAll('.addon-check');

    if (durationInput) durationInput.addEventListener('change', recalculateModalTotal);
    if (guestsInput) guestsInput.addEventListener('change', recalculateModalTotal);
    addonChecks.forEach(ch => ch.addEventListener('change', recalculateModalTotal));

    // WhatsApp action button
    const waBtn = document.getElementById('btn-modal-whatsapp-submit');
    if (waBtn) {
      waBtn.addEventListener('click', () => {
        if (!activeYachtForModal) return;

        const dateInput = document.getElementById('modal-charter-date');
        const durInput = document.getElementById('modal-charter-duration');
        const guestInput = document.getElementById('modal-charter-guests');
        const totalEl = document.getElementById('modal-calc-total');

        const date = dateInput ? dateInput.value : 'Soon';
        const hours = durInput ? durInput.value : '3';
        const guests = guestInput ? guestInput.value : '2';
        const totalText = totalEl ? totalEl.textContent : '';

        // Collect add-ons
        const selectedAddons = [];
        addonChecks.forEach(ch => {
          if (ch.checked) selectedAddons.push(ch.value);
        });
        const addonText = selectedAddons.length > 0 ? ` with ${selectedAddons.join(', ')}` : '';

        const msg = encodeURIComponent(
          `Hi ${siteContact.brandName}! I'd like to book ${activeYachtForModal.name} for ${hours} hours on ${date} for ${guests} guests${addonText}. Estimated Quote: ${totalText}. Is this yacht available?`
        );

        window.open(`https://wa.me/${siteContact.whatsapp}?text=${msg}`, '_blank');
      });
    }
  }

  function recalculateModalTotal() {
    if (!activeYachtForModal) return;

    const durInput = document.getElementById('modal-charter-duration');
    const hours = durInput ? parseInt(durInput.value, 10) || 1 : 1;

    const hourlyRate = activeYachtForModal.priceINR || activeYachtForModal.priceAED || 25000;
    let baseRate = hourlyRate * hours;

    // Addons
    let addons = 0;
    document.querySelectorAll('.addon-check:checked').forEach((ch) => {
      addons += parseInt(ch.getAttribute('data-price-inr') || ch.getAttribute('data-price-aed'), 10) || 0;
    });

    const total = baseRate + addons;
    const totalEl = document.getElementById('modal-calc-total');
    if (totalEl) {
      totalEl.textContent = formatPrice(total);
    }
  }

  // ==========================================================================
  // 5. FAQ ACCORDION
  // ==========================================================================
  function initFAQAccordion() {
    const faqCards = document.querySelectorAll('.faq-card');
    faqCards.forEach((card) => {
      const btn = card.querySelector('.faq-question-btn');
      const pane = card.querySelector('.faq-answer-pane');

      if (btn && pane && !btn.dataset.faqBound) {
        btn.dataset.faqBound = '1';
        btn.addEventListener('click', () => {
          const isOpen = card.classList.contains('active');

          // Close others
          faqCards.forEach(c => {
            c.classList.remove('active');
            const p = c.querySelector('.faq-answer-pane');
            if (p) p.style.maxHeight = null;
          });

          if (!isOpen) {
            card.classList.add('active');
            pane.style.maxHeight = pane.scrollHeight + 30 + 'px';
          }
        });
      }
    });

    // Open first FAQ by default
    if (faqCards.length > 0) {
      const firstCard = faqCards[0];
      const firstPane = firstCard.querySelector('.faq-answer-pane');
      firstCard.classList.add('active');
      if (firstPane) firstPane.style.maxHeight = firstPane.scrollHeight + 30 + 'px';
    }
  }

  // ==========================================================================
  // 6. MOBILE DRAWER NAVIGATION
  // ==========================================================================
  function initMobileDrawer() {
    if (mobileMenuToggle && mobileDrawer) {
      mobileMenuToggle.addEventListener('click', () => {
        mobileDrawer.classList.add('open');
        document.body.style.overflow = 'hidden';
      });
    }

    if (mobileDrawerClose && mobileDrawer) {
      mobileDrawerClose.addEventListener('click', () => {
        mobileDrawer.classList.remove('open');
        document.body.style.overflow = '';
      });
    }

    if (mobileDrawer) {
      mobileDrawer.addEventListener('click', (e) => {
        if (e.target === mobileDrawer) {
          mobileDrawer.classList.remove('open');
          document.body.style.overflow = '';
        }
      });
    }

    // Close on navigation link click
    document.querySelectorAll('.mobile-nav-link').forEach((link) => {
      link.addEventListener('click', () => {
        if (mobileDrawer) {
          mobileDrawer.classList.remove('open');
          document.body.style.overflow = '';
        }
      });
    });
  }

  // ==========================================================================
  // 10. MARINA LOCATIONS MAP TABS (Clean Minimalist Card)
  // ==========================================================================
  function initMarinaMapTabs() {
    const pills = document.querySelectorAll('.map-pill');
    const iframe = document.getElementById('marina-iframe');
    const titleEl = document.getElementById('map-hub-title');
    const addressEl = document.getElementById('map-address-text');
    const coordsEl = document.getElementById('map-coords-text');
    const hoursEl = document.getElementById('map-hub-hours');
    const tagEl = document.getElementById('map-hub-tag');
    const directLink = document.getElementById('map-direct-link');

    if (!pills.length || !iframe) return;

    pills.forEach((pill) => {
      if (pill.dataset.mapBound) return;
      pill.dataset.mapBound = '1';
      pill.addEventListener('click', () => {
        pills.forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');

        const mapUrl = pill.getAttribute('data-map-url');
        const title = pill.getAttribute('data-title');
        const address = pill.getAttribute('data-address');
        const coords = pill.getAttribute('data-coords');
        const hours = pill.getAttribute('data-hours');
        const tag = pill.getAttribute('data-tag');
        const navUrl = pill.getAttribute('data-nav-url');

        if (mapUrl && iframe) iframe.src = mapUrl;
        if (title && titleEl) titleEl.textContent = title;
        if (address && addressEl) addressEl.textContent = address;
        if (coords && coordsEl) coordsEl.textContent = coords;
        if (hours && hoursEl) hoursEl.textContent = `✦ Open ${hours}`;
        if (tag && tagEl) tagEl.textContent = tag;
        if (navUrl && directLink) directLink.href = navUrl;
      });
    });
  }

  // ==========================================================================
  // 11. HILTON WAVES MAP MODAL
  // ==========================================================================
  function toggleMapModal(show) {
    const modal = document.getElementById('mapModal');
    const highResImg = document.getElementById('highResMap');
    const fullMapPath = "assets/tourism-map.png";

    if (!modal || !highResImg) return;

    if (show) {
      modal.style.display = 'flex';
      modal.classList.remove('hidden');

      setTimeout(() => modal.classList.add('show'), 10);
      document.body.style.overflow = 'hidden';

      highResImg.src = fullMapPath;

      const revealImage = () => {
        highResImg.classList.remove('opacity-0');
        highResImg.classList.add('opacity-100');

        const wrapper = document.getElementById('mapWrapper');
        if (wrapper) {
          wrapper.scrollLeft = (wrapper.scrollWidth - wrapper.clientWidth) / 2;
          wrapper.scrollTop = (wrapper.scrollHeight - wrapper.clientHeight) / 4;
        }
      };

      if (highResImg.complete) {
        revealImage();
      } else {
        highResImg.onload = revealImage;
      }
    } else {
      modal.classList.remove('show');
      setTimeout(() => {
        modal.classList.add('hidden');
        modal.style.display = 'none';
        highResImg.classList.add('opacity-0');
      }, 500);
      document.body.style.overflow = '';
    }
  }

  window.toggleMapModal = toggleMapModal;

})();
