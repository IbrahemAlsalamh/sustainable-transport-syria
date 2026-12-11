/* =========================================================================
   Shared behaviour for every page.
   Content for Experience, Data links and "last updated" comes from data.json
   (edit that file, not this script). See README.md.
   ========================================================================= */

// Minimal HTML-escaping so titles/text with & < > " can't break the markup.
function escHtml(s){
  return String(s==null ? '' : s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
}

function expCard(item){
  return `
    <div class="exp-card">
      <div class="exp-card-top">
        <h4>${escHtml(item.title)}</h4>
        ${item.period ? `<span class="exp-period">${escHtml(item.period)}</span>` : ''}
      </div>
      ${item.org ? `<div class="exp-org">${escHtml(item.org)}</div>` : ''}
      <p>${escHtml(item.summary || '')}</p>
      ${(item.tags && item.tags.length) ? `<div class="exp-tags">${item.tags.map(t=>`<span class="exp-tag">${escHtml(t)}</span>`).join('')}</div>` : ''}
      ${item.link ? `<a class="exp-link" href="${escHtml(item.link.url)}" target="_blank" rel="noopener">${escHtml(item.link.label || 'View')} →</a>` : ''}
    </div>`;
}

/* Items with "group": "current" go to a #currentGrid element if the page has one; all others go to "Selected projects". */
function renderExperience(items){
  const main = document.getElementById('expGrid');
  const current = document.getElementById('currentGrid');
  if(!main) return;
  if(!items || items.length === 0){
    main.innerHTML = '<p class="muted-note">Add entries to the <code>experience</code> list in data.json.</p>';
    return;
  }
  main.innerHTML = items.filter(i => i.group !== 'current').map(expCard).join('');
  if(current) current.innerHTML = items.filter(i => i.group === 'current').map(expCard).join('');
}

function renderDataLinks(items){
  const wrap = document.getElementById('dataLinksGrid');
  if(!wrap) return;
  if(!items || items.length === 0){
    wrap.innerHTML = '<p class="muted-note">Add entries to the <code>dataLinks</code> list in data.json.</p>';
    return;
  }
  wrap.innerHTML = items.map(item => `
    <a class="data-link-card" href="${escHtml(item.url)}" target="_blank" rel="noopener">
      <div class="data-link-top">
        <h4>${escHtml(item.title)}</h4>
        ${item.kind ? `<span class="data-link-kind">${escHtml(item.kind)}</span>` : ''}
      </div>
      <p>${escHtml(item.description || '')}</p>
      <span class="data-link-cta">Open ↗</span>
    </a>
  `).join('');
}

function renderMeta(meta){
  if(meta && meta.lastUpdated){
    const el = document.getElementById('lastUpdated');
    if(el) el.textContent = 'Last updated: ' + meta.lastUpdated;
  }
}

function applyData(data){
  renderExperience(data.experience);
  renderDataLinks(data.dataLinks);
  renderMeta(data.meta);
}

/* 1. Show the copy of data.json embedded in the page straight away (works everywhere,
      including viewers that block fetch). 2. Then load data.json itself, so edits to
      that file show up without touching the page. */
let hasEmbeddedData = false;
try {
  const embedded = document.getElementById('siteData');
  if(embedded){ applyData(JSON.parse(embedded.textContent)); hasEmbeddedData = true; }
} catch(e) { console.warn('Embedded data could not be read:', e); }

fetch('data.json', { cache: 'no-store' })
  .then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)))
  .then(applyData)
  .catch(err => {
    console.warn('Could not load data.json:', err);
    if(hasEmbeddedData) return;
    const note = '<p class="muted-note">Could not load data.json. If you opened this file directly from disk, run a local server instead (see README.md), or check the live site.</p>';
    const expGrid = document.getElementById('expGrid');
    const dataGrid = document.getElementById('dataLinksGrid');
    if(expGrid) expGrid.innerHTML = note;
    if(dataGrid) dataGrid.innerHTML = note;
  });

/* ---------- navigation: mobile menu, progress bar, back-to-top ---------- */
(function(){
  const mobileToggle = document.getElementById('mobileToggle');
  const navLinks = document.getElementById('navLinks');
  if(mobileToggle && navLinks){
    const closeMenu = () => { navLinks.classList.remove('open'); mobileToggle.setAttribute('aria-expanded','false'); };
    mobileToggle.addEventListener('click', () => {
      const open = navLinks.classList.toggle('open');
      mobileToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    navLinks.querySelectorAll('a').forEach(a => a.addEventListener('click', closeMenu));
    document.addEventListener('keydown', e => { if(e.key === 'Escape') closeMenu(); });
  }

  const progress = document.getElementById('readProgress');
  const toTop = document.getElementById('toTop');
  function onScroll(){
    const h = document.documentElement;
    const max = h.scrollHeight - h.clientHeight;
    if(progress) progress.style.width = (max > 0 ? (h.scrollTop / max) * 100 : 0) + '%';
    if(toTop) toTop.classList.toggle('show', h.scrollTop > 900);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
})();

/* ---------- tabs (generic) with a "Next" button at the end of each panel ---------- */
function initTabs(navId, panelsId, btnKey, panelKey){
  const nav = document.getElementById(navId), panels = document.getElementById(panelsId);
  if(!nav || !panels) return null;
  const btns = Array.from(nav.querySelectorAll('.tab-btn'));
  const panelEls = Array.from(panels.children).filter(p => p.classList.contains('tab-panel'));
  function show(key, scrollToNav){
    btns.forEach(b => { const on = b.dataset[btnKey] === key; b.classList.toggle('active', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    panelEls.forEach(p => p.classList.toggle('active', p.dataset[panelKey] === key));
    if(scrollToNav) nav.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  btns.forEach(b => b.addEventListener('click', () => show(b.dataset[btnKey], false)));
  panelEls.forEach((p, i) => {
    const nextBtn = btns[i+1];
    if(!nextBtn) return;
    const label = nextBtn.querySelector('span') ? nextBtn.querySelector('span').textContent : 'Next';
    const wrap = document.createElement('div');
    wrap.className = 'tab-next';
    const bt = document.createElement('button');
    bt.type = 'button';
    bt.textContent = 'Next: ' + label + ' →';
    bt.addEventListener('click', () => show(nextBtn.dataset[btnKey], true));
    wrap.appendChild(bt);
    p.appendChild(wrap);
  });
  return { show };
}
initTabs('sysTabsNav', 'sysTabsPanels', 'stab', 'spanel');
const modesTabs = initTabs('tabsNav', 'tabsPanels', 'tab', 'panel');
initTabs('dataTabsNav', 'dataTabsPanels', 'dtab', 'dpanel');

/* Open a specific Modes & policy tab from a link such as modes-policy.html?tab=cycling */
(function(){
  if(!modesTabs) return;
  try {
    const t = new URLSearchParams(location.search).get('tab');
    if(t) modesTabs.show(t, false);
  } catch(e) {}
})();
document.querySelectorAll('[data-open-tab]').forEach(a => {
  a.addEventListener('click', e => { if(modesTabs){ e.preventDefault(); modesTabs.show(a.dataset.openTab, true); } });
});
