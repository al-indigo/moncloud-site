(() => {
  const form = document.querySelector('#vm-config');
  if (!form) return;

  const language = document.documentElement.lang;
  const labels = JSON.parse(form.dataset.calculatorLabels);
  const pricing = JSON.parse(form.dataset.pricing);
  const {items, defaultVm} = pricing;
  const find = selector => form.querySelector(selector);
  const vmRows = find('#vm-rows');
  const serviceRows = find('[data-services]');
  const period = find('#vm-period');
  const totalsOutput = find('[data-totals]');
  const priceOutput = find('[data-price]');
  const priceError = find('[data-price-error]');
  const copyStatus = find('[data-copy-status]');
  const copyFallback = find('[data-copy-fallback]');
  const copyButton = find('[data-copy]');
  const submit = find('button[type="submit"]');
  const category = find('[data-category]');
  const service = find('[data-service]');
  const draft = find('[data-draft-quantity]');
  const addService = find('[data-add-service]');
  const numbers = new Intl.NumberFormat(language, {maximumFractionDigits: 4});
  const prices = new Intl.NumberFormat(language, {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const money = value => prices.format(value) + ' ' + labels.currency;
  const vmUnit = count => count === 1 ? labels.vm_unit : labels.vm_units || labels.vm_unit;
  const text = value => value[language] ?? value.ru;
  const itemName = id => text(items[id].label);
  const rows = container => [...container.children];
  let edited = false;

  function writeOptions(select, options) {
    select.replaceChildren(...options.map(([value, label]) => new Option(label, value)));
  }

  function cost(id, quantity) {
    const {rate, basis} = items[id];
    const hours = Number(period.value);
    const multiplier = basis === 'hour' ? hours : basis === 'month' ? hours / pricing.hoursPerMonth : 1;
    return rate * quantity * multiplier;
  }

  function vmValues(row) {
    return Object.fromEntries([...row.querySelectorAll('[data-field]')].map(control =>
      [control.dataset.field, control.tagName === 'SELECT' ? control.value : control.valueAsNumber]));
  }

  function vmCost(vm) {
    return vm.qty * (cost(vm.cpuProfile, vm.cpu) + cost('ram', vm.ram) + cost(vm.diskClass, vm.disk));
  }

  function quantityText(item) {
    return (item.basis === 'usage' ? labels.usage_quantity : labels.service_quantity) + ' (' + labels.units[item.unit] + ')';
  }

  function itemNote(output, id) {
    output.textContent = items[id].note ? text(items[id].note) : '';
    output.hidden = !output.textContent;
  }

  function previewService() {
    const item = items[service.value];
    const quantity = draft.valueAsNumber;
    const rate = numbers.format(item.rate) + ' ' + labels.currency + ' / ' + labels.units[item.unit] +
      labels.basis[item.basis];
    find('[data-service-preview]').textContent = rate + (Number.isFinite(quantity) && quantity > 0
      ? ' · ' + labels.period_cost + ' ' + money(cost(service.value, quantity)) : '');
    addService.disabled = !draft.validity.valid || !(quantity > 0);
  }

  function chooseService() {
    const item = items[service.value];
    draft.setCustomValidity('');
    draft.value = item.unit === 'gib' && item.basis !== 'usage' ? 100 : 1;
    find('[data-draft-label]').textContent = quantityText(item);
    itemNote(find('[data-service-note]'), service.value);
    previewService();
  }

  function chooseCategory() {
    writeOptions(service, pricing.serviceGroups[Number(category.value)].items.map(id => [id, itemName(id)]));
    chooseService();
  }

  function addVm(values = {}) {
    const row = find('#vm-template').content.firstElementChild.cloneNode(true);
    writeOptions(row.querySelector('[data-field="cpuProfile"]'), pricing.cpuProfiles.map(id => [id, itemName(id)]));
    writeOptions(row.querySelector('[data-field="diskClass"]'), pricing.systemDisks.map(id => [id, itemName(id)]));
    for (const [field, value] of Object.entries({...defaultVm, ...values})) {
      row.querySelector('[data-field="' + field + '"]').value = value;
    }
    vmRows.append(row);
    return row;
  }

  function addExtra(id, quantity) {
    const row = find('#service-template').content.firstElementChild.cloneNode(true);
    row.dataset.item = id;
    row.querySelector('[data-service-name]').textContent = itemName(id);
    itemNote(row.querySelector('[data-item-note]'), id);
    row.querySelector('[data-quantity-label]').textContent = quantityText(items[id]);
    row.querySelector('[data-quantity]').value = quantity;
    serviceRows.append(row);
    return row;
  }

  function updateSubtotal(row, value) {
    const subtotal = row.querySelector('[data-row-cost]');
    subtotal.hidden = value === null;
    if (value !== null) subtotal.querySelector('strong').textContent = money(value);
  }

  function refresh() {
    const totals = {qty: 0, cpu: 0, ram: 0, disk: 0};
    let total = 0;
    let valid = true;
    const vms = rows(vmRows);
    const extras = rows(serviceRows);

    vms.forEach((row, index) => {
      const vm = vmValues(row);
      const rowValid = row.matches(':valid');
      row.querySelector('[data-number]').textContent = index + 1;
      itemNote(row.querySelector('[data-cpu-note]'), vm.cpuProfile);
      itemNote(row.querySelector('[data-disk-note]'), vm.diskClass);
      valid &&= rowValid;
      const subtotal = rowValid ? vmCost(vm) : null;
      updateSubtotal(row, subtotal);
      if (rowValid) {
        totals.qty += vm.qty;
        for (const resource of ['cpu', 'ram', 'disk']) totals[resource] += vm.qty * vm[resource];
        total += subtotal;
      }
    });
    for (const row of extras) {
      const input = row.querySelector('[data-quantity]');
      const subtotal = input.validity.valid ? cost(row.dataset.item, input.valueAsNumber) : null;
      valid &&= subtotal !== null;
      updateSubtotal(row, subtotal);
      total += subtotal ?? 0;
    }

    const summary = [];
    if (vms.length) summary.push(numbers.format(totals.qty) + ' ' + vmUnit(totals.qty),
      numbers.format(totals.cpu) + ' vCPU', numbers.format(totals.ram) + ' ' + labels.ram_unit,
      numbers.format(totals.disk) + ' ' + labels.disk_unit);
    if (extras.length) summary.push(labels.service_count + ' ' + numbers.format(extras.length));
    const hasItems = vms.length + extras.length > 0;
    totalsOutput.textContent = valid ? summary.join(' · ') || labels.empty_estimate : '';
    priceOutput.textContent = valid && hasItems ? money(total) : '';
    priceError.hidden = valid;
    priceError.textContent = valid ? '' : labels.resource_error;
    find('[data-no-vms]').hidden = Boolean(vms.length);
    submit.disabled = copyButton.disabled = !hasItems;
    previewService();
  }

  function update() {
    copyStatus.textContent = '';
    copyFallback.hidden = true;
    refresh();
  }

  function requestText() {
    const lines = rows(vmRows).map((row, index) => {
      const vm = vmValues(row);
      return (index + 1) + '. ' + vm.qty + ' ' + vmUnit(vm.qty) + ' × (' + vm.cpu + ' vCPU ' +
        itemName(vm.cpuProfile) + ' / ' + vm.ram + ' ' + labels.ram_unit + ' / ' + vm.disk + ' ' +
        labels.units.gib + ' ' + itemName(vm.diskClass) + ') · ' + money(vmCost(vm));
    });
    const extras = rows(serviceRows).map(row => {
      const id = row.dataset.item;
      const quantity = row.querySelector('[data-quantity]').valueAsNumber;
      return itemName(id) + ' · ' + numbers.format(quantity) + ' × ' + labels.units[items[id].unit] +
        ' · ' + money(cost(id, quantity));
    });
    if (extras.length) lines.push('', labels.services_heading, ...extras);
    return [labels.request, labels.period + ' ' + period.selectedOptions[0].textContent,
      ...lines, '', labels.period_cost + ' ' + priceOutput.textContent, find('.config-disclaimer').textContent].join('\n');
  }

  function validRequest() {
    return !copyButton.disabled &&
      [...form.querySelectorAll('#vm-rows input, [data-services] input')].every(input => input.reportValidity());
  }

  serviceRows.addEventListener('invalid', () => { find('.config-services').open = true; }, true);
  vmRows.addEventListener('input', () => { edited = true; update(); });
  serviceRows.addEventListener('input', update);
  period.addEventListener('change', update);
  find('[data-add]').addEventListener('click', () => {
    edited = true;
    addVm().querySelector('input').focus();
    update();
  });
  find('[data-example]').addEventListener('click', () => {
    if (edited && !window.confirm(labels.replace_example)) return;
    vmRows.replaceChildren();
    for (const [ram, disk] of [[16, 160], [12, 100], [16, 80]]) addVm({cpu: 8, ram, disk});
    edited = true;
    update();
  });
  vmRows.addEventListener('click', event => {
    const button = event.target.closest('[data-remove]');
    if (!button) return;
    const row = button.closest('fieldset');
    const next = row.nextElementSibling || row.previousElementSibling;
    row.remove();
    (next?.querySelector('input') ?? find('[data-add]')).focus();
    edited = true;
    update();
  });

  category.addEventListener('change', chooseCategory);
  service.addEventListener('change', chooseService);
  draft.addEventListener('input', () => { draft.setCustomValidity(''); previewService(); });
  draft.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); addService.click(); }
  });
  addService.addEventListener('click', () => {
    const id = service.value;
    const existing = rows(serviceRows).find(row => row.dataset.item === id);
    const input = existing?.querySelector('[data-quantity]');
    const quantity = draft.valueAsNumber + (input && Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : 0);
    if (quantity > Number(draft.max)) {
      draft.setCustomValidity(labels.quantity_error);
      draft.reportValidity();
      return;
    }
    const row = existing ?? addExtra(id, quantity);
    if (input) input.value = Number(quantity.toPrecision(15));
    row.querySelector('[data-quantity]').focus();
    update();
  });
  serviceRows.addEventListener('click', event => {
    const button = event.target.closest('[data-remove-service]');
    if (!button) return;
    button.closest('fieldset').remove();
    addService.focus();
    update();
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!validRequest()) return;
    location.href = 'mailto:' + form.dataset.email + '?subject=' + encodeURIComponent(labels.subject) +
      '&body=' + encodeURIComponent(requestText());
  });
  copyButton.addEventListener('click', async () => {
    if (!validRequest()) return;
    const request = requestText();
    try {
      await navigator.clipboard.writeText(request);
      copyStatus.textContent = labels.copied;
      copyFallback.hidden = true;
    } catch {
      copyStatus.textContent = labels.copy_manually;
      const textarea = copyFallback.querySelector('textarea');
      textarea.value = request;
      copyFallback.hidden = false;
      textarea.focus();
      textarea.select();
    }
  });

  writeOptions(category, pricing.serviceGroups.map((group, i) => [i, text(group.label)]));
  chooseCategory();
  addVm();
  refresh();
  form.hidden = false;
})();
