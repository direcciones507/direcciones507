/** The four palettes are scoped to temporary event cards. APPROVED is the original design. */
export const temporaryEventPalettes = {
 ROSA_ELITE: {name:'Rosa Élite', colors:['#C97896','#F7E3E8','#B59A68'], dark:'#472332', ink:'#292029'},
 BLACK_PRESTIGE: {name:'Black Prestige', colors:['#151518','#D4B477','#F3EFE6'], dark:'#151518', ink:'#272322'},
 OLIVO_NATURAL: {name:'Olivo Natural', colors:['#596346','#B5BE9E','#F4ECDD'], dark:'#3C4631', ink:'#252C20'},
 AZUL_IMPERIAL: {name:'Azul Imperial', colors:['#172D50','#709BC9','#E8EDF5'], dark:'#172D50', ink:'#17243A'},
} as const;
export type TemporaryEventPalette = keyof typeof temporaryEventPalettes | 'APPROVED';
export function isTemporaryEventPalette(value:unknown):value is TemporaryEventPalette {
 return value==='APPROVED'||typeof value==='string'&&Object.hasOwn(temporaryEventPalettes,value);
}
export function temporaryEventPalette(value:unknown):TemporaryEventPalette {
 return isTemporaryEventPalette(value)?value:'APPROVED';
}

export const temporaryEventPaletteStyles = Object.entries(temporaryEventPalettes).map(([id,p])=>{
 const [a,b,c]=p.colors;
 const [primary,accent,paper,detail]=id==='ROSA_ELITE'?[p.dark,a,b,c]:[a,b,c,b];
 return `body[data-event-palette="${id}"]{--navy:${primary};--sage:${accent};--olive:${p.dark};--paper:${paper};--ink:${p.ink};--line:color-mix(in srgb,${p.dark} 25%,transparent);--event-detail:${detail}}`;
}).join('\n')+`
body[data-event-palette]:not([data-event-palette="APPROVED"]){background:color-mix(in srgb,var(--navy) 89%,var(--sage))}
body[data-event-palette]:not([data-event-palette="APPROVED"]) :is(.event-eyebrow,.hero-sub){color:var(--paper)}
body[data-event-palette]:not([data-event-palette="APPROVED"]) :is(main,.photo-stage,.actions a,.print,.directions-menu summary){border-color:var(--sage)}
body[data-event-palette]:not([data-event-palette="APPROVED"]) .detail{background:color-mix(in srgb,var(--event-detail) 21%,var(--paper))}
body[data-event-palette]:not([data-event-palette="APPROVED"]) .status{background:color-mix(in srgb,var(--sage) 24%,var(--paper))}
body[data-event-palette]:not([data-event-palette="APPROVED"])::before,body[data-event-palette]:not([data-event-palette="APPROVED"])::after{background:radial-gradient(ellipse,color-mix(in srgb,var(--sage) 36%,transparent),transparent 68%)}
body[data-event-palette]:not([data-event-palette="APPROVED"]) .event-hero::before{background-image:linear-gradient(115deg,transparent 20%,color-mix(in srgb,var(--event-detail) 32%,transparent) 50%,transparent 75%)}
body[data-event-palette]:not([data-event-palette="APPROVED"]) :is(.photo-counter,.photo-hint){background:var(--navy)}
body[data-event-palette]:not([data-event-palette="APPROVED"]) :is(.qr-open,.event-rule){border-color:var(--sage)}
`;
