import { countryConfiguration, INITIAL_COUNTRIES, requestCountry } from '../country-configuration';
import { slug } from './engine.mjs';

export const origin = 'https://direcciones.lat';
export const marketPath = '/alquilar-una-pagina/';
export const palettes = {
  black: 'Black Prestige', olive: 'Olivo Natural', ocean: 'Ocean Blue', rose: 'Rosa Élite',
  terracotta: 'Terracota', white: 'Minimal White', tropical: 'Tropical', royal: 'Royal Purple',
} as const;
const legacyPalettes = { forest: 'Forest Luxury', earth: 'Earth Heritage', mist: 'Mountain Mist' } as const;
export const acceptedPalettes = { ...palettes, ...legacyPalettes };
function template(name: string, description: string, thumbnail: string, effects: string[], ready = true) {
  return { name, description, thumbnail, effects, version: 1, palettes, ready };
}
export const models = {
  'nature-cinematic': template('Cinematic', 'Turismo, hoteles y cabañas', 'cinematic', ['Parallax por capas', 'Zoom progresivo']),
  'modern-business': template('Bento Modern', 'Empresas y servicios', 'bento', ['Tarjetas modulares', 'Microinteracciones']),
  'luxury-editorial': template('Editorial Prestige', 'Restaurantes y eventos', 'editorial', ['Revelado de texto', 'Encabezado fijo']),
  'visual-gallery': template('Visual Gallery', 'Negocios con fotografía', 'gallery', ['Mosaico fotográfico', 'Galería horizontal móvil']),
  'split-elegance': template('Split Elegance', 'Profesionales, clínicas y comercios', 'split', ['Pantalla dividida', 'Entrada deslizante']),
  'experience-immersive': template('Motion Experience', 'Productos y marcas innovadoras', 'motion', ['Tarjetas apiladas', 'Carrusel con profundidad']),
  'urban-motion': template('Urban Motion', 'Diseño de la biblioteca anterior', 'urban', ['Revelado'], false),
} as const;
export type Model = keyof typeof models;
export const commercialSections = {
  profile: 'Presentación', products: 'Productos', services: 'Servicios', photos: 'Fotografías',
  contact: 'Contacto y ubicación', faq: 'Preguntas frecuentes del negocio',
} as const;
export type CommercialSection = keyof typeof commercialSections;
export function model(value: unknown): Model {
  if (value == null || value === '') return 'nature-cinematic';
  if (typeof value !== 'string' || !Object.hasOwn(models, value)) throw new RankRentError('Modelo visual inválido.');
  return value as Model;
}
export const countries = Object.fromEntries(INITIAL_COUNTRIES.map(code => [code, slug(countryConfiguration(code).name)]));
export const publicPagePattern = new RegExp('^/(?:' + Object.values(countries).join('|') + ')/[a-z0-9-]+(?:/[a-z0-9-]+){0,2}/$');
export const editorialTransitions = {
  review: ['DRAFT', 'REVIEW'], approve: ['REVIEW', 'APPROVED'], publish: ['APPROVED', 'PUBLISHED'],
  unpublish: ['PUBLISHED', 'DRAFT'], revise: ['APPROVED', 'DRAFT'], return: ['REVIEW', 'DRAFT'],
} as const;
export type Palette = keyof typeof acceptedPalettes;
export type Design = { model: Model; palette: Palette };
export type Photo = { url: string; alt: string };
export type Section = { title: string; body: string };
export type Editorial = ReturnType<typeof editorial>;
export type Business = ReturnType<typeof business>;
export type Draft = ReturnType<typeof draft>;
export type Page = {
  id: string; route: string; country: string; province: string; locality: string; category: string;
  title: string; description: string; content: Editorial; revision: number;
  editorial_state: 'DRAFT' | 'REVIEW' | 'APPROVED' | 'PUBLISHED' | 'ARCHIVED';
  commercial_state: 'AVAILABLE' | 'RESERVED' | 'RENTED' | 'EXPIRED';
  monthly_cents: number | null; currency: string;
  business: (Business & { seoReview?: string; designDraft?: Design; designPrevious?: Design }) | null;
  visits_last_30_days?: string | null;
};

