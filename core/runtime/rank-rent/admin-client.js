const form = document.querySelector('[data-generator]');
if (form) {
  const country = form.querySelector('[name="country"]');
  const rows = form.querySelector('[data-territory-rows]');
  const template = form.querySelector('template');
  const suggestions = [...form.querySelectorAll('#rank-territories option')];
  const provinces = form.querySelector('#rank-provinces');
  const originalProvinces = [...provinces.children];
  const list = form.querySelector('#rank-territories');
  const refresh = () => {
    list.replaceChildren(...suggestions.filter(option => option.dataset.country === country.value));
    const relevant = [
      ...new Set([...list.options].map(option => option.dataset.province)),
    ].map(name => new Option(name, name));
    provinces.replaceChildren(...(country.value === 'PA' ? originalProvinces : relevant));
    form.querySelector('[data-add-territory]').disabled = rows.children.length >= 24;
    rows.querySelectorAll('[data-remove-territory]').forEach(button => { button.disabled = rows.children.length === 1; });
  };
  country.addEventListener('change', () => {
    rows.querySelectorAll('input').forEach(input => { input.value = ''; });
    refresh();
  });
  form.querySelector('[data-add-territory]').addEventListener('click', () => {
    if (rows.children.length >= 24) return;
    rows.append(template.content.cloneNode(true));
    rows.lastElementChild.querySelector('[name="locality"]').focus();
    refresh();
  });
  rows.addEventListener('click', event => {
    if (event.target.closest('[data-remove-territory]') && rows.children.length > 1) {
      event.target.closest('fieldset').remove();
      form.querySelector('[data-add-territory]').focus();
      refresh();
    }
  });
  rows.addEventListener('change', event => {
    if (event.target.name !== 'locality') return;
    const matches = [...list.options].filter(option => option.value === event.target.value);
    const row = event.target.closest('fieldset');
    if (matches.length !== 1) return;
    row.querySelector('[name="province"]').value = matches[0].dataset.province;
    row.querySelector('[name="district"]').value = matches[0].dataset.district;
  });
  refresh();
}

document.querySelectorAll('[data-add-editor-row]').forEach(button => {
  const group = button.closest('[data-editor-group]');
  button.addEventListener('click', () => {
    const rows = group.querySelector('[data-editor-rows]');
    if (rows.children.length >= Number(group.dataset.limit)) return;
    rows.append(group.querySelector('template').content.cloneNode(true));
    rows.lastElementChild.querySelector('input').focus();
  });
});

