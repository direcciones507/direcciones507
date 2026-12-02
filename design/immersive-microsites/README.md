# Revisión de micrositios de Direcciones507 y LATAM

Estas demostraciones aisladas importan el renderizador de CORE de `f04427f` con datos ficticios. Los archivos de producción y las direcciones históricas quedan fuera del prototipo. Las fotos ilustrativas proceden de `img/the1920/` en el commit estable. Casa Ámbar, Patio de La Candelaria y sus datos son ejemplos.

## Dos direcciones

- **Cinematic Premium** usa una escena a sangre, una elipse de profundidad y parallax moderado. Cuando el plan carece de galería, la elipse y el logo sostienen la portada.
- **Editorial Premium** divide la portada en texto y escena, con tipografía de lectura y una secuencia de desplazamiento que conduce a la descripción y a los datos para la visita.

Hallmark informa la composición, Frontend Design la jerarquía y la tipografía, Emil Kowalski las duraciones y la respuesta de los controles, e Impeccable la revisión de contraste, densidad y tamaños de pantalla. Awwwards sirve como referencia para las transiciones de capítulos, Linear para estados de interacción legibles y Apple para la coordinación de imagen y tipografía al desplazar.

## Ejecutar con las herramientas existentes

Desde la raíz, con Bun y Node disponibles:

```sh
bun design/immersive-microsites/generate.ts /tmp/direcciones-microsites
python3 -m http.server 8913 --bind 127.0.0.1 --directory /tmp/direcciones-microsites
```

En otra sesión, los siguientes comandos generan las comparativas en JPEG y los MP4 enlazados desde el índice. El servidor debe seguir en ejecución.

```sh
node design/immersive-microsites/verify.mjs /tmp/direcciones-microsites
node design/immersive-microsites/record.mjs /tmp/direcciones-microsites
```

La galería de CORE exige HTTPS para las imágenes. Las páginas de demo enlazan las fotos fijas del commit estable en GitHub. Playwright sirve copias locales de esas fotos, genera un QR de prueba y bloquea los demás destinos externos.

## Reversión

El índice enlaza las tres páginas estables junto a los seis prototipos. La verificación también retira las adiciones de cada prototipo y compara el resultado byte por byte con su HTML estable. Las adiciones están en este directorio y los archivos generados quedan fuera del checkout.

## Logo y portada

Los prototipos usan como logo únicamente el recurso de muestra registrado como `LOGO` en el fixture. La portada de muestra es un campo independiente, asignado explícitamente en Premium Pro y Lugar. Cuando faltan ambos, Cinematic conserva el nombre, el código y la elipse. La comparación estable mantiene su comportamiento original, incluido el uso de la primera foto como logo en Lugar. Las demos suprimen esa sustitución en sus datos, por lo que esa foto permanece en la galería.