export class RankRentError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new RankRentError('Datos inválidos.');
  return value as Record<string, unknown>;
}
function field(value: unknown, max: number, required = false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) {
    throw new RankRentError('Revisa los campos obligatorios y la longitud de los textos.');
  }
  return value.trim();
}
function list<T>(value: unknown, limit: number, parse: (item: unknown) => T): T[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > limit) throw new RankRentError('Lista inválida o demasiado extensa.');
  return value.map(parse);
}
function httpsUrl(value: unknown) {
  const raw = field(value, 2048);
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {}
  throw new RankRentError('Usa enlaces HTTPS válidos.');
}
function photo(value: unknown): Photo {
  const item = object(value);
  const url = httpsUrl(item.url);
  if (!url) throw new RankRentError('Indica el enlace de la imagen.');
  return { url, alt: field(item.alt, 180, true) };
}
function sections(value: unknown) {
  return list(value, 20, entry => {
    const item = object(entry);
    return { title: field(item.title, 150, true), body: field(item.body, 2500, true) };
  });
}
function phone(value: unknown) {
  const raw = field(value, 35);
  if (!raw) return '';
  const cleaned = raw.replace(/[ ()-]/g, '');
  if (!/^\+?[1-9]\d{6,14}$/.test(cleaned)) throw new RankRentError('Número de teléfono inválido.');
  return cleaned;
}
export function palette(value: unknown): Palette {
  return typeof value === 'string' && Object.hasOwn(acceptedPalettes, value) ? value as Palette : 'forest';
}
export function editorial(value: unknown) {
  const data = object(value);
  return {
    model: model(data.model), palette: palette(data.palette), keyword: field(data.keyword, 150, true),
    intro: field(data.intro, 2500), district: field(data.district, 100),
    sections: sections(data.sections), faq: sections(data.faq), services: sections(data.services),
    photos: list(data.photos, 16, photo),
  };
}
export function business(value: unknown) {
  const data = object(value);
  const keys = Object.keys(commercialSections) as CommercialSection[];
  const order = list(data.order, keys.length, value => {
    if (typeof value !== 'string' || !Object.hasOwn(commercialSections, value)) throw new RankRentError('Sección comercial inválida.');
    return value as CommercialSection;
  });
  const hidden = list(data.hidden, keys.length, value => {
    if (typeof value !== 'string' || !Object.hasOwn(commercialSections, value)) throw new RankRentError('Sección comercial inválida.');
    return value as CommercialSection;
  });
  return {
    model: data.model ? model(data.model) : null, intro: field(data.intro, 2500),
    products: sections(data.products), faq: sections(data.faq),
    order: [...new Set([...order, ...keys])], hidden: [...new Set(hidden)],
    name: field(data.name, 150), logo: data.logo ? photo(data.logo) : null,
    photos: list(data.photos, 16, photo), services: sections(data.services), palette: data.palette ? palette(data.palette) : null,
    phone: phone(data.phone), whatsapp: phone(data.whatsapp).replace(/^\+/, ''),
    website: httpsUrl(data.website), map: httpsUrl(data.map), location: field(data.location, 300),
    hours: field(data.hours, 500), socials: list(data.socials, 10, entry => {
      const network = object(entry);
      return { name: field(network.name, 45, true), url: httpsUrl(network.url) };
    }).filter(network => network.url),
  };
}
export function draft(value: unknown) {
  const data = object(value);
  const country = requestCountry(field(data.country, 2, true));
  const province = field(data.province, 100), locality = field(data.locality, 100);
  const category = slug(field(data.category, 80, true));
  const content = editorial(data.content);
  const regionalParts = [province, content.district, locality].filter(Boolean).map(slug);
  const pilotBoquete = country === 'PA' && category === 'cabanas' && regionalParts.join('/') === 'chiriqui/boquete/boquete';
  const scope = pilotBoquete ? ['boquete'] : regionalParts.length ? [regionalParts.join('-')] : [];
  const route = '/' + [countries[country], category, ...scope].join('/') + '/';
  return {
    route, country, province, locality, category, territoryKey: regionalParts.join('/') || 'country',
    title: field(data.title, 150, true), description: field(data.description, 320, true), content,
  };
}
export function price(value: unknown, country: string) {
  const data = object(value);
  const cents = data.monthly_cents;
  const currency = data.currency ?? 'USD';
  if (cents != null && (!Number.isSafeInteger(cents) || Number(cents) < 1 || Number(cents) > 100_000_000)) {
    throw new RankRentError('Precio mensual inválido.');
  }
  if (currency !== 'USD' && currency !== countryConfiguration(country).localCurrency) {
    throw new RankRentError('Moneda inválida para el país.');
  }
  return { cents: cents == null ? null : Number(cents), currency: String(currency) };
}
export function uuid(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)) {
    throw new RankRentError('Identificador inválido.');
  }
  return value;
}
