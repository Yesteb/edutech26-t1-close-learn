// W1 GET/POST /form/asignar-practica es, en producción, el Form Trigger NATIVO de n8n
// (CONTRACTS.md §4: "Formulario nativo"), no una vista del paquete de Julio. Este módulo
// solo imita esa pantalla para que el doble de B funcione sin n8n; no forma parte del ABI
// de src/vistas/vistas.js ni se empaqueta en src/dist/v1/.
import { cargarVistas } from '../vistas/cargar.mjs'

const { qr } = cargarVistas()

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char])

function shell(title, markup) {
  return `<!doctype html>
<html lang="es">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#f2f5ff">
<title>${escapeHtml(title)} | Close Learn</title>
<style>
  :root{
    --canvas:#f2f5ff;--paper:#fff;--navy:#142861;--ink:#142447;--muted:#4c5b7c;
    --action:#254bd4;--action-hover:#1d3ba8;--fill:#e8efff;--mint:#c4f1df;--gold:#ffce78;
    --line:#d7dff3;--field-line:#8b9dc2;
  }
  *,*::before,*::after{box-sizing:border-box}
  body{font:16px/1.5 system-ui,sans-serif;color:var(--ink);background:var(--canvas);margin:0}
  .form-frame{width:min(74rem,calc(100% - 3rem));margin:0 auto}
  .form-header{
    display:flex;align-items:center;justify-content:space-between;gap:1rem;min-height:5.5rem;
    border-bottom:1px solid var(--line);
  }
  .form-brand{display:flex;align-items:center;gap:.7rem;font-weight:750;letter-spacing:-.045em;font-size:1.28rem}
  .form-brand strong span{color:#254bd4}
  .form-mark{
    display:grid;place-items:center;width:2.25rem;height:2.25rem;
    flex:none;border-radius:50%;background:var(--action);
  }
  .form-mark::before{
    content:"";width:.85rem;height:.46rem;border:solid var(--paper);border-width:0 0 2px 2px;
    border-radius:.05rem;transform:translateY(-.06rem) rotate(-45deg);
  }
  .form-role{color:var(--muted);font-size:.82rem;font-weight:700}
  main{
    display:grid;grid-template-columns:minmax(0,.93fr) minmax(0,1.07fr);gap:clamp(2rem,7vw,6.25rem);
    align-items:center;padding:clamp(2.25rem,6.5vw,5.75rem) 0 4rem;
  }
  .form-intro{min-width:0}
  h1{font:750 clamp(3rem,6vw,5.35rem)/.99 system-ui,sans-serif;letter-spacing:-.067em;margin:0 0 1.25rem}
  h1 span{color:var(--action)}
  .form-intro > p{color:var(--muted);max-width:31ch;margin:0;font-size:clamp(1rem,1.5vw,1.125rem)}
  .form-demo{margin-top:1rem}
  a{color:var(--action);overflow-wrap:anywhere;text-underline-offset:.2em}
  a:hover{color:var(--action-hover)}
  .form-link{display:inline-flex;gap:.5rem;align-items:center;min-height:44px;font-weight:700}
  .form-art{
    height:clamp(11rem,17.2vw,14.5rem);margin-top:clamp(1rem,3vw,2.35rem);max-width:26rem;
    position:relative;overflow:hidden;isolation:isolate;border-radius:1.4rem;background:var(--navy);
    background-image:radial-gradient(#a9c2ff35 1px,transparent 1px);background-size:12px 12px;
  }
  .form-art::before,.form-art::after{content:"";position:absolute}
  .form-art::before{
    width:49%;aspect-ratio:1;left:-4%;top:38%;border-radius:50%;
    border:1.15rem solid #4166eb;box-shadow:0 0 0 .75rem #4166eb43;
  }
  .form-art::after{
    width:44%;aspect-ratio:1;right:9%;top:19%;border-radius:1.2rem;
    background:#587aec;transform:rotate(21deg);box-shadow:0 .5rem 1rem #0b1c5c5c;
  }
  .form-art .note{
    position:absolute;z-index:1;width:3.2rem;aspect-ratio:1;top:14%;left:23%;border-radius:.7rem;
    background:var(--gold);transform:rotate(-13deg);
  }
  .form-art .note::before{
    content:"+";display:grid;place-items:center;height:100%;color:var(--navy);font-size:1.65rem;font-weight:700;
  }
  .form-art .paper{
    position:absolute;z-index:2;left:46%;top:15%;width:33%;height:70%;border-radius:.55rem;
    background:var(--paper);transform:rotate(-8deg);box-shadow:0 .6rem 1.25rem #0b1c5c50;
  }
  .form-art .paper::before{
    content:"";position:absolute;inset:17%;border-radius:.18rem;
    background:linear-gradient(var(--action),var(--action)) 0 0/40% 6% no-repeat,
      linear-gradient(var(--fill),var(--fill)) 0 28%/100% 24% no-repeat,
      repeating-linear-gradient(180deg,var(--line) 0 2px,transparent 2px 15px) 0 81%/81% 28% no-repeat;
  }
  .form-art .paper::after{
    content:"";position:absolute;right:-14%;bottom:16%;width:2rem;aspect-ratio:1;border-radius:50%;
    background:var(--mint);
  }
  .form-card{
    min-width:0;padding:clamp(1.25rem,4vw,2.75rem);background:var(--paper);border:1px solid var(--line);
    border-radius:1.7rem;box-shadow:0 1.25rem 3rem #14286112;
  }
  .form-card h2{font:750 clamp(1.5rem,3vw,2rem)/1.12 system-ui,sans-serif;letter-spacing:-.035em;margin:0 0 1.5rem}
  .form-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}
  label{display:block;min-width:0;font-size:.88rem;font-weight:700}
  label small{font-size:inherit;color:var(--muted);font-weight:400}
  button,input,select{font:inherit;min-height:48px;max-width:100%}
  input,select{
    display:block;width:100%;padding:.63rem .75rem;margin-top:.35rem;border:1px solid var(--field-line);
    border-radius:.7rem;background:#f7f9ff;color:var(--ink);font-size:1rem;
  }
  select{cursor:pointer}
  .form-submit{
    display:flex;justify-content:space-between;align-items:center;gap:.7rem;width:100%;min-height:50px;
    padding:.72rem 1rem;border:1px solid transparent;border-radius:.85rem;font-weight:750;text-decoration:none;
    background:var(--action);color:var(--paper);cursor:pointer;transition:background .18s,color .18s;
  }
  .form-submit{margin-top:1.5rem}
  .form-submit:hover{background:var(--action-hover);color:var(--paper)}
  .form-submit:disabled{opacity:.65;cursor:wait}
  :focus-visible{outline:3px solid #1746c8;outline-offset:3px}
  .share-card{
    display:grid;justify-items:center;gap:.9rem;background:var(--navy);color:var(--paper);text-align:center;
  }
  .share-card h2{margin-bottom:0}
  .share-card .code{margin:0;color:var(--mint);font-size:clamp(2rem,6vw,3.65rem);letter-spacing:.13em;font-weight:750}
  .share-card .qr{display:block;width:min(100%,11rem);height:auto;background:white;border-radius:.5rem}
  .share-card .share-link{color:var(--paper);font-size:.88rem}
  .share-card .share-link:focus-visible{outline-color:var(--mint)}
  @media(max-width:52rem){
    main{gap:2rem}
    .form-fields{column-gap:.7rem}
  }
  @media(max-width:42rem){
    .form-frame{width:calc(100% - 2rem)}
    .form-header{min-height:4.25rem}
    main{grid-template-columns:1fr;gap:1rem;padding:2.1rem 0 2.5rem}
    h1{font-size:clamp(2.9rem,11vw,4.4rem);margin-bottom:.8rem}
    .form-art{display:none}
    .form-demo{margin-top:.55rem}
    .form-card h2{margin-bottom:1rem}
    .share-card h2{margin-bottom:0}
  }
  @media(max-width:26rem){
    .form-fields{grid-template-columns:1fr}
    .form-role{font-size:.75rem}
  }
  @media(prefers-reduced-motion:reduce){*,*::before,*::after{transition:none!important}}
</style>
<div class="form-frame">
  <header class="form-header">
    <span class="form-brand"><span class="form-mark" aria-hidden="true"></span><strong>Close <span>Learn</span></strong></span>
    <span class="form-role">Área docente</span>
  </header>
  <main>${markup}</main>
</div>
</html>`
}

