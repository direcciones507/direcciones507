// Review fixtures only. These records are never served by CORE.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderNewPublicAddress } from '../core/runtime/new-address-publication';

const output = resolve(process.argv[2] ?? '/tmp/direcciones-cinematic-core');
mkdirSync(output, { recursive: true });
const media = ['interior', 'martini', 'mojito'];
const variants = [
  { slug: 'premium', plan: 'Premium', code: 'BUSINESS_PREMIUM', place: false, logo: true, gallery: false, cover: null },
  { slug: 'premium-pro', plan: 'Premium Pro', code: 'BUSINESS_PREMIUM_PRO', place: false, logo: true, gallery: true, cover: 'interior' },
  { slug: 'premium-sin-logo', plan: 'Premium', code: 'BUSINESS_PREMIUM', place: false, logo: false, gallery: false },
  { slug: 'premium-pro-sin-logo', plan: 'Premium Pro', code: 'BUSINESS_PREMIUM_PRO', place: false, logo: false, gallery: true },
  { slug: 'premium-pro-sin-fotos', plan: 'Premium Pro', code: 'BUSINESS_PREMIUM_PRO', place: false, logo: true, gallery: false },
  { slug: 'lugar', plan: 'Lugar', code: 'PLACE', place: true, logo: false, gallery: true, cover: 'interior' },
] as const;

for (const [index, variant] of variants.entries()) {
  const prefix = variant.place ? 'AD57' : 'AD507';
  const code = prefix + '-N9000000' + (index + 1);
  const fixture = {
    code: prefix + '-N8000000' + (index + 1),
    name: variant.place ? 'Patio de La Candelaria' : variant.slug.endsWith('-sin-logo') ? 'Casa Ámbar, Cocina de Temporada y Salón de Eventos de San Felipe' : 'Casa Ámbar',
    reference: variant.place ? 'Entrada frente a la plaza, La Candelaria, Bogotá' : 'Calle 9 Este, San Felipe, Ciudad de Panamá',
    description: variant.place
      ? 'Un patio para hacer una pausa en La Candelaria. La entrada está a nivel de calle y el espacio cuenta con mesas en el interior.'
      : 'Cocina de temporada y coctelería en San Felipe. La barra abre por la tarde y el comedor sirve cenas de martes a domingo.',
    commercialDescription: null,
    type: variant.place ? 'PLACE' : 'BUSINESS',
    plan: { code: variant.code, name: variant.plan },
    url: 'https://direcciones.lat/' + code + '/',
    coordinates: variant.place ? { latitude: 4.598, longitude: -74.075 } : { latitude: 8.952, longitude: -79.535 },
    phone: '+15005550100',
    landlinePhone: null,
    hours: variant.place ? 'Martes a domingo, 10:00 a 19:00' : 'Martes a domingo, 16:00 a 23:00',
    socials: variant.place ? [] : [{ platform: 'WEB', url: 'https://example.invalid/casa-ambar' }, { platform: 'INSTAGRAM', url: 'https://www.instagram.com/example/' }],
    media: [
      ...(variant.logo ? [{ type: 'LOGO', url: 'https://raw.githubusercontent.com/direcciones507/direcciones507/f04427f92004f40efc0e354dec82c8c6024c42a0/img/logos/jbarberlogo.png' }] : []),
      ...(variant.gallery ? media.map(file => ({ type: 'IMAGE', url: 'https://raw.githubusercontent.com/direcciones507/direcciones507/f04427f92004f40efc0e354dec82c8c6024c42a0/img/the1920/' + file + '.jpg' })) : []),
    ],
    publication: null,
    extras: { countryCode: variant.place ? 'CO' : 'PA', publicCode: code, historical: false, postalCode: variant.place ? null : '0801' },
  } as unknown as Parameters<typeof renderNewPublicAddress>[0];


  for (const mode of ['classic', 'cinematic']) {
    process.env.AD507_COMMERCIAL_CARD_STYLE = mode;
    writeFileSync(resolve(output, mode + '-' + variant.slug + '.html'), renderNewPublicAddress(fixture));
  }
}
writeFileSync(resolve(output, 'index.html'), `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Cinematic en CORE</title>
<style>body{margin:5vh auto;padding:0 20px;max-width:780px;font:1.1rem/1.6 system-ui;background:#101f37;color:#f5f8ff}a{color:#b9d7ff}li{margin:.7rem 0}</style>
<h1>Cinematic en CORE</h1><p>Revisión local del renderizador de CORE con datos de prueba.</p><ul>
${variants.map(v=>`<li>${v.plan}${v.slug.endsWith('sin-logo') ? ' sin logo' : v.slug.endsWith('sin-fotos') ? ' sin fotos' : ''} <a href="./cinematic-${v.slug}.html">Cinematic</a> / <a href="./classic-${v.slug}.html">Classic</a></li>`).join('')}
</ul></html>`);
