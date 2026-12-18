# Rank & Rent | instalación y recuperación

Este procedimiento prepara la activación del ADMIN regional. Requiere autorización explícita y un operador con acceso al entorno de destino. El checkout y las pruebas locales no autorizan operaciones en Railway ni en PostgreSQL de producción.

## Direcciones previstas

| Vista | Dirección |
| --- | --- |
| Generador ADMIN | https://direcciones.lat/admin/rank-rent/ |
| Marketplace | https://direcciones.lat/alquilar-una-pagina/ |
| Páginas alquiladas | https://direcciones.lat/panel/rank-rent/ |

El generador requiere sesión Core y rol ADMIN. El marketplace requiere habilitación pública independiente y muestra páginas con publicación vigente y disponibilidad comercial. Para empezar a generar borradores es suficiente habilitar el ADMIN, con la publicación pública desactivada.

## Instalación controlada

1. Fija el commit revisado y comprueba el nombre del entorno, base, rol y versión de PostgreSQL mediante la conexión autorizada. Verifica el esquema base, el acceso ADMIN existente y el libro `ad507.schema_migrations`. El código de Rank & Rent nunca ejecuta DDL al iniciar.
2. Calcula el SHA-256 de los archivos exactos del commit con `sha256sum db/migrations/0028_rank_rent.sql db/migrations/0029_rank_rent_generation.sql`. Ejecuta `python3 scripts/validate-migrations.py` y revisa el manifiesto con `bun core/runtime/scripts/commercial-release-review.ts` desde la raíz. Los dos cambios son optativos para la revisión comercial de base.
3. Genera una copia de seguridad cifrada de la base aprobada. Conserva la referencia de la copia, su integridad y el punto de recuperación. Restaura una copia en una base separada y verifica la conectividad y el acceso. Usa un volcado personalizado de PostgreSQL o el mecanismo de snapshots aprobado del entorno. No uses datos de producción para las pruebas automatizadas del generador.
4. En una ventana autorizada, comprueba cada versión en el libro. Si ya figura con el mismo hash, verifica sus objetos y omite la ejecución. Detén la instalación si hay un hash diferente, tablas sin historial confirmado o discrepancias en el esquema. Con las banderas desactivadas, el orden es `0028_rank_rent.sql` y luego `0029_rank_rent_generation.sql`. Cada archivo es transaccional. Usa el proceso de migración existente o una sesión `psql -X -v ON_ERROR_STOP=1` y registra versión y hash en el libro conforme al proceso de operaciones.
5. Verifica las seis tablas de `0028`, las dos de `0029`, las claves de rutas, territorio e inventario, la asignación abierta única y la solicitud activa única. Comprueba los privilegios del rol de aplicación y confirma que las cuentas y tablas previas sigan operativas. Ejecuta la regresión y la prueba de navegador en el entorno aislado.
6. Solo tras aprobación, instala la versión en el Core y habilita `AD507_RANK_RENT_ENABLED=true`. Conserva `AD507_RANK_RENT_PUBLIC_ENABLED=false` para el ADMIN inicial. Comprueba acceso ADMIN, persistencia de borradores, `noindex` y rutas públicas del piloto fuera del alcance de publicación. La activación posterior del marketplace y la publicación de cada página requieren su revisión. Conserva las banderas existentes de pago y de los otros productos.

## Recuperación

1. Deshabilita la exposición pública y el módulo con sus banderas cuando se autorice el cambio. Si falla el binario, restaura la revisión anterior del Core. Las tablas aditivas se pueden conservar para retener borradores, solicitudes, alquileres y eventos.
2. Si falla un archivo SQL antes de confirmar su transacción, deja que PostgreSQL revierta el archivo y revisa el error. Si se creó el esquema y falló el registro del libro, verifica los objetos y el hash antes de reparar el libro mediante el proceso de operaciones. No borres filas ni reasignes números para forzar una migración.
3. Si hay un problema de datos, restaura la copia en una instancia separada y compara el estado anterior y posterior. Recupera el módulo selectivamente mediante un plan aprobado. Evita restaurar toda la base compartida sobre una instancia en servicio, porque sobrescribiría operaciones legítimas de otros productos. Conserva archivos R2 y referencias para recuperación.

