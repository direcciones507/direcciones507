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
