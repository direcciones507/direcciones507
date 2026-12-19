# Radar | ocultamiento temporal de la interfaz pública

Radar sigue instalado y operativo: módulo, API, base de datos, administración del Core y tabla de propietarios no se modifican. En la interfaz pública se ocultan sus accesos (menú de Direcciones507, enlace «Explorar Radar» de la portada LATAM y sección «Mis establecimientos en Radar» de Mi Panel).

## Reactivar la interfaz pública

1. En el servicio `ad507-core` de Railway, define `AD507_RADAR_PUBLIC_ENABLED=true` y vuelve a desplegar (el proceso lee la variable al arrancar).
   - Ausente o distinto de `true`: accesos públicos ocultos (estado actual).
   - `true`: vuelven el enlace «Explorar Radar» de la portada LATAM y la sección «Mis establecimientos en Radar» de Mi Panel.
2. Restaura el enlace de navegación de Direcciones507 en `index.html`, dentro de `<ul class="nav-menu">`:

   ```html
   <li><a href="https://radar.direcciones.lat/">Radar</a></li>
   ```

3. No hace falta tocar `RADAR_ENABLED`, `RADAR_CORE_ADMIN_ENABLED` ni las rutas internas de Radar: el módulo y su administración continúan activos mientras la interfaz pública está oculta.

## Comportamiento interno

- Las rutas `/v1/radar/*`, la presentación de `radar.direcciones.lat` y la administración del Core no dependen de `AD507_RADAR_PUBLIC_ENABLED`.
- La sección de propietario de Mi Panel se renderiza solo con la variable pública en `true`; el script Radar no se carga cuando la sección está oculta.
- El resto de los productos y la identidad visual no se ven afectados.
