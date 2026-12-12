# Rank & Rent LATAM

Módulo optativo del Core que utiliza Bun, TypeScript, PostgreSQL y la sesión general existente. Sus tablas, auditoría y métricas tienen el prefijo `ad507.rank_rent_`. La revisión comercial existente registra la migración como optativa.

## Entorno local

1. Usa PostgreSQL 18.1 desechable. Carga el esquema base del Core y aplica en orden `db/migrations/0028_rank_rent.sql` y `db/migrations/0029_rank_rent_generation.sql` con `psql -v ON_ERROR_STOP=1`. El módulo no ejecuta DDL durante el arranque.
2. En `core/runtime`, instala con `bun install --frozen-lockfile`. Arranca con `bun run start` y la conexión a tu base local.
3. `AD507_RANK_RENT_ENABLED=true` habilita los recursos estáticos y los paneles en el host canónico `direcciones.lat`. La sesión real del Core requiere su configuración normal de autenticación. Un usuario activo con rol ADMIN accede a `/admin/rank-rent/`. Un cliente autenticado accede a sus asignaciones en `/panel/rank-rent/`.
4. Mantén `AD507_RANK_RENT_PUBLIC_ENABLED` desactivado para el piloto. Esta segunda bandera habilita el catálogo, las landings elegibles, el sitemap y la acción de publicación. Nunca se publican los borradores de ejemplo al arrancar.
5. `AD507_RANK_RENT_ANALYTICS_ENABLED=true` habilita la medición propia opcional. La landing usa la elección de privacidad existente y agrega eventos sin almacenar IP, identidad ni identificadores de dispositivo. Los contadores de clientes pertenecen a la asignación en curso y se reinician al renovar. Un clic es una interacción, no una conversión verificada.

## Generación desde ADMIN

Abre **Rank & Rent → Generar páginas** desde el ADMIN existente. Escribe cualquier categoría, elige un país y añade entre una y 24 localidades. Puedes seleccionar sugerencias o introducir el territorio completo. Los territorios y categorías usados se incorporan a las sugerencias. Cada fila tiene su propia provincia, distrito y localidad.

El generador propone una consulta principal, título, descripción, secciones, preguntas y una paleta. Usa criterios editoriales por categoría, el material existente del piloto cuando coincide y la configuración territorial del Core. El resultado inicial es siempre un borrador. Las fotos requieren una URL y texto alternativo aprobados por el editor. Puedes editar el borrador desde formularios visuales.

En **Guardar investigación editorial** puedes registrar una fuente HTTPS y sus hallazgos comprobados. Se conservan internamente y se recuperan al repetir la categoría y territorio. La generación local no consulta proveedores externos ni gasta créditos. Las fuentes aportadas requieren lectura y validación editorial antes de incorporar hechos al texto público. El generador no produce listados de negocios, métricas de búsqueda ni disponibilidad.

Cada lote conserva su progreso. Una solicitud procesa una localidad en una transacción, y los índices del inventario bloquean duplicados incluso ante solicitudes concurrentes. Puedes volver a abrir un lote para continuar pendientes o reintentar una fila fallida. Las filas guardadas y las duplicadas conservan su resultado.

## Flujo editorial y comercial

- **Cabañas en Panamá** y **Cabañas en Boquete** conservan sus borradores de referencia. Sus rutas previstas son `/panama/cabanas/` y `/panama/cabanas/boquete/`. El título, el contenido y las preguntas de Boquete reutilizan el trabajo editorial previo. El hero ilustrado proviene del diseño adjunto y se sustituye por la primera fotografía autorizada al cargarla.
- Los borradores se revisan y aprueban antes de publicar. Regresar una página publicada a borrador retira la landing y el sitemap sin destruir su ruta. Un cambio de cliente conserva la URL y el contenido editorial. Solo las páginas publicadas están en el sitemap y solo las publicadas y disponibles se muestran en el marketplace.
- Un índice único impide dos asignaciones abiertas para la misma página. Las transacciones serializan solicitudes, reservas, alquileres, liberaciones y cambios de estado por página. Las reservas y alquileres vencidos dejan de exponer los datos comerciales inmediatamente. Un administrador debe liberar la asignación vencida para volver a ofrecer la página.
- El precio se configura en centavos. Una página sin precio indica que está pendiente de aprobación. El contrato de alquiler conserva su importe al renovar. El módulo almacena estado de pago y términos sin realizar cobros, iniciar pagos ni enviar mensajes comerciales.
- La biblioteca incluye Nature Cinematic, Luxury Editorial, Urban Motion, Modern Business y Experience Immersive. Cada diseño ofrece cuatro paletas. El cliente personaliza el modelo y su información comercial sin modificar el contenido editorial, el canonical ni la ruta.
- ADMIN usa formularios visuales y la lista provincial de Panamá ya verificada en el repositorio. Las sugerencias de distrito y localidad iniciales cubren el piloto. Para otras localidades o países del Core, el editor introduce el territorio. La integración de fuentes verificadas de Radar y AS SEARCH queda pendiente.
- Se generan canonical, Open Graph, datos estructurados WebPage y sitemap optativo. No se muestran métricas SEO externas ficticias. Search Console, GA4, conversiones verificadas, Natalie, AS CRM y conciliación de Yappy/Pagadito requieren integraciones posteriores. La comprobación local de rutas no sustituye revisar las reglas DNS, Railway y Cloudflare antes de activar la publicación regional.

