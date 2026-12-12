import type { Sql } from 'postgres';
import { countryConfiguration, requestCountry } from '../country-configuration';
import reference from '../radar/data/panama-adm1-reference.json';
import { slug } from './engine.mjs';
import { draft, models, palette, RankRentError } from './model';
import { pilotDrafts } from './pilots';
import { insertRankRentDraft } from './repository';

export const provinces = reference.names;
export const territorySource = reference.source.url;
const knownTerritories = [
  ['Chiriquí', 'Boquete', 'Boquete'],
  ['Panamá Oeste', 'La Chorrera', 'La Chorrera'],
  ['Panamá', 'Panamá', 'Panamá'],
  ['Veraguas', 'Santiago', 'Santiago'],
  ['Chiriquí', 'David', 'David'],
  ['Herrera', 'Chitré', 'Chitré'],
  ['Coclé', 'Penonomé', 'Penonomé'],
];
export const territories = knownTerritories.map(([province, district, locality]) => ({ country: 'PA', province, district, locality }));
type Input = {
  country: string; province: string; district: string; locality: string; category: string;
  model: string; palette: string; source: string; notes: string;
};

function text(raw: string | undefined, limit: number, required = false) {
  const value = raw?.trim().replace(/\s+/g, ' ') ?? '';
  if (value.length > limit || (required && !value)) throw new RankRentError('Revisa los campos de categoría y territorio.');
  return value;
}

export function generationInput(form: URLSearchParams): Input[] {
  const category = text(form.get('category') ?? undefined, 80, true);
  slug(category);
  const country = requestCountry(form.get('country'));
  const model = form.get('model') ?? 'nature-cinematic';
  if (model !== 'nature-cinematic' || !models[model].ready) throw new RankRentError('El modelo seleccionado aún no está disponible.');
  const selected = form.get('palette') ?? 'auto';
  if (selected !== 'auto' && selected !== palette(selected)) throw new RankRentError('Paleta inválida.');
  const source = text(form.get('source') ?? undefined, 2000);
  const notes = text(form.get('notes') ?? undefined, 1200);
  if (source || notes) {
    let url: URL | undefined;
    try { url = new URL(source); } catch {}
    if (!url || url.protocol !== 'https:' || url.username || url.password || !notes) {
      throw new RankRentError('Para guardar hallazgos, incluye una referencia HTTPS y un resumen.');
    }
  }
  const province = form.getAll('province'), district = form.getAll('district'), locality = form.getAll('locality');
  if (!locality.length || locality.length > 24 || province.length !== locality.length || district.length !== locality.length) {
    throw new RankRentError('Selecciona entre 1 y 24 localidades.');
  }
  return locality.map((value, i) => ({
    country, category, model, palette: selected, notes, source,
    province: text(province[i], 65, true), district: text(district[i], 65, true), locality: text(value, 65, true),
  }));
}

const profiles = [
  { pattern: /^(restaurante|restaurant|cafeter|comida)/, palette: 'earth',
    checks: 'el menú actualizado, las opciones para dietas especiales y las condiciones de reserva',
    cost: 'Pregunta si el precio incluye impuestos o cargos de servicio y confirma si las promociones aplican a tu fecha.' },
  { pattern: /^(cabana|alojamiento|hotel|hospedaje)/, palette: 'forest',
    checks: 'la capacidad, los servicios incluidos, el acceso y la política de cancelación',
    cost: 'Confirma el precio completo para las fechas elegidas y pregunta qué cargos aplican por persona o por noche.' },
  { pattern: /^(barber|peluquer|salon)/, palette: 'black',
    checks: 'los servicios ofrecidos, la duración de la cita y si se requiere reservar',
    cost: 'Solicita el precio del servicio específico y confirma si extras como el arreglo de barba se cotizan por separado.' },
  { pattern: /^(taller|mecan|repara)/, palette: 'mist',
    checks: 'el alcance del diagnóstico, los repuestos y la garantía sobre la mano de obra',
    cost: 'Solicita una cotización por escrito que distinga diagnóstico, piezas y mano de obra antes de autorizar el trabajo.' },
] as const;
const general = { palette: 'forest', checks: 'el alcance del servicio, la disponibilidad y las condiciones de atención',
  cost: 'Solicita una cotización con lo incluido y revisa por adelantado las condiciones de cambio o cancelación.' } as const;