const artwork = '<div class="form-art" aria-hidden="true"><span class="note"></span><span class="paper"></span></div>'
const arrow = '<span aria-hidden="true">↗</span>'

export function renderFormulario(kind, model) {
  const link = (url, label, className, icon = '') =>
    `<a class="${className}" href="${escapeHtml(url)}">${escapeHtml(label)}${icon}</a>`
  if (kind === 'form') {
    return shell('Asignar práctica', `
      <div class="form-intro">
        <h1>Asignar <span>práctica</span></h1>
        <p>Configura la actividad y obtén un enlace para compartir con tu clase.</p>
        ${model?.panel_url ? `<div class="form-demo">${link(model.panel_url, 'Ver el panel del escenario de prueba', 'form-link', arrow)}</div>` : ''}
        ${artwork}
      </div>
      <section class="form-card" aria-labelledby="assignment-details">
        <h2 id="assignment-details">Datos de la práctica</h2>
        <form method="post" action="/form/asignar-practica" onsubmit="this.querySelector('button').disabled=true">
          <div class="form-fields">
            <label>Grado <input name="grado" value="8vo EGB" required></label>
            <label>Paralelo <input name="paralelo" value="B" required></label>
            <label>Área <select name="area"><option>Matemática</option><option>Lengua</option></select></label>
            <label>Código de destreza <input name="destreza_codigo" value="M.3.1.39" required></label>
            <label>Minutos de refuerzo <select name="minutos_refuerzo"><option>8</option><option>10</option><option>15</option></select></label>
            <label>Materiales <small>(separados por comas)</small> <input name="materiales" value="papel"></label>
            <label>Número de estudiantes <input type="number" name="n_estudiantes" value="20" min="1" required></label>
            <label>Código docente <input name="docente_codigo" value="DOC-DEMO" required></label>
          </div>
          <button class="form-submit">Asignar práctica <span aria-hidden="true">→</span></button>
        </form>
      </section>`)
  }
  if (kind === 'assigned') {
    return shell('Práctica asignada', `
      <div class="form-intro">
        <h1>Práctica <span>asignada</span></h1>
        <p>Comparte el código, el enlace o el QR con tu clase.</p>
        <div class="form-demo">${link(model.panel_url, 'Abrir panel docente', 'form-link', arrow)}</div>
        ${artwork}
      </div>
      <section class="form-card share-card" aria-labelledby="practice-code">
        <h2 id="practice-code">Código de la práctica</h2>
        <p class="code">${escapeHtml(model.codigo)}</p>
        ${qr(model.practica_url)}
        ${link(model.practica_url, model.practica_url, 'share-link')}
      </section>`)
  }
  throw new Error('Vista del formulario desconocida: ' + kind)
}
