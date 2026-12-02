# Radar: extracción territorial bajo demanda (sin Tavily)

**Estado:** extractor añadido, conectado únicamente a la rama aislada `radar-search`. No publica negocios, no envía correos y no cambia precios. Los negocios recién encontrados son candidatos, no fichas aprobadas.

## Flujo desde ChatGPT (MCP de GitHub + n8n)

1. Validar geografía real y elegir un área por bbox en formato [oeste,sur,este,norte]; por seguridad cada extracción cubre como máximo 0.5° de ancho y alto. Las etiquetas de provincia/distrito/sector **no reemplazan** los límites de la bbox. Dividir provincias grandes en sectores.
2. Generar un requestId UUID distinto por solicitud, seleccionar cantidad entera de 1 a 2000 y las categorías admitidas: restaurant, fonda, bar, nightclub, cafe, bakery, lounge, karaoke.
3. Con GitHub, crear/actualizar `ops/radar/search-request.json` **en la rama `radar-search`**, nunca en `main`. El workflow `radar-overture-on-demand.yml` descarga los puntos de Overture Maps mediante su CLI oficial y los filtra, sin contactar Tavily ni DeepSeek.
4. Recuperar `ops/radar/candidate-batch.json` de esa rama, comprobar que su `request.requestId` es el esperado. El resultado se almacena también como artifact de GitHub Actions. No asumir que el archivo anterior corresponde a la última búsqueda.
5. Leer la lista de candidatos y enviar lotes **de máximo 100** mediante el disparador privado n8n `MfUlD59EpSPDj1OP`, input `{\"action\":\"stage\",\"candidates\":[...]}`. Este paso realiza preflight de duplicados y reserva créditos de búsqueda por cada candidato restante. Comprobar respuesta real `Confirmar ingreso a revisión`; SUCCESS sin staged>0 no significa que haya ingresado nada.
6. Nunca usar el workflow de publicación para este proceso. El ADMIN revisa y publica desde `https://cuenta.direcciones507.com/v1/admin/radar/territorial-panel`.

## Limitaciones que deben resolverse antes de ampliar provincias

- El CORE actual y el n8n `Validar lote Overture` aceptan solamente el bbox piloto Santiago (lat 8.07..8.14; lon -81.02..-80.92). **No enviar candidatos fuera de ese sector hasta instalar y verificar la expansión geográfica en PostgreSQL, las rutas CORE y las validaciones n8n.**
- La revisión actual exige evidencia URL y distingue active_candidate / official_listing_candidate. Negocios sin evidencia reciente siguen excluidos si no hay ficha oficial o directorio local. Es necesario un estado explícito de revisión manual no verificado; nunca marcar un negocio `active` solo por existir en Overture.
- La descarga gratuita produce candidatos, no equivale a solicitudes de búsqueda efectivas: los negocios duplicados, sin nombre, fuera del bbox o con confidencia baja se excluyen. La cantidad pedida es objetivo, no garantía.
- La extracción de Overture no tiene coste Tavily; la etapa posterior de verificación sí consume las reservas permitidas (límite del presupuesto local). Mantener las 300 búsquedas reservadas para Direcciones507 comercial y no confundir `reserved` con factura del proveedor.
- Para disparar desde el propio panel aún falta conexión autorizada panel → cola privada → extractor. No colocar tokens en JavaScript público.

Fuente oficial: https://docs.overturemaps.org/getting-data/overturemaps-py/ (Overture Maps Foundation; Places CDLA Permissive 2.0/Apache 2.0).
