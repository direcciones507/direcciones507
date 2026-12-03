(() => {
  // Presentation-only positioning of existing nodes. The stable template owns every action.
  const information = document.querySelector('.public-business-info');
  const navigation = document.querySelector('.public-navigation-section');
  const contact = document.querySelector('.public-lower-left');
  const description = document.querySelector('#commercialDescription');
  const actions = document.querySelector('.actions-triple-row');
  const socials = document.querySelector('.public-social-section');
  const detailSelectors = ['#btnHorario', '.place-qr-reference-pair', '#btnRef', '.premium-qr-postal-row', '.double-row-buttons'];
  const gallery = document.querySelector('#premiumGalleryContainer');
  const galleryStage = gallery.querySelector('#galeriaFotos');
  let pendingFrame;

  function sizeGallery() {
    const activePhoto = galleryStage.querySelector('img[tabindex="0"]');
    if (!activePhoto?.offsetHeight) return;
    galleryStage.style.setProperty('--cinematic-gallery-height', activePhoto.offsetHeight + 'px');
  }

  galleryStage.addEventListener('load', sizeGallery, true);
  new MutationObserver(sizeGallery).observe(galleryStage, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['tabindex']
  });
  new ResizeObserver(sizeGallery).observe(galleryStage);

  function arrangeSections() {
    navigation.append(document.querySelector('.main-nav-grid'));
    socials.append(document.getElementById('redes-container'));
    contact.append(navigation, actions, socials);
    const details = detailSelectors.map(selector => document.querySelector(selector)).filter(Boolean);
    information.append(...details.filter(node => !details.some(parent => parent !== node && parent.contains(node))));
    gallery.before(description);
  }

  function startPresentation() {
    arrangeSections();
    sizeGallery();
    document.body.classList.add('cinematic-ready');
  }

  // The stable Place template also positions its sections at load and resize.
  function queuePresentation() {
    cancelAnimationFrame(pendingFrame);
    pendingFrame = requestAnimationFrame(startPresentation);
  }
  if (document.body.hasAttribute('data-historical-card')) {
    // Start the historical presentation before unrelated images and fonts finish.
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', queuePresentation, {once:true});
    else queuePresentation();
  }
  if (document.readyState === 'complete') queuePresentation();
  else window.addEventListener('load', queuePresentation, { once: true });
  window.addEventListener('resize', queuePresentation, { passive: true });
})();