## Mi Panel

**Mis páginas alquiladas** usa la cuenta y la sesión existentes. El editor de una asignación activa permite previsualizar los cambios, ajustar modelo, paleta, contacto, fotografías, catálogo, preguntas y orden o visibilidad de secciones. La vista previa no publica cambios ni activa analítica. Los datos y el diseño comercial quedan guardados con la asignación, mientras los metadatos y la guía editorial se conservan en la página.

El editor acepta enlaces HTTPS a imágenes autorizadas y, si el almacenamiento R2 del Core está verificado, permite cargar JPG, PNG o WebP de hasta 8 MB. Usa el bucket privado existente, optimiza a WebP y utiliza claves por página, cliente y contenido. Las imágenes cargadas aparecen en público solo si están referenciadas en secciones visibles de una página publicada con alquiler activo. Al retirar una imagen o vencer el alquiler se corta el acceso público. Los archivos sin referencia quedan privados, sujetos a la gestión de retención del bucket. La reserva de archivos se limita a 100 por asignación y conserva las referencias al renovar.

## Validación

Desde `core/runtime`:

```sh
bun test rank-rent/engine.test.mjs tests/rank-rent.test.ts
bun run check:legacy
bun build server.ts --target bun --external postgres --outfile /tmp/ad507-rank-rent-build.js
```

Configura `AD507_TEST_DATABASE_URL` con la conexión a PostgreSQL **local y desechable** para ejecutar las pruebas de integración. Estas crean y eliminan una base dedicada. Desde la raíz, ejecuta `python3 scripts/validate-migrations.py`. Usa el mismo PostgreSQL local para la regresión `bun test tests`. Antes de publicar se necesita aprobación editorial, revisión de medios y tarifas, y validación visual y de rutas en un entorno autorizado.

### Prueba de navegador

Con `AD507_TEST_DATABASE_URL` apuntando a PostgreSQL local desechable, ejecuta desde `core/runtime`:

```sh
bun tests/rank-rent-admin-browser.ts
```

Opcionalmente establece `CHROMIUM_PATH` para usar Chromium del sistema y `AD507_RANK_RENT_SCREENSHOTS` para guardar capturas. La prueba abre el ADMIN real con una sesión de prueba del Core, genera los casos requeridos y el lote de seis restaurantes, valida el rechazo de duplicados, reintenta un fallo aislado y comprueba el inventario. El entorno de prueba se elimina al finalizar.

## Catálogo AS Design

Mi Panel abre el editor de la asignación activa. Selecciona una tarjeta del catálogo o usa el selector de modelo y paleta. La vista previa tiene tamaños de escritorio, tablet y móvil. **Guardar diseño como borrador** conserva la combinación sin cambiar la página pública. **Publicar diseño** aplica únicamente modelo y paleta. **Recuperar diseño publicado** descarta el borrador visual y **Restaurar publicación anterior** recupera la combinación previa. Los datos comerciales se guardan por separado.

Los seis modelos de catálogo son Cinematic, Bento Modern, Editorial Prestige, Visual Gallery, Split Elegance y Motion Experience. Los identificadores ya guardados siguen siendo compatibles, incluido Urban Motion como modelo anterior. Las ocho paletas del catálogo se comparten entre los modelos. Las paletas históricas siguen renderizando asignaciones que ya las usan.

Para agregar un diseño, registra su identificador estable, nombre, descripción, miniatura, versión, efectos, paletas y disponibilidad en `model.ts`. Agrega sus reglas de presentación a `design.css` y una prueba de navegador del modelo. Conserva la estructura HTML compartida, los identificadores de los formularios y la lógica comercial. Los efectos usan CSS y componentes existentes. Mantén el HTML legible con movimiento reducido y sin soporte para animaciones ligadas al scroll.

El título público se calcula con categoría y territorio. Un alquiler activo antepone el nombre del negocio y la descripción incluye datos comerciales públicos. El nombre y contacto actualizados aparecen al guardar. ADMIN debe verificar categoría, territorio y dirección postal antes de habilitar el marcado estructurado del negocio. Al editar un dato estructurado, su verificación se invalida hasta una nueva revisión. Los cambios visuales, los metadatos y las asignaciones usan la misma URL y canonical de la página.
