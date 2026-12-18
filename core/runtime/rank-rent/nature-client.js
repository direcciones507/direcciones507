const root = document.documentElement;
document.querySelectorAll('[data-palette-select]').forEach(select => {
  select.addEventListener('change', () => {
    const target = select.closest('[data-palette-card]');
    if (target) {
      target.dataset.palette = select.value;
      const preview = target.querySelector('[data-preview]');
      const url = new URL(preview.href);
      url.searchParams.set('palette', select.value);
      preview.href = url.href;
    } else {
      root.dataset.palette = select.value;
    }
  });
});

const burger = document.querySelector('#burger');
if (burger) burger.hidden = false;
burger?.addEventListener('click', () => {
  const links = document.getElementById(burger.getAttribute('aria-controls'));
  const open = links.classList.toggle('open');
  burger.setAttribute('aria-expanded', String(open));
});
if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('in');
      observer.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px 60px 0px' });
  root.classList.add('js');
  document.querySelectorAll('[data-reveal]').forEach(element => observer.observe(element));
}

for (const gallery of document.querySelectorAll('[data-gallery]')) {
  if (root.dataset.model === "visual-gallery") continue;
  const figures = [...gallery.querySelectorAll('.gallery-fallback img')];
  const stage = gallery.querySelector('.stage');
  const thumbnails = [...gallery.querySelectorAll('[data-photo]')];
  let index = 0;
  const show = next => {
    index = (next + figures.length) % figures.length;
    const image = figures[index].cloneNode();
    image.loading = 'eager';
    stage.querySelector('img')?.remove();
    stage.prepend(image);
    gallery.querySelector('.cap').textContent = image.alt;
    thumbnails.forEach((button, i) => button.setAttribute('aria-current', String(i === index)));
  };
  gallery.querySelector('.gallery-fallback').hidden = true;
  gallery.querySelector('.gal').hidden = false;
  gallery.querySelector('.pv').addEventListener('click', () => show(index - 1));
  gallery.querySelector('.nx').addEventListener('click', () => show(index + 1));
  thumbnails.forEach((button, i) => button.addEventListener('click', () => show(i)));
  stage.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    show(index + (event.key === 'ArrowLeft' ? -1 : 1));
  });
  show(0);
}

const measuredPage = document.querySelector('[data-rank-page]');
if (measuredPage) {
  let sentVisit = false;
  function measure(kind) {
    if (window.ad507CookieConsent?.get()?.analytics !== true) return false;
    const body = new URLSearchParams({ page: measuredPage.dataset.rankPage, kind, consent: 'true' });
    void fetch('/rank-rent/event/', { method: 'POST', body, keepalive: true }).catch(() => {});
    return true;
  }
  function visit() {
    if (!sentVisit) sentVisit = measure('VISIT');
  }
  visit();
  document.addEventListener('click', event => {
    if (event.target.closest('[data-analytics-choice="true"]')) visit();
    const link = event.target.closest('[data-rank-event]');
    if (link) measure(link.dataset.rankEvent);
  });
}
