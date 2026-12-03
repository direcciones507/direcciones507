const createLocationPicker = (() => {
  const nonce = document.currentScript?.nonce;
  let leaflet;
  const centers = {
    PA:[8.5,-80], CR:[9.75,-84.1], CO:[4.7,-74.1], GT:[14.6,-90.5],
    SV:[13.7,-89.2], HN:[14.1,-87.2], NI:[12.1,-86.3], MX:[23.6,-102.5],
  };
  const coordinatePair = /^\s*([+-]?\d+(?:\.\d+)?)\s*[,\n]\s*([+-]?\d+(?:\.\d+)?)\s*$/;
  function point(lat, lng) {
    if (lat === '' || lng === '') return null;
    const a = Number(lat), b = Number(lng);
    return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 ? [a,b] : null;
  }
  function pair(value) {
    const match = value.match(coordinatePair);
    return match && point(match[1], match[2]);
  }
  function fromGoogleMaps(value) {
    try {
      const url = new URL(value.trim());
      if (url.protocol !== 'https:' || url.username || url.password || url.port ||
          !['google.com','www.google.com','maps.google.com'].includes(url.hostname) ||
          (url.hostname !== 'maps.google.com' && !/^\/maps(?:\/|$)/.test(url.pathname))) return null;
      const path = decodeURIComponent(url.pathname);
      const pin = (path + url.search).match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
      if (pin) return point(pin[1], pin[2]);
      for (const key of ['query', 'q', 'll', 'destination']) {
        const coordinates = pair(url.searchParams.get(key) ?? '');
        if (coordinates) return coordinates;
      }
      const center = path.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,|\/|$)/);
      return center && point(center[1], center[2]);
    } catch {
      return null;
    }
  }

  return function (form, country) {
    const root = form.querySelector('[data-location-picker]');
    if (!root) return;
    const container = root.querySelector('[data-location-map]');
    const status = root.querySelector('[data-map-status]');
    const link = root.querySelector('[data-map-link]');
    const combined = root.querySelector('#coordinates');
    const fields = combined ? [combined] : [form.elements.latitude, form.elements.longitude];
    const touch = root.querySelector('[data-map-touch]');
    const coarse = matchMedia('(pointer: coarse)');
    let map, marker, loading = false, version = 0;
    const current = () => combined ? pair(combined.value) : point(fields[0].value, fields[1].value);
    const center = () => centers[country()] || centers.PA;

    function sync(move = true) {
      const value = current();
      if (!value) {
        marker?.remove();
        marker = undefined;
        status.textContent = '';
        return false;
      }
      status.textContent = 'Punto seleccionado: ' + value.map(n => n.toFixed(6)).join(', ');
      if (!map) return true;
      // Web Mercator cannot project either pole. Preserve the supplied coordinates in the form.
      const position = [Math.max(-85.05112878, Math.min(85.05112878, value[0])), value[1]];
      if (marker) marker.setLatLng(position);
      else marker = L.marker(position,{draggable:true,icon:L.divIcon({
        className:'location-map-pin',html:'<span></span>',iconSize:[22,22],iconAnchor:[11,22],
      })}).addTo(map).on('dragend', () => {
        const p = marker.getLatLng().wrap();
        select([p.lat,p.lng], false);
      });
      if (coarse.matches && !container.hasAttribute('data-map-active')) marker.dragging.disable();
      if (move) map.setView(position, Math.max(map.getZoom(), 15), {animate:false});
      return true;
    }

    function select(value, move = true) {
      const coordinates = value.map(n => n.toFixed(6));
      if (combined) combined.value = coordinates.join(', ');
      else fields.forEach((field,i) => { field.value = coordinates[i]; });
      fields[0].dispatchEvent(new Event('input', {bubbles:true}));
      sync(move);
    }

    function gestures(active) {
      touch.setAttribute('aria-pressed', String(active));
      touch.textContent = active ? 'Desplazar formulario' : 'Mover mapa';
      container.toggleAttribute('data-map-active', active);
      if (!map) return;
      const enabled = active || !coarse.matches;
      for (const handler of [map.dragging, map.touchZoom, map.doubleClickZoom, marker?.dragging]) {
        if (!handler) continue;
        if (enabled) handler.enable();
        else handler.disable();
      }
    }

    function resize() {
      if (!container.clientWidth || !container.clientHeight) return;
      if (map) {
        map.invalidateSize({pan:false});
        return;
      }
      if (loading) return;
      loading = true;
      leaflet ??= new Promise((resolve, reject) => {
        const script = document.createElement('script');
        if (nonce) script.nonce = nonce;
        script.src = '/assets/location-picker-leaflet-1.9.4.js';
        script.onload = () => window.L ? resolve() : reject();
        script.onerror = reject;
        document.head.append(script);
      });
      leaflet.then(() => {
        map = L.map(container,{scrollWheelZoom:false}).setView(center(),7);
        const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
          maxZoom:19,referrerPolicy:'strict-origin-when-cross-origin',attribution:'&copy; OpenStreetMap contributors',
        }).addTo(map);
        tiles.on('tileerror', () => {
          status.textContent = 'No se pudo cargar parte del mapa. Puedes usar el enlace o las coordenadas.';
        });
        map.on('click', event => {
          const p = event.latlng.wrap();
          select([p.lat,p.lng], false);
        });
        gestures(false);
        sync();
      }).catch(() => {
        status.textContent = 'El mapa no pudo cargar. Puedes usar el enlace o las coordenadas.';
      });
    }

    for (const field of fields) field.addEventListener('input', () => { version++; sync(); });
    touch.addEventListener('click', () => gestures(touch.getAttribute('aria-pressed') !== 'true'));
    function applyLink() {
      const value = fromGoogleMaps(link.value);
      if (value) select(value);
      else status.textContent = 'Usa un enlace completo de Google Maps que incluya coordenadas.';
    }
    root.querySelector('[data-map-link-apply]').addEventListener('click', applyLink);
    link.addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      applyLink();
    });
    root.querySelector('[data-map-position]').addEventListener('click', () => {
      if (!navigator.geolocation) {
        status.textContent = 'Ubicación del dispositivo no disponible.';
        return;
      }
      const request = ++version;
      navigator.geolocation.getCurrentPosition(position => {
        if (request === version) select([position.coords.latitude, position.coords.longitude]);
      }, () => {
        if (request === version) status.textContent = 'No se pudo obtener tu ubicación. Puedes usar otro método.';
      }, {timeout:10000});
    });
    const refresh = () => {
      version++;
      if (!sync() && map) map.setView(center(), 7, {animate:false});
      gestures(false);
    };
    form.addEventListener('reset', () => queueMicrotask(refresh));
    new ResizeObserver(resize).observe(container);
    return {refresh};
  };
})();
