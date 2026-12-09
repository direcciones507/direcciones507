// Visa wordmark from Simple Icons. Mastercard uses its two-circle brand symbol.
export const pagaditoCardBrands = `<span class="pg-card-brands"><span><svg role="img" width="33" height="11" fill="#1434cb" viewBox="0 8 24 8" xmlns="http://www.w3.org/2000/svg"><title>Visa</title><path d="M9.112 8.262L5.97 15.758H3.92L2.374 9.775c-.094-.368-.175-.503-.461-.658C1.447 8.864.677 8.627 0 8.479l.046-.217h3.3a.904.904 0 01.894.764l.817 4.338 2.018-5.102zm8.033 5.049c.008-1.979-2.736-2.088-2.717-2.972.006-.269.262-.555.822-.628a3.66 3.66 0 011.913.336l.34-1.59a5.207 5.207 0 00-1.814-.333c-1.917 0-3.266 1.02-3.278 2.479-.012 1.079.963 1.68 1.698 2.04.756.367 1.01.603 1.006.931-.005.504-.602.725-1.16.734-.975.015-1.54-.263-1.992-.473l-.351 1.642c.453.208 1.289.39 2.156.398 2.037 0 3.37-1.006 3.377-2.564m5.061 2.447H24l-1.565-7.496h-1.656a.883.883 0 00-.826.55l-2.909 6.946h2.036l.405-1.12h2.488zm-2.163-2.656l1.02-2.815.588 2.815zm-8.16-4.84l-1.603 7.496H8.34l1.605-7.496z"/></svg></span><span><svg role="img" width="33" height="21" viewBox="0 0 36 23" xmlns="http://www.w3.org/2000/svg"><title>Mastercard</title><circle cx="11.5" cy="11.5" r="11.5" fill="#EB001B"/><circle cx="24.5" cy="11.5" r="11.5" fill="#F79E1B"/><path d="M18 2.013a11.5 11.5 0 0 1 0 18.974 11.5 11.5 0 0 1 0-18.974Z" fill="#FF5F00"/></svg></span></span>`;

export function pagaditoPaymentButton(id: 'pay-pagadito' | 'event-pagadito') {
  return `<button type="button" id="${id}" class="pg-payment-option"><span>Pagar con Visa o Mastercard</span>${pagaditoCardBrands}</button>`;
}

export const pagaditoOptionStyles = `
.pg-payment-option{width:100%;min-height:52px;display:flex;align-items:center;justify-content:center;gap:8px;margin:12px 0;padding:10px 12px;border:1px solid #124790;border-radius:12px;background:#1558b5;color:#fff;font:inherit;font-weight:650;text-align:center;cursor:pointer;touch-action:manipulation;transition:background-color .15s,transform .15s}
@media(max-width:460px){.pg-payment-option{font-size:.875rem;padding-inline:8px}}
@media(hover:hover){.pg-payment-option:hover{background:#114891}}
.pg-payment-option:active{background:#0e3973;transform:translateY(1px)}
@media(prefers-reduced-motion:reduce){.pg-payment-option{transition:none}.pg-payment-option:active{transform:none}}
.pg-payment-option:focus-visible{outline:3px solid #206fab;outline-offset:3px}
.pg-card-brands{display:inline-flex;align-items:center;gap:5px;flex:none}
.pg-card-brands>span{display:grid;place-items:center;background:#fff;border:1px solid #dbe4ed;border-radius:6px;height:32px;width:47px}
.pg-card-brands svg{display:block}
.pg-certified-badge{display:block;max-width:100%;border:0;margin:10px auto 0}
`;