const progress = document.querySelector('[data-batch-progress]');
if (progress) {
  const form = document.querySelector('[data-process-batch]');
  const button = form.querySelector('button');
  async function process() {
    button.disabled = true;
    while (Number(progress.value) < Number(progress.max)) {
      try {
        const response = await fetch(form.getAttribute('action'), { method: 'POST',
          body: new URLSearchParams({ action: 'next' }), headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error();
        const batch = await response.json();
        progress.value = batch.items.filter(item => item.status !== 'PENDING').length;
        document.querySelector('[data-batch-status]').textContent = progress.value + ' de ' + progress.max + ' procesadas';
        for (const item of batch.items) {
          const status = document.querySelector('[data-item-status="' + item.position + '"]');
          status.textContent = ({ PENDING: 'Pendiente', CREATED: 'Borrador guardado', DUPLICATE: 'Duplicado', FAILED: 'Error' })[item.status];
        }
      } catch {
        document.querySelector('[data-batch-status]').textContent = 'Proceso interrumpido. Puedes continuar con las localidades pendientes.';
        button.disabled = false;
        return;
      }
    }
    location.reload();
  }
  form?.addEventListener('submit', event => { event.preventDefault(); void process(); });
  if (form && Number(progress.value) < Number(progress.max)) void process();
}

document.querySelectorAll('[data-model-select]').forEach(select => {
  const scope = select.form ?? select.closest('.rank-form-grid');
  const palette = scope?.querySelector('[data-palette-select]');
  if (!palette) return;
  const update = () => {
    const labels = JSON.parse(select.selectedOptions[0].dataset.palettes);
    for (const option of palette.options) {
      if (labels[option.value]) option.textContent = labels[option.value];
    }
  };
  select.addEventListener('change', update);
  update();
});

document.querySelectorAll('[data-editor-group]').forEach(group => {
  group.addEventListener('click', event => {
    const button = event.target.closest('[data-remove-editor-row]');
    if (!button) return;
    button.closest('.rank-editor-row').remove();
    group.querySelector('[data-add-editor-row]').focus();
    group.dispatchEvent(new Event('input', { bubbles: true }));
  });
});

const editor = document.querySelector('[data-tenant-editor]');
if (editor) {
  const preview = document.querySelector('.rank-editor-preview iframe');
  const status = document.querySelector('[data-preview-status]');
  let timer, current;
  async function refreshPreview() {
    const controller = new AbortController();
    current = controller;
    status.textContent = 'Actualizando vista previa…';
    try {
      const response = await fetch(editor.dataset.previewUrl, {
        method: 'POST', body: new URLSearchParams(new FormData(editor)), signal: controller.signal,
      });
      if (!response.ok) throw new Error();
      const content = await response.text();
      if (controller.signal.aborted) return;
      preview.srcdoc = content;
      status.textContent = 'Vista previa actualizada.';
    } catch {
      if (!controller.signal.aborted) status.textContent = 'Completa los datos en edición para actualizar la vista previa.';
    }
  }
  function queuePreview() {
    clearTimeout(timer);
    current?.abort();
    timer = setTimeout(refreshPreview, 180);
  }
  editor.addEventListener('input', queuePreview);
  editor.addEventListener('change', queuePreview);
  editor.addEventListener('click', event => {
    const button = event.target.closest('[data-move-section]');
    if (!button) return;
    const row = button.closest('[data-section-row]');
    const moveUp = button.dataset.moveSection === '-1';
    const sibling = moveUp ? row.previousElementSibling : row.nextElementSibling;
    if (!sibling) return;
    sibling.insertAdjacentElement(moveUp ? 'beforebegin' : 'afterend', row);
    button.focus();
    queuePreview();
  });
  queuePreview();
}

if (editor?.dataset.uploadUrl) {
  const submit = editor.querySelector('button:not([type])');
  let uploading = 0;
  editor.addEventListener('change', async event => {
    const picker = event.target.closest('[data-upload-image]');
    if (!picker?.files[0]) return;
    const row = picker.closest('.rank-editor-row, fieldset');
    const target = row.querySelector('[name="' + picker.dataset.uploadImage + '"]');
    const message = document.createElement('span');
    message.setAttribute('role', 'status');
    message.textContent = 'Subiendo imagen…';
    picker.after(message);
    picker.disabled = true;
    uploading++;
    submit.disabled = true;
    try {
      const file = picker.files[0];
      const response = await fetch(editor.dataset.uploadUrl, { method: 'POST',
        body: file, headers: { 'content-type': file.type } });
      if (!response.ok) throw new Error();
      const result = await response.json();
      target.value = result.url;
      target.dispatchEvent(new Event('input', { bubbles: true }));
      message.textContent = 'Imagen subida. Completa el texto alternativo y guarda los cambios.';
    } catch {
      message.textContent = 'No se pudo subir la imagen. Comprueba el formato y el tamaño (máximo 8 MB).';
    } finally {
      picker.value = '';
      picker.disabled = false;
      uploading--;
      submit.disabled = uploading > 0;
    }
  });
}


document.querySelectorAll('[data-pick-template]').forEach(button => {
  button.addEventListener('click', () => {
    const select = editor?.querySelector('[data-model-select]');
    if (!select) return;
    select.value = button.dataset.pickTemplate;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    select.focus();
  });
});
document.querySelectorAll('[data-preview-width]').forEach(button => {
  button.addEventListener('click', () => {
    const preview = button.closest('.rank-editor-preview');
    preview.dataset.size = button.dataset.previewWidth;
    preview.querySelectorAll('[data-preview-width]').forEach(item =>
      item.setAttribute('aria-pressed', String(item === button)));
  });
});

// Mark the active section in the Rank & Rent admin navigation.
for (const tab of document.querySelectorAll('.rank-tabs a')) {
  const url = new URL(location.href);
  const detail = /\/admin\/rank-rent\/[0-9a-f-]{36}\//.test(url.pathname);
  const active = detail ? 'inventario' : (url.searchParams.get('vista') || 'generar');
  const key = new URL(tab.href).searchParams.get('vista') || 'generar';
  if (key === active) { tab.setAttribute('aria-current', 'page'); tab.classList.add('active'); }
}
