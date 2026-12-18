export const pagaditoDeclineMessage='Pago rechazado. Puedes intentar nuevamente con otra tarjeta o utilizar Yappy.';
export const pagaditoValidationRejectCodes=[
 'PG400-00','PG400-01','PG400-02','PG400-03','PG400-04','PG400-05','PG400-06',
 'PG400-07','PG400-08','PG400-09','PG400-10','PG400-11','PG400-12',
] as const;
export type PagaditoValidationRejectCode=(typeof pagaditoValidationRejectCodes)[number];
export type PagaditoDeclineCode='PG402-01'|'PG402-02'|PagaditoValidationRejectCode;
export function isPagaditoValidationReject(code:unknown):code is PagaditoValidationRejectCode {
 return pagaditoValidationRejectCodes.some(value=>value===code);
}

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
  ((['PG402-01','PG402-02',...pagaditoValidationRejectCodes,...pagaditoTerminalStatuses] as const).some(code=>order.provider_reference===pagaditoDeclineReference(code)));
}

export function pagaditoUnsent(order:Record<string,unknown>|null|undefined){
 return !!order&&order.provider==='PAGADITO'&&order.status==='PENDING'&&order.provider_reference===null&&!order.confirmed_at;
}
