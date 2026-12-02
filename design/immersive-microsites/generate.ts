import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderNewPublicAddress } from '../../core/runtime/new-address-publication';

const source = import.meta.dir;
const worktree = resolve(source, '../..');
const output = resolve(process.argv[2] ?? '/tmp/direcciones-microsites');
mkdirSync(resolve(output, 'media'), { recursive: true });

const media = ['interior', 'martini', 'mojito'];
for (const file of media) {
  cpSync(resolve(worktree, 'img/the1920', file + '.jpg'), resolve(output, 'media', file + '.jpg'));
}
for (const file of ['manrope.woff', 'inter.woff']) {
  cpSync(resolve(worktree, 'core/runtime/radar/ui/vendor', file), resolve(output, 'media', file));
}
for (const file of ['concept.css', 'concept.js', 'index.html', 'sample-logo.svg']) {
  cpSync(resolve(source, file), resolve(output, file === 'sample-logo.svg' ? 'media/' + file : file));
}

const variants = [
  { slug: 'premium', plan: 'Premium', code: 'BUSINESS_PREMIUM', place: false, logo: true, gallery: false, cover: null },
  { slug: 'premium-pro', plan: 'Premium Pro', code: 'BUSINESS_PREMIUM_PRO', place: false, logo: true, gallery: true, cover: 'interior' },
  { slug: 'lugar', plan: 'Lugar', code: 'PLACE', place: true, logo: false, gallery: true, cover: 'interior' },
] as const;

for (const [index, variant] of variants.entries()) {
  const prefix = variant.place ? 'AD57' : 'AD507';
  const code = prefix + '-N9000000' + (index + 1);
  const fixture = {
    code: prefix + '-N8000000' + (index + 1),
    name: variant.place ? 'Patio de La Candelaria' : 'Casa Ámbar',
    reference: variant.place ? 'Entrada frente a la plaza, La Candelaria, Bogotá' : 'Calle 9 Este, San Felipe, Ciudad de Panamá',
    description: variant.place
      ? 'Un patio para hacer una pausa en La Candelaria. La entrada está a nivel de calle y el espacio cuenta con mesas en el interior.'
      : 'Cocina de temporada y coctelería en San Felipe. La barra abre por la tarde y el comedor sirve cenas de martes a domingo.',
    commercialDescription: null,
    type: variant.place ? 'PLACE' : 'BUSINESS',
    plan: { code: variant.code, name: variant.plan },
    url: 'https://direcciones.lat/' + code + '/',
    coordinates: variant.place ? { latitude: 4.598, longitude: -74.075 } : { latitude: 8.952, longitude: -79.535 },
    phone: variant.place ? null : '+15005550100',
    landlinePhone: null,
    hours: variant.place ? 'Martes a domingo, 10:00 a 19:00' : 'Martes a domingo, 16:00 a 23:00',
    socials: variant.place ? [] : [{ platform: 'WEB', url: 'https://example.invalid/casa-ambar' }],
    media: [
      ...(variant.logo ? [{ type: 'LOGO', url: './media/sample-logo.svg' }] : []),
      ...(variant.gallery ? media.map(file => ({ type: 'IMAGE', url: 'https://raw.githubusercontent.com/direcciones507/direcciones507/f04427f92004f40efc0e354dec82c8c6024c42a0/img/the1920/' + file + '.jpg' })) : []),
    ],
    publication: null,
    extras: { countryCode: variant.place ? 'CO' : 'PA', publicCode: code, historical: false, postalCode: variant.place ? null : '0801' },
  } as unknown as Parameters<typeof renderNewPublicAddress>[0];

  const stable = renderNewPublicAddress(fixture);
  writeFileSync(resolve(output, 'estable-' + variant.slug + '.html'), stable);

  const decorate = (concept: string, cover: string | null, hasLogo: boolean) => {
    const heroDecor = `<div class="concept-scene" aria-hidden="true">${cover ? `<img src="./media/${cover}.jpg" alt="" fetchpriority="high">` : ''}
    <svg class="concept-orbit" viewBox="0 0 620 406" fill="none">
      <ellipse cx="310" cy="203" rx="280" ry="122" transform="rotate(-24 310 203)"/>
      <ellipse class="orbit-trace" cx="310" cy="203" rx="280" ry="122" transform="rotate(-24 310 203)" pathLength="100"/>
    </svg></div>`;
    const presentation = '<a class="concept-primary" href="#publicNavigationTitle">Cómo llegar</a>';
    // Adapt only the demo fixture data. CORE's Place fallback and all client scripts stay untouched.
    const html = hasLogo ? stable : stable.replace(
      /const data = (\{"ok":true,[^\n]+\});/,
      (_, json: string) => {
        const { logo, ...data } = JSON.parse(json);
        return 'const data = ' + JSON.stringify(data).replaceAll('<', '\\u003c') + ';';
      },
    );
    return html
      .replace('</head>', '<link id="microsite-style" rel="stylesheet" href="./concept.css"></head>')
      .replace('<div class="identity-block">', '<div class="identity-block">' + heroDecor)
      .replace('<div id="nombre" class="negocio-premium-top-text">—</div>',
        '<div id="nombre" class="negocio-premium-top-text">—</div>' + presentation)
      .replace('</body>', '<script id="microsite-presentation" src="./concept.js"></script></body>')
      .replace('<body class="public-card-motion">',
        `<body class="public-card-motion" data-concept="${concept}" data-demo-plan="${variant.slug}">`);
  };

  for (const concept of ['cinematic', 'editorial']) {
    writeFileSync(resolve(output, concept + '-' + variant.slug + '.html'), decorate(concept, variant.cover, variant.logo));
  }
  if (variant.logo) {
    writeFileSync(resolve(output, 'cinematic-' + variant.slug + '-sin-logo.html'), decorate('cinematic', null, false));
  }
}

const viewports = [
  ['telefono', 'Teléfono, 390 × 844'],
  ['tableta-vertical', 'Tableta vertical, 820 × 1180'],
  ['tableta-horizontal', 'Tableta horizontal, 1180 × 820'],
  ['escritorio', 'Computadora, 1440 × 900'],
];
const versions = [['estable', 'Estable f04427f'], ['cinematic', 'Cinematic'], ['editorial', 'Editorial']];
const comparison = viewports.map(([viewport, label]) => `
  <section id="${viewport}"><h2>${label}</h2>
  ${variants.map(({ slug, plan }) => `<h3>${plan}</h3><div class="review-grid">
    ${versions.map(([version, title]) => {
      const image = `./capturas/${slug}-${viewport}-${version}.jpg`;
      return `<figure><figcaption>${title}</figcaption><a href="${image}"><img loading="lazy" src="${image}" alt="${title}, ${plan}, ${label}"></a></figure>`;
    }).join('')}
    </div>`).join('')}
  </section>`).join('');
writeFileSync(resolve(output, 'comparar.html'), `<!doctype html>
<html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Comparativa | Direcciones507 / LATAM</title><link rel="stylesheet" href="./concept.css">
<body class="review"><main><header><a href="./index.html">Volver a las demos</a><h1>Comparativa visual</h1>
<nav aria-label="Dispositivos">${viewports.map(([id, label]) => `<a href="#${id}">${label}</a>`).join('')}</nav></header>
${comparison}</main></body></html>`);
