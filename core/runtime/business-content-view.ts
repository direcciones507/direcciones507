import type { publicBusinessContent } from './business-content';

export function renderBusinessContent(html: string, content: ReturnType<typeof publicBusinessContent>, cinematic: boolean) {
  if (!content || !content.menu && !content.offers.length) return html;
  const esc = (value: string) => value.replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
  const button = cinematic ? 'concept-primary' : 'btn-action-triple';
  const menu = content.menu;
  const menuText = menu?.kind === 'menu' ? 'Menú' : 'Catálogo';
  const menuAction = menu ? `<a class="${button}" href="${esc(menu.url)}" target="_blank" rel="noopener noreferrer"${menu.mime === 'image/webp' ? ' data-business-image' : ''}>${menuText}</a>` : '';
  const offers = content.offers;
  const offersAction = offers.length ? `<a class="${button}" href="#business-offers">Ofertas</a>` : '';
  const actions = `<nav class="business-content-actions" aria-label="Acciones comerciales">${menuAction}${offersAction}</nav>`;
  html = html.replace(/<div class="identity-block"[^>]*>[\s\S]*?<div id="nombre"[^>]*>[\s\S]*?<\/div>/, identity => identity + actions);
  if (offers.length) {
    const items = offers.map(offer => `<article><h3>${esc(offer.title)}</h3><p>${esc(offer.description)}</p>
      <a href="${esc(offer.image)}" target="_blank" rel="noopener" data-business-image aria-label="Ampliar imagen de ${esc(offer.title)}">
        <img loading="lazy" decoding="async" src="${esc(offer.image)}" alt="">
      </a></article>`).join('');
    html = html.replace(/<div class="white-sheet"[^>]*>/, sheet => `${sheet}
      <section id="business-offers" tabindex="-1" hidden aria-labelledby="business-offers-title">
        <h2 class="public-lower-title" id="business-offers-title">Ofertas</h2>
        <div class="business-offers-grid">${items}</div>
      </section>`);
  }
  return html.replace('</head>', () => `<style>
    .business-content-actions{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.75rem}
    .business-content-actions a{margin:0;min-width:0}
    .business-content-actions a[href="#business-offers"]{
      background:#b91c1c!important;color:#fff!important;border-color:#ef4444!important;
      animation:business-offer-pulse 1800ms ease-in-out 500ms both!important;
      transition:background-color 180ms ease,box-shadow 180ms ease;
    }
    .business-content-actions a[href="#business-offers"]:hover,
    .business-content-actions a[href="#business-offers"][aria-expanded="true"]{background:#991b1b!important;box-shadow:0 0 0 3px #ef444433}
    @keyframes business-offer-pulse{
      0%,40%,80%,100%{scale:1;box-shadow:0 0 0 0 #ef444400}
      20%,60%{scale:1.055;box-shadow:0 0 0 7px #ef444433}
    }
    @keyframes business-offer-reveal{from{opacity:0;translate:0 -8px}to{opacity:1;translate:0 0}}
    #business-offers:not([hidden]){animation:business-offer-reveal 260ms ease-out both}
    @media(prefers-reduced-motion:reduce){
      .business-content-actions a[href="#business-offers"],#business-offers:not([hidden]){animation:none!important;transition:none!important}
    }
    body[data-concept="cinematic"] .identity-block .business-content-actions{order:2}
    #business-offers{padding:1rem 0;scroll-margin-top:1rem}
    #business-offers[hidden]{display:none}
    .business-offers-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:1rem}
    .business-offers-grid article{min-width:0;overflow-wrap:anywhere}
    .business-offers-grid p{white-space:pre-wrap}
    .business-offers-grid img{width:100%;max-height:18rem;object-fit:contain}
  </style></head>`).replace('</body>', () => `<script>
    (() => {
      const offers = document.getElementById('business-offers');
      const trigger = document.querySelector('.business-content-actions a[href="#business-offers"]');
      if (offers && trigger) {
        trigger.setAttribute('aria-controls', offers.id);
        const setExpanded = expanded => {
          offers.hidden = !expanded;
          trigger.setAttribute('aria-expanded', String(expanded));
        };
        const syncHash = () => {
          const expanded = location.hash === '#business-offers';
          setExpanded(expanded);
          if (expanded) offers.focus();
        };
        const closeOffers = () => {
          setExpanded(false);
          if (location.hash === '#business-offers') {
            history.replaceState(history.state, '', location.pathname + location.search);
          }
        };
        window.addEventListener('hashchange', syncHash);
        trigger.addEventListener('click', event => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          if (!offers.hidden) {
            event.preventDefault();
            closeOffers();
          } else {
            setExpanded(true);
          }
        });
        document.addEventListener('click', event => {
          if (offers.hidden || trigger.contains(event.target) || offers.contains(event.target) ||
              event.target.closest('#lightboxOverlay')) return;
          if (event.target.closest('a[href],button,[role="button"]')) closeOffers();
        });
        syncHash();
      }
      const overlay = document.getElementById('lightboxOverlay');
      const image = document.getElementById('lightboxImg');
      document.querySelectorAll('[data-business-image]').forEach(link => {
        link.addEventListener('click', event => {
          if (!overlay || !image || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          image.src = link.href;
          image.alt = link.getAttribute('aria-label') || link.textContent.trim();
          overlay.classList.add('show');
        });
      });
      document.addEventListener('keydown', event => {
        if (event.key === 'Escape') overlay?.classList.remove('show');
      });
    })();
  </script></body>`);
}
