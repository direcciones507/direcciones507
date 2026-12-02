// Shared appearance for paid business and Place cards served by Core.
const commercialCardStyle = `
body.commercial-card {
  --cc-navy: #14284b;
  --cc-deep: #0e1d38;
  --cc-border: #384d6f;
  --cc-surface: #1b3457;
  --cc-text: #f4f7fc;
  --cc-muted: #c6d5ea;
  --cc-accent: #a8d7ff;
  --cc-shadow: #040c203d;
  --cc-backdrop: #eef3f9;
  --cc-font: system-ui, -apple-system, sans-serif;
  --cc-ease: cubic-bezier(.23, 1, .32, 1);
  background: var(--cc-backdrop);
}
body.commercial-card .card {
  max-width: min(100%, 1180px);
  min-height: 0;
  justify-content: flex-start;
  background: var(--cc-navy);
  border: 1px solid var(--cc-border);
  box-shadow: 0 18px 52px var(--cc-shadow);
  animation: none;
  transform: none;
  transition: none;
}
body.commercial-card .card :is(.code-header, .identity-block, .public-lower-layout, .main-nav-grid, .premium-footer) {
  font-family: var(--cc-font);
}
body.commercial-card .card .code-header {
  background: var(--cc-navy) !important;
  border-bottom: 1px solid var(--cc-border);
}
body.commercial-card .card .identity-block {
  background: linear-gradient(135deg, var(--cc-navy), var(--cc-deep)) !important;
}
body.commercial-card .card .identity-block::before,
body.commercial-card .card .identity-block::after {
  content: none;
}
body.commercial-card .card #logoNegocio {
  animation: none;
  border-radius: 18px;
  box-shadow: 0 8px 24px var(--cc-shadow);
}
body.commercial-card .card :is(#nombre, .brand-title-text, .footer-title-main, .public-lower-title) {
  color: var(--cc-text) !important;
}
body.commercial-card .card #nombre {
  font: 750 clamp(1.25rem, 3vw, 2.5rem)/1.12 var(--cc-font) !important;
  letter-spacing: -.035em;
  overflow-wrap: anywhere;
  text-wrap: balance;
}
body.commercial-card .card #codigo {
  color: var(--cc-accent) !important;
  font-family: var(--cc-font);
  letter-spacing: .04em;
  overflow-wrap: anywhere;
}
body.commercial-card .card .title-details-header {
  min-width: 0;
}
body.commercial-card .card .white-sheet {
  background: var(--cc-deep) !important;
  flex-grow: 0 !important;
}
body.commercial-card .card :is(#commercialDescription, .public-business-info) {
  background: var(--cc-surface) !important;
  border: 1px solid var(--cc-border) !important;
  border-radius: 16px !important;
  box-shadow: none !important;
  color: var(--cc-text);
}
body.commercial-card .card #commercialDescription .commercial-description-text {
  color: var(--cc-muted) !important;
  font: 450 clamp(.875rem, 1.4vw, 1.0625rem)/1.65 var(--cc-font) !important;
  overflow-wrap: anywhere;
}
/* Keep the description in normal flow so it cannot overlap the gallery. */
@media (min-width: 768px) {
  body.commercial-card .card .white-sheet > #commercialDescription.is-visible {
    position: static;
    width: auto;
    max-height: none;
    order: 0;
  }
}
body.commercial-card .card .public-lower-title {
  font: 700 1rem/1.35 var(--cc-font);
  letter-spacing: -.015em;
}
body.commercial-card .card :is(.actions-triple-row, .main-nav-grid, .social-quad-row) {
  gap: 10px;
}
body.commercial-card .card :is(.nav-box, .btn-action-triple, .btn-social-quad, .accordion-item) {
  min-height: 48px;
  min-width: 0;
  border-radius: 12px;
  overflow-wrap: anywhere;
  touch-action: manipulation;
  transition: scale 150ms var(--cc-ease);
}
body.commercial-card .card :is(.btn-action-triple, .accordion-item) {
  background: var(--cc-surface) !important;
  color: var(--cc-text) !important;
  border-color: var(--cc-border) !important;
  box-shadow: none;
}
body.commercial-card .card :is(.accordion-value, .accordion-label, .btn-action-triple span, .btn-action-triple p) {
  color: var(--cc-muted) !important;
}
body.commercial-card .card .btn-action-triple i {
  color: var(--cc-accent) !important;
}
body.commercial-card .card .accordion-content-text {
  min-width: 0;
}
body.commercial-card .card :is(.nav-box, .btn-action-triple, .btn-social-quad, .accordion-item, .footer-social-center a)::after {
  animation: none;
  content: none;
}
body.commercial-card .card :is(.nav-box, .btn-action-triple, .btn-social-quad, .accordion-item, .footer-social-center a):focus-visible {
  outline: 2px solid var(--cc-accent);
  outline-offset: 2px;
}
body.commercial-card .card .premium-footer {
  background: var(--cc-deep) !important;
  margin-top: 0 !important;
}
body.commercial-card .card :is(.brand-subtitle-text, .brand-subtitle-sub, .footer-subtitle-sub, .secure-desc-text, .seo-text) {
  color: var(--cc-muted) !important;
}
/* The original motion layer also targets the gallery. Keep its rules there. */
body.commercial-card .card .pcm-reveal:not(#premiumGalleryContainer) {
  opacity: 1;
  translate: none;
  transition: none;
}
@media (max-width: 767px) {
  body.commercial-card .card { max-width: 480px; }
  body.commercial-card .card :is(.nav-box, .btn-action-triple, .btn-social-quad, .accordion-item) i:has(.wide-card-icon)::before {
    content: none;
  }
  body.commercial-card .card :is(.nav-box, .btn-action-triple, .btn-social-quad, .accordion-item) .wide-card-icon {
    display: block;
    width: 1em;
    height: 1em;
    fill: currentColor;
  }
}
@media (prefers-reduced-motion: no-preference) {
  body.commercial-card .card :is(.nav-box, .btn-action-triple, .btn-social-quad, .accordion-item):active {
    scale: .97;
  }
  @supports (animation-timeline: view()) {
    body.commercial-card .card :is(.public-navigation-section, .public-business-info, .premium-footer):not(:focus-within) {
      animation: commercial-card-reveal linear both;
      animation-timeline: view();
      animation-range: entry 0% entry 32%;
    }
  }
}
@keyframes commercial-card-reveal {
  from { opacity: .84; translate: 0 6px; }
  to { opacity: 1; translate: 0 0; }
}
@media (prefers-reduced-motion: reduce) {
  body.commercial-card .card :is(.nav-box, .btn-action-triple, .btn-social-quad, .accordion-item) {
    transition: none;
  }
}
`;

export function applyCommercialCardStyle(html: string): string {
  return html
    .replace('<body class="public-card-motion">', '<body class="public-card-motion commercial-card">')
    .replace('<body>', '<body class="commercial-card">')
    .replace('</head>', '<style id="commercial-card-style">' + commercialCardStyle + '</style></head>');
}