## R2 de pruebas

Ejecuta `bun scripts/rank-rent-r2-smoke.ts --run-isolated` desde `core/runtime` con las variables de R2 del Core vinculadas de forma segura a un bucket **dedicado** de prueba y `AD507_RANK_RENT_R2_TEST_BUCKET` igual a ese bucket. La prueba rechaza el bucket comercial. El acceso se limita a `rank-rent/testing/<página aleatoria>/<propietario aleatorio>/`. Usa el mismo optimizador y firmante del módulo. La prueba escribe un logotipo y una foto, compara SHA-256, elimina únicamente sus dos objetos y verifica la ausencia de cada uno. Una política de prefijo no sustituye el aislamiento de credenciales por bucket.

## AS SEARCH y pagos futuros

- AS SEARCH se integra cuando esté disponible el cliente autorizado. El [adaptador de investigación](../../core/runtime/rank-rent/research.ts) recibe un ámbito geográfico y una categoría del Core y devuelve evidencia editorial normalizada. El cliente futuro traduce el contrato real. Antes de consultar al proveedor, reutiliza evidencias existentes, comprueba si ya existe la página y usa la clave normalizada para evitar solicitudes concurrentes duplicadas. Conserva el origen como evidencia interna para revisión humana. Sin cliente activo, la generación local sigue disponible sin créditos.
- El botón de alquiler crea una solicitud comercial y reutiliza la cuenta del Core. Para agregar pagos, modela una cotización aprobada preservando página, cliente, moneda, importe y vencimiento de reserva. Usa el importe persistido, un identificador idempotente y una correlación específica para Rank & Rent en los adaptadores existentes de Yappy y Pagadito. Requiere una conciliación autenticada del proveedor, coincidencia de importe y moneda y una única conversión transaccional de la reserva vigente. Un retorno del navegador, una reserva vencida o un evento repetido no activa un alquiler. Valida primero en sandbox y autoriza los cobros en una fase separada. Este cambio no registra rutas de cobro, nuevos webhooks ni órdenes de pago.

## Apertura pública y posicionamiento

Para el alcance público, una vez verificados el destino, la restauración, los hashes, los checks y el deploy de la revisión fusionada, habilita `AD507_RANK_RENT_ENABLED=true` y `AD507_RANK_RENT_PUBLIC_ENABLED=true` en el CORE regional. Habilita `AD507_RANK_RENT_ANALYTICS_ENABLED=true` después de comprobar en el ambiente autorizado que la analítica depende del consentimiento y que el visitante puede revocarlo. Comprueba `SUCCESS` nuevamente si Railway crea otro despliegue por el cambio de variables.

La bandera pública abre el marketplace y permite publicar desde ADMIN. Cada landing sigue requiriendo aprobación y una acción de publicación. La revisión confirma contenido original útil, datos comprobados y permiso para publicar la fotografía. Comprueba la URL estable, título, descripción, canonical, el JSON-LD, los enlaces internos y el aspecto en móvil. Confirma que un borrador devuelve una vista previa privada con `noindex` y que su URL queda fuera del sitemap. La revisión del HTML y las pruebas responsive son previas a la medición de Core Web Vitals en producción.

El catálogo solo muestra páginas publicadas y disponibles. Las visitas mostradas corresponden a eventos propios de los últimos 30 días y no representan usuarios únicos, impresiones de Google ni posiciones. Las solicitudes usan la cuenta existente, comparten un expediente pendiente por usuario y página, y permiten pasar de una consulta informativa a una solicitud de alquiler. El envío nunca confirma una reserva ni inicia un cobro.

Valida el sitemap regional en `https://direcciones.lat/sitemap-rank-rent.xml` y el enlace desde `robots.txt`. En una propiedad Search Console ya verificada y autorizada, el operador puede enviar ese sitemap y usar la inspección de URL. Para GA4 hace falta configurar una propiedad autorizada, validar eventos en un entorno de prueba y aplicar el consentimiento antes de enviar datos. La medición propia funciona de forma independiente. El sitemap no garantiza indexación ni posicionamiento.
