export const sharedVisualStyle = `/* Shared visual contract; no event handlers, data or access rules. */
body .hidden,body [hidden]{display:none!important}
body header.top .btn{min-height:44px}
:where(button,a.button,a.btn,.latam-cta,.latam-secondary){font-family:inherit;line-height:1.35;text-decoration:none;box-sizing:border-box}
body :is(#panel,#login,#requestDetail,#latamAccess,.latam-header,.latam-hero,.latam-plan-grid,.wrap) :is(button:not(.tile):not([data-latam-legal]),a.button,a.btn,.latam-cta,.latam-secondary),body header :is(button,a.btn){min-height:44px;max-width:100%;padding:11px 18px;border-radius:12px;font-size:15px;font-weight:700;line-height:1.35;white-space:normal;overflow-wrap:anywhere;align-items:center;justify-content:center;gap:8px;text-align:center;text-decoration:none}
body :is(a.button,a.btn,.latam-cta,.latam-secondary){display:inline-flex}
body :is(button,a.button,a.btn,.latam-cta,.latam-secondary):focus-visible{outline:3px solid #60a5fa;outline-offset:3px}
body :is(button,a.button,a.btn):disabled,body [aria-disabled="true"]{opacity:.55;cursor:not-allowed;box-shadow:none;transform:none}
body :is(button,a.button,a.btn)[aria-busy="true"]{cursor:progress}
@media(hover:hover){body :is(button,a.button,a.btn):not(:disabled):hover{filter:brightness(.96)}}
body :is(input,select,textarea){max-width:100%;min-width:0;font:inherit}
body :is(.card,.tile,.address-card,.section-card,.latam-plan-card){min-width:0;overflow-wrap:anywhere}
body .address-top{align-items:flex-start;gap:12px}body .address-status{margin-left:auto;flex-shrink:0}
body .address-name{line-height:1.25;margin:0;font-size:clamp(21px,2.5vw,27px)}
body .address-actions{align-items:stretch;gap:10px}body .address-actions :is(button,a){margin:0;min-width:0}
body #requestDetail{scroll-margin-top:20px}body #requestDetail>div{display:flow-root}body #requestDetail img{border-radius:14px;background:#f1f5f9;width:auto}body #requestDetail a{display:inline-flex;align-items:center;min-height:44px;margin:10px 0;color:#174ea6;font-weight:700}
body.latam-account-panel #actions>.grid>button{min-height:112px;padding:18px 14px;font-size:18px}body.latam-account-panel #actions>.grid>button:before{font-size:29px}
body.latam-account-panel #panel #requestForm.request-shell{border:0;box-shadow:none;padding:0;background:transparent}
body .wrap{width:100%;max-width:1180px;margin:26px auto}body .wrap .grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))}
body .wrap .tile.action{border:1px solid #dbe5f1;box-shadow:0 4px 14px #10244a0b;min-height:100px;padding:20px;border-radius:16px}
body .wrap .tile.action b{font-size:19px;color:#163a66}body .wrap .tile.action span{font-size:14px;line-height:1.5}
body .wrap .row{gap:12px;padding:15px;background:#fbfcff}body .wrap .row .btn{margin:0}
body .wrap .listhead h2{font-size:24px;line-height:1.2}body .wrap .listhead{gap:14px;margin-bottom:18px}
body .wrap .rows>.tile{box-shadow:none;border:1px solid #dbe5f1;padding:20px}body .wrap .rows>.tile img{max-height:280px;width:auto}
body .wrap details summary{cursor:pointer;padding:12px 0;line-height:1.5}body .wrap details p{font-size:14px}
body .wrap .pill{color:#174879;background:#eaf2fc;line-height:1.4}
body .wrap .btn:not(.google):not(.logout){background:#edf3fb;color:#174879;border:1px solid #ceddec}
body.latam .latam-plan-card{display:flex;flex-direction:column;min-width:0}body.latam .latam-plan-card :is(.latam-cta,button){margin-top:auto}
body.latam #latamAccess{max-width:calc(100vw - 24px)}body.latam #latamAccess input{width:100%}
body.latam #latamAccess .latam-auth-links{gap:8px 14px}body.latam #latamAccess #latamGoogleAccess{min-height:44px;border-radius:12px;line-height:1.35;gap:9px}
body .account-footer,body .latam-copyright{text-align:center;width:100%}
@media(max-width:767px){body .address-actions{grid-template-columns:minmax(0,1fr)}body .address-actions>*{grid-column:auto}body .wrap .row{grid-template-columns:minmax(0,1fr)}body .wrap .listhead .btn{flex:0 0 auto}body .wrap .card{padding:18px}body .wrap{padding:0 12px}body.latam-account-panel #actions>.grid>button{min-height:76px}body .address-status{max-width:48%;white-space:normal}}
@media(min-width:768px) and (max-width:1099px){body .wrap .row{grid-template-columns:minmax(0,1fr) minmax(0,1.5fr)}body .wrap .row>:nth-child(n+3){grid-column:1/-1}body .wrap .grid{gap:14px}body .address-grid{gap:18px}}
@media(prefers-reduced-motion:reduce){body :is(button,a.button,a.btn){transition:none;transform:none}}

/* Readable request details on the white panel surface, regardless of LATAM dark card styles. */
body.latam-account-panel #requestDetail.card{background:#fff!important;color:#172b4d!important}
body.latam-account-panel #requestDetail.card :is(p,div,span,small,li,dd,dt,label){color:#172b4d!important}
body.latam-account-panel #requestDetail.card :is(h1,h2,h3,h4,strong,b){color:#10243e!important}
body.latam-account-panel #requestDetail.card .muted{color:#42566f!important}

/* Card statistics stay legible on both light and dark account presentations. */
body .address-card .analytics-summary{background:#f1f6fc;color:#142c4b;border:1px solid #c3d3e6;border-radius:12px;padding:14px;margin:14px 0 0;min-width:0;text-align:left;font-size:14px;line-height:1.45}
body .address-card .analytics-summary :is(h4,h5,p,strong,small,summary,li,time){color:#142c4b!important}
body .address-card .analytics-summary h4{font-size:17px;margin:0 0 2px;font-weight:800}
body .address-card .analytics-summary h5{font-size:14px;margin:12px 0 6px}
body .address-card .analytics-summary .analytics-period{font-size:12px;margin:0 0 10px}
body .address-card .analytics-metrics{display:flex;flex-wrap:wrap;gap:12px 24px}
body .address-card .analytics-metrics p{flex:1 1 135px;margin:0;font-size:13px}
body .address-card .analytics-metrics strong{display:block;font-size:22px;line-height:1.25;margin-top:4px;overflow-wrap:anywhere}
body .address-card .analytics-summary small{display:block;font-size:11px;margin-top:10px}
body .address-card .analytics-summary summary{font-weight:750;cursor:pointer;padding:10px 0;min-height:40px}
body .address-card .analytics-summary ul{list-style:none;padding:0;margin:0;display:grid;gap:6px}
body .address-card .analytics-summary .analytics-actions{grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px 16px}
body .address-card .analytics-actions li{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:12px}
body .address-card .analytics-actions strong{font-size:13px;text-align:right}
body .address-card .analytics-summary select{background:#fff;color:#142c4b;border:1px solid #819bb9;border-radius:6px;padding:8px;max-width:100%;margin:4px 0 8px}
body .address-card .analytics-daily-chart li>div{height:9px;background:#dbe6f4;border-radius:4px;overflow:hidden;margin:3px 0 6px}
body .address-card .analytics-daily-chart span{display:block;height:100%;background:#1769aa}

/* Phase 1: shared responsive form rhythm, scoped to the LATAM account panel.
   Presentation only; no markup, request, payment, or validation changes. */
body.latam-account-panel #requestForm :is(input:not([type="checkbox"]):not([type="radio"]),select,textarea){
 box-sizing:border-box;max-width:100%;min-width:0;min-height:46px;font-size:16px;line-height:1.45;
 border-radius:12px;
}
body.latam-account-panel #requestForm textarea{min-height:108px;resize:vertical}
body.latam-account-panel #requestForm :is(label,fieldset,legend){max-width:100%;overflow-wrap:anywhere}
body.latam-account-panel #requestForm :is(button,[type="submit"]){min-height:44px;max-width:100%;white-space:normal}
body.latam-account-panel #requestForm :is(input,select,textarea,button):focus-visible{
 outline:3px solid #75b7f8;outline-offset:2px;
}
@media(max-width:700px){
 body.latam-account-panel #requestForm{min-width:0;max-width:100%}
 body.latam-account-panel #requestForm :is(.form-grid,.grid){grid-template-columns:minmax(0,1fr)}
 body.latam-account-panel #requestForm :is(input,select,textarea){width:100%}
}

/* Phase 1b: customer home hierarchy; scoped to the authenticated LATAM panel. */
body.latam-account-panel #panel{min-width:0;max-width:100%}
body.latam-account-panel #panel>section.card{min-width:0;overflow-wrap:anywhere}
body.latam-account-panel #panel>section.card>h1{font-size:clamp(25px,3.5vw,34px);line-height:1.18;letter-spacing:-.025em}
body.latam-account-panel #panel>section.card>h2{font-size:clamp(21px,2.6vw,27px);line-height:1.25;letter-spacing:-.02em}
body.latam-account-panel #actions #toggleNewRequest{min-height:48px;gap:12px;line-height:1.3}
body.latam-account-panel #actions #newRequestContent>.grid{gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,185px),1fr))}
body.latam-account-panel #actions #newRequestContent>.grid>button{min-width:0;min-height:54px;white-space:normal;overflow-wrap:anywhere}
@media(max-width:620px){
 body.latam-account-panel #panel>section.card{margin-inline:0;max-width:100%}
 body.latam-account-panel #actions #newRequestContent>.grid{grid-template-columns:minmax(0,1fr)}
 body.latam-account-panel #actions #newRequestContent>.grid>button{width:100%}
}

/* Phase 1c: common field rhythm across Residential, Premium and Premium Pro.
   The existing request type and plan logic decide which fields are visible. */
body.latam-account-panel #requestForm .section-card{min-width:0;max-width:100%}
body.latam-account-panel #requestForm .section-card>h4{
 font-size:clamp(18px,2.3vw,22px);line-height:1.3;letter-spacing:-.02em;
 margin-block:0 16px;overflow-wrap:anywhere;
}
body.latam-account-panel #requestForm .field-grid{
 display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;
}
body.latam-account-panel #requestForm .field-grid>*{min-width:0;max-width:100%}
body.latam-account-panel #requestForm .field-grid .field-grid{grid-column:1/-1}
body.latam-account-panel #requestForm :is(label,.muted){overflow-wrap:anywhere}
body.latam-account-panel #requestForm .upload-box{min-width:0;max-width:100%}
body.latam-account-panel #requestForm input[type=file]{
 max-width:100%;min-width:0;white-space:normal;overflow-wrap:anywhere;
}
body.latam-account-panel #requestForm .form-actions{
 display:flex;flex-wrap:wrap;align-items:stretch!important;gap:12px!important;margin-top:12px!important;
}
body.latam-account-panel #requestForm .form-actions>button{flex:1 1 0;min-width:0!important;min-height:48px!important}
@media(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference){
 body.latam-account-panel #requestForm .form-actions>button:not(:disabled):hover{transform:translateY(-4px)!important}
}
@media(max-width:700px){
 body.latam-account-panel #requestForm .field-grid,
 body.latam-account-panel #requestForm .field-grid .field-grid{
  grid-template-columns:minmax(0,1fr);gap:14px;
 }
 body.latam-account-panel #requestForm .form-actions{flex-direction:column}
 body.latam-account-panel #requestForm .form-actions>button{flex:auto;width:100%!important}
}

/* Final visual review: keep the customer home actions above long address lists. */
body.latam-account-panel #panel{display:flex;flex-direction:column;gap:20px}
body.latam-account-panel #panel>section{margin-block:0}
body.latam-account-panel #panel>section:first-child{padding:0;border:0;background:transparent;box-shadow:none}
body.latam-account-panel #panel>#actions{padding:0;border:0;background:transparent;box-shadow:none}
body.latam-account-panel #panel>section:first-child #refresh{min-height:44px;background:#e7edf5;color:#183957;border:1px solid #bdcde0;box-shadow:none}
body.latam-account-panel #requestForm .field-grid>div:has(>#countryField){grid-column:1/-1}
body.latam-account-panel #requestForm input:is([type=checkbox],[type=radio]){width:20px;height:20px;min-height:20px;flex:none;margin:0}
body.latam-account-panel #panel>#actions :is(input,select,textarea,button){scroll-margin-block:20px}

/* Ver detalle: mismo detalle existente, ahora completo y adaptable en ambas cuentas. */
#requestDetail .request-detail-body{display:flex;flex-direction:column;gap:10px;min-width:0}
#requestDetail .detail-title{margin:0 0 4px;overflow-wrap:anywhere}
#requestDetail .detail-line{margin:0;line-height:1.55;overflow-wrap:anywhere}
#requestDetail .detail-section-title{margin:14px 0 2px;font:800 .76rem/1.3 var(--sans,system-ui,sans-serif);letter-spacing:.09em;text-transform:uppercase;opacity:.62}
#requestDetail .detail-hint{margin:0;font-size:.84rem;line-height:1.45;opacity:.72}
#requestDetail .detail-photo,#requestDetail .detail-logo{display:block;max-width:100%;border-radius:16px;border:1px solid color-mix(in srgb,currentColor 12%,transparent);background:#f4f6fa;margin:2px 0 6px}
#requestDetail .detail-photo{width:100%;height:clamp(180px,24vw,260px);object-fit:cover}
#requestDetail .detail-logo{width:auto;height:120px;max-width:min(100%,260px);object-fit:contain;padding:10px;background:#fff}
#requestDetail .detail-social{display:inline-flex;align-items:center;width:fit-content;max-width:100%;padding:7px 12px;border:1px solid color-mix(in srgb,currentColor 22%,transparent);border-radius:999px;text-decoration:none;font-weight:650;text-transform:capitalize;line-height:1.3;transition:background .18s,border-color .18s,transform .18s}
#requestDetail .detail-social:hover{background:color-mix(in srgb,currentColor 8%,transparent);transform:translateY(-1px)}
#requestDetail .detail-qr{display:block;width:min(240px,100%);height:auto;aspect-ratio:1;object-fit:contain;border-radius:18px;border:1px solid color-mix(in srgb,currentColor 14%,transparent);background:#fff;padding:10px;box-shadow:0 12px 28px -20px rgba(15,32,64,.55)}
#requestDetail .detail-offer{display:grid;gap:6px;min-width:0;overflow-wrap:anywhere;padding:14px;border:1px solid color-mix(in srgb,currentColor 13%,transparent);border-radius:16px;background:color-mix(in srgb,currentColor 3%,transparent);box-shadow:0 10px 24px -22px rgba(15,32,64,.45)}
#requestDetail .detail-offer h4{margin:0;font:700 1rem/1.35 var(--sans,system-ui,sans-serif);overflow-wrap:anywhere}
#requestDetail .detail-offer p{margin:0;line-height:1.55;font-size:.92rem;white-space:pre-line;overflow-wrap:anywhere}
#requestDetail .detail-offer-image{display:block;width:100%;max-height:240px;object-fit:contain;border-radius:12px;background:#f4f6fa}
@media(max-width:620px){
 #requestDetail .detail-photo{height:200px}
 #requestDetail .detail-qr{width:min(200px,100%)}
 #requestDetail .detail-offer{padding:12px;border-radius:14px}
}
@media(prefers-reduced-motion:reduce){#requestDetail .detail-social{transition:none}}

/* Mi Panel · compactar Mis páginas alquiladas y convertir Mis pedidos en divulgaciones nativas. */
body #panel>#rank-rent{padding:16px 18px 18px}
body #panel>#rank-rent .rank-rent-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 14px}
body #panel>#rank-rent .rank-rent-head h2{margin:0;min-width:0;line-height:1.18}
body #panel>#rank-rent #rankRentPages{margin:10px 0 0;gap:12px}
body #panel>#rank-rent #rankRentPages:empty{display:none}
body #panel>#rank-rent #rankRentPages>p.muted{margin:0;font-size:.88rem;line-height:1.4}
body #panel>#rank-rent .rank-explore-button{display:inline-flex;flex:none;align-items:center;justify-content:center;gap:6px;width:auto;min-height:44px;margin:0;padding:10px 15px;border:1px solid #1760ce;border-radius:999px;background:#1760ce;color:#fff;box-shadow:0 6px 14px #0d3c7a24;font-size:13.5px;font-weight:750;line-height:1.22;letter-spacing:-.005em;text-align:center;text-decoration:none;transition:transform .16s cubic-bezier(.23,1,.32,1),background-color .16s ease,border-color .16s ease,box-shadow .16s ease}
body.latam-account-panel #panel>#rank-rent .rank-explore-button{border-color:#65b7f5;background:#1a69bb;color:#fff;box-shadow:0 6px 18px #0003}
body #panel>#rank-rent .rank-explore-button>span{font-size:1.05em;line-height:1}
@media(hover:hover) and (pointer:fine){
 body #panel>#rank-rent .rank-explore-button:hover{background:#1256b0;border-color:#1256b0;box-shadow:0 8px 18px #0d3c7a33;transform:translateY(-1px)}
 body.latam-account-panel #panel>#rank-rent .rank-explore-button:hover{background:#287fce;border-color:#8acbff;box-shadow:0 8px 20px #0004}
}
body #panel>#rank-rent .rank-explore-button:active{transform:translateY(1px);box-shadow:none}

body #panel>#orderSection{--order-rule:#e1e8f1;--order-muted:#60748c;--order-surface:#f4f8fd;--order-hover:#eff5fc;--order-out:cubic-bezier(.23,1,.32,1)}
body.latam-account-panel #panel>#orderSection{--order-rule:#29445f;--order-muted:#a8bdd6;--order-surface:#0e223a;--order-hover:#142d49}
body #panel>#orderSection .orders-disclosure{min-width:0}
body #panel>#orderSection .orders-heading{margin:0;line-height:1.15}
body #panel>#orderSection .orders-toggle{display:flex;width:100%;min-height:44px;align-items:center;justify-content:flex-start;gap:10px;margin:0;padding:0;border:0;border-radius:10px;background:transparent;color:inherit;box-shadow:none;font:inherit;line-height:1.2;letter-spacing:inherit;text-align:left;cursor:pointer;transition:color .16s ease}
body #panel>#orderSection .orders-toggle-title{font-weight:inherit;letter-spacing:inherit}
body #panel>#orderSection .orders-count{display:inline-flex;flex:none;align-items:center;justify-content:center;min-width:24px;height:22px;padding:0 8px;border:1px solid #cbdae9;border-radius:999px;background:#eaf0f8;color:#365576;font-size:12px;font-weight:800;line-height:1;letter-spacing:0;font-variant-numeric:tabular-nums}
body.latam-account-panel #panel>#orderSection .orders-count{border-color:#365477;background:#1a324e;color:#d8e8fa}
body #panel>#orderSection .orders-chevron{display:inline-grid;flex:none;place-items:center;width:28px;height:28px;margin-left:auto;border-radius:999px;color:#5f738b;transition:transform .18s var(--order-out),background-color .16s ease,color .16s ease}
body.latam-account-panel #panel>#orderSection .orders-chevron{color:#9fb8d3}
body #panel>#orderSection .orders-disclosure[data-open="true"] .orders-toggle .orders-chevron{transform:rotate(180deg)}
@media(hover:hover) and (pointer:fine){
 body #panel>#orderSection .orders-toggle:hover .orders-chevron{background:#eef4fb;color:#1d4f86}
 body.latam-account-panel #panel>#orderSection .orders-toggle:hover .orders-chevron{background:#1a3552;color:#e1f0ff}
}
body #panel>#orderSection .orders-toggle:focus-visible,body #panel>#orderSection .order-summary:focus-visible{outline:3px solid #60a5fa;outline-offset:3px}
body #panel>#orderSection .orders-collapse{display:grid;grid-template-rows:0fr;visibility:hidden;opacity:.35;transition:grid-template-rows .22s var(--order-out),opacity .18s ease,visibility 0s linear .22s}
body #panel>#orderSection .orders-disclosure[data-open="true"] .orders-collapse{grid-template-rows:1fr;visibility:visible;opacity:1;transition:grid-template-rows .22s var(--order-out),opacity .18s ease,visibility 0s linear 0s}
body #panel>#orderSection .orders-collapse-inner{min-height:0;overflow:hidden}
body #panel>#orderSection .orders-list{display:flex;flex-direction:column;min-width:0;padding-top:5px}
body #panel>#orderSection .order-row{margin:0;padding:0;border:0;border-top:1px solid var(--order-rule);border-radius:0;background:transparent;color:inherit;overflow-wrap:anywhere}
body #panel>#orderSection .order-row:first-child{border-top:0}
body #panel>#orderSection .order-row[open]{border-top-color:transparent;border-radius:12px;background:var(--order-surface)}
body #panel>#orderSection .order-summary{display:grid;grid-template-columns:minmax(0,1fr) auto auto 18px;align-items:center;gap:7px 12px;min-height:46px;padding:9px 8px;border-radius:11px;cursor:pointer;list-style:none;-webkit-tap-highlight-color:transparent}
body #panel>#orderSection .order-summary::-webkit-details-marker{display:none}
body #panel>#orderSection .order-summary::marker{content:""}
body #panel>#orderSection .order-status{display:inline-flex;align-items:center;gap:7px;min-width:0;color:#52657b;font-size:12.5px;font-weight:650;line-height:1.35}
body #panel>#orderSection .order-status[data-tone="pending"]{color:#8d5900}
body #panel>#orderSection .order-status[data-tone="complete"]{color:#11664b}
body #panel>#orderSection .order-status[data-tone="failed"]{color:#a33434}
body #panel>#orderSection .order-status[data-tone="neutral"]{color:#52657b}
body.latam-account-panel #panel>#orderSection .order-status[data-tone="pending"]{color:#ffd479}
body.latam-account-panel #panel>#orderSection .order-status[data-tone="complete"]{color:#82e3b7}
body.latam-account-panel #panel>#orderSection .order-status[data-tone="failed"]{color:#ffa8a8}
body.latam-account-panel #panel>#orderSection .order-status[data-tone="neutral"]{color:#b6c9de}
body #panel>#orderSection .order-status-dot{flex:none;width:7px;height:7px;border-radius:50%;background:currentColor;box-shadow:0 0 0 3px color-mix(in srgb,currentColor 15%,transparent)}
body #panel>#orderSection .order-amount{white-space:nowrap;color:inherit;font-size:13.5px;font-weight:750;line-height:1.35;font-variant-numeric:tabular-nums}
body #panel>#orderSection .order-date{white-space:nowrap;color:var(--order-muted);font-size:12px;font-weight:500;line-height:1.35;font-variant-numeric:tabular-nums}
body #panel>#orderSection .order-chevron{display:inline-grid;place-items:center;width:18px;height:18px;color:#7589a0;transition:transform .18s var(--order-out),color .16s ease}
body.latam-account-panel #panel>#orderSection .order-chevron{color:#9fb6d0}
body #panel>#orderSection .order-row[open] .order-summary .order-chevron{transform:rotate(180deg)}
@media(hover:hover) and (pointer:fine){
 body #panel>#orderSection .order-row:not([open]) .order-summary:hover{background:var(--order-hover)}
 body #panel>#orderSection .order-row:not([open]) .order-summary:hover .order-chevron{color:#1d4f86}
 body.latam-account-panel #panel>#orderSection .order-row:not([open]) .order-summary:hover .order-chevron{color:#e1f0ff}
}
body #panel>#orderSection .order-detail{padding:0 12px 12px}
body #panel>#orderSection .order-row[open] .order-detail{animation:ad507-order-detail-in .18s var(--order-out) both}
body #panel>#orderSection .order-detail-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px 18px;margin:0;padding:12px 0 0;border-top:1px solid var(--order-rule);min-width:0}
body #panel>#orderSection .order-detail-grid>div{min-width:0}
body #panel>#orderSection .order-detail-grid dt{color:var(--order-muted);font-size:11px;font-weight:700;line-height:1.35;letter-spacing:.065em;text-transform:uppercase}
body #panel>#orderSection .order-detail-grid dd{margin:2px 0 0;color:inherit;font-size:13px;line-height:1.5;overflow-wrap:anywhere}
body #panel>#orderSection .order-detail-grid dd code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;line-height:1.5;overflow-wrap:anywhere}
body #panel>#orderSection .orders-empty{margin:0;padding:5px 0 2px;font-size:.9rem;line-height:1.45}
@keyframes ad507-order-detail-in{from{opacity:0;transform:translateY(-3px)}to{opacity:1;transform:translateY(0)}}
@media(max-width:430px){
 body #panel>#orderSection .order-summary{column-gap:8px;padding-left:5px;padding-right:5px}
 body #panel>#orderSection .order-amount{font-size:13px}
 body #panel>#orderSection .order-date{font-size:11.5px}
}
@media(max-width:360px){
 body #panel>#orderSection .order-summary{grid-template-columns:minmax(0,1fr) auto 18px;row-gap:1px}
 body #panel>#orderSection .order-date{grid-column:1;grid-row:2;white-space:normal}
 body #panel>#orderSection .order-chevron{grid-column:3;grid-row:1 / span 2}
 body #panel>#orderSection .order-amount{grid-column:2;grid-row:1}
 body #panel>#orderSection .order-status{grid-column:1;grid-row:1}
}
@media(prefers-reduced-motion:reduce){
 body #panel>#rank-rent .rank-explore-button,body #panel>#orderSection .orders-chevron,body #panel>#orderSection .order-chevron{transition:none;transform:none}
 body #panel>#orderSection .orders-collapse{transition:none}
 body #panel>#orderSection .order-row[open] .order-detail{animation:none}
 body #panel>#rank-rent .rank-explore-button:hover,body #panel>#rank-rent .rank-explore-button:active{transform:none}
}
/* Responsive address detail and editor: phone keeps the existing single-column presentation. */
#requestDetail .detail-layout{display:flex;flex-direction:column;gap:10px;min-width:0}
#requestDetail .detail-main,#requestDetail .detail-aside,#requestDetail .detail-facts{display:flex;flex-direction:column;gap:10px;min-width:0}
#requestDetail .detail-main:empty,#requestDetail .detail-aside:empty{display:none}
#requestDetail .detail-media-grid{display:grid;gap:10px;min-width:0}
#requestDetail .detail-media-logos{grid-template-columns:minmax(0,260px)}
#requestDetail .detail-media-grid .detail-logo,#requestDetail .detail-media-grid .detail-photo{width:100%;margin:0}
.address-edit-form{display:grid;gap:12px;max-width:680px;margin-top:16px;min-width:0;box-sizing:border-box}
.address-edit-form *{min-width:0}
.address-edit-form .addr-actions{display:grid;gap:12px}
.address-edit-form .addr-field{display:block}
.address-edit-form .addr-status{margin:0}
@media(min-width:768px){
 #requestDetail .detail-layout{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(236px,.72fr);gap:16px 24px;align-items:start}
 #requestDetail .detail-facts{grid-column:1/-1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 22px;align-items:start}
 #requestDetail .detail-main,#requestDetail .detail-aside{display:flex;flex-direction:column;gap:10px;min-width:0}
 #requestDetail .detail-layout:has(.detail-aside:empty),#requestDetail .detail-layout:has(.detail-main:empty){grid-template-columns:minmax(0,1fr)}
 #requestDetail .detail-aside{padding:14px 16px;border:1px solid #dbe6f3;border-radius:16px;background:#f8fbff;align-self:start}
 #requestDetail .detail-aside>:first-child{margin-top:0}
 #requestDetail .detail-section-title{margin:10px 0 0}
 #requestDetail .detail-aside .detail-section-title{margin-top:12px;opacity:.72}
 #requestDetail .detail-media-grid{grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;align-items:start}
 #requestDetail .detail-media-logos{grid-template-columns:minmax(0,220px)}
 #requestDetail .detail-media-grid .detail-photo{height:clamp(120px,17vw,188px);margin:0;border-radius:12px}
 #requestDetail .detail-media-grid .detail-logo{height:104px;margin:0;padding:7px;border-radius:12px}
 #requestDetail .detail-main>.btn{align-self:flex-start}
 body #requestDetail .detail-aside>.btn{width:100%!important;margin:0;min-height:42px}
 #requestDetail .detail-aside>.detail-social{align-self:flex-start}
 #requestDetail .detail-aside .detail-qr{width:min(224px,100%);margin:0}
 #requestDetail .detail-main .detail-offer{margin:0}
 body #requestDetail .btn.address-edit-trigger,body #requestDetail .btn.address-edit-history{align-self:flex-start;width:auto;margin:0 10px 0 0}
 .address-edit-form{width:100%;max-width:none;margin-top:14px;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 16px;align-items:start}
 .address-edit-form .addr-field-wide{grid-column:span 2}
 .address-edit-form .addr-note,.address-edit-form .addr-media-title,.address-edit-form .addr-check,.address-edit-form .addr-actions,.address-edit-form .addr-status{grid-column:1/-1}
 .address-edit-form .addr-note{margin:0;font-size:.88rem;line-height:1.45;opacity:.82}
 .address-edit-form .addr-check{display:flex;align-items:center;justify-content:flex-start;gap:8px}
 .address-edit-form .addr-check>input{width:18px;height:18px;min-height:18px;margin:0;flex:none}
 .address-edit-form .addr-field>input,.address-edit-form .addr-field>textarea{min-height:42px;padding:8px 10px;font-size:14px;line-height:1.4}
 .address-edit-form .addr-field>textarea{min-height:60px;resize:vertical}
 .address-edit-form .addr-field>small{display:block;margin-top:4px;font-size:.78rem;line-height:1.35;opacity:.8}
 .address-edit-form .addr-field>p{margin:2px 0 0;font-size:.78rem;line-height:1.35}
 .address-edit-form .addr-retained{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:4px 8px;min-width:0;padding:8px;border:1px solid #dbe6f3;border-radius:12px;background:#f8fbff}
 .address-edit-form .addr-retained>input{width:18px;height:18px;margin:0}
 .address-edit-form .addr-retained>img{grid-column:1/-1;width:100%;height:96px;max-height:none;object-fit:cover;border-radius:8px;background:#fff}
 .address-edit-form .addr-upload{display:block}
 .address-edit-form .addr-upload>input{display:block;width:100%;max-width:100%}
 .address-edit-form .addr-actions{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:flex-start}
 .address-edit-form .addr-actions .btn{display:inline-flex;width:auto!important;min-width:0;min-height:42px;margin:0!important;padding:9px 18px;justify-content:center}
 .address-edit-form .addr-status{margin:0}
}
@media(min-width:1100px){
 #requestDetail .detail-facts{grid-template-columns:repeat(3,minmax(0,1fr))}
 .address-edit-form{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px 18px}
 .address-edit-form .addr-retained>img{height:108px}
}
`;
