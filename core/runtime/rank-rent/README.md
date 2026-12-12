# Rank & Rent LATAM — fase 1: motor aislado

Estado: prototipo de borradores; sin publicación, sin rutas registradas, sin migraciones ni cambios en producción. La URL canónica de cada borrador es una propuesta de diseño, no una URL activa. No se garantiza indexación.

## Flujo previsto
1. Seleccionar categoría, país y ubicación; comprobar demanda e inventario existente.
2. Generar borrador con identificador estable, ruta única, título y descripción. Revisar contenido original y fuentes verificables; no inventar negocios, fotografías, disponibilidad ni reseñas.
3. Revisión editorial y aprobación explícita. Solo después, integración Core con rutas, canonical, sitemap de páginas elegibles y política de despublicación. No indexar borradores ni duplicar el directorio comercial existente.
4. Medir visitas, impresiones y contactos con herramientas SEO y eventos existentes, sin exponer datos personales.
5. Asignar un espacio comercial o patrocinador autorizado; distinguir contenido patrocinado. La URL y su contenido editorial siguen bajo control de Direcciones LATAM. Al vencer el alquiler, retirar la asignación sin modificar la URL; evitar redirigir visitantes a negocios irrelevantes. Precios y cobros quedan fuera de esta fase.

## Integración futura
Reutilizar Core/PostgreSQL para registro y estados, catálogo territorial de Radar cuando aplique, y arquitectura SEO de docs/architecture/seo-intelligence.md. Separar registros de páginas, negocios, asignaciones, contactos y eventos. Validar unicidad de país/categoría/localidad y rutas a nivel persistente. Estados editoriales propuestos: draft, review, published, archived; estados de alquiler separados: unassigned, reserved, rented, expired. Verificar rutas contra router y sitemap actuales antes de activarlas. No generar páginas en masa: exigir valor editorial diferenciado y fuentes por zona.

## Piloto
- Cabañas en Panamá: /panama/cabanas/
- Cabañas en Boquete: /panama/cabanas/boquete/

Ambas son borradores de alcance, sin fichas comerciales. El motor inicial crea metadatos, impide duplicados dentro del inventario recibido y renderiza una vista previa HTML noindex con escape de texto. No hay persistencia, autenticación, editor administrativo, leads, publicación ni facturación aún.

## Pruebas
Desde core/runtime: bun test rank-rent/engine.test.mjs. No modificar checkout, Radar, portada ni sistema histórico. Integrar solo tras revisión y pruebas de regresión.
