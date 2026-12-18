import seeds from './pilot-drafts.json';
import boqueteSource from './editorial/pa-cabanas-boquete.md' with { type: 'text' };
import { draftInventory } from './engine.mjs';
import { draft, type Draft, type Page } from './model';

const boquetePublic = boqueteSource.split('## Contenido público propuesto')[1].split('## Componentes visuales')[0];
const boqueteSections = boquetePublic.split('\n## ').slice(1).map(section => {
  const [title, ...lines] = section.trim().split('\n');
  return { title, body: lines.join('\n').trim().replaceAll('**', '') };
});
const faq = boqueteSections.pop()!.body.split('\n').map(line => {
  const separator = line.indexOf('?');
  return { title: line.slice(0, separator + 1), body: line.slice(separator + 1).trim() };
});
const [panama, boquete] = draftInventory(seeds);
export const pilotDrafts: Draft[] = [
  draft({ ...panama, content: {
    keyword: 'cabañas en Panamá',
    intro: 'La ubicación, el acceso y los servicios pueden cambiar mucho de una región a otra. Compara las condiciones de cada alojamiento antes de reservar.',
    sections: [
      { title: 'Escoge una región', body: 'Las tierras altas de Chiriquí son una opción para quienes buscan clima fresco. Consulta nuestra guía de Boquete para comparar acceso, ubicación y servicios.' },
      { title: 'Compara el acceso', body: 'Pregunta por el estado de la vía, los últimos kilómetros y las alternativas de transporte. Confirma si el alojamiento recomienda un vehículo específico.' },
      { title: 'Revisa el precio total', body: 'Pide una cotización con fechas, impuestos, cargos adicionales y condiciones de cancelación. Confirma los servicios que necesitas antes de reservar.' },
    ],
    faq: [{ title: '¿Qué debo preguntar antes de reservar?', body: 'Confirma la capacidad, los servicios, las condiciones de acceso y la política de cancelación con el alojamiento.' }],
  } }),
  draft({ ...boquete, province: 'Chiriquí', locality: 'Boquete',
    title: 'Cabañas en Boquete, Panamá | Guía de alojamiento',
    description: 'Encuentra qué considerar al elegir cabañas en Boquete, Chiriquí: ubicación, servicios, acceso y actividades para disfrutar tu estadía.',
    content: { district: 'Boquete', keyword: 'cabañas en Boquete',
      intro: boquetePublic.trim().split('\n\n')[2].trim(), sections: boqueteSections, faq },
  }),
];

export function pilotPage(value: Draft): Page {
  return { ...value, id: '', editorial_state: 'DRAFT', commercial_state: 'AVAILABLE',
    monthly_cents: null, currency: 'USD', business: null, revision: 1 };
}
