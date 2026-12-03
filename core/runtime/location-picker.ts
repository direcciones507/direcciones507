import {readFileSync} from 'node:fs';
import leafletJs from './radar/ui/vendor/leaflet.js' with {type:'text'};
import pickerScript from './location-picker-client.js' with {type:'text'};

export const locationPickerScript = pickerScript;
export const locationPickerStyles = readFileSync(new URL('./radar/ui/vendor/leaflet.css',import.meta.url),'utf8') + `
.location-picker{grid-column:1/-1;display:grid;min-width:0;gap:10px;color:#203b5c}
.location-picker .event-map{height:310px;border:1px solid #b9c9de;border-radius:16px;overflow:hidden;background:#eaf2fb;z-index:0;touch-action:pan-y}
.location-picker .event-map.leaflet-touch-drag:not(.leaflet-touch-zoom){touch-action:pan-y}
.location-picker .event-map[data-map-active]{touch-action:none}
.location-picker .leaflet-tile{max-width:none!important;max-height:none!important}
.location-picker .event-coordinates{display:flex;align-items:end;gap:12px;flex-wrap:wrap;padding:12px;border:1px solid #c5d5ec;border-radius:14px;background:#f5f9ff}
.location-picker .event-coordinates label{flex:1 1 120px;margin:0}
.location-picker .event-map-note{color:#52677f;font-size:.9rem;margin:0}
.location-picker button[type=button]{background:#e8f1ff;color:#1454b5;border:1px solid #b7d2fa;min-height:44px;border-radius:12px;margin:0;padding:8px 12px;justify-self:start;width:auto}
.location-picker .map-touch-toggle{display:none}
.location-picker .location-map-pin span{display:block;width:100%;height:100%;background:#2879ca;border:2px solid #fff;border-radius:50% 50% 50% 0;rotate:-45deg;box-shadow:0 2px 5px #17375e80}
.location-picker .location-map-pin span::after{content:'';display:block;width:7px;height:7px;margin:6px;border-radius:50%;background:#fff}
@media(pointer:coarse){.location-picker .map-touch-toggle{display:block}}
@media(max-width:650px){.location-picker .event-map{height:260px}}
`;

export function locationPickerMarkup(id: string, inputs: string) {
  return `<div class="location-picker" data-location-picker>
  <strong>Ubicación exacta</strong>
  <p class="event-map-note">Toca el mapa para colocar el pin o introduce la ubicación abajo.</p>
  <button type="button" class="map-touch-toggle" data-map-touch aria-pressed="false">Mover mapa</button>
  <div id="${id}" class="event-map" data-location-map role="region" aria-label="Mapa para seleccionar ubicación exacta"></div>
  <div class="event-coordinates">${inputs}
    <label>Enlace de Google Maps <input type="text" inputmode="url" data-map-link autocomplete="off" maxlength="2048" placeholder="Enlace con coordenadas"></label>
    <button type="button" data-map-link-apply>Usar enlace</button>
    <button type="button" data-map-position>Usar mi ubicación</button>
  </div>
  <p class="event-map-note" data-map-status role="status"></p>
  </div>`;
}

export function handleLocationPickerAsset(req: Request): Response | null {
  if (new URL(req.url).pathname !== '/assets/location-picker-leaflet-1.9.4.js' ||
      !['GET', 'HEAD'].includes(req.method)) return null;
  return new Response(req.method === 'HEAD' ? null : leafletJs, {headers:{
    'content-type':'text/javascript; charset=utf-8',
    'cache-control':'public, max-age=86400',
    'x-content-type-options':'nosniff',
  }});
}
