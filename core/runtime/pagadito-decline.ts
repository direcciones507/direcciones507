export const pagaditoDeclineMessage='Pago rechazado. Puedes intentar nuevamente con otra tarjeta o utilizar Yappy.';
export type PagaditoDeclineCode='PG402-01'|'PG402-02';

export const pagaditoTerminalStatuses=['FAILED','REVOKED','EXPIRED','CANCELED'] as const;
export type PagaditoTerminalStatus=(typeof pagaditoTerminalStatuses)[number];
export function pagaditoTerminalStatus(status:string):status is PagaditoTerminalStatus {
 return pagaditoTerminalStatuses.some(value=>value===status);
}

export function pagaditoDeclineReference(code:PagaditoDeclineCode|PagaditoTerminalStatus){
 return 'PAGADITO:REJECTED:'+code;
}

export function pagaditoDeclined(order:Record<string,unknown>|null|undefined){
 return !!order&&order.status==='FAILED'&&!order.confirmed_at&&
  ((['PG402-01','PG402-02',...pagaditoTerminalStatuses] as const).some(code=>order.provider_reference===pagaditoDeclineReference(code)));
}

export function pagaditoUnsent(order:Record<string,unknown>|null|undefined){
 return !!order&&order.provider==='PAGADITO'&&order.status==='PENDING'&&order.provider_reference===null&&!order.confirmed_at;
}
