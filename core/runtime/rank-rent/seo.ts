import { createHash } from 'node:crypto';
import { countryConfiguration } from '../country-configuration';
import { slug } from './engine.mjs';
import { origin, type Business, type Page } from './model';

const categoryTypes: Readonly<Record<string, string>> = {
  restaurantes: 'Restaurant', restaurante: 'Restaurant', cafeterias: 'CafeOrCoffeeShop',
  cabanas: 'LodgingBusiness', 'alojamientos-vacacionales': 'LodgingBusiness', hoteles: 'Hotel',
  barberias: 'HairSalon', peluquerias: 'HairSalon', 'talleres-mecanicos': 'AutoRepair',
  farmacias: 'Pharmacy', panaderias: 'Bakery',
};

function categoryLabel(page: Pick<Page, 'category' | 'locality' | 'country' | 'title' | 'content'>) {
  const place = page.locality || countryConfiguration(page.country).name;
  const suffix = (' en ' + place).toLocaleLowerCase('es');
  for (const value of [page.content.keyword, page.title.split(' | ')[0]]) {
    const index = value.toLocaleLowerCase('es').lastIndexOf(suffix);
    if (index < 1) continue;
    const candidate = value.slice(0, index).trim();
    try { if (slug(candidate) === page.category) return candidate.charAt(0).toLocaleUpperCase('es') + candidate.slice(1); } catch {}
  }
  const label = page.category.replaceAll('-', ' ');
  return label.charAt(0).toLocaleUpperCase('es') + label.slice(1);
}

function compact(value: string, limit: number) {
  const text = value.trim().replace(/\s+/g, ' ').replace(/[.]+$/, '');
  if (text.length <= limit) return text;
  const clipped = text.slice(0, limit - 1);
  const boundary = clipped.lastIndexOf(' ');
  return (boundary > limit * 0.65 ? clipped.slice(0, boundary) : clipped) + '…';
}

export function businessSeoFacts(category: string, tenant: Business) {
  const contact = !tenant.hidden.includes('contact');
  return {
    category, name: tenant.name,
    location: contact ? tenant.location : '',
    hours: contact ? tenant.hours : '',
    phone: contact ? tenant.phone : '',
    whatsapp: contact ? tenant.whatsapp : '',
    website: contact ? tenant.website : '',
  };
}

export function businessSeoFingerprint(category: string, tenant: Business) {
  return createHash('sha256').update(JSON.stringify(businessSeoFacts(category, tenant))).digest('hex');
}

export function landingSeo(page: Page, tenant: Business | null, preview: boolean) {
  const country = countryConfiguration(page.country).name;
  const locality = page.locality || country;
  const category = categoryLabel(page);
  const geography = category + ' en ' + locality;
  const defaultTitle = geography + (locality.toLocaleLowerCase('es') === country.toLocaleLowerCase('es') ? '' : ', ' + country);
  const editorialTitle = page.title.trim();
  const title = tenant?.name ? tenant.name + ' | ' + geography :
    (!editorialTitle || editorialTitle === geography ? defaultTitle : editorialTitle);
  const facts = tenant && businessSeoFacts(page.category, tenant);
  const services = tenant && !tenant.hidden.includes('services') ?
    [...new Set(tenant.services.map(item => item.title.trim()).filter(Boolean))].slice(0, 2).join(', ') : '';
  const phone = facts?.phone ? 'Tel. ' + facts.phone : facts?.whatsapp ? 'WhatsApp +' + facts.whatsapp : '';
  const description = facts?.name ? [
    compact(facts.name, 40), compact(facts.location || locality, 29), compact(services, 28),
    phone, facts.hours ? 'Horario: ' + compact(facts.hours, 24) : '',
  ].filter(Boolean).join(' · ') : page.description;
  const canonical = preview ? undefined : origin + page.route;
  const schema: Record<string, unknown> = {
    '@context': 'https://schema.org', '@type': 'WebPage', name: title, description,
    inLanguage: 'es', url: canonical,
    ...(page.content.photos[0] ? { primaryImageOfPage: page.content.photos[0].url } : {}),
  };
  if (canonical && tenant && facts?.name && facts.location &&
      page.business?.seoReview === businessSeoFingerprint(page.category, tenant)) {
    schema.mainEntity = {
      '@type': Object.hasOwn(categoryTypes, facts.category) ? categoryTypes[facts.category] : 'LocalBusiness',
      name: facts.name,
      address: { '@type': 'PostalAddress', streetAddress: facts.location, addressCountry: page.country,
        ...(page.locality ? { addressLocality: page.locality } : {}), ...(page.province ? { addressRegion: page.province } : {}) },
      ...(facts.phone ? { telephone: facts.phone } : {}),
      ...(facts.website ? { url: facts.website } : {}),
      // Only emit times already expressed in Schema.org's day/time syntax.
      ...(/^(?:(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?)(?:,(?:Mo|Tu|We|Th|Fr|Sa|Su))* (?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d$/.test(facts.hours)
        ? { openingHours: facts.hours } : {}),
    };
  }
  return { title, description, canonical, schema };
}
