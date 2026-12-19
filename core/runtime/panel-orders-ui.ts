/** Presentation-only helpers for the account orders disclosure. They never fetch or change payment state. */
export type OrderTone = 'pending' | 'complete' | 'failed' | 'neutral';

export function orderStatusDetails(status: unknown): { label: string; tone: OrderTone } {
  const labels: Record<string, { label: string; tone: OrderTone }> = {
    PENDING: { label: 'Pendiente', tone: 'pending' },
    PAID: { label: 'Completado', tone: 'complete' },
    FAILED: { label: 'No completado', tone: 'failed' },
    CANCELLED: { label: 'Cancelado', tone: 'neutral' },
    REFUNDED: { label: 'Reembolsado', tone: 'neutral' },
  };
  return labels[String(status || '').toUpperCase()] || { label: 'En revisión', tone: 'neutral' };
}

export function formatOrderDate(value: unknown, full = false): string {
  if (value === null || value === undefined || value === '') return '';
  const date = new Date(value as string | number | Date);
  if (!Number.isFinite(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('es-PA', full
      ? { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }
      : { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
  } catch {
    return full ? date.toLocaleString() : date.toLocaleDateString();
  }
}

export function formatOrderAmount(order: any): string {
  const cents = Number(order?.amountCents);
  if (!Number.isFinite(cents)) return '';
  const currency = String(order?.currency || 'USD').trim().toUpperCase();
  return currency + ' ' + (cents / 100).toFixed(2);
}

export function orderProductLabel(plan: unknown): string {
  const labels: Record<string, string> = {
    RESIDENTIAL: 'Dirección Residencial',
    BUSINESS_FREE: 'Negocio Gratis',
    BUSINESS_PREMIUM: 'Negocio Premium',
    BUSINESS_PREMIUM_PRO: 'Premium Pro',
    PLACE: 'Lugar',
    ANNUAL: 'Plan anual',
    INSTALLMENTS: 'Pago en cuotas',
    SECOND_INSTALLMENT: 'Segunda cuota',
    RENEWAL: 'Renovación anual',
    PLACE_AD_30: 'Publicidad Lugar · 30 días',
    PLACE_AD_365: 'Publicidad Lugar · 365 días',
  };
  const key = String(plan || '').trim();
  return key ? (labels[key] || key) : '';
}

export function orderProviderLabel(provider: unknown): string {
  const labels: Record<string, string> = { YAPPY: 'Yappy', PAGADITO: 'Pagadito', PAYPAL: 'PayPal' };
  const key = String(provider || '').trim().toUpperCase();
  return key ? (labels[key] || key) : '';
}

/** Return escaped markup for one native details row; individual orders open independently. */
export function renderOrderRow(order: any, escape: (value: unknown) => string): string {
  const safe = (value: unknown) => escape(value === null || value === undefined ? '' : value);
  const status = orderStatusDetails(order?.status);
  const amount = formatOrderAmount(order);
  const date = formatOrderDate(order?.createdAt);
  const fullDate = formatOrderDate(order?.createdAt, true);
  const confirmed = formatOrderDate(order?.confirmedAt, true);
  const plan = orderProductLabel(order?.paymentPlan);
  const provider = orderProviderLabel(order?.provider);
  const iso = (value: unknown) => {
    const parsed = new Date(value as string | number | Date);
    return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : '';
  };
  const statusHtml = '<span class="order-status" data-tone="' + status.tone + '"><span class="order-status-dot" aria-hidden="true"></span>' + safe(status.label) + '</span>';
  const detail = (label: string, value: string) => value ? '<div><dt>' + safe(label) + '</dt><dd>' + value + '</dd></div>' : '';
  const dateHtml = (value: unknown, text: string) => {
    const dateValue = iso(value);
    return dateValue ? '<time datetime="' + dateValue + '">' + safe(text) + '</time>' : safe(text);
  };
  const created = date ? '<time class="order-date" datetime="' + iso(order?.createdAt) + '">' + safe(date) + '</time>' : '<span class="order-date" aria-hidden="true"></span>';
  const items = [
    detail('Estado', statusHtml),
    detail('Importe', safe(amount)),
    detail('Fecha del pedido', dateHtml(order?.createdAt, fullDate)),
    detail('Fecha de confirmación', confirmed ? dateHtml(order?.confirmedAt, confirmed) : ''),
    detail('Producto', plan ? safe(plan) : ''),
    detail('Método de pago', provider ? safe(provider) : ''),
    detail('Número de pedido', order?.id ? '<code>' + safe(order.id) + '</code>' : ''),
  ].join('');
  return '<details class="order-row">' +
    '<summary class="order-summary">' +
      statusHtml +
      '<span class="order-amount">' + safe(amount) + '</span>' +
      created +
      '<span class="order-chevron" aria-hidden="true"><svg viewBox="0 0 20 20" width="18" height="18" focusable="false"><path d="M5 7.5 10 12.5 15 7.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>' +
    '</summary>' +
    '<div class="order-detail"><dl class="order-detail-grid">' + items + '</dl></div>' +
  '</details>';
}

export function renderOrdersList(orders: readonly any[], escape: (value: unknown) => string): string {
  const list = Array.isArray(orders) ? orders : [];
  return list.length ? list.map(order => renderOrderRow(order, escape)).join('') : '<p class="muted orders-empty">No tienes pedidos registrados.</p>';
}
