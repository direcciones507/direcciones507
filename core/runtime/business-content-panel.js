(() => {
  const parent = document.getElementById('addressSection');
  if (!parent) return;
  let editor;

  document.addEventListener('click', async event => {
    const opener = event.target.closest('[data-business-editor]');
    if (!opener || editor?.dataset.saving === 'true') return;
    editor?.remove();
    const section = document.createElement('section');
    editor = section;
    section.className = 'card';
    section.setAttribute('aria-labelledby', 'business-editor-title');
    section.innerHTML = `
      <h2 id="business-editor-title" tabindex="-1">Contenido comercial</h2>
      <button type="button" class="secondary" data-close>Cerrar</button>
      <p role="status">Cargando contenido…</p><div data-fields></div>`;
    parent.after(section);
    section.querySelector('h2').focus();
    const close = section.querySelector('[data-close]');
    close.onclick = () => { section.remove(); opener.focus(); };
    const status = section.querySelector('[role="status"]');
    const fields = section.querySelector('[data-fields]');
    const url = '/v1/user/business-content/' + opener.dataset.businessEditor;
    const esc = value => String(value ?? '').replace(/[&<>"']/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const images = 'image/jpeg,image/png,image/webp';
    let state;

    function render() {
      const { menu, offers } = state;
      const offerForm = (offer, i) => `<form data-action="offer" class="section-card">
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
      </form>`;
      fields.innerHTML = `
        <section><h3>Menú o catálogo</h3>
          <form data-action="menu">
            <fieldset>
              <label for="business-content-kind">Contenido</label>
              <select id="business-content-kind" name="kind">
                <option value="none">Ninguno</option>
                <option value="menu" ${menu?.kind === 'menu' ? 'selected' : ''}>Menú</option>
                <option value="catalog" ${menu?.kind === 'catalog' ? 'selected' : ''}>Catálogo</option>
              </select>
              <label for="business-content-link">Enlace externo HTTPS</label>
              <input id="business-content-link" name="link" type="url" value="${esc(menu?.link)}" maxlength="2048">
              <label for="business-content-file">PDF o imagen · máximo 8 MB</label>
              <input id="business-content-file" name="file" type="file" accept="${images},application/pdf">
              ${menu?.asset ? '<p class="muted">Archivo publicado. Se conserva si dejas los dos campos vacíos.</p>' : ''}
              <button type="submit">Guardar contenido</button>
            </fieldset>
          </form>
        </section>
        <section><h3>Ofertas</h3>
          ${offers.map((offer, index) => offerForm(offer, index)).join('')}
          ${offers.length < 10 ? offerForm(null, 'new') : '<p class="muted">Puedes guardar hasta 10 ofertas.</p>'}
        </section>`;
      const menuForm = fields.querySelector('[data-action="menu"]');
      const kind = menuForm.elements.kind;
      const link = menuForm.elements.link;
      const file = menuForm.elements.file;
      const toggleMenu = () => { link.disabled = file.disabled = kind.value === 'none'; };
      kind.onchange = toggleMenu;
      file.onchange = () => { if (file.files.length) link.value = ''; };
      link.oninput = () => { if (link.value) file.value = ''; };
      toggleMenu();
    }

    async function run(body) {
      if (section.dataset.saving === 'true') return;
      section.dataset.saving = 'true';
      close.disabled = true;
      fields.querySelectorAll('fieldset').forEach(field => { field.disabled = true; });
      status.textContent = body ? 'Guardando…' : 'Cargando contenido…';
      try {
        const response = await fetch(url, body ? { method: 'POST', body } : undefined);
        if (response.status === 409) {
          status.textContent = 'El contenido cambió en otra sesión. Cierra y vuelve a abrir la sección.';
          return;
        }
        if (!response.ok) throw Error(String(response.status));
        state = (await response.json()).content;
        render();
        status.textContent = body ? 'Contenido guardado.' : '';
        if (body) status.setAttribute('tabindex', '-1');
        if (body) status.focus();
      } catch (error) {
        status.textContent = ['400', '413'].includes(error.message)
          ? 'Revisa los datos. Usa un enlace HTTPS o un archivo admitido de hasta 8 MB.'
          : 'No se pudo completar la operación. Inténtalo nuevamente.';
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
      run(data);
    });
    fields.addEventListener('click', event => {
      const button = event.target.closest('[data-delete]');
      if (!button || !confirm('¿Eliminar esta oferta?')) return;
      const data = new FormData();
      data.set('action', 'delete');
      data.set('id', button.form.elements.id.value);
      data.set('revision', state.revision);
      run(data);
    });
    run();
  });
})();
