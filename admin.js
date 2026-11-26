(function () {
  'use strict';

  // ── Application State ───────────────────────────────────────────────────
  const state = {
    user: null,
    view: 'dashboard',
    contentTab: 'whyChooseUs',
    dashboard: null,
    cms: {
      hero: {},
      categories: [],
      yachts: [],
      content: {},
      media: []
    },
    yachtFilters: {
      search: '',
      categoryId: 'all',
      status: 'all',
      sort: 'order'
    },
    mediaFilters: {
      search: '',
      folder: 'all',
      usage: 'all'
    }
  };

  const VIEW_TITLES = {
    dashboard: 'Dashboard Overview',
    categories: 'Category Management',
    yachts: 'Yachts & Fleet Management',
    hero: 'Hero Section Editor',
    content: 'Website Content & Settings',
    media: 'Image & Media Manager',
    security: 'Security & Backups'
  };

  // ── Helpers ─────────────────────────────────────────────────────────────
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 KB';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatINR(val) {
    return `₹${Math.round(Number(val) || 0).toLocaleString('en-IN')}`;
  }

  function toast(msg, type = 'ok') {
    const stack = document.getElementById('toast-stack');
    const el = document.createElement('div');
    el.className = `toast-item ${type}`;
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  async function api(url, options = {}) {
    const opts = { credentials: 'include', ...options };
    if (opts.body && !(opts.body instanceof FormData) && typeof opts.body === 'object') {
      opts.headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
      opts.body = JSON.stringify(opts.body);
    }
    const res = await fetch(url, opts);
    if (res.status === 401 && !url.startsWith('/api/auth/login')) {
      showLogin();
      throw new Error('Session expired. Please log in again.');
    }
    const json = await res.json().catch(() => ({ success: false, message: 'Invalid server response' }));
    if (!res.ok) {
      const err = new Error(json.message || `Request failed (${res.status})`);
      err.status = res.status;
      err.payload = json;
      throw err;
    }
    return json;
  }

  function openModal({ title, bodyHtml, footerHtml, small = false, onMount }) {
    const overlay = document.getElementById('cms-modal');
    const box = document.getElementById('cms-modal-box');
    const titleEl = document.getElementById('cms-modal-title');
    const bodyEl = document.getElementById('cms-modal-body');
    const footerEl = document.getElementById('cms-modal-footer');

    box.className = small ? 'modal-box sm' : 'modal-box';
    titleEl.textContent = title;
    bodyEl.innerHTML = bodyHtml;
    footerEl.innerHTML = footerHtml || '';
    overlay.classList.add('open');
    if (typeof onMount === 'function') onMount(bodyEl, footerEl);
  }

  function closeModal() {
    document.getElementById('cms-modal').classList.remove('open');
  }

  function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = true, extraHtml = '' }) {
    return new Promise((resolve) => {
      openModal({
        title,
        small: true,
        bodyHtml: `<p style="font-size:0.88rem;color:var(--text-muted);line-height:1.55;">${esc(message)}</p>${extraHtml}`,
        footerHtml: `
          <button type="button" class="btn" id="dlg-cancel">Cancel</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-gold'}" id="dlg-confirm">${esc(confirmLabel)}</button>
        `,
        onMount: (bodyEl, footerEl) => {
          footerEl.querySelector('#dlg-cancel').addEventListener('click', () => { closeModal(); resolve(null); });
          footerEl.querySelector('#dlg-confirm').addEventListener('click', () => {
            const checked = bodyEl.querySelector('#dlg-extra-check')?.checked || false;
            closeModal();
            resolve({ confirmed: true, extraChecked: checked });
          });
        }
      });
    });
  }

  /**
   * Optional client-side image optimization (resize max 1920px & compress to WebP).
   */
  async function optimizeImageFile(file) {
    if (!file || !file.type.startsWith('image/') || file.type === 'image/gif') return file;
    return new Promise((resolve) => {
      const img = new Image();
      const objUrl = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(objUrl);
        const maxDim = 1920;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob((blob) => {
          if (!blob || blob.size >= file.size) return resolve(file);
          const base = file.name.replace(/\.[^.]+$/, '');
          resolve(new File([blob], `${base}.webp`, { type: 'image/webp' }));
        }, 'image/webp', 0.85);
      };
      img.onerror = () => { URL.revokeObjectURL(objUrl); resolve(file); };
      img.src = objUrl;
    });
  }

  /**
   * Reusable Media Library picker modal.
   */
  async function openMediaPicker(onSelect) {
    try {
      const res = await api('/api/admin/media');
      state.cms.media = res.data || [];
    } catch (err) {
      return toast(err.message, 'er');
    }

    openModal({
      title: 'Select Image from Media Library',
      bodyHtml: `
        <div class="toolbar">
          <input type="text" id="mp-search" class="input search-input" placeholder="Search filename..." />
        </div>
        <div class="media-grid" id="mp-grid"></div>
      `,
      footerHtml: `<button type="button" class="btn" id="mp-close">Close</button>`,
      onMount: (bodyEl, footerEl) => {
        footerEl.querySelector('#mp-close').addEventListener('click', closeModal);
        const grid = bodyEl.querySelector('#mp-grid');
        const search = bodyEl.querySelector('#mp-search');

        const draw = () => {
          const q = search.value.trim().toLowerCase();
          const items = (state.cms.media || []).filter(m => !q || m.filename.toLowerCase().includes(q));
          grid.innerHTML = items.map(m => `
            <div class="media-card" style="cursor:pointer;" data-url="${esc(m.url)}">
              <div class="media-thumb-box"><img src="${esc(m.url)}" alt="${esc(m.filename)}" /></div>
              <div class="media-body">
                <div class="media-name">${esc(m.filename)}</div>
                <div class="media-meta">${formatBytes(m.size)}</div>
              </div>
            </div>
          `).join('') || '<p style="color:var(--text-muted);">No matching images.</p>';

          grid.querySelectorAll('.media-card').forEach(card => {
            card.addEventListener('click', () => {
              const url = card.getAttribute('data-url');
              closeModal();
              onSelect(url);
            });
          });
        };

        search.addEventListener('input', draw);
        draw();
      }
    });
  }

  // ── Auth & Shell Bootstrap ──────────────────────────────────────────────
  function showLogin() {
    state.user = null;
    document.getElementById('app-shell').style.display = 'none';
    document.getElementById('login-view').style.display = 'flex';
  }

  function showApp(user) {
    state.user = user;
    document.getElementById('login-view').style.display = 'none';
    document.getElementById('app-shell').style.display = 'flex';
    document.getElementById('admin-user-badge').textContent = user.username;
  }

  async function refreshAllData() {
    const [dashRes, stateRes, mediaRes] = await Promise.all([
      api('/api/admin/dashboard'),
      api('/api/admin/state'),
      api('/api/admin/media')
    ]);
    state.dashboard = dashRes.data;
    state.cms = {
      ...stateRes.data,
      media: mediaRes.data || stateRes.data.media || []
    };
  }

  async function switchView(view) {
    state.view = view;
    document.querySelectorAll('#sidebar-nav .nav-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-view') === view);
    });
    document.getElementById('topbar-title').textContent = VIEW_TITLES[view] || 'Dashboard';
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebar-backdrop').classList.remove('open');
    await renderCurrentView();
  }

  async function renderCurrentView() {
    const root = document.getElementById('view-root');
    try {
      if (state.view === 'dashboard') await renderDashboard(root);
      else if (state.view === 'categories') await renderCategories(root);
      else if (state.view === 'yachts') await renderYachts(root);
      else if (state.view === 'hero') await renderHero(root);
      else if (state.view === 'content') await renderContent(root);
      else if (state.view === 'media') await renderMedia(root);
      else if (state.view === 'security') renderSecurity(root);
    } catch (err) {
      toast(err.message, 'er');
    }
  }

  // ── 1. DASHBOARD VIEW ───────────────────────────────────────────────────
  async function renderDashboard(root) {
    await refreshAllData();
    const { stats, recentYachts, categoryBreakdown } = state.dashboard;

    root.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Total Yachts</div>
          <div class="kpi-value">${stats.totalYachts}</div>
          <div class="kpi-sub">${stats.activeYachts} active · ${stats.inactiveYachts} inactive</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Active Fleet</div>
          <div class="kpi-value" style="color:#4ade80;">${stats.activeYachts}</div>
          <div class="kpi-sub">Visible on live site</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Categories</div>
          <div class="kpi-value">${stats.totalCategories}</div>
          <div class="kpi-sub">${stats.enabledCategories} enabled</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Media Library</div>
          <div class="kpi-value">${stats.totalMedia}</div>
          <div class="kpi-sub">Hosted image assets</div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <div class="card-title">Quick Management Actions</div>
            <div class="card-sub">Jump directly into common CMS tasks</div>
          </div>
        </div>
        <div class="quick-actions">
          <button type="button" class="btn btn-gold" id="qa-add-yacht">+ Add New Yacht</button>
          <button type="button" class="btn" id="qa-add-cat">+ Add Category</button>
          <button type="button" class="btn" id="qa-edit-hero">Edit Hero Banner</button>
          <button type="button" class="btn" id="qa-media">Upload Media</button>
          <button type="button" class="btn" id="qa-backup">Create Snapshot Backup</button>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-head">
            <div class="card-title">Categories Breakdown</div>
            <button type="button" class="btn btn-sm" id="dash-go-cats">Manage</button>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Category</th><th>Status</th><th>Yachts</th></tr></thead>
              <tbody>
                ${categoryBreakdown.map(c => `
                  <tr>
                    <td><strong>${esc(c.name)}</strong></td>
                    <td><span class="badge ${c.enabled ? 'badge-green' : 'badge-muted'}">${c.enabled ? 'Enabled' : 'Disabled'}</span></td>
                    <td><span class="badge badge-gold">${c.activeCount}/${c.count}</span></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <div class="card-title">Recently Added Yachts</div>
            <button type="button" class="btn btn-sm" id="dash-go-yachts">View All</button>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Yacht</th><th>Price/hr</th><th>Status</th><th></th></tr></thead>
              <tbody>
                ${recentYachts.map(y => `
                  <tr>
                    <td>
                      <div style="display:flex;align-items:center;gap:0.65rem;">
                        <img class="thumb" src="${esc(y.coverImage)}" alt="" />
                        <div>
                          <div style="font-weight:700;">${esc(y.name)}</div>
                          <div style="font-size:0.72rem;color:var(--text-muted);">${esc(y.category)}</div>
                        </div>
                      </div>
                    </td>
                    <td>${formatINR(y.priceINR)}</td>
                    <td><span class="badge ${y.active !== false ? 'badge-green' : 'badge-red'}">${y.active !== false ? 'Active' : 'Inactive'}</span></td>
                    <td><button type="button" class="btn btn-sm dash-edit-yacht" data-id="${esc(y.id)}">Edit</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    root.querySelector('#qa-add-yacht').addEventListener('click', () => {
      switchView('yachts').then(() => openYachtModal(null));
    });
    root.querySelector('#qa-add-cat').addEventListener('click', () => {
      switchView('categories').then(() => openCategoryModal(null));
    });
    root.querySelector('#qa-edit-hero').addEventListener('click', () => switchView('hero'));
    root.querySelector('#qa-media').addEventListener('click', () => switchView('media'));
    root.querySelector('#qa-backup').addEventListener('click', async () => {
      try {
        const res = await api('/api/admin/backup/create', { method: 'POST', body: { reason: 'dashboard' } });
        toast(res.message);
      } catch (err) { toast(err.message, 'er'); }
    });
    root.querySelector('#dash-go-cats').addEventListener('click', () => switchView('categories'));
    root.querySelector('#dash-go-yachts').addEventListener('click', () => switchView('yachts'));
    root.querySelectorAll('.dash-edit-yacht').forEach(btn => {
      btn.addEventListener('click', () => {
        const y = state.cms.yachts.find(item => item.id === btn.getAttribute('data-id'));
        if (y) openYachtModal(y);
      });
    });
  }

  // ── 2. CATEGORIES VIEW (Full CRUD) ──────────────────────────────────────
  async function renderCategories(root) {
    const res = await api('/api/admin/categories');
    state.cms.categories = res.data || [];

    root.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div>
            <div class="card-title">Yacht Categories</div>
            <div class="card-sub">Changes dynamically control homepage sections, navigation menus, and yacht assignments.</div>
          </div>
          <button type="button" class="btn btn-gold" id="btn-add-cat">+ Add Category</button>
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Order</th>
                <th>Category</th>
                <th>Description</th>
                <th>Yachts</th>
                <th>Enabled</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${state.cms.categories.map((cat, idx) => `
                <tr>
                  <td style="white-space:nowrap;">
                    <button type="button" class="btn btn-sm cat-move" data-id="${esc(cat.id)}" data-dir="-1" ${idx === 0 ? 'disabled' : ''}>↑</button>
                    <button type="button" class="btn btn-sm cat-move" data-id="${esc(cat.id)}" data-dir="1" ${idx === state.cms.categories.length - 1 ? 'disabled' : ''}>↓</button>
                  </td>
                  <td>
                    <div style="display:flex;align-items:center;gap:0.75rem;">
                      <img class="thumb" src="${esc(cat.image)}" alt="" />
                      <div>
                        <div style="font-weight:700;">${esc(cat.name)}</div>
                        <div style="font-size:0.72rem;color:var(--text-muted);">slug: ${esc(cat.slug)}</div>
                      </div>
                    </div>
                  </td>
                  <td style="max-width:320px;color:var(--text-muted);font-size:0.8rem;">${esc(cat.description || '—')}</td>
                  <td><span class="badge badge-gold">${cat.yachtCount || 0} yachts</span></td>
                  <td>
                    <label class="switch">
                      <input type="checkbox" class="cat-toggle" data-id="${esc(cat.id)}" ${cat.enabled !== false ? 'checked' : ''} />
                      <span class="slider"></span>
                    </label>
                  </td>
                  <td style="white-space:nowrap;">
                    <button type="button" class="btn btn-sm cat-edit" data-id="${esc(cat.id)}">Edit</button>
                    <button type="button" class="btn btn-sm btn-danger cat-del" data-id="${esc(cat.id)}">Delete</button>
                  </td>
                </tr>
              `).join('') || '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">No categories found.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;

    root.querySelector('#btn-add-cat').addEventListener('click', () => openCategoryModal(null));
    root.querySelectorAll('.cat-edit').forEach(btn => {
      btn.addEventListener('click', () => {
        const cat = state.cms.categories.find(c => c.id === btn.getAttribute('data-id'));
        if (cat) openCategoryModal(cat);
      });
    });

    root.querySelectorAll('.cat-toggle').forEach(chk => {
      chk.addEventListener('change', async () => {
        const id = chk.getAttribute('data-id');
        try {
          await api(`/api/admin/categories/${id}`, { method: 'PUT', body: { enabled: chk.checked } });
          toast(`Category ${chk.checked ? 'enabled' : 'disabled'}`);
        } catch (err) {
          chk.checked = !chk.checked;
          toast(err.message, 'er');
        }
      });
    });

    root.querySelectorAll('.cat-move').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const dir = Number(btn.getAttribute('data-dir'));
        const list = state.cms.categories.slice();
        const i = list.findIndex(c => c.id === id);
        const j = i + dir;
        if (i < 0 || j < 0 || j >= list.length) return;
        [list[i], list[j]] = [list[j], list[i]];
        try {
          await api('/api/admin/categories/reorder', { method: 'PUT', body: { orderedIds: list.map(c => c.id) } });
          toast('Category order updated');
          renderCategories(root);
        } catch (err) { toast(err.message, 'er'); }
      });
    });

    root.querySelectorAll('.cat-del').forEach(btn => {
      btn.addEventListener('click', () => handleDeleteCategory(btn.getAttribute('data-id')));
    });
  }

  function openCategoryModal(cat) {
    const isEdit = Boolean(cat);
    let selectedImageUrl = cat?.image || './assets/kochi-yacht-sunset.jpg';

    openModal({
      title: isEdit ? `Edit Category: ${cat.name}` : 'Add New Category',
      bodyHtml: `
        <form id="cat-form">
          <div class="form-grid-2">
            <div class="field">
              <label>Category Name *</label>
              <input type="text" id="cf-name" class="input" required value="${esc(cat?.name || '')}" placeholder="e.g. Comfort Class" />
            </div>
            <div class="field">
              <label>URL Slug</label>
              <input type="text" id="cf-slug" class="input" value="${esc(cat?.slug || '')}" placeholder="auto-generated" />
            </div>
          </div>
          <div class="field">
            <label>Description</label>
            <textarea id="cf-desc" class="textarea" placeholder="Short description displayed under the category heading">${esc(cat?.description || '')}</textarea>
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label>Display Order</label>
              <input type="number" id="cf-order" class="input" value="${esc(cat?.order ?? (state.cms.categories.length + 1))}" min="1" />
            </div>
            <div class="field" style="display:flex;align-items:center;gap:0.75rem;padding-top:1.6rem;">
              <label class="switch">
                <input type="checkbox" id="cf-enabled" ${cat?.enabled !== false ? 'checked' : ''} />
                <span class="slider"></span>
              </label>
              <span style="font-size:0.85rem;font-weight:700;">Enabled on Website</span>
            </div>
          </div>
          <div class="field">
            <label>Category Image</label>
            <div style="display:flex;align-items:center;gap:1rem;flex-wrap:wrap;margin-bottom:0.6rem;">
              <img id="cf-preview" src="${esc(selectedImageUrl)}" style="width:120px;height:76px;object-fit:cover;border-radius:8px;border:1px solid var(--border);" />
              <div style="display:flex;flex-direction:column;gap:0.45rem;">
                <input type="file" id="cf-file" accept="image/*" class="input" style="padding:0.4rem;" />
                <button type="button" class="btn btn-sm" id="cf-pick-media">Choose from Media Library</button>
              </div>
            </div>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn" id="cf-cancel">Cancel</button>
        <button type="button" class="btn btn-gold" id="cf-save">${isEdit ? 'Save Changes' : 'Create Category'}</button>
      `,
      onMount: (bodyEl, footerEl) => {
        const preview = bodyEl.querySelector('#cf-preview');
        const fileInput = bodyEl.querySelector('#cf-file');
        const nameInput = bodyEl.querySelector('#cf-name');
        const slugInput = bodyEl.querySelector('#cf-slug');

        if (!isEdit) {
          nameInput.addEventListener('input', () => {
            slugInput.value = nameInput.value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
          });
        }

        fileInput.addEventListener('change', () => {
          const f = fileInput.files[0];
          if (!f) return;
          const r = new FileReader();
          r.onload = e => { preview.src = e.target.result; };
          r.readAsDataURL(f);
        });

        bodyEl.querySelector('#cf-pick-media').addEventListener('click', () => {
          openMediaPicker((url) => {
            selectedImageUrl = url;
            fileInput.value = '';
            openCategoryModal({
              ...(cat || {}),
              name: nameInput.value,
              slug: slugInput.value,
              description: bodyEl.querySelector('#cf-desc').value,
              order: bodyEl.querySelector('#cf-order').value,
              enabled: bodyEl.querySelector('#cf-enabled').checked,
              image: url
            });
          });
        });

        footerEl.querySelector('#cf-cancel').addEventListener('click', closeModal);
        footerEl.querySelector('#cf-save').addEventListener('click', async () => {
          const name = nameInput.value.trim();
          if (!name) return toast('Category name is required', 'er');

          const fd = new FormData();
          fd.append('name', name);
          fd.append('slug', slugInput.value.trim());
          fd.append('description', bodyEl.querySelector('#cf-desc').value.trim());
          fd.append('order', bodyEl.querySelector('#cf-order').value || '1');
          fd.append('enabled', String(bodyEl.querySelector('#cf-enabled').checked));
          if (fileInput.files[0]) {
            fd.append('image', fileInput.files[0]);
          } else {
            fd.append('imageUrl', selectedImageUrl);
          }

          try {
            if (isEdit) {
              await api(`/api/admin/categories/${cat.id}`, { method: 'PUT', body: fd });
              toast('Category updated!');
            } else {
              await api('/api/admin/categories', { method: 'POST', body: fd });
              toast('Category created!');
            }
            closeModal();
            renderCurrentView();
          } catch (err) { toast(err.message, 'er'); }
        });
      }
    });
  }

  async function handleDeleteCategory(id) {
    const cat = state.cms.categories.find(c => c.id === id);
    if (!cat) return;

    try {
      await api(`/api/admin/categories/${id}`, { method: 'DELETE' });
      toast(`Category "${cat.name}" deleted`);
      renderCurrentView();
    } catch (err) {
      if (err.status === 409 && err.payload?.requiresResolution) {
        const others = state.cms.categories.filter(c => c.id !== id);
        openModal({
          title: `Resolve Yachts in "${cat.name}"`,
          small: true,
          bodyHtml: `
            <p style="font-size:0.86rem;color:var(--text-muted);margin-bottom:1rem;">
              This category currently contains <strong>${err.payload.yachtCount}</strong> yacht(s). Choose how to handle them before deleting:
            </p>
            ${others.length ? `
              <div class="field">
                <label>Option 1: Reassign yachts to another category</label>
                <select id="del-cat-target" class="select">
                  ${others.map(o => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('')}
                </select>
              </div>
            ` : '<p style="font-size:0.8rem;color:var(--amber);margin-bottom:0.75rem;">No other categories exist to reassign yachts.</p>'}
          `,
          footerHtml: `
            <button type="button" class="btn" id="dc-cancel">Cancel</button>
            ${others.length ? `<button type="button" class="btn btn-gold" id="dc-reassign">Reassign &amp; Delete</button>` : ''}
            <button type="button" class="btn btn-danger" id="dc-cascade">Delete Category &amp; Yachts</button>
          `,
          onMount: (bodyEl, footerEl) => {
            footerEl.querySelector('#dc-cancel').addEventListener('click', closeModal);
            const reassignBtn = footerEl.querySelector('#dc-reassign');
            if (reassignBtn) {
              reassignBtn.addEventListener('click', async () => {
                const targetId = bodyEl.querySelector('#del-cat-target').value;
                try {
                  await api(`/api/admin/categories/${id}?mode=reassign&targetCategoryId=${encodeURIComponent(targetId)}`, { method: 'DELETE' });
                  closeModal();
                  toast('Yachts reassigned and category deleted!');
                  renderCurrentView();
                } catch (e) { toast(e.message, 'er'); }
              });
            }
            footerEl.querySelector('#dc-cascade').addEventListener('click', async () => {
              try {
                await api(`/api/admin/categories/${id}?mode=delete_yachts`, { method: 'DELETE' });
                closeModal();
                toast('Category and its yachts deleted (snapshot backup saved).');
                renderCurrentView();
              } catch (e) { toast(e.message, 'er'); }
            });
          }
        });
      } else {
        toast(err.message, 'er');
      }
    }
  }

  // ── 3. YACHTS / FLEET VIEW (Full CRUD + Drag-Drop + Duplicate) ──────────
  async function renderYachts(root) {
    const [catsRes, yachtsRes] = await Promise.all([
      api('/api/admin/categories'),
      api(`/api/admin/yachts?search=${encodeURIComponent(state.yachtFilters.search)}&categoryId=${encodeURIComponent(state.yachtFilters.categoryId)}&status=${encodeURIComponent(state.yachtFilters.status)}&sort=${encodeURIComponent(state.yachtFilters.sort)}`)
    ]);
    state.cms.categories = catsRes.data || [];
    const list = yachtsRes.data || [];
    if (state.yachtFilters.search === '' && state.yachtFilters.categoryId === 'all' && state.yachtFilters.status === 'all') {
      state.cms.yachts = list;
    }

    const canDragOrder = state.yachtFilters.sort === 'order' && !state.yachtFilters.search && state.yachtFilters.categoryId === 'all' && state.yachtFilters.status === 'all';

    root.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div>
            <div class="card-title">Fleet Inventory (${list.length})</div>
            <div class="card-sub">${canDragOrder ? 'Drag rows with ⋮⋮ to reorder display order on the live website.' : 'Reset filters and set Sort to "Display Order" to drag-and-drop reorder.'}</div>
          </div>
          <button type="button" class="btn btn-gold" id="btn-add-yacht">+ Add New Yacht</button>
        </div>

        <div class="toolbar">
          <input type="text" id="yf-search" class="input search-input" placeholder="Search yachts by name, category..." value="${esc(state.yachtFilters.search)}" />
          <select id="yf-cat" class="select">
            <option value="all">All Categories</option>
            ${state.cms.categories.map(c => `<option value="${esc(c.id)}" ${state.yachtFilters.categoryId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>
          <select id="yf-status" class="select">
            <option value="all" ${state.yachtFilters.status === 'all' ? 'selected' : ''}>All Status</option>
            <option value="active" ${state.yachtFilters.status === 'active' ? 'selected' : ''}>Active Only</option>
            <option value="inactive" ${state.yachtFilters.status === 'inactive' ? 'selected' : ''}>Inactive Only</option>
          </select>
          <select id="yf-sort" class="select">
            <option value="order" ${state.yachtFilters.sort === 'order' ? 'selected' : ''}>Display Order</option>
            <option value="price_asc" ${state.yachtFilters.sort === 'price_asc' ? 'selected' : ''}>Price: Low → High</option>
            <option value="price_desc" ${state.yachtFilters.sort === 'price_desc' ? 'selected' : ''}>Price: High → Low</option>
            <option value="name" ${state.yachtFilters.sort === 'name' ? 'selected' : ''}>Name (A–Z)</option>
            <option value="newest" ${state.yachtFilters.sort === 'newest' ? 'selected' : ''}>Recently Added</option>
          </select>
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                ${canDragOrder ? '<th>Order</th>' : ''}
                <th>Yacht</th>
                <th>Category</th>
                <th>Specs</th>
                <th>Rate/hr</th>
                <th>Active</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody id="yachts-tbody">
              ${list.map(y => `
                <tr data-id="${esc(y.id)}" ${canDragOrder ? 'draggable="true"' : ''}>
                  ${canDragOrder ? `<td><span class="drag-handle" title="Drag to reorder">⋮⋮</span></td>` : ''}
                  <td>
                    <div style="display:flex;align-items:center;gap:0.75rem;">
                      <img class="thumb" src="${esc(y.coverImage)}" alt="" />
                      <div>
                        <div style="font-weight:700;">${esc(y.name)}</div>
                        <div style="font-size:0.72rem;color:var(--text-muted);">${(y.gallery || []).length} gallery photos</div>
                      </div>
                    </div>
                  </td>
                  <td><span class="badge badge-gold">${esc(y.category)}</span></td>
                  <td style="font-size:0.78rem;color:var(--text-muted);">${esc(y.length)} · ${y.guestCapacity} guests</td>
                  <td><strong>${formatINR(y.priceINR)}</strong></td>
                  <td>
                    <label class="switch">
                      <input type="checkbox" class="yacht-toggle" data-id="${esc(y.id)}" ${y.active !== false ? 'checked' : ''} />
                      <span class="slider"></span>
                    </label>
                  </td>
                  <td style="white-space:nowrap;">
                    <button type="button" class="btn btn-sm y-edit" data-id="${esc(y.id)}">Edit</button>
                    <button type="button" class="btn btn-sm y-dup" data-id="${esc(y.id)}">Duplicate</button>
                    <button type="button" class="btn btn-sm btn-danger y-del" data-id="${esc(y.id)}">Delete</button>
                  </td>
                </tr>
              `).join('') || '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);">No yachts match your filters.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;

    root.querySelector('#btn-add-yacht').addEventListener('click', () => openYachtModal(null));

    let searchTimer = null;
    root.querySelector('#yf-search').addEventListener('input', (e) => {
      state.yachtFilters.search = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => renderYachts(root), 250);
    });
    root.querySelector('#yf-cat').addEventListener('change', (e) => { state.yachtFilters.categoryId = e.target.value; renderYachts(root); });
    root.querySelector('#yf-status').addEventListener('change', (e) => { state.yachtFilters.status = e.target.value; renderYachts(root); });
    root.querySelector('#yf-sort').addEventListener('change', (e) => { state.yachtFilters.sort = e.target.value; renderYachts(root); });

    root.querySelectorAll('.yacht-toggle').forEach(chk => {
      chk.addEventListener('change', async () => {
        const id = chk.getAttribute('data-id');
        try {
          await api(`/api/admin/yachts/${id}`, { method: 'PUT', body: { active: chk.checked } });
          toast(`Yacht marked ${chk.checked ? 'active' : 'inactive'}`);
        } catch (err) {
          chk.checked = !chk.checked;
          toast(err.message, 'er');
        }
      });
    });

    root.querySelectorAll('.y-edit').forEach(btn => {
      btn.addEventListener('click', () => {
        const y = list.find(item => item.id === btn.getAttribute('data-id'));
        if (y) openYachtModal(y);
      });
    });

    root.querySelectorAll('.y-dup').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/admin/yachts/${btn.getAttribute('data-id')}/duplicate`, { method: 'POST' });
          toast('Yacht duplicated (set to inactive until reviewed)');
          renderYachts(root);
        } catch (err) { toast(err.message, 'er'); }
      });
    });

    root.querySelectorAll('.y-del').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const y = list.find(item => item.id === id);
        const res = await confirmDialog({
          title: 'Delete Yacht',
          message: `Are you sure you want to delete "${y?.name || id}"? This will immediately remove it from the website.`,
          confirmLabel: 'Delete Yacht',
          extraHtml: `
            <label style="display:flex;align-items:center;gap:0.5rem;margin-top:0.85rem;font-size:0.8rem;cursor:pointer;">
              <input type="checkbox" id="dlg-extra-check" checked />
              <span>Also delete unused uploaded images belonging only to this yacht</span>
            </label>
          `
        });
        if (!res?.confirmed) return;
        try {
          await api(`/api/admin/yachts/${id}?cleanupImages=${res.extraChecked}`, { method: 'DELETE' });
          toast('Yacht deleted');
          renderYachts(root);
        } catch (err) { toast(err.message, 'er'); }
      });
    });

    if (canDragOrder) {
      const tbody = root.querySelector('#yachts-tbody');
      let draggedRow = null;
      tbody.querySelectorAll('tr[draggable="true"]').forEach(row => {
        row.addEventListener('dragstart', () => { draggedRow = row; row.classList.add('dragging'); });
        row.addEventListener('dragend', () => {
          row.classList.remove('dragging');
          tbody.querySelectorAll('tr').forEach(r => r.classList.remove('drag-over'));
        });
        row.addEventListener('dragover', (e) => {
          e.preventDefault();
          if (row !== draggedRow) row.classList.add('drag-over');
        });
        row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
        row.addEventListener('drop', async (e) => {
          e.preventDefault();
          row.classList.remove('drag-over');
          if (!draggedRow || draggedRow === row) return;
          const rows = Array.from(tbody.querySelectorAll('tr'));
          const fromIdx = rows.indexOf(draggedRow);
          const toIdx = rows.indexOf(row);
          if (fromIdx < toIdx) row.after(draggedRow);
          else row.before(draggedRow);

          const orderedIds = Array.from(tbody.querySelectorAll('tr')).map(r => r.getAttribute('data-id'));
          try {
            await api('/api/admin/yachts/reorder', { method: 'PUT', body: { orderedIds } });
            toast('Display order saved');
          } catch (err) { toast(err.message, 'er'); }
        });
      });
    }
  }

  function openYachtModal(yacht) {
    const isEdit = Boolean(yacht);
    const working = {
      name: yacht?.name || '',
      categoryId: yacht?.categoryId || (state.cms.categories[0]?.id || ''),
      priceINR: yacht?.priceINR ?? 25000,
      order: yacht?.order ?? (state.cms.yachts.length + 1),
      active: yacht ? yacht.active !== false : true,
      length: yacht?.length || '20 m',
      guestCapacity: yacht?.guestCapacity ?? 15,
      speed: yacht?.speed || '22 Knots',
      cabins: yacht?.cabins || '2 Luxury Staterooms',
      bathrooms: yacht?.bathrooms || '2 En-suite Bathrooms',
      berth: yacht?.berth || 'Dubai Harbour Yacht Club',
      description: yacht?.description || '',
      features: (yacht?.features || []).join('\n'),
      amenities: (yacht?.amenities || state.cms.content?.yachtFeatures || []).join('\n'),
      coverImage: yacht?.coverImage || './assets/kochi-yacht-sunset.jpg',
      gallery: Array.isArray(yacht?.gallery) ? [...yacht.gallery] : []
    };

    const mountModal = () => {
      openModal({
        title: isEdit ? `Edit Yacht: ${yacht.name}` : 'Add New Yacht',
        bodyHtml: `
          <form id="yacht-form">
            <div class="form-grid-2">
              <div class="field">
                <label>Yacht Name *</label>
                <input type="text" id="yf-name" class="input" required value="${esc(working.name)}" placeholder="e.g. Dream Weaver 75 Flybridge" />
              </div>
              <div class="field">
                <label>Category *</label>
                <select id="yf-category" class="select">
                  ${state.cms.categories.map(c => `<option value="${esc(c.id)}" ${working.categoryId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
                </select>
              </div>
            </div>

            <div class="form-grid-3">
              <div class="field">
                <label>Hourly Price (INR)</label>
                <input type="number" id="yf-price" class="input" min="0" value="${esc(working.priceINR)}" />
              </div>
              <div class="field">
                <label>Length</label>
                <input type="text" id="yf-length" class="input" value="${esc(working.length)}" placeholder="24 m" />
              </div>
              <div class="field">
                <label>Passenger Capacity</label>
                <input type="number" id="yf-cap" class="input" min="1" value="${esc(working.guestCapacity)}" />
              </div>
            </div>

            <div class="form-grid-3">
              <div class="field">
                <label>Cruising Speed</label>
                <input type="text" id="yf-speed" class="input" value="${esc(working.speed)}" />
              </div>
              <div class="field">
                <label>Staterooms / Cabins</label>
                <input type="text" id="yf-cabins" class="input" value="${esc(working.cabins)}" />
              </div>
              <div class="field">
                <label>Home Berth</label>
                <input type="text" id="yf-berth" class="input" value="${esc(working.berth)}" />
              </div>
            </div>

            <div class="form-grid-2">
              <div class="field">
                <label>Display Order</label>
                <input type="number" id="yf-order" class="input" min="1" value="${esc(working.order)}" />
              </div>
              <div class="field" style="display:flex;align-items:center;gap:0.75rem;padding-top:1.6rem;">
                <label class="switch">
                  <input type="checkbox" id="yf-active" ${working.active ? 'checked' : ''} />
                  <span class="slider"></span>
                </label>
                <span style="font-size:0.85rem;font-weight:700;">Active (Visible on Website)</span>
              </div>
            </div>

            <div class="field">
              <label>Description</label>
              <textarea id="yf-desc" class="textarea" rows="3">${esc(working.description)}</textarea>
            </div>

            <div class="form-grid-2">
              <div class="field">
                <label>Highlights / Features (one per line)</label>
                <textarea id="yf-features" class="textarea" rows="4">${esc(working.features)}</textarea>
              </div>
              <div class="field">
                <label>Included Amenities &amp; Facilities (one per line)</label>
                <textarea id="yf-amenities" class="textarea" rows="4">${esc(working.amenities)}</textarea>
              </div>
            </div>

            <div class="field">
              <label>Cover Image</label>
              <div style="display:flex;align-items:center;gap:1rem;flex-wrap:wrap;">
                <img id="yf-cover-prev" src="${esc(working.coverImage)}" style="width:130px;height:82px;object-fit:cover;border-radius:8px;border:1px solid var(--border);" />
                <div style="display:flex;flex-direction:column;gap:0.45rem;">
                  <input type="file" id="yf-cover-file" accept="image/*" class="input" style="padding:0.4rem;" />
                  <button type="button" class="btn btn-sm" id="yf-pick-cover">Pick Cover from Media Library</button>
                </div>
              </div>
            </div>

            <div class="field">
              <label>Gallery Images (${working.gallery.length} saved)</label>
              <div class="gallery-editor-grid" id="yf-gallery-grid"></div>
              <div style="display:flex;gap:0.6rem;flex-wrap:wrap;margin-top:0.7rem;">
                <input type="file" id="yf-gallery-files" accept="image/*" multiple class="input" style="padding:0.4rem;flex:1;min-width:220px;" />
                <button type="button" class="btn btn-sm" id="yf-add-gallery-media">+ Add from Media Library</button>
              </div>
            </div>
          </form>
        `,
        footerHtml: `
          <button type="button" class="btn" id="yf-cancel">Cancel</button>
          <button type="button" class="btn btn-gold" id="yf-save">${isEdit ? 'Save Yacht Changes' : 'Create Yacht'}</button>
        `,
        onMount: (bodyEl, footerEl) => {
          const captureInputs = () => {
            working.name = bodyEl.querySelector('#yf-name').value;
            working.categoryId = bodyEl.querySelector('#yf-category').value;
            working.priceINR = bodyEl.querySelector('#yf-price').value;
            working.length = bodyEl.querySelector('#yf-length').value;
            working.guestCapacity = bodyEl.querySelector('#yf-cap').value;
            working.speed = bodyEl.querySelector('#yf-speed').value;
            working.cabins = bodyEl.querySelector('#yf-cabins').value;
            working.berth = bodyEl.querySelector('#yf-berth').value;
            working.order = bodyEl.querySelector('#yf-order').value;
            working.active = bodyEl.querySelector('#yf-active').checked;
            working.description = bodyEl.querySelector('#yf-desc').value;
            working.features = bodyEl.querySelector('#yf-features').value;
            working.amenities = bodyEl.querySelector('#yf-amenities').value;
          };

          const drawGallery = () => {
            const gEl = bodyEl.querySelector('#yf-gallery-grid');
            gEl.innerHTML = working.gallery.map((url, idx) => `
              <div class="gallery-chip">
                <img src="${esc(url)}" alt="" />
                <div class="gallery-chip-bar">
                  <button type="button" class="gallery-chip-btn g-left" data-idx="${idx}" title="Move left">←</button>
                  <button type="button" class="gallery-chip-btn g-cover" data-idx="${idx}" title="Set as cover">★</button>
                  <button type="button" class="gallery-chip-btn g-right" data-idx="${idx}" title="Move right">→</button>
                  <button type="button" class="gallery-chip-btn del g-del" data-idx="${idx}" title="Remove">×</button>
                </div>
              </div>
            `).join('') || '<span style="font-size:0.78rem;color:var(--text-muted);">No gallery images yet.</span>';

            gEl.querySelectorAll('.g-left').forEach(b => b.addEventListener('click', () => {
              const i = Number(b.getAttribute('data-idx'));
              if (i > 0) {
                [working.gallery[i - 1], working.gallery[i]] = [working.gallery[i], working.gallery[i - 1]];
                drawGallery();
              }
            }));
            gEl.querySelectorAll('.g-right').forEach(b => b.addEventListener('click', () => {
              const i = Number(b.getAttribute('data-idx'));
              if (i < working.gallery.length - 1) {
                [working.gallery[i + 1], working.gallery[i]] = [working.gallery[i], working.gallery[i + 1]];
                drawGallery();
              }
            }));
            gEl.querySelectorAll('.g-cover').forEach(b => b.addEventListener('click', () => {
              const i = Number(b.getAttribute('data-idx'));
              working.coverImage = working.gallery[i];
              bodyEl.querySelector('#yf-cover-prev').src = working.coverImage;
              toast('Cover image updated (click Save to apply)');
            }));
            gEl.querySelectorAll('.g-del').forEach(b => b.addEventListener('click', () => {
              const i = Number(b.getAttribute('data-idx'));
              working.gallery.splice(i, 1);
              drawGallery();
            }));
          };

          drawGallery();

          const coverFileInput = bodyEl.querySelector('#yf-cover-file');
          coverFileInput.addEventListener('change', () => {
            const f = coverFileInput.files[0];
            if (!f) return;
            const r = new FileReader();
            r.onload = e => { bodyEl.querySelector('#yf-cover-prev').src = e.target.result; };
            r.readAsDataURL(f);
          });

          bodyEl.querySelector('#yf-pick-cover').addEventListener('click', () => {
            captureInputs();
            openMediaPicker((url) => {
              working.coverImage = url;
              mountModal();
            });
          });

          bodyEl.querySelector('#yf-add-gallery-media').addEventListener('click', () => {
            captureInputs();
            openMediaPicker((url) => {
              if (!working.gallery.includes(url)) working.gallery.push(url);
              mountModal();
            });
          });

          footerEl.querySelector('#yf-cancel').addEventListener('click', closeModal);
          footerEl.querySelector('#yf-save').addEventListener('click', async () => {
            captureInputs();
            if (!working.name.trim()) return toast('Yacht name is required', 'er');

            const fd = new FormData();
            fd.append('name', working.name.trim());
            fd.append('categoryId', working.categoryId);
            fd.append('priceINR', working.priceINR);
            fd.append('length', working.length);
            fd.append('guestCapacity', working.guestCapacity);
            fd.append('speed', working.speed);
            fd.append('cabins', working.cabins);
            fd.append('bathrooms', working.bathrooms);
            fd.append('berth', working.berth);
            fd.append('order', working.order);
            fd.append('active', String(working.active));
            fd.append('description', working.description);
            fd.append('features', working.features);
            fd.append('amenities', working.amenities);
            fd.append('existingGallery', JSON.stringify(working.gallery));

            if (coverFileInput.files[0]) {
              fd.append('coverImage', coverFileInput.files[0]);
            } else {
              fd.append('coverImageUrl', working.coverImage);
            }

            const galleryFiles = bodyEl.querySelector('#yf-gallery-files').files;
            Array.from(galleryFiles).forEach(f => fd.append('galleryImages', f));

            const saveBtn = footerEl.querySelector('#yf-save');
            saveBtn.disabled = true;
            try {
              if (isEdit) {
                await api(`/api/admin/yachts/${yacht.id}`, { method: 'PUT', body: fd });
                toast('Yacht updated!');
              } else {
                await api('/api/admin/yachts', { method: 'POST', body: fd });
                toast('New yacht added!');
              }
              closeModal();
              renderCurrentView();
            } catch (err) {
              toast(err.message, 'er');
            } finally {
              saveBtn.disabled = false;
            }
          });
        }
      });
    };

    mountModal();
  }

  // ── 4. HERO SECTION VIEW ────────────────────────────────────────────────
  async function renderHero(root) {
    const res = await api('/api/admin/state');
    state.cms = { ...state.cms, ...res.data };
    const h = state.cms.hero || {};
    let selectedBg = h.backgroundImage || './assets/hero-kerala-yacht.jpg';

    root.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <div class="card-head">
            <div>
              <div class="card-title">Hero Section Settings</div>
              <div class="card-sub">Changes reflect immediately on the public homepage.</div>
            </div>
            <label class="switch" title="Enable/Disable Hero">
              <input type="checkbox" id="h-enabled" ${h.enabled !== false ? 'checked' : ''} />
              <span class="slider"></span>
            </label>
          </div>

          <div class="field">
            <label>Hero Title</label>
            <input type="text" id="h-title" class="input" value="${esc(h.title || '')}" />
          </div>
          <div class="field">
            <label>Subtitle / Eyebrow</label>
            <input type="text" id="h-subtitle" class="input" value="${esc(h.subtitle || '')}" />
          </div>
          <div class="field">
            <label>Description</label>
            <textarea id="h-desc" class="textarea" rows="3">${esc(h.description || '')}</textarea>
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label>Primary CTA Text</label>
              <input type="text" id="h-cta-text" class="input" value="${esc(h.ctaText || '')}" />
            </div>
            <div class="field">
              <label>Primary CTA URL</label>
              <input type="text" id="h-cta-url" class="input" value="${esc(h.ctaUrl || '')}" />
            </div>
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label>Secondary CTA Text</label>
              <input type="text" id="h-cta2-text" class="input" value="${esc(h.secondaryCtaText || '')}" />
            </div>
            <div class="field">
              <label>Secondary CTA URL</label>
              <input type="text" id="h-cta2-url" class="input" value="${esc(h.secondaryCtaUrl || '')}" />
            </div>
          </div>
          <div class="field">
            <label>Hero Features (one per line)</label>
            <textarea id="h-features" class="textarea" rows="2">${esc((h.features || []).join('\n'))}</textarea>
          </div>
          <div class="field">
            <label>Image Focal Position</label>
            <select id="h-pos" class="select">
              ${['center 38%', 'center center', 'center top', 'center bottom', 'left center', 'right center'].map(p =>
                `<option value="${p}" ${(h.imagePosition || 'center 38%') === p ? 'selected' : ''}>${p}</option>`
              ).join('')}
            </select>
          </div>
          <div class="field">
            <label>Background Image</label>
            <div style="display:flex;gap:0.6rem;flex-wrap:wrap;">
              <input type="file" id="h-file" accept="image/*" class="input" style="padding:0.4rem;flex:1;" />
              <button type="button" class="btn" id="h-pick-media">Choose from Media Library</button>
            </div>
          </div>

          <button type="button" class="btn btn-gold" id="h-save" style="width:100%;padding:0.75rem;">Save Hero Section</button>
        </div>

        <div class="card">
          <div class="card-head">
            <div class="card-title">Live Hero Preview</div>
          </div>
          <div class="hero-preview-box" style="min-height:360px;">
            <img id="h-prev-img" src="${esc(selectedBg)}" style="object-position:${esc(h.imagePosition || 'center 38%')};" alt="Hero Preview" />
            <div class="hero-preview-overlay">
              <div id="h-prev-sub" style="font-size:0.72rem;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:#dfc073;margin-bottom:0.35rem;">${esc(h.subtitle || '')}</div>
              <h2 id="h-prev-title" style="font-size:1.75rem;font-weight:800;color:#fff;margin-bottom:0.4rem;">${esc(h.title || '')}</h2>
              <p id="h-prev-desc" style="font-size:0.84rem;color:rgba(255,255,255,0.9);margin-bottom:0.9rem;">${esc(h.description || '')}</p>
              <span id="h-prev-cta" class="btn btn-gold btn-sm">${esc(h.ctaText || 'See our Yachts')}</span>
            </div>
          </div>
        </div>
      </div>
    `;

    const syncPreview = () => {
      root.querySelector('#h-prev-title').textContent = root.querySelector('#h-title').value;
      root.querySelector('#h-prev-sub').textContent = root.querySelector('#h-subtitle').value;
      root.querySelector('#h-prev-desc').textContent = root.querySelector('#h-desc').value;
      root.querySelector('#h-prev-cta').textContent = root.querySelector('#h-cta-text').value;
      root.querySelector('#h-prev-img').style.objectPosition = root.querySelector('#h-pos').value;
    };

    ['#h-title', '#h-subtitle', '#h-desc', '#h-cta-text', '#h-pos'].forEach(sel => {
      root.querySelector(sel).addEventListener('input', syncPreview);
    });

    const fileInput = root.querySelector('#h-file');
    fileInput.addEventListener('change', () => {
      const f = fileInput.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = e => { root.querySelector('#h-prev-img').src = e.target.result; };
      r.readAsDataURL(f);
    });

    root.querySelector('#h-pick-media').addEventListener('click', () => {
      openMediaPicker((url) => {
        selectedBg = url;
        fileInput.value = '';
        root.querySelector('#h-prev-img').src = url;
      });
    });

    root.querySelector('#h-save').addEventListener('click', async () => {
      const fd = new FormData();
      fd.append('enabled', String(root.querySelector('#h-enabled').checked));
      fd.append('title', root.querySelector('#h-title').value.trim());
      fd.append('subtitle', root.querySelector('#h-subtitle').value.trim());
      fd.append('description', root.querySelector('#h-desc').value.trim());
      fd.append('ctaText', root.querySelector('#h-cta-text').value.trim());
      fd.append('ctaUrl', root.querySelector('#h-cta-url').value.trim());
      fd.append('secondaryCtaText', root.querySelector('#h-cta2-text').value.trim());
      fd.append('secondaryCtaUrl', root.querySelector('#h-cta2-url').value.trim());
      fd.append('features', root.querySelector('#h-features').value);
      fd.append('imagePosition', root.querySelector('#h-pos').value);
      if (fileInput.files[0]) fd.append('backgroundImage', fileInput.files[0]);
      else fd.append('backgroundImageUrl', selectedBg);

      try {
        await api('/api/admin/hero', { method: 'PUT', body: fd });
        toast('Hero section updated live!');
      } catch (err) { toast(err.message, 'er'); }
    });
  }

  // ── 5. WEBSITE CONTENT & SETTINGS VIEW ──────────────────────────────────
  async function renderContent(root) {
    const res = await api('/api/admin/state');
    state.cms = { ...state.cms, ...res.data };
    const content = state.cms.content || {};

    const tabs = [
      { id: 'whyChooseUs', label: 'Why Choose Us' },
      { id: 'about', label: 'About & Experience' },
      { id: 'services', label: 'Services & Yacht Features' },
      { id: 'vipBanner', label: 'VIP Banner' },
      { id: 'reviews', label: 'Reviews' },
      { id: 'faqs', label: 'FAQs' },
      { id: 'marinas', label: 'Marinas & Docks' },
      { id: 'contact', label: 'Contact & Social' },
      { id: 'footerSeo', label: 'Footer & SEO' }
    ];

    root.innerHTML = `
      <div class="card">
        <div class="subtabs">
          ${tabs.map(t => `<button type="button" class="subtab ${state.contentTab === t.id ? 'active' : ''}" data-tab="${t.id}">${t.label}</button>`).join('')}
        </div>
        <div id="content-tab-body"></div>
      </div>
    `;

    root.querySelectorAll('.subtab').forEach(btn => {
      btn.addEventListener('click', () => {
        state.contentTab = btn.getAttribute('data-tab');
        renderContent(root);
      });
    });

    const body = root.querySelector('#content-tab-body');
    const t = state.contentTab;

    if (t === 'whyChooseUs') renderWhyChooseUsTab(body, content.whyChooseUs || []);
    else if (t === 'about') renderAboutTab(body, content.about || { cards: [] });
    else if (t === 'services') renderServicesTab(body, content.services || [], content.yachtFeatures || []);
    else if (t === 'vipBanner') renderVipTab(body, content.vipBanner || {});
    else if (t === 'reviews') renderReviewsTab(body, content.reviews || []);
    else if (t === 'faqs') renderFaqsTab(body, content.faqs || []);
    else if (t === 'marinas') renderMarinasTab(body, content.marinas || []);
    else if (t === 'contact') renderContactTab(body, content.contact || {});
    else if (t === 'footerSeo') renderFooterSeoTab(body, content.footer || {}, content.seo || {});
  }

  function renderWhyChooseUsTab(el, items) {
    const list = JSON.parse(JSON.stringify(items));
    const draw = () => {
      el.innerHTML = `
        <div class="card-head">
          <div><div class="card-title">Why Choose Us (Trust Cards)</div></div>
          <button type="button" class="btn btn-sm" id="wcu-add">+ Add Card</button>
        </div>
        ${list.map((it, i) => `
          <div class="repeater-item">
            <div class="repeater-head">
              <span>Card #${i + 1}</span>
              <button type="button" class="btn btn-sm btn-danger wcu-del" data-i="${i}">Remove</button>
            </div>
            <div class="form-grid-2">
              <div class="field"><label>Title</label><input class="input wcu-title" data-i="${i}" value="${esc(it.title)}" /></div>
              <div class="field"><label>Subtitle</label><input class="input wcu-sub" data-i="${i}" value="${esc(it.subtitle)}" /></div>
            </div>
          </div>
        `).join('')}
        <button type="button" class="btn btn-gold" id="wcu-save">Save Why Choose Us</button>
      `;
      el.querySelectorAll('.wcu-title').forEach(inp => inp.addEventListener('input', () => { list[inp.dataset.i].title = inp.value; }));
      el.querySelectorAll('.wcu-sub').forEach(inp => inp.addEventListener('input', () => { list[inp.dataset.i].subtitle = inp.value; }));
      el.querySelectorAll('.wcu-del').forEach(b => b.addEventListener('click', () => { list.splice(Number(b.dataset.i), 1); draw(); }));
      el.querySelector('#wcu-add').addEventListener('click', () => { list.push({ title: 'New Benefit', subtitle: 'Description' }); draw(); });
      el.querySelector('#wcu-save').addEventListener('click', async () => {
        try {
          await api('/api/admin/content/whyChooseUs', { method: 'PUT', body: { data: list } });
          toast('Why Choose Us saved!');
        } catch (err) { toast(err.message, 'er'); }
      });
    };
    draw();
  }

  function renderAboutTab(el, aboutData) {
    const about = JSON.parse(JSON.stringify(aboutData));
    if (!Array.isArray(about.cards)) about.cards = [];
    const draw = () => {
      el.innerHTML = `
        <div class="form-grid-2">
          <div class="field"><label>Section Eyebrow</label><input id="ab-eye" class="input" value="${esc(about.eyebrow || '')}" /></div>
          <div class="field"><label>Section Title</label><input id="ab-title" class="input" value="${esc(about.title || '')}" /></div>
        </div>
        <div class="field"><label>Section Description</label><textarea id="ab-desc" class="textarea">${esc(about.description || '')}</textarea></div>
        <div class="card-head">
          <div class="card-title">Experience Highlight Cards</div>
          <button type="button" class="btn btn-sm" id="ab-add">+ Add Highlight Card</button>
        </div>
        ${about.cards.map((c, i) => `
          <div class="repeater-item">
            <div class="repeater-head">
              <span>Card #${i + 1}</span>
              <button type="button" class="btn btn-sm btn-danger ab-del" data-i="${i}">Remove</button>
            </div>
            <div class="form-grid-2">
              <div class="field"><label>Title</label><input class="input ab-ct" data-i="${i}" value="${esc(c.title)}" /></div>
              <div class="field">
                <label>Image URL</label>
                <div style="display:flex;gap:0.4rem;">
                  <input class="input ab-ci" data-i="${i}" value="${esc(c.image)}" />
                  <button type="button" class="btn btn-sm ab-pick" data-i="${i}">Library</button>
                </div>
              </div>
            </div>
            <div class="field"><label>Description</label><textarea class="textarea ab-cd" data-i="${i}">${esc(c.description)}</textarea></div>
          </div>
        `).join('')}
        <button type="button" class="btn btn-gold" id="ab-save">Save About &amp; Experience</button>
      `;
      el.querySelector('#ab-eye').addEventListener('input', e => { about.eyebrow = e.target.value; });
      el.querySelector('#ab-title').addEventListener('input', e => { about.title = e.target.value; });
      el.querySelector('#ab-desc').addEventListener('input', e => { about.description = e.target.value; });
      el.querySelectorAll('.ab-ct').forEach(x => x.addEventListener('input', () => { about.cards[x.dataset.i].title = x.value; }));
      el.querySelectorAll('.ab-ci').forEach(x => x.addEventListener('input', () => { about.cards[x.dataset.i].image = x.value; }));
      el.querySelectorAll('.ab-cd').forEach(x => x.addEventListener('input', () => { about.cards[x.dataset.i].description = x.value; }));
      el.querySelectorAll('.ab-pick').forEach(b => b.addEventListener('click', () => {
        openMediaPicker(url => { about.cards[b.dataset.i].image = url; draw(); });
      }));
      el.querySelectorAll('.ab-del').forEach(b => b.addEventListener('click', () => { about.cards.splice(Number(b.dataset.i), 1); draw(); }));
      el.querySelector('#ab-add').addEventListener('click', () => { about.cards.push({ title: 'New Experience', description: '', image: './assets/kochi-yacht-sunset.jpg' }); draw(); });
      el.querySelector('#ab-save').addEventListener('click', async () => {
        try {
          await api('/api/admin/content/about', { method: 'PUT', body: { data: about } });
          toast('About & Experience saved!');
        } catch (err) { toast(err.message, 'er'); }
      });
    };
    draw();
  }

  function renderServicesTab(el, servicesData, featuresData) {
    const services = JSON.parse(JSON.stringify(servicesData));
    const draw = () => {
      el.innerHTML = `
        <div class="card-head">
          <div class="card-title">Navbar &amp; Charter Services</div>
          <button type="button" class="btn btn-sm" id="srv-add">+ Add Service</button>
        </div>
        ${services.map((s, i) => `
          <div class="repeater-item">
            <div class="repeater-head">
              <span>Service #${i + 1}</span>
              <button type="button" class="btn btn-sm btn-danger srv-del" data-i="${i}">Remove</button>
            </div>
            <div class="form-grid-2">
              <div class="field"><label>Service Title</label><input class="input srv-t" data-i="${i}" value="${esc(s.title)}" /></div>
              <div class="field"><label>Link URL</label><input class="input srv-h" data-i="${i}" value="${esc(s.href || '#experience-section')}" /></div>
            </div>
            <div class="field"><label>Description</label><input class="input srv-d" data-i="${i}" value="${esc(s.description || '')}" /></div>
          </div>
        `).join('')}
        <div class="field" style="margin-top:1rem;">
          <label>Default Yacht Features / Included Amenities (one per line)</label>
          <textarea id="yf-default-list" class="textarea" rows="6">${esc(featuresData.join('\n'))}</textarea>
        </div>
        <button type="button" class="btn btn-gold" id="srv-save">Save Services &amp; Features</button>
      `;
      el.querySelectorAll('.srv-t').forEach(x => x.addEventListener('input', () => { services[x.dataset.i].title = x.value; }));
      el.querySelectorAll('.srv-h').forEach(x => x.addEventListener('input', () => { services[x.dataset.i].href = x.value; }));
      el.querySelectorAll('.srv-d').forEach(x => x.addEventListener('input', () => { services[x.dataset.i].description = x.value; }));
      el.querySelectorAll('.srv-del').forEach(b => b.addEventListener('click', () => { services.splice(Number(b.dataset.i), 1); draw(); }));
      el.querySelector('#srv-add').addEventListener('click', () => { services.push({ title: 'New VIP Service', description: '', href: '#experience-section' }); draw(); });
      el.querySelector('#srv-save').addEventListener('click', async () => {
        const feats = el.querySelector('#yf-default-list').value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        try {
          await api('/api/admin/content/services', { method: 'PUT', body: { data: services } });
          await api('/api/admin/content/yachtFeatures', { method: 'PUT', body: { data: feats } });
          toast('Services & Yacht Features saved!');
        } catch (err) { toast(err.message, 'er'); }
      });
    };
    draw();
  }

  function renderVipTab(el, vip) {
    el.innerHTML = `
      <div class="form-grid-2">
        <div class="field"><label>Tag</label><input id="vb-tag" class="input" value="${esc(vip.tag || '')}" /></div>
        <div class="field"><label>Title</label><input id="vb-title" class="input" value="${esc(vip.title || '')}" /></div>
      </div>
      <div class="field"><label>Description</label><textarea id="vb-desc" class="textarea">${esc(vip.description || '')}</textarea></div>
      <div class="form-grid-2">
        <div class="field"><label>Button Text</label><input id="vb-bt" class="input" value="${esc(vip.buttonText || '')}" /></div>
        <div class="field"><label>Button URL</label><input id="vb-bu" class="input" value="${esc(vip.buttonUrl || '')}" /></div>
      </div>
      <div class="field">
        <label>Background Image</label>
        <div style="display:flex;gap:0.5rem;">
          <input id="vb-img" class="input" value="${esc(vip.backgroundImage || '')}" />
          <button type="button" class="btn" id="vb-pick">Media Library</button>
        </div>
      </div>
      <button type="button" class="btn btn-gold" id="vb-save">Save VIP Banner</button>
    `;
    el.querySelector('#vb-pick').addEventListener('click', () => openMediaPicker(url => { el.querySelector('#vb-img').value = url; }));
    el.querySelector('#vb-save').addEventListener('click', async () => {
      try {
        await api('/api/admin/content/vipBanner', {
          method: 'PUT',
          body: {
            data: {
              tag: el.querySelector('#vb-tag').value,
              title: el.querySelector('#vb-title').value,
              description: el.querySelector('#vb-desc').value,
              buttonText: el.querySelector('#vb-bt').value,
              buttonUrl: el.querySelector('#vb-bu').value,
              backgroundImage: el.querySelector('#vb-img').value
            }
          }
        });
        toast('VIP Banner updated!');
      } catch (err) { toast(err.message, 'er'); }
    });
  }

  function renderReviewsTab(el, reviewsData) {
    const reviews = JSON.parse(JSON.stringify(reviewsData));
    const draw = () => {
      el.innerHTML = `
        <div class="card-head">
          <div class="card-title">Guest Reviews</div>
          <button type="button" class="btn btn-sm" id="rev-add">+ Add Review</button>
        </div>
        ${reviews.map((r, i) => `
          <div class="repeater-item">
            <div class="repeater-head">
              <span>Review #${i + 1}</span>
              <button type="button" class="btn btn-sm btn-danger rev-del" data-i="${i}">Remove</button>
            </div>
            <div class="form-grid-3">
              <div class="field"><label>Guest Name</label><input class="input rv-a" data-i="${i}" value="${esc(r.author)}" /></div>
              <div class="field"><label>Yacht Chartered</label><input class="input rv-y" data-i="${i}" value="${esc(r.yacht)}" /></div>
              <div class="field"><label>Rating (1-5)</label><input type="number" min="1" max="5" class="input rv-r" data-i="${i}" value="${esc(r.rating || 5)}" /></div>
            </div>
            <div class="field"><label>Quote</label><textarea class="textarea rv-q" data-i="${i}">${esc(r.quote)}</textarea></div>
          </div>
        `).join('')}
        <button type="button" class="btn btn-gold" id="rev-save">Save Reviews</button>
      `;
      el.querySelectorAll('.rv-a').forEach(x => x.addEventListener('input', () => { reviews[x.dataset.i].author = x.value; }));
      el.querySelectorAll('.rv-y').forEach(x => x.addEventListener('input', () => { reviews[x.dataset.i].yacht = x.value; }));
      el.querySelectorAll('.rv-r').forEach(x => x.addEventListener('input', () => { reviews[x.dataset.i].rating = Number(x.value); }));
      el.querySelectorAll('.rv-q').forEach(x => x.addEventListener('input', () => { reviews[x.dataset.i].quote = x.value; }));
      el.querySelectorAll('.rev-del').forEach(b => b.addEventListener('click', () => { reviews.splice(Number(b.dataset.i), 1); draw(); }));
      el.querySelector('#rev-add').addEventListener('click', () => { reviews.push({ id: `rev-${Date.now()}`, author: 'New Guest', initials: 'NG', yacht: 'Luxury Yacht', quote: '', rating: 5 }); draw(); });
      el.querySelector('#rev-save').addEventListener('click', async () => {
        try {
          await api('/api/admin/content/reviews', { method: 'PUT', body: { data: reviews } });
          toast('Reviews saved!');
        } catch (err) { toast(err.message, 'er'); }
      });
    };
    draw();
  }

  function renderFaqsTab(el, faqsData) {
    const faqs = JSON.parse(JSON.stringify(faqsData));
    const draw = () => {
      el.innerHTML = `
        <div class="card-head">
          <div class="card-title">Frequently Asked Questions</div>
          <button type="button" class="btn btn-sm" id="faq-add">+ Add FAQ</button>
        </div>
        ${faqs.map((f, i) => `
          <div class="repeater-item">
            <div class="repeater-head">
              <span>FAQ #${i + 1}</span>
              <button type="button" class="btn btn-sm btn-danger faq-del" data-i="${i}">Remove</button>
            </div>
            <div class="field"><label>Question</label><input class="input fq-q" data-i="${i}" value="${esc(f.question)}" /></div>
            <div class="field"><label>Answer</label><textarea class="textarea fq-a" data-i="${i}">${esc(f.answer)}</textarea></div>
          </div>
        `).join('')}
        <button type="button" class="btn btn-gold" id="faq-save">Save FAQs</button>
      `;
      el.querySelectorAll('.fq-q').forEach(x => x.addEventListener('input', () => { faqs[x.dataset.i].question = x.value; }));
      el.querySelectorAll('.fq-a').forEach(x => x.addEventListener('input', () => { faqs[x.dataset.i].answer = x.value; }));
      el.querySelectorAll('.faq-del').forEach(b => b.addEventListener('click', () => { faqs.splice(Number(b.dataset.i), 1); draw(); }));
      el.querySelector('#faq-add').addEventListener('click', () => { faqs.push({ id: `faq-${Date.now()}`, question: 'New Question?', answer: '' }); draw(); });
      el.querySelector('#faq-save').addEventListener('click', async () => {
        try {
          await api('/api/admin/content/faqs', { method: 'PUT', body: { data: faqs } });
          toast('FAQs saved!');
        } catch (err) { toast(err.message, 'er'); }
      });
    };
    draw();
  }

  function renderMarinasTab(el, marinasData) {
    const marinas = JSON.parse(JSON.stringify(marinasData));
    const draw = () => {
      el.innerHTML = `
        <div class="card-head">
          <div class="card-title">Marina &amp; Departure Locations</div>
          <button type="button" class="btn btn-sm" id="mar-add">+ Add Marina</button>
        </div>
        ${marinas.map((m, i) => `
          <div class="repeater-item">
            <div class="repeater-head">
              <span>Location #${i + 1}: ${esc(m.name)}</span>
              <button type="button" class="btn btn-sm btn-danger mar-del" data-i="${i}">Remove</button>
            </div>
            <div class="form-grid-3">
              <div class="field"><label>Tab Name</label><input class="input mr-n" data-i="${i}" value="${esc(m.name)}" /></div>
              <div class="field"><label>Hub Title</label><input class="input mr-t" data-i="${i}" value="${esc(m.title)}" /></div>
              <div class="field"><label>Badge Tag</label><input class="input mr-g" data-i="${i}" value="${esc(m.tag)}" /></div>
            </div>
            <div class="form-grid-3">
              <div class="field"><label>Address</label><input class="input mr-a" data-i="${i}" value="${esc(m.address)}" /></div>
              <div class="field"><label>Coordinates</label><input class="input mr-c" data-i="${i}" value="${esc(m.coords)}" /></div>
              <div class="field"><label>Hours</label><input class="input mr-h" data-i="${i}" value="${esc(m.hours)}" /></div>
            </div>
            <div class="form-grid-2">
              <div class="field"><label>Embed URL (iframe src)</label><input class="input mr-m" data-i="${i}" value="${esc(m.mapUrl)}" /></div>
              <div class="field"><label>Directions URL</label><input class="input mr-d" data-i="${i}" value="${esc(m.navUrl)}" /></div>
            </div>
          </div>
        `).join('')}
        <button type="button" class="btn btn-gold" id="mar-save">Save Marinas</button>
      `;
      const bind = (cls, key) => el.querySelectorAll(cls).forEach(x => x.addEventListener('input', () => { marinas[x.dataset.i][key] = x.value; }));
      bind('.mr-n', 'name'); bind('.mr-t', 'title'); bind('.mr-g', 'tag');
      bind('.mr-a', 'address'); bind('.mr-c', 'coords'); bind('.mr-h', 'hours');
      bind('.mr-m', 'mapUrl'); bind('.mr-d', 'navUrl');
      el.querySelectorAll('.mar-del').forEach(b => b.addEventListener('click', () => { marinas.splice(Number(b.dataset.i), 1); draw(); }));
      el.querySelector('#mar-add').addEventListener('click', () => {
        marinas.push({ id: `marina-${Date.now()}`, name: 'New Marina', tag: 'Dock Hub', title: 'New Marina Pier', address: 'Dubai, UAE', coords: '25.09° N, 55.14° E', hours: '06:00 AM – 11:30 PM Daily', mapUrl: '', navUrl: '' });
        draw();
      });
      el.querySelector('#mar-save').addEventListener('click', async () => {
        try {
          await api('/api/admin/content/marinas', { method: 'PUT', body: { data: marinas } });
          toast('Marina locations saved!');
        } catch (err) { toast(err.message, 'er'); }
      });
    };
    draw();
  }

  function renderContactTab(el, contact) {
    el.innerHTML = `
      <div class="form-grid-2">
        <div class="field"><label>Phone Number</label><input id="ct-phone" class="input" value="${esc(contact.phone || '')}" /></div>
        <div class="field"><label>WhatsApp Number (digits with country code)</label><input id="ct-wa" class="input" value="${esc(contact.whatsapp || '')}" /></div>
      </div>
      <div class="form-grid-2">
        <div class="field"><label>Email Address</label><input id="ct-email" class="input" value="${esc(contact.email || '')}" /></div>
        <div class="field"><label>Office / Marina Address</label><input id="ct-addr" class="input" value="${esc(contact.address || '')}" /></div>
      </div>
      <div class="form-grid-2">
        <div class="field"><label>Instagram URL</label><input id="ct-ig-url" class="input" value="${esc(contact.instagramUrl || '')}" /></div>
        <div class="field"><label>Instagram Badge Label</label><input id="ct-ig-lbl" class="input" value="${esc(contact.instagramLabel || '')}" /></div>
      </div>
      <div class="form-grid-2">
        <div class="field"><label>Google Maps Reviews URL</label><input id="ct-g-url" class="input" value="${esc(contact.googleUrl || '')}" /></div>
        <div class="field"><label>Tripadvisor URL</label><input id="ct-ta-url" class="input" value="${esc(contact.tripadvisorUrl || '')}" /></div>
      </div>
      <button type="button" class="btn btn-gold" id="ct-save">Save Contact &amp; Social</button>
    `;
    el.querySelector('#ct-save').addEventListener('click', async () => {
      try {
        await api('/api/admin/content/contact', {
          method: 'PUT',
          body: {
            data: {
              phone: el.querySelector('#ct-phone').value.trim(),
              whatsapp: el.querySelector('#ct-wa').value.trim(),
              email: el.querySelector('#ct-email').value.trim(),
              address: el.querySelector('#ct-addr').value.trim(),
              instagramUrl: el.querySelector('#ct-ig-url').value.trim(),
              instagramLabel: el.querySelector('#ct-ig-lbl').value.trim(),
              googleUrl: el.querySelector('#ct-g-url').value.trim(),
              tripadvisorUrl: el.querySelector('#ct-ta-url').value.trim()
            }
          }
        });
        toast('Contact & social links updated!');
      } catch (err) { toast(err.message, 'er'); }
    });
  }

  function renderFooterSeoTab(el, footer, seo) {
    el.innerHTML = `
      <h4 style="font-size:0.9rem;font-weight:800;margin-bottom:0.85rem;color:var(--gold-bright);">Brand &amp; Footer</h4>
      <div class="form-grid-3">
        <div class="field"><label>Brand Title</label><input id="ft-title" class="input" value="${esc(footer.brandTitle || '')}" /></div>
        <div class="field"><label>Brand Subtitle</label><input id="ft-sub" class="input" value="${esc(footer.brandSubtitle || '')}" /></div>
        <div class="field">
          <label>Logo Image</label>
          <div style="display:flex;gap:0.4rem;">
            <input id="ft-logo" class="input" value="${esc(footer.brandLogo || '')}" />
            <button type="button" class="btn btn-sm" id="ft-pick">Pick</button>
          </div>
        </div>
      </div>
      <div class="field"><label>Footer Bio</label><textarea id="ft-bio" class="textarea">${esc(footer.bio || '')}</textarea></div>
      <div class="form-grid-3">
        <div class="field"><label>Accreditation Badge 1</label><input id="ft-a1" class="input" value="${esc(footer.accreditation1 || '')}" /></div>
        <div class="field"><label>Accreditation Badge 2</label><input id="ft-a2" class="input" value="${esc(footer.accreditation2 || '')}" /></div>
        <div class="field"><label>Copyright Line</label><input id="ft-copy" class="input" value="${esc(footer.copyright || '')}" /></div>
      </div>

      <h4 style="font-size:0.9rem;font-weight:800;margin:1.25rem 0 0.85rem;color:var(--gold-bright);">SEO &amp; Open Graph Meta</h4>
      <div class="field"><label>SEO Page Title</label><input id="seo-title" class="input" value="${esc(seo.title || '')}" /></div>
      <div class="field"><label>SEO Meta Description</label><textarea id="seo-desc" class="textarea">${esc(seo.description || '')}</textarea></div>
      <div class="form-grid-2">
        <div class="field"><label>SEO Keywords</label><input id="seo-kw" class="input" value="${esc(seo.keywords || '')}" /></div>
        <div class="field">
          <label>OG Share Image</label>
          <div style="display:flex;gap:0.4rem;">
            <input id="seo-img" class="input" value="${esc(seo.ogImage || '')}" />
            <button type="button" class="btn btn-sm" id="seo-pick">Pick</button>
          </div>
        </div>
      </div>

      <button type="button" class="btn btn-gold" id="fs-save">Save Footer &amp; SEO</button>
    `;

    el.querySelector('#ft-pick').addEventListener('click', () => openMediaPicker(url => { el.querySelector('#ft-logo').value = url; }));
    el.querySelector('#seo-pick').addEventListener('click', () => openMediaPicker(url => { el.querySelector('#seo-img').value = url; }));

    el.querySelector('#fs-save').addEventListener('click', async () => {
      try {
        await api('/api/admin/content/footer', {
          method: 'PUT',
          body: {
            data: {
              ...footer,
              brandTitle: el.querySelector('#ft-title').value.trim(),
              brandSubtitle: el.querySelector('#ft-sub').value.trim(),
              brandLogo: el.querySelector('#ft-logo').value.trim(),
              bio: el.querySelector('#ft-bio').value.trim(),
              accreditation1: el.querySelector('#ft-a1').value.trim(),
              accreditation2: el.querySelector('#ft-a2').value.trim(),
              copyright: el.querySelector('#ft-copy').value.trim()
            }
          }
        });
        await api('/api/admin/content/seo', {
          method: 'PUT',
          body: {
            data: {
              title: el.querySelector('#seo-title').value.trim(),
              description: el.querySelector('#seo-desc').value.trim(),
              keywords: el.querySelector('#seo-kw').value.trim(),
              ogTitle: el.querySelector('#seo-title').value.trim(),
              ogDescription: el.querySelector('#seo-desc').value.trim(),
              ogImage: el.querySelector('#seo-img').value.trim()
            }
          }
        });
        toast('Footer & SEO settings saved!');
      } catch (err) { toast(err.message, 'er'); }
    });
  }

  // ── 6. MEDIA MANAGER VIEW ───────────────────────────────────────────────
  async function renderMedia(root) {
    const res = await api('/api/admin/media');
    state.cms.media = res.data || [];

    const filtered = state.cms.media.filter(m => {
      if (state.mediaFilters.search && !m.filename.toLowerCase().includes(state.mediaFilters.search.toLowerCase())) return false;
      if (state.mediaFilters.folder !== 'all' && m.folder !== state.mediaFilters.folder) return false;
      if (state.mediaFilters.usage === 'used' && !m.inUse) return false;
      if (state.mediaFilters.usage === 'unused' && m.inUse) return false;
      return true;
    });

    root.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div>
            <div class="card-title">Upload New Media</div>
            <div class="card-sub">Supports JPG, PNG, WebP, GIF up to 10 MB per file.</div>
          </div>
          <div style="display:flex;align-items:center;gap:0.75rem;flex-wrap:wrap;">
            <select id="up-folder" class="select" style="width:auto;">
              <option value="yachts">Folder: yachts</option>
              <option value="hero">Folder: hero</option>
              <option value="categories">Folder: categories</option>
              <option value="branding">Folder: branding</option>
              <option value="general">Folder: general</option>
            </select>
            <label style="display:flex;align-items:center;gap:0.4rem;font-size:0.78rem;cursor:pointer;">
              <input type="checkbox" id="up-optimize" checked />
              <span>Optimize to WebP (max 1920px)</span>
            </label>
          </div>
        </div>
        <div class="upload-dropzone">
          <input type="file" id="media-multi-input" accept="image/*" multiple />
          <div style="font-size:1.5rem;margin-bottom:0.25rem;">📤</div>
          <div style="font-size:0.86rem;font-weight:700;">Click or drag multiple images here to upload</div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div class="card-title">Media Library (${filtered.length} / ${state.cms.media.length})</div>
        </div>
        <div class="toolbar">
          <input type="text" id="mf-search" class="input search-input" placeholder="Search filename..." value="${esc(state.mediaFilters.search)}" />
          <select id="mf-folder" class="select">
            <option value="all" ${state.mediaFilters.folder === 'all' ? 'selected' : ''}>All Folders</option>
            ${['yachts', 'hero', 'categories', 'branding', 'general'].map(f => `<option value="${f}" ${state.mediaFilters.folder === f ? 'selected' : ''}>${f}</option>`).join('')}
          </select>
          <select id="mf-usage" class="select">
            <option value="all" ${state.mediaFilters.usage === 'all' ? 'selected' : ''}>All Assets</option>
            <option value="used" ${state.mediaFilters.usage === 'used' ? 'selected' : ''}>In Use Only</option>
            <option value="unused" ${state.mediaFilters.usage === 'unused' ? 'selected' : ''}>Unused Only</option>
          </select>
        </div>

        <div class="media-grid">
          ${filtered.map(m => `
            <div class="media-card">
              <div class="media-thumb-box" style="cursor:pointer;" data-preview="${esc(m.url)}" data-name="${esc(m.filename)}">
                <img src="${esc(m.url)}" alt="${esc(m.filename)}" loading="lazy" />
              </div>
              <div class="media-body">
                <div class="media-name" title="${esc(m.filename)}">${esc(m.filename)}</div>
                <div class="media-meta">${formatBytes(m.size)} · ${esc(m.folder)}</div>
                <div>
                  <span class="badge ${m.inUse ? 'badge-green' : 'badge-muted'}" title="${esc((m.usedBy || []).join(', '))}">
                    ${m.inUse ? `In Use (${m.usedBy.length})` : 'Unused'}
                  </span>
                </div>
                <div class="media-actions">
                  <button type="button" class="btn btn-sm m-copy" data-url="${esc(m.url)}">Copy URL</button>
                  <button type="button" class="btn btn-sm m-rep" data-file="${esc(m.filename)}">Replace</button>
                  <button type="button" class="btn btn-sm btn-danger m-del" data-file="${esc(m.filename)}" ${m.inUse ? 'title="Referenced on site"' : ''}>Delete</button>
                </div>
              </div>
            </div>
          `).join('') || '<p style="color:var(--text-muted);">No matching media files.</p>'}
        </div>
      </div>
    `;

    root.querySelector('#media-multi-input').addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      const optimize = root.querySelector('#up-optimize').checked;
      const folder = root.querySelector('#up-folder').value;
      const fd = new FormData();
      fd.append('folder', folder);

      toast(`Uploading ${files.length} file(s)...`);
      for (const f of files) {
        const processed = optimize ? await optimizeImageFile(f) : f;
        fd.append('images', processed);
      }
      try {
        await api('/api/admin/media/upload', { method: 'POST', body: fd });
        toast('Images uploaded!');
        renderMedia(root);
      } catch (err) { toast(err.message, 'er'); }
    });

    let mfTimer = null;
    root.querySelector('#mf-search').addEventListener('input', (e) => {
      state.mediaFilters.search = e.target.value;
      clearTimeout(mfTimer);
      mfTimer = setTimeout(() => renderMedia(root), 220);
    });
    root.querySelector('#mf-folder').addEventListener('change', (e) => { state.mediaFilters.folder = e.target.value; renderMedia(root); });
    root.querySelector('#mf-usage').addEventListener('change', (e) => { state.mediaFilters.usage = e.target.value; renderMedia(root); });

    root.querySelectorAll('[data-preview]').forEach(box => {
      box.addEventListener('click', () => {
        openModal({
          title: box.getAttribute('data-name'),
          bodyHtml: `<img src="${esc(box.getAttribute('data-preview'))}" style="width:100%;max-height:70vh;object-fit:contain;border-radius:10px;" />`,
          footerHtml: `<button type="button" class="btn" id="pv-close">Close</button>`,
          onMount: (_, fEl) => fEl.querySelector('#pv-close').addEventListener('click', closeModal)
        });
      });
    });

    root.querySelectorAll('.m-copy').forEach(b => b.addEventListener('click', () => {
      navigator.clipboard?.writeText(b.getAttribute('data-url'));
      toast('Copied URL: ' + b.getAttribute('data-url'));
    }));

    root.querySelectorAll('.m-rep').forEach(b => b.addEventListener('click', () => {
      const filename = b.getAttribute('data-file');
      const picker = document.createElement('input');
      picker.type = 'file';
      picker.accept = 'image/*';
      picker.onchange = async () => {
        if (!picker.files[0]) return;
        const fd = new FormData();
        fd.append('image', picker.files[0]);
        try {
          await api(`/api/admin/media/replace/${encodeURIComponent(filename)}`, { method: 'POST', body: fd });
          toast(`Replaced ${filename}`);
          renderMedia(root);
        } catch (err) { toast(err.message, 'er'); }
      };
      picker.click();
    }));

    root.querySelectorAll('.m-del').forEach(b => b.addEventListener('click', async () => {
      const filename = b.getAttribute('data-file');
      const res = await confirmDialog({
        title: 'Delete Image',
        message: `Permanently delete "${filename}" from disk?`,
        confirmLabel: 'Delete File'
      });
      if (!res?.confirmed) return;
      try {
        await api(`/api/admin/media/${encodeURIComponent(filename)}`, { method: 'DELETE' });
        toast(`Deleted ${filename}`);
        renderMedia(root);
      } catch (err) { toast(err.message, 'er'); }
    }));
  }

  // ── 7. SECURITY & BACKUPS VIEW ──────────────────────────────────────────
  function renderSecurity(root) {
    root.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <div class="card-head">
            <div>
              <div class="card-title">Admin Credentials</div>
              <div class="card-sub">Update your login username or password (scrypt-hashed on server).</div>
            </div>
          </div>
          <form id="sec-form">
            <div class="field">
              <label>Admin Username</label>
              <input type="text" id="sec-user" class="input" value="${esc(state.user?.username || 'admin')}" minlength="3" required />
            </div>
            <div class="field">
              <label>Current Password *</label>
              <input type="password" id="sec-cur" class="input" required />
            </div>
            <div class="field">
              <label>New Password (min 8 chars) *</label>
              <input type="password" id="sec-new" class="input" minlength="8" required />
            </div>
            <button type="submit" class="btn btn-gold">Update Password</button>
          </form>
        </div>

        <div class="card">
          <div class="card-head">
            <div>
              <div class="card-title">Database &amp; Backups</div>
              <div class="card-sub">All CMS content is persisted atomically in backend/cms.json.</div>
            </div>
          </div>
          <div style="display:flex;flex-direction:column;gap:0.75rem;">
            <button type="button" class="btn btn-gold" id="bk-create">Create Server Snapshot Backup</button>
            <a href="/api/admin/backup" class="btn" download="dream-weaver-cms-backup.json">⬇ Download JSON Backup</a>
          </div>
        </div>
      </div>
    `;

    root.querySelector('#sec-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api('/api/auth/change-password', {
          method: 'POST',
          body: {
            username: root.querySelector('#sec-user').value.trim(),
            currentPassword: root.querySelector('#sec-cur').value,
            newPassword: root.querySelector('#sec-new').value
          }
        });
        state.user = res.user;
        document.getElementById('admin-user-badge').textContent = res.user.username;
        root.querySelector('#sec-cur').value = '';
        root.querySelector('#sec-new').value = '';
        toast('Admin credentials updated!');
      } catch (err) { toast(err.message, 'er'); }
    });

    root.querySelector('#bk-create').addEventListener('click', async () => {
      try {
        const res = await api('/api/admin/backup/create', { method: 'POST', body: { reason: 'manual' } });
        toast(res.message);
      } catch (err) { toast(err.message, 'er'); }
    });
  }

  // ── Global Event Wiring ─────────────────────────────────────────────────
  document.addEventListener('DOMContentLoaded', async () => {
    document.getElementById('cms-modal-close').addEventListener('click', closeModal);
    document.getElementById('cms-modal').addEventListener('click', (e) => {
      if (e.target.id === 'cms-modal') closeModal();
    });

    document.getElementById('mobile-nav-toggle').addEventListener('click', () => {
      document.getElementById('sidebar').classList.toggle('open');
      document.getElementById('sidebar-backdrop').classList.toggle('open');
    });
    document.getElementById('sidebar-backdrop').addEventListener('click', () => {
      document.getElementById('sidebar').classList.remove('open');
      document.getElementById('sidebar-backdrop').classList.remove('open');
    });

    document.querySelectorAll('#sidebar-nav .nav-btn').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.getAttribute('data-view')));
    });

    document.getElementById('logout-btn').addEventListener('click', async () => {
      await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
      showLogin();
      toast('Logged out safely');
    });

    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('login-error');
      const btn = document.getElementById('login-submit-btn');
      errBox.style.display = 'none';
      btn.disabled = true;
      try {
        const res = await api('/api/auth/login', {
          method: 'POST',
          body: {
            username: document.getElementById('login-username').value.trim(),
            password: document.getElementById('login-password').value
          }
        });
        showApp(res.user);
        await switchView('dashboard');
      } catch (err) {
        errBox.textContent = err.message;
        errBox.style.display = 'block';
      } finally {
        btn.disabled = false;
      }
    });

    try {
      const me = await api('/api/auth/me');
      showApp(me.user);
      await switchView('dashboard');
    } catch {
      showLogin();
    }
  });
})();
