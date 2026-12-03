(() => {
  const parent = document.getElementById('addressSection');
  if (!parent) return;
  let editor;

  document.addEventListener('click', async event => {
    const opener = event.target.closest('[data-business-editor]');
    if (!opener || editor?.dataset.saving === 'true' || document.querySelector('#requestDetail [data-address-saving="true"]')) return;
    if (editor?.isConnected && editor.dataset.addressId === opener.dataset.businessEditor) {
      editor.remove();
      editor = null;
      opener.setAttribute('aria-expanded', 'false');
      opener.focus();
      return;
    }
    if (editor?.isConnected) editor.querySelector('[data-close]')?.click();
    const detail = document.getElementById('requestDetail');
    if (detail && !detail.classList.contains('hidden')) detail.querySelector(':scope > button')?.click();
    opener.closest('.address-card')?.querySelector('[data-address-save-status]')?.remove();
    opener.setAttribute('aria-expanded', 'true');
    const section = document.createElement('section');
    editor = section;
    section.dataset.addressId = opener.dataset.businessEditor;
    section.className = 'card business-content-editor';
    section.setAttribute('aria-labelledby', 'business-editor-title');
    section.innerHTML = `
      <h2 id="business-editor-title" tabindex="-1">Contenido comercial</h2>
      <button type="button" class="secondary" data-close>Cerrar</button>
      <p role="status">Cargando contenido…</p><div data-fields></div>`;
    parent.after(section);
    section.querySelector('h2').focus();
    const close = section.querySelector('[data-close]');
    const dismiss = () => {
      section.remove();
      if (editor === section) editor = null;
      opener.setAttribute('aria-expanded', 'false');
    };
    close.onclick = () => { dismiss(); opener.focus(); };
    const status = section.querySelector('[role="status"]');
    const fields = section.querySelector('[data-fields]');
    const url = '/v1/user/business-content/' + opener.dataset.businessEditor;
    const esc = value => String(value ?? '').replace(/[&<>"']/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const images = 'image/jpeg,image/png,image/webp';
    const publicUrl = opener.closest('.address-card')?.querySelector('.address-open')?.href;
    const modeLabel = { pdf: 'PDF', image: 'Imagen', link: 'Enlace externo HTTPS' };
    const modeOf = menu => menu?.link ? 'link' : menu?.asset?.mime === 'application/pdf' ? 'pdf' : 'image';
    const errors = {
      INVALID_LINK: 'Introduce un enlace HTTPS válido, sin usuario ni contraseña.',
      INVALID_PDF: 'El archivo no es un PDF válido. Selecciona otro PDF.',
      INVALID_IMAGE: 'Selecciona una imagen válida en JPG, PNG o WebP.',
      INVALID_FILE: 'Revisa el archivo. El tamaño máximo es de 8 MB.',
      PAYLOAD_TOO_LARGE: 'El archivo supera el máximo de 8 MB.',
      INVALID_CONTENT: 'Revisa los campos de este formulario.',
      STORAGE_UNAVAILABLE: 'El almacenamiento de archivos no está disponible. Inténtalo nuevamente.',
      CONTENT_NOT_FOUND: 'La dirección ya no está disponible para publicar contenido.',
    };
    let state;

    function render(action) {
      const { menu, offers } = state;
      const offerStatus = offer => !offer.active ? 'Desactivada' :
        offer.expires && Date.parse(offer.expires + 'T23:59:59.999-05:00') < Date.now() ? 'Vencida' : 'Activa';
      const offerForm = (offer, i) => `<details class="section-card">
        <summary>${offer ? esc(offer.title) + ' · ' + offerStatus(offer) + (offer.expires ? ' · Hasta ' + esc(offer.expires) : '') : 'Nueva oferta'}</summary>
        <form data-action="offer">
        <fieldset>
          <legend>${offer ? esc(offer.title) : 'Nueva oferta'}</legend>
          <input type="hidden" name="id" value="${esc(offer?.id)}">
          <label for="offer-title-${i}">Título</label>
          <input id="offer-title-${i}" name="title" maxlength="120" value="${esc(offer?.title)}" required>
          <label for="offer-description-${i}">Descripción</label>
          <textarea id="offer-description-${i}" name="description" maxlength="1500" required>${esc(offer?.description)}</textarea>
          <label for="offer-file-${i}">${offer ? 'Reemplazar imagen (opcional)' : 'Imagen'}</label>
          <input id="offer-file-${i}" name="file" type="file" accept="${images}" ${offer ? '' : 'required'}>
          <label for="offer-expiry-${i}">Vencimiento (opcional, hora de Panamá)</label>
          <input id="offer-expiry-${i}" name="expires" type="date" value="${esc(offer?.expires)}">
          <label for="offer-active-${i}">Estado</label>
          <select id="offer-active-${i}" name="active">
            <option value="true">Activa</option><option value="false" ${offer?.active === false ? 'selected' : ''}>Desactivada</option>
          </select>
          <div class="form-actions">
            <button type="submit">${offer ? 'Guardar oferta' : 'Publicar oferta'}</button>
            ${offer ? '<button type="button" class="secondary" data-delete>Eliminar oferta</button>' : ''}
          </div>
        </fieldset>
      <p class="business-form-error" role="alert"></p>
        </form></details>`;
      const menuForm = (kind, label) => {
        const published = menu?.kind === kind;
        const mode = published ? modeOf(menu) : 'pdf';
        return `<details>
          <summary>${label}${published ? ' · Publicado · ' + modeLabel[mode] : ''}</summary>
          <form data-action="menu">
            <fieldset>
              <input type="hidden" name="kind" value="${kind}">
              ${published && publicUrl ? '<p><a href="' + esc(publicUrl) + '" target="_blank" rel="noopener">Ver ficha pública</a></p>' : ''}
              ${menu && !published ? '<p>Esta publicación reemplazará el contenido actual.</p>' : ''}
              <div data-content-source>
                <label for="business-content-source-${kind}">Modalidad</label>
                <select id="business-content-source-${kind}" name="mode">
                  <option value="pdf" ${mode === 'pdf' ? 'selected' : ''}>Cargar PDF</option>
                  <option value="image" ${mode === 'image' ? 'selected' : ''}>Cargar imagen</option>
                  <option value="link" ${mode === 'link' ? 'selected' : ''}>Utilizar enlace externo HTTPS</option>
                </select>
              </div>
              <div data-link-field>
                <label for="business-content-link-${kind}">Enlace externo HTTPS</label>
                <input id="business-content-link-${kind}" name="link" type="url" value="${published ? esc(menu.link) : ''}" maxlength="2048">
              </div>
              <div data-file-field>
                <label for="business-content-file-${kind}"></label>
                <input id="business-content-file-${kind}" name="file" type="file">
                <p class="muted" data-keep-file hidden>Deja el campo vacío para conservar el archivo publicado.</p>
              </div>
              <div class="form-actions">
                <button type="submit">${published ? 'Guardar cambios' : 'Publicar ' + label.toLowerCase()}</button>
                ${published ? '<button type="button" class="secondary" data-unpublish>Retirar publicación</button>' : ''}
              </div>
            </fieldset>
            <p class="business-form-error" role="alert"></p>
          </form>
        </details>`;
      };
      if (!action || action === 'menu') fields.querySelector('[data-menu-section]').innerHTML =
        menuForm('menu', 'Menú') + menuForm('catalog', 'Catálogo');
      if (!action || action !== 'menu') fields.querySelector('[data-offers-section]').innerHTML = `
        <details><summary>Ofertas${offers.length ? ' · ' + offers.length + (offers.length === 1 ? ' guardada' : ' guardadas') : ''}</summary>
          ${offers.map((offer, index) => offerForm(offer, index)).join('')}
          ${offers.length < 10 ? offerForm(null, 'new') : '<p class="muted">Puedes guardar hasta 10 ofertas.</p>'}
        </details>`;
      if (action && action !== 'menu') {
        fields.querySelector('[data-offers-section] > details').open = true;
        return;
      }
      for (const form of fields.querySelectorAll('[data-action="menu"]')) {
        const { kind, link, file, mode: source } = form.elements;
        const toggleMenu = () => {
          const useLink = source.value === 'link';
          const keepFile = !useLink && menu?.kind === kind.value && menu.asset && source.value === modeOf(menu);
          form.querySelector('[data-link-field]').hidden = link.disabled = !useLink;
          form.querySelector('[data-file-field]').hidden = file.disabled = useLink;
          form.querySelector('[data-keep-file]').hidden = !keepFile;
          form.querySelector('[data-file-field] label').textContent =
            (source.value === 'pdf' ? 'Archivo PDF' : 'Imagen JPG, PNG o WebP') + ' · máximo 8 MB';
          file.accept = source.value === 'pdf' ? '.pdf,application/pdf' : images;
          link.required = useLink;
          file.required = !useLink && !keepFile;
        };
        source.onchange = () => { file.value = ''; toggleMenu(); };
        toggleMenu();
      }
    }

    async function run(body, form) {
      if (section.dataset.saving === 'true') return;
      section.dataset.saving = 'true';
      const formError = form?.querySelector('[role="alert"]');
      if (formError) formError.textContent = '';
      close.disabled = true;
      fields.querySelectorAll('fieldset').forEach(field => { field.disabled = true; });
      status.textContent = body ? 'Guardando…' : 'Cargando contenido…';
      try {
        const response = await fetch(url, body ? { method: 'POST', body } : { cache: 'no-store' });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          const message = response.status === 409
            ? 'El contenido cambió en otra sesión. Abre de nuevo la sección antes de guardar.'
            : errors[result.error] || (response.status === 401
              ? 'Tu sesión expiró. Vuelve a iniciar sesión.'
              : response.status === 403 ? 'No se pudo comprobar tu permiso para editar esta dirección.'
              : 'No se pudo completar la operación. Inténtalo nuevamente.');
          throw Error(message);
        }
        if (!result.content) throw Error('El servidor no devolvió el contenido comercial. Inténtalo nuevamente.');
        const action = body?.get('action');
        const previousKind = state?.menu?.kind;
        state = result.content;
        if (!body) {
          fields.innerHTML = '<section data-menu-section></section><section data-offers-section></section>';
          render();
          status.textContent = '';
          return;
        }
        const message = action === 'menu' && state.menu && previousKind !== state.menu.kind
          ? (state.menu.kind === 'menu' ? 'Menú publicado correctamente.' : 'Catálogo publicado correctamente.')
          : action === 'offer' ? (body.get('id') ? 'Oferta guardada correctamente.' : 'Oferta publicada correctamente.')
          : 'Cambios guardados correctamente.';
        const card = document.querySelector('[data-request="' + section.dataset.addressId + '"]');
        const notice = document.createElement('p');
        notice.dataset.addressSaveStatus = 'true';
        notice.setAttribute('role', 'status');
        notice.tabIndex = -1;
        notice.textContent = message;
        dismiss();
        if (card) {
          card.querySelector('[data-address-save-status]')?.remove();
          card.querySelector('.address-actions').after(notice);
          notice.focus({ preventScroll: true });
          card.scrollIntoView({ block: 'nearest' });
        } else {
          const panelMessage = document.getElementById('message');
          if (panelMessage) panelMessage.textContent = message;
        }
      } catch (error) {
        if (formError) {
          status.textContent = '';
          formError.textContent = error instanceof TypeError ? 'Se interrumpió la conexión. Los datos siguen en el formulario.' : error.message;
        } else status.textContent = error.message;
      } finally {
        close.disabled = false;
        section.dataset.saving = 'false';
        fields.querySelectorAll('fieldset').forEach(field => { field.disabled = false; });
      }
    }

    fields.addEventListener('submit', event => {
      event.preventDefault();
      const form = event.target;
      const data = new FormData(form);
      data.set('action', form.dataset.action);
      data.set('revision', state.revision);
      run(data, form);
    });
    fields.addEventListener('click', event => {
      const remove = event.target.closest('[data-unpublish]');
      if (remove) {
        const data = new FormData();
        data.set('action', 'menu');
        data.set('kind', 'none');
        data.set('revision', state.revision);
        run(data, remove.form);
        return;
      }
      const button = event.target.closest('[data-delete]');
      if (!button || !confirm('¿Eliminar esta oferta?')) return;
      const data = new FormData();
      data.set('action', 'delete');
      data.set('id', button.form.elements.id.value);
      data.set('revision', state.revision);
      run(data, button.form);
    });
    run();
  });
})();
