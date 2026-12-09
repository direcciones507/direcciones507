import {paymentAmount} from './payment-policy';
export const FOUNDERS_SECOND_DUE_DAYS = 15;
export const LEGACY_SECOND_DUE_DAYS = 30;
export const FOUNDERS_OFFER = 'FOUNDERS_20261203';
export type PurchaseMode='ANNUAL'|'INSTALLMENTS'|'SECOND_INSTALLMENT'|'RENEWAL'|'PLACE_AD_30'|'PLACE_AD_365';
type CommercialQuote = {
 mode:string; plan:string; amountCents:number; totalCents:number; installments:number; currency:'USD';
 durationDays?:number; durationMonths?:number; offer?:string; secondDueDays?:number;
};
export function commercialQuote(plan:string,mode:string,legacy=false):CommercialQuote {
 if(['PLACE_AD_30','PLACE_AD_365'].includes(mode)){
  if(plan!=='PLACE')throw Error('INVALID_PAYMENT_PLAN');const annual=mode==='PLACE_AD_365';return {mode,plan,amountCents:annual?16189:1499,totalCents:annual?16189:1499,durationDays:annual?365:30,installments:1,currency:'USD'};
 }
 if(!['RESIDENTIAL','BUSINESS_PREMIUM','BUSINESS_PREMIUM_PRO'].includes(plan))throw Error('INVALID_PAYMENT_PLAN');
 if(['INSTALLMENTS','SECOND_INSTALLMENT'].includes(mode)){
  if(plan==='RESIDENTIAL')throw Error('INVALID_PAYMENT_MODE');const amountCents=plan==='BUSINESS_PREMIUM'?1650:legacy?2750:1500;
  return {mode,plan,amountCents,totalCents:amountCents*2,durationMonths:12,installments:2,currency:'USD',...(plan==='BUSINESS_PREMIUM_PRO'&&!legacy?{offer:FOUNDERS_OFFER,secondDueDays:FOUNDERS_SECOND_DUE_DAYS}:{})};
 }
 if(!['ANNUAL','RENEWAL'].includes(mode))throw Error('INVALID_PAYMENT_MODE');
 const amountCents=plan==='BUSINESS_PREMIUM_PRO'&&legacy?4999:paymentAmount(plan);
 return {mode,plan,amountCents,totalCents:amountCents,durationMonths:12,installments:1,currency:'USD',
  ...(plan==='BUSINESS_PREMIUM_PRO'&&!legacy?{offer:FOUNDERS_OFFER}:{})};
}
export function matchesStoredQuote(plan:string,amount:number,quote:any){
 try {
  if(quote?.plan!==plan||!['ANNUAL','RENEWAL','INSTALLMENTS','SECOND_INSTALLMENT','PLACE_AD_30','PLACE_AD_365'].includes(quote.mode))return false;
  if(quote.offer!==undefined&&quote.offer!==FOUNDERS_OFFER)return false;
  const expected=commercialQuote(plan,quote.mode,quote.offer!==FOUNDERS_OFFER);
  return expected.amountCents===amount&&Object.entries(expected).every(([key,value])=>quote[key]===value);
 } catch {return false;}
}
