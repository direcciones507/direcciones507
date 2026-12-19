import {expect,test} from 'bun:test';
import {handleUserPanel,userPanelPresentation} from '../user-panel';
import {marketPath} from '../rank-rent/model';
import {orderStatusDetails,formatOrderDate,formatOrderAmount,orderProductLabel,orderProviderLabel,renderOrderRow,renderOrdersList} from '../panel-orders-ui';

const escape=(value:unknown)=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');

test('orders show discrete pending/complete/not-completed states and readable data',()=>{
 expect(orderStatusDetails('PENDING')).toEqual({label:'Pendiente',tone:'pending'});
 expect(orderStatusDetails('PAID')).toEqual({label:'Completado',tone:'complete'});
 expect(orderStatusDetails('FAILED')).toEqual({label:'No completado',tone:'failed'});
 expect(orderStatusDetails('CANCELLED')).toEqual({label:'Cancelado',tone:'neutral'});
 expect(orderStatusDetails('REFUNDED')).toEqual({label:'Reembolsado',tone:'neutral'});
 expect(orderStatusDetails('UNKNOWN')).toEqual({label:'En revisión',tone:'neutral'});
 expect(formatOrderAmount({amountCents:2499,currency:'usd'})).toBe('USD 24.99');
 expect(formatOrderDate(null)).toBe('');
 expect(formatOrderDate('not-a-date')).toBe('');
 expect(formatOrderDate('2026-12-15T12:00:00.000Z')).toContain('2026');
 expect(orderProductLabel('BUSINESS_PREMIUM_PRO')).toBe('Premium Pro');
 expect(orderProductLabel('PLACE_AD_30')).toBe('Publicidad Lugar · 30 días');
 expect(orderProductLabel('OTHER')).toBe('OTHER');
 expect(orderProviderLabel('yappy')).toBe('Yappy');
 expect(orderProviderLabel('PAGADITO')).toBe('Pagadito');
});

test('each order is an independent disclosure row with escaped details',()=>{
 const createdAt='2026-12-15T12:00:00.000Z';
 const order={id:'<script>alert("x")</script>',status:'PAID',currency:'USD',amountCents:2499,createdAt,confirmedAt:'2026-12-15T12:05:00.000Z',paymentPlan:'BUSINESS_PREMIUM_PRO',provider:'YAPPY'};
 const html=renderOrderRow(order,escape);
 expect(html).toContain('<details class="order-row">');
 expect(html).not.toContain(' name=');
 expect(html).toContain('data-tone="complete"');
 expect(html).toContain('Completado');
 expect(html).toContain('USD 24.99');
 expect(html).toContain(formatOrderDate(createdAt));
 expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
 expect(html).not.toContain('<script>alert');
 expect(html).toContain('Fecha del pedido');
 expect(html).toContain('Fecha de confirmación');
 expect(html).toContain('Premium Pro');
 expect(html).toContain('Yappy');
 expect(html).toContain('Número de pedido');
 expect(html).toContain('<dl class="order-detail-grid">');
 expect(html).toContain('<summary class="order-summary">');
 const withoutDate=renderOrderRow({id:'o2',status:'PENDING',currency:'USD',amountCents:100},escape);
 expect(withoutDate).toContain('Pendiente');
 expect(withoutDate).not.toContain('Fecha del pedido');
 expect(withoutDate).not.toContain('Fecha de confirmación');
 expect(renderOrdersList([],escape)).toContain('No tienes pedidos registrados.');
 expect(renderOrdersList([order,{id:'o2',status:'FAILED',currency:'USD',amountCents:100}],escape).match(/<details class="order-row">/g)?.length).toBe(2);
});

test('panel markup starts with closed orders and compact explore button linked to marketplace path',async()=>{
 const html=userPanelPresentation(new URL('https://direcciones.lat/panel?country=PA'));
 expect(html).toContain('id="ordersDisclosure"');
 expect(html).toContain('data-open="false"');
 expect(html).toContain('id="ordersToggle"');
 expect(html).toContain('aria-expanded="false"');
 expect(html).toContain('aria-controls="ordersCollapse"');
 expect(html).toContain('id="ordersCollapse" aria-hidden="true" inert');
 expect(html).toContain('id="ordersCount"');
 expect(html).not.toContain('<h2>Mis pedidos</h2>');
 const previous={enabled:process.env.AD507_RANK_RENT_ENABLED,publicEnabled:process.env.AD507_RANK_RENT_PUBLIC_ENABLED};
 process.env.AD507_RANK_RENT_ENABLED='true';process.env.AD507_RANK_RENT_PUBLIC_ENABLED='true';
 try{
  const response=await handleUserPanel(new Request('https://direcciones.lat/panel?country=PA'),null as any,null as any);
  expect(response?.status).toBe(200);
  const markup=await response!.text();
  expect(markup).toContain('class="btn rank-explore-button"');
  expect(markup).toContain('href="https://direcciones.lat'+marketPath+'"');
  expect(markup).toContain('Explorar páginas disponibles <span aria-hidden="true">↗</span>');
  expect(markup).toContain('id="rank-rent"');
  expect(markup).not.toContain('Administra las páginas de tu negocio desde esta misma cuenta.');
 }finally{
  if(previous.enabled===undefined)delete process.env.AD507_RANK_RENT_ENABLED;else process.env.AD507_RANK_RENT_ENABLED=previous.enabled;
  if(previous.publicEnabled===undefined)delete process.env.AD507_RANK_RENT_PUBLIC_ENABLED;else process.env.AD507_RANK_RENT_PUBLIC_ENABLED=previous.publicEnabled;
 }
});