export function generateDraft(input: Input) {
  const category = slug(input.category);
  const profile = profiles.find(value => value.pattern.test(category)) ?? general;
  const selected = input.palette === 'auto' ? profile.palette : palette(input.palette);
  const name = input.category[0].toLocaleUpperCase('es') + input.category.slice(1);
  const headline = name + ' en ' + input.locality;
  const country = countryConfiguration(input.country).name;
  const territoryParts = [...new Set([input.locality, input.district, input.province, country])];
  const territory = territoryParts.join(', ');
  const qualifier = territoryParts.slice(1).join(', ') || country;
  const title = headline.slice(0, 92).trim() + ' | ' + qualifier.slice(0, 55).trim();
  const base = { ...input, title, description: ('Qué revisar al comparar opciones de ' + input.category.toLocaleLowerCase('es') +
    ' en ' + territory + '. Consulta precios, condiciones y disponibilidad antes de decidir.').slice(0, 320) };
  const content = { model: input.model, district: input.district, palette: selected, keyword: headline,
    intro: 'Si buscas ' + input.category.toLocaleLowerCase('es') + ' en ' + input.locality + ', usa esta guía para comparar opciones y confirmar los detalles directamente antes de contratar.',
    sections: [
      { title: 'Qué comparar', body: 'Verifica ' + profile.checks + '. Pregunta al prestador en ' + input.locality + ' qué condiciones aplica en tu caso.' },
      { title: 'Precio y condiciones', body: profile.cost },
      { title: 'Ubicación y disponibilidad', body: 'Busca primero en ' + territory + '. Confirma la dirección exacta, el horario y la disponibilidad con el establecimiento antes de desplazarte.' },
    ],
    faq: [
      { title: '¿Cómo encuentro ' + input.category.toLocaleLowerCase('es') + ' en ' + input.locality + '?',
        body: 'Usa la categoría y la localidad como consulta inicial. Comprueba que los resultados pertenezcan al distrito deseado.' },
      { title: '¿Cómo confirmo el precio?', body: profile.cost },
    ],
    photos: [],
  };
  const generated = draft({ ...base, content });
  const existing = pilotDrafts.find(page => page.route === generated.route);
  return existing ? draft({ ...existing, content: { ...existing.content, palette: selected } }) : generated;
}

export function generationRepository(sql: Sql) {
  return {
    async list() {
      return sql`SELECT id, category, created_at FROM ad507.rank_rent_generations ORDER BY created_at DESC LIMIT 12`;
    },
    async suggestions() {
      const rows = await sql`SELECT input FROM ad507.rank_rent_generation_items WHERE status='CREATED'
        ORDER BY batch_id, position LIMIT 1000`;
      return rows.map(row => row.input as Input);
    },
    async create(items: Input[], actor: string) {
      return sql.begin(async tx => {
        const [batch] = await tx`INSERT INTO ad507.rank_rent_generations(actor_id, category)
          VALUES(${actor}, ${items[0].category}) RETURNING id`;
        for (const [i, item] of items.entries()) {
          const [saved] = item.source ? [] : await tx`SELECT input FROM ad507.rank_rent_generation_items
            WHERE input->>'country' = ${item.country} AND lower(input->>'province') = lower(${item.province})
              AND lower(input->>'district') = lower(${item.district}) AND lower(input->>'locality') = lower(${item.locality})
              AND lower(input->>'category') = lower(${item.category}) AND input->>'source' <> ''
            ORDER BY batch_id, position LIMIT 1`;
          const input = saved ? { ...item, source: String(saved.input.source), notes: String(saved.input.notes) } : item;
          await tx`INSERT INTO ad507.rank_rent_generation_items(batch_id, position, input)
            VALUES(${batch.id}, ${i + 1}, ${tx.json(input)})`;
        }
        return String(batch.id);
      });
    },
    async batch(id: string) {
      const [batch] = await sql`SELECT id, category FROM ad507.rank_rent_generations WHERE id=${id}`;
      if (!batch) throw new RankRentError('Generación no encontrada.', 404);
      const items = await sql`SELECT position, input, status, page_id, message, attempts
        FROM ad507.rank_rent_generation_items WHERE batch_id=${id} ORDER BY position`;
      return { id: String(batch.id), category: String(batch.category), items: items.map(item => ({
        position: Number(item.position), input: item.input as Input, status: String(item.status),
        pageId: item.page_id as string | null, message: item.message as string | null, attempts: Number(item.attempts),
      })) };
    },
    async process(id: string, actor: string, retryPosition: number | null) {
      await sql.begin(async tx => {
        await tx`SELECT id FROM ad507.rank_rent_generations WHERE id=${id} FOR UPDATE`;
        const [item] = await tx`SELECT position, input FROM ad507.rank_rent_generation_items
          WHERE batch_id=${id} AND status=${retryPosition === null ? 'PENDING' : 'FAILED'}
            AND (${retryPosition}::integer IS NULL OR position=${retryPosition}) ORDER BY position LIMIT 1`;
        if (!item) return;
        let status = 'CREATED', pageId: string | null = null, message: string | null = null;
        try {
          const value = generateDraft(item.input);
          pageId = await tx.savepoint(save => insertRankRentDraft(save, value, actor));
        } catch (error) {
          if ((error as { code?: string }).code === '23505') {
            status = 'DUPLICATE';
            message = 'Ya existe una página con esa ruta, territorio o metadatos.';
          } else {
            status = 'FAILED';
            message = error instanceof RankRentError ? error.message : 'No se pudo guardar el borrador.';
          }
        }
        await tx`UPDATE ad507.rank_rent_generation_items SET status=${status}, page_id=${pageId},
          message=${message}, attempts=attempts+1 WHERE batch_id=${id} AND position=${item.position}`;
      });
    },
  };
}

export type GenerationBatch = Awaited<ReturnType<ReturnType<typeof generationRepository>['batch']>>;
