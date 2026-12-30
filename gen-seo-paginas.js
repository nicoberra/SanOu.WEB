// Generador de páginas SEO por categoría y por producto para San Ou.
// Lee catalogo-productos.js (fuente única) y escribe /categoria/<slug>.html y /producto/<slug>.html
// + regenera sitemap.xml. Re-ejecutable: sobrescribe.
const fs = require('fs');
const path = require('path');
const ROOT = __dirname;  // corré: node gen-seo-paginas.js (regenera /categoria, /producto y sitemap.xml)

global.window = {};
eval(fs.readFileSync(path.join(ROOT, 'catalogo-productos.js'), 'utf8'));
// + categorías y productos agregados desde el CRM: se leen SOLO los datos (JSON), sin ejecutar el archivo,
// y con la misma limpieza que hace la web (sin < > ` \ y con comillas tipográficas).
(function sumarCatalogoExtra() {
  const f = path.join(ROOT, 'catalogo-extra.js');
  if (!fs.existsSync(f)) return;
  const m = fs.readFileSync(f, 'utf8').match(/window\.SANOU_EXTRA\s*=\s*(\{[\s\S]*?\});\s*\n/);
  if (!m) return;
  let E; try { E = JSON.parse(m[1]); } catch (e) { return; }
  const limpio = v => typeof v === 'string' ? v.replace(/[<>`\\]/g, '').replace(/"/g, '\u2033').replace(/'/g, '\u2019')
    : Array.isArray(v) ? v.map(limpio) : (v && typeof v === 'object') ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, limpio(x)])) : v;
  const C = window.SANOU_CAT_NAMES, P = window.SANOU_PRODUCTOS, okKey = k => /^[a-z0-9-]{1,40}$/.test(String(k));
  (E.categorias || []).forEach(c => { if (c && okKey(c.key) && !C[c.key]) { const o = C.otros; delete C.otros; C[c.key] = limpio(c.nombre); if (o) C.otros = o; } });
  (E.productos || []).forEach(p => { const id = parseInt(p && p.id, 10); if (id > 0 && okKey(p.category) && !P.some(x => x.id === id)) P.push(Object.assign(limpio(p), { id, price: 0, extra: true })); });
  const ED = E.ediciones || {};
  P.forEach(x => { const e = ED[x.id]; if (!e) return; ['category', 'badge', 'desc', 'specs', 'allSpecs'].forEach(k => { if (e[k] === undefined || (k === 'category' && !okKey(e[k]))) return; x[k] = limpio(e[k]); }); });
  const B = (E.borrados || []).map(i => parseInt(i, 10));
  for (let i = P.length - 1; i >= 0; i--) if (B.includes(P[i].id)) P.splice(i, 1);   // sacados de la web: sin página
})();
// Fotos reales (fotos.json, lo mantiene el CRM). Un producto sin fotos no tiene página ni entra al sitemap.
let MAN_FOTOS = {}; try { MAN_FOTOS = JSON.parse(fs.readFileSync(path.join(ROOT, 'fotos.json'), 'utf8')); } catch (e) {}
window.SANOU_PRODUCTOS.forEach(p => { const k = (p.catFolder || p.category) + '/' + (p.folder || p.name); if (MAN_FOTOS[k] && MAN_FOTOS[k].length) p.imgs = MAN_FOTOS[k]; });
const conFotos = p => Array.isArray(p.imgs) ? p.imgs.length > 0 : (p.imgs || 0) > 0;
const PRODS = window.SANOU_PRODUCTOS.filter(conFotos);

const SITE = 'https://sanou.com.ar';
const WA = '5491131751517';

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// Metadatos por categoría (nombre visible, slug con keywords, intro, keywords)
const CATS = {
  pinzas:       { slug: 'crimpadoras-hidraulicas', nombre: 'Crimpadoras / Pinzas hidráulicas', kw: 'crimpadora hidráulica, pinza hidráulica, crimpar cables, terminales de cobre, mm2',
    intro: 'Crimpadoras (pinzas) hidráulicas para indentar y engastar terminales en cables de cobre y aluminio. Elegí el modelo según la sección del cable (mm²): desde 6–50 mm² hasta 500 mm². Importador directo, stock y envíos a todo el país.' },
  dobladoras:   { slug: 'dobladoras-de-cano', nombre: 'Dobladoras de caño', kw: 'dobladora de caño, dobladora de caños hidráulica, curvadora de caño, doblar caño',
    intro: 'Dobladoras de caño hidráulicas y manuales para doblar caños de ½" a 3" sin aplastar el material. Ideales para instalaciones de gas, agua y estructuras. Importador directo con envíos a todo el país.' },
  cortahierro:  { slug: 'cortadoras-de-hierro', nombre: 'Cortadoras de hierro / varilla', kw: 'cortadora de hierro, cortadora de varilla hidráulica, corta hierro, cortar varilla roscada',
    intro: 'Cortadoras de hierro y varilla hidráulicas que cortan barras de acero de hasta Ø22 mm de forma limpia y sin esfuerzo. Corte parejo, sin rebaba. Importador directo, envíos a todo el país.' },
  mordazas:     { slug: 'mordazas-de-torno', nombre: 'Mordazas de torno', kw: 'mordaza de torno, morsa de banco, mordaza K11, mordaza para torno',
    intro: 'Mordazas de torno (morsas) de 80 a 315 mm para sujeción firme en banco y máquinas. Fundición robusta y cierre preciso. Importador directo con stock y envíos a todo el país.' },
  bombas:       { slug: 'bombas-hidraulicas', nombre: 'Bombas hidráulicas', kw: 'bomba hidráulica manual, bomba hidráulica 700 bar, bomba para cilindro hidráulico',
    intro: 'Bombas hidráulicas manuales de alta presión (700 bar) para alimentar cilindros, prensas y herramientas hidráulicas. Importador directo, envíos a todo el país.' },
  sacabocados:  { slug: 'sacabocados-hidraulicos', nombre: 'Sacabocados hidráulicos', kw: 'sacabocados hidráulico, perforadora de chapa, punzonadora de chapa, sacabocado tablero',
    intro: 'Sacabocados hidráulicos para perforar chapa y tableros con agujeros limpios de Ø22 a 114 mm. Rápidos y sin esfuerzo. Importador directo con envíos a todo el país.' },
  cilindros:    { slug: 'cilindros-hidraulicos', nombre: 'Cilindros hidráulicos', kw: 'cilindro hidráulico, gato hidráulico de botella, cilindro 10 20 30 50 100 toneladas',
    intro: 'Cilindros hidráulicos de 10 a 100 toneladas para prensar, levantar y empujar. Compatibles con bombas hidráulicas manuales. Importador directo, envíos a todo el país.' },
  cortadoras:   { slug: 'cortadoras-de-barras-cobre-aluminio', nombre: 'Cortadoras y procesadoras de barras Cu/Al', kw: 'cortadora de barras de cobre, procesadora de barras, cortadora barra aluminio, punzonadora de barras',
    intro: 'Cortadoras y procesadoras hidráulicas de barras de cobre y aluminio para tableros eléctricos: cortan, punzonan y doblan barras colectoras. Importador directo con envíos a todo el país.' },
  extractores:  { slug: 'extractores-hidraulicos', nombre: 'Extractores hidráulicos', kw: 'extractor hidráulico, extractor de rulemanes, extractor de poleas, extractor 3 garras',
    intro: 'Extractores hidráulicos para sacar rulemanes, poleas y engranajes sin dañar las piezas. Fuerza hidráulica controlada. Importador directo, envíos a todo el país.' },
  punzonadoras: { slug: 'punzonadoras-hidraulicas', nombre: 'Punzonadoras hidráulicas', kw: 'punzonadora hidráulica, punzonadora de chapa, perforadora hidráulica, punzonar perfiles',
    intro: 'Punzonadoras hidráulicas para perforar perfiles y chapa de forma rápida y limpia. Ideales para herrería y montaje. Importador directo con envíos a todo el país.' },
  motores:      { slug: 'herramientas-para-vehiculos', nombre: 'Herramientas para vehículos', kw: 'multiplicador de torque, extractor de rulemanes, extractor de rótulas, extractor de inyectores diesel',
    intro: 'Herramientas para vehículos y mecánica pesada: multiplicadores de torque, extractores de rulemanes, rótulas e inyectores. Para talleres y camiones. Importador directo, envíos a todo el país.' },
  otros:        { slug: 'otras-herramientas', nombre: 'Otras herramientas', kw: 'tijera cortacable, soporte para taladro, soporte para amoladora, caja de herramientas, mandril',
    intro: 'Otras herramientas profesionales San Ou: tijeras cortacable, soportes para taladro y amoladora, mandriles y cajas de herramientas. Importador directo con envíos a todo el país.' },
};

// SEO por palabra clave (aprobado por Nicolás el 13/10/2026). Cada categoría tiene UNA palabra
// clave principal (kp) que va en: title (primero, marca al final, ≤60), meta descripción
// (arranca con la kp, 140–155), H1, primer párrafo y un H2. 'nombre' (arriba) queda para
// migas de pan y links del pie.
const SEO_CATS = {
  pinzas:       { kp: 'pinza hidráulica para terminales', h1: 'Pinzas hidráulicas para terminales (crimpadoras)', h2: 'Modelos de pinza hidráulica para terminales',
    title: 'Pinza hidráulica para terminales | Crimpadoras San Ou',
    desc: 'Pinza hidráulica para terminales de cobre y aluminio, de 6 a 500 mm². Elegí la crimpadora según tu cable. Importador directo y envíos a todo el país.',
    intro: 'La pinza hidráulica para terminales (crimpadora) indenta y engasta terminales en cables de cobre y aluminio. Elegí el modelo según la sección del cable (mm²): desde 6–50 mm² hasta 500 mm². Importador directo, stock y envíos a todo el país.' },
  dobladoras:   { kp: 'dobladora de caños hidráulica', h1: 'Dobladoras de caños hidráulicas', h2: 'Modelos de dobladora de caños hidráulica',
    title: 'Dobladora de caños hidráulica de ½ a 3 pulgadas | San Ou',
    desc: 'Dobladora de caños hidráulica y manual para caños de ½ a 3 pulgadas, sin aplastar el material. Importador directo, stock y envíos a todo el país.',
    intro: 'La dobladora de caños hidráulica (y manual) dobla caños de ½" a 3" sin aplastar el material. Ideal para instalaciones de gas, agua y estructuras. Importador directo con envíos a todo el país.' },
  cortahierro:  { kp: 'cortadora de varilla hidráulica', h1: 'Cortadoras de varilla hidráulicas', h2: 'Modelos de cortadora de varilla hidráulica',
    title: 'Cortadora de varilla hidráulica hasta 22 mm | San Ou',
    desc: 'Cortadora de varilla hidráulica para hierro y acero de hasta Ø22 mm: corte limpio, sin rebaba y sin esfuerzo. Consultá stock y envíos a todo el país.',
    intro: 'La cortadora de varilla hidráulica corta hierro y barras de acero de hasta Ø22 mm de forma limpia y sin esfuerzo. Corte parejo, sin rebaba. Importador directo, envíos a todo el país.' },
  mordazas:     { kp: 'morsa para torno', h1: 'Morsas para torno', h2: 'Modelos de morsa para torno',
    title: 'Morsa para torno de 80 a 315 mm | San Ou',
    desc: 'Morsa para torno y banco de 80 a 315 mm: fundición robusta y cierre preciso para sujetar firme. Importador directo, stock y envíos a todo el país.',
    intro: 'La morsa para torno (mordaza de torno) de 80 a 315 mm sujeta firme en banco y máquinas. Fundición robusta y cierre preciso. Importador directo con stock y envíos a todo el país.' },
  bombas:       { kp: 'bomba hidráulica manual', h1: 'Bombas hidráulicas manuales', h2: 'Modelos de bomba hidráulica manual',
    title: 'Bomba hidráulica manual de 700 bar | San Ou',
    desc: 'Bomba hidráulica manual de alta presión (700 bar) para cilindros, prensas y herramientas hidráulicas. Importador directo, stock y envíos a todo el país.',
    intro: 'La bomba hidráulica manual de alta presión (700 bar) alimenta cilindros, prensas y herramientas hidráulicas. Importador directo, envíos a todo el país.' },
  sacabocados:  { kp: 'sacabocados hidráulico', h1: 'Sacabocados hidráulicos', h2: 'Modelos de sacabocados hidráulico',
    title: 'Sacabocados hidráulico para chapa y tableros | San Ou',
    desc: 'Sacabocados hidráulico para perforar chapa y tableros eléctricos con agujeros limpios de Ø22 a 114 mm. Importador directo y envíos a todo el país.',
    intro: 'El sacabocados hidráulico perfora chapa y tableros eléctricos con agujeros limpios de Ø22 a 114 mm. Rápido y sin esfuerzo. Importador directo con envíos a todo el país.' },
  cilindros:    { kp: 'cilindro hidráulico', h1: 'Cilindros hidráulicos', h2: 'Modelos de cilindro hidráulico de 10 a 100 toneladas',
    title: 'Cilindro hidráulico de 10 a 100 toneladas | San Ou',
    desc: 'Cilindro hidráulico de 10 a 100 toneladas para prensar, levantar y empujar. Compatible con bombas manuales. Consultá stock y envíos a todo el país.',
    intro: 'El cilindro hidráulico de 10 a 100 toneladas sirve para prensar, levantar y empujar. Compatible con bombas hidráulicas manuales. Importador directo, envíos a todo el país.' },
  cortadoras:   { kp: 'cortadora de barras de cobre', h1: 'Cortadoras de barras de cobre y aluminio', h2: 'Modelos de cortadora de barras de cobre',
    title: 'Cortadora de barras de cobre y aluminio | San Ou',
    desc: 'Cortadora de barras de cobre y aluminio hidráulica para tableros: corta, punzona y dobla barras colectoras. Importador directo, envíos a todo el país.',
    intro: 'La cortadora de barras de cobre y aluminio hidráulica (procesadora) corta, punzona y dobla barras colectoras para tableros eléctricos. Importador directo con envíos a todo el país.' },
  extractores:  { kp: 'extractor hidráulico', h1: 'Extractores hidráulicos', h2: 'Modelos de extractor hidráulico',
    title: 'Extractor hidráulico de rulemanes y poleas | San Ou',
    desc: 'Extractor hidráulico para sacar rulemanes, poleas y engranajes sin dañar las piezas. Fuerza controlada. Importador directo y envíos a todo el país.',
    intro: 'El extractor hidráulico saca rulemanes, poleas y engranajes sin dañar las piezas, con fuerza hidráulica controlada. Importador directo, envíos a todo el país.' },
  punzonadoras: { kp: 'punzonadora hidráulica', h1: 'Punzonadoras hidráulicas', h2: 'Modelos de punzonadora hidráulica',
    title: 'Punzonadora hidráulica para perfiles y chapa | San Ou',
    desc: 'Punzonadora hidráulica para perforar perfiles, planchuelas y chapa de forma rápida y limpia. Ideal para herrería. Consultá stock y envíos al país.',
    intro: 'La punzonadora hidráulica perfora perfiles, planchuelas y chapa de forma rápida y limpia. Ideal para herrería y montaje. Importador directo con envíos a todo el país.' },
  motores:      { kp: 'herramientas para taller mecánico', h1: 'Herramientas para taller mecánico', h2: 'Herramientas para taller mecánico y camiones',
    title: 'Herramientas para taller mecánico y camiones | San Ou',
    desc: 'Herramientas para taller mecánico y camiones: multiplicadores de torque, extractores de rulemanes, rótulas e inyectores. Envíos a todo el país.',
    intro: 'Herramientas para taller mecánico y mecánica pesada: multiplicadores de torque, extractores de rulemanes, rótulas e inyectores. Para talleres y camiones. Importador directo, envíos a todo el país.' },
  otros:        { kp: 'herramientas profesionales', h1: 'Herramientas profesionales', h2: 'Más herramientas profesionales San Ou',
    title: 'Herramientas profesionales: tijeras y soportes | San Ou',
    desc: 'Herramientas profesionales San Ou: tijeras cortacable, soportes para taladro y amoladora, mandriles y cajas de herramientas. Envíos a todo el país.',
    intro: 'Herramientas profesionales San Ou: tijeras cortacable, soportes para taladro y amoladora, mandriles y cajas de herramientas. Importador directo con envíos a todo el país.' },
};

// Recorta en el último espacio antes de 'max' (para no cortar palabras a la mitad).
const cortar = (s, max) => { s = String(s).replace(/\s+/g, ' ').trim(); if (s.length <= max) return s; const c = s.slice(0, max - 1); return c.slice(0, c.lastIndexOf(' ')).replace(/[,;:.\-–—]+$/, '') + '…'; };

// Precios REALES del Sheet publicado (el mismo CSV que usa la tienda). Si no hay internet o no
// hay precio, el producto queda sin 'price' en el JSON-LD (nunca se inventa); precio-seo.js
// igual lo completa en vivo al abrir la página.
const PRICES_CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vTtIfGdbPDoIrVhs0zQPEB_wu_rMGz5280eSTygqqTKpjqaFpcZLWN0fSet_4wKgzcZNNEuk2PfK-i0/pub?output=csv';
const EXEC_URL = 'https://script.google.com/macros/s/AKfycbxMW0TTu37oiDySEaGgF--ZLXoz3JNEWhoHvzGViQ4vVQMJGX5AeIi-9C4IcY1Uc1P2/exec';
const PRECIOS = {};
// Precio ya escrito en el HTML (lo ven Google y quien entra sin JavaScript); precio-seo.js lo actualiza en vivo.
const pesos = n => '$' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
function precioFichaHTML(pr) {
  if (!pr || !(pr.precio > 0)) return '<span class="seo-precio-lbl">Precio</span><span class="seo-precio-consultar">Consultá el precio</span>';
  return '<span class="seo-precio-lbl">Precio</span><span class="seo-precio-now">' + pesos(pr.precio) + '</span>'
    + (pr.transfer > 0 && pr.transfer < pr.precio ? '<span class="seo-precio-transfer">Con transferencia <b>' + pesos(pr.transfer) + '</b> · ahorrás ' + pesos(pr.precio - pr.transfer) + '</span>' : '')
    + (pr.sinStock ? '<span class="seo-precio-stock out">Sin stock · Reservalo: entrega en 20 días</span>' : '<span class="seo-precio-stock ok">En stock · envío a todo el país</span>');
}
function precioTarjetaHTML(p) {
  const pr = PRECIOS[String(p.sheetName || p.name).trim().toLowerCase()];
  const attr = 'data-sheet="' + esc(p.sheetName || p.name) + '"';
  if (!pr || !(pr.precio > 0)) return '<div class="seo-cat-precio" ' + attr + '><span class="seo-cat-precio-cargando"></span></div>';
  return '<div class="seo-cat-precio cargado" ' + attr + '><span class="seo-cat-precio-now">' + pesos(pr.precio) + '</span>'
    + (pr.transfer > 0 && pr.transfer < pr.precio ? '<span class="seo-cat-precio-tr">Transferencia <b>' + pesos(pr.transfer) + '</b></span>' : '') + '</div>';
}

function parseLineaCSV(line) {
  const out = []; let cur = '', inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else inQ = false; } else cur += c; }
    else if (c === '"') inQ = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur); return out;
}
async function cargarPrecios() {
  try {
    // Primero el backend (acción "catalogo", sin columnas internas); si no responde, el CSV publicado.
    let text = '';
    try {
      const rb = await fetch(EXEC_URL + '?action=catalogo&tab=Clientes', { signal: AbortSignal.timeout(15000) });
      const j = await rb.json();
      if (j && j.ok && j.csv) text = j.csv;
    } catch (e) {}
    if (!text) { const r = await fetch(PRICES_CSV_URL, { signal: AbortSignal.timeout(15000) }); text = await r.text(); }
    text.trim().split('\n').slice(1).forEach(row => {
      const f = parseLineaCSV(row.replace(/\r$/, ''));
      const nombre = (f[0] || '').trim().toLowerCase();
      const precio = parseInt(String(f[1] || '').replace(/[^\d]/g, ''), 10) || 0;
      const stock = (f[2] || '').trim().toLowerCase();
      // Planilla = precio con transferencia; el price para Google es el precio normal (+10%, a la centena).
      // Igual que la tienda: sin precio en la planilla pero con precio de Mercado Libre → el de ML es el normal y transferencia = ML / 1,10.
      const ml = parseInt(String(f[3] || '').replace(/[^\d]/g, ''), 10) || 0;
      const lista = precio > 0 ? Math.round(precio * 1.10 / 100) * 100 : ml;
      const transfer = precio > 0 ? precio : (ml > 0 ? Math.round(ml / 1.10 / 100) * 100 : 0);
      if (nombre) PRECIOS[nombre] = { precio: lista, transfer, sinStock: stock === 'false' || stock === 'no' };
    });
  } catch (e) { console.warn('Sin precios del Sheet (se generan sin price):', e.message); }
}

function getImgs(p) {
  if (!p.imgs || p.imgs === 0) return [];
  const catFolder = p.catFolder || p.category;
  const folder = p.folder || p.name;
  if (Array.isArray(p.imgs)) return p.imgs.map(f => `productos/${catFolder}/${folder}/${f}`);
  const ext = p.ext || 'jpg';
  return Array.from({ length: p.imgs }, (_, i) => `productos/${catFolder}/${folder}/${i + 1}.${ext}`);
}
const imgAbs = p => { const i = getImgs(p); return i.length ? SITE + '/' + i[0].split('/').map(encodeURIComponent).join('/') : SITE + '/sticker.png'; };
const imgRoot = p => { const i = getImgs(p); return i.length ? '/' + i[0].split('/').map(encodeURIComponent).join('/') : '/sticker.png'; };

const prodSlug = p => p.slugSeo || (slug(p.name) + '-' + p.id); // único: nombre + id (slugSeo conserva la URL si se renombra)
const prodUrl = p => `${SITE}/producto/${prodSlug(p)}.html`;
// Categorías creadas desde el CRM (ej. Repuestos): textos genéricos a partir del nombre ('otros' queda última).
Object.keys(window.SANOU_CAT_NAMES || {}).forEach(key => {
  if (CATS[key] || !PRODS.some(p => p.category === key)) return;   // sin productos con foto: sin página
  const nombre = String(window.SANOU_CAT_NAMES[key]);
  const intro = `${nombre} San Ou para herramientas hidráulicas. Importador directo, stock y envíos a todo el país.`;
  const otros = CATS.otros; delete CATS.otros;
  CATS[key] = { slug: slug(nombre), nombre, kw: nombre.toLowerCase(), intro };
  if (otros) CATS.otros = otros;
  if (!SEO_CATS[key]) SEO_CATS[key] = { kp: nombre.toLowerCase(), h1: nombre, h2: `Modelos de ${nombre.toLowerCase()}`,
    title: `${nombre} para herramientas hidráulicas | San Ou`.slice(0, 60),
    desc: `${nombre} para herramientas hidráulicas San Ou. Importador directo, stock y envíos a todo el país.`, intro };
});
const catUrl = key =>`${SITE}/categoria/${CATS[key].slug}.html`;

// ── Head común ──
function head(opts) {
  return `<!DOCTYPE html>
<html lang="es">
<head>
    <script async src="https://www.googletagmanager.com/gtag/js?id=G-VLTJZZW8JF"></script>
    <script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','G-VLTJZZW8JF',{allow_google_signals:false,allow_ad_personalization_signals:false});</script>
    <script src="/meta-pixel.js?v=20261215c"></script>
    <script src="/medicion.js?v=20261215b"></script>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link rel="icon" type="image/png" href="/tuerca-icon.png">
    <link rel="apple-touch-icon" href="/tuerca-icon.png">
    <title>${esc(opts.title)}</title>
    <meta name="description" content="${esc(opts.desc)}">
    <meta name="keywords" content="${esc(opts.kw)}">
    <meta name="robots" content="index, follow">
    <link rel="canonical" href="${esc(opts.url)}">
    <meta property="og:title" content="${esc(opts.title)}">
    <meta property="og:description" content="${esc(opts.desc)}">
    <meta property="og:image" content="${esc(opts.image)}">
    <meta property="og:url" content="${esc(opts.url)}">
    <meta property="og:type" content="${opts.ogType || 'website'}">
    <meta property="og:locale" content="es_AR">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700;800;900&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.0/css/all.min.css">
    <link rel="stylesheet" href="/styles.css?v=20261229a">
    <link rel="stylesheet" href="/seo-paginas.css?v=20261229a">
    ${opts.jsonld.map(j => `<script type="application/ld+json"${j['@type'] === 'Product' ? ' id="ld-product"' : ''}>\n${JSON.stringify(j, null, 2).replace(/</g, '\\u003c')}\n</script>`).join('\n    ')}
</head>`;
}

function header() {
  return `<body>
    <div class="top-bar">
        <img src="/camion_amarillo.webp" alt="Camión de envíos San Ou" class="topbar-truck">
        🚚 Envíos a todo el país &nbsp;|&nbsp; <a class="topbar-grupo" href="https://chat.whatsapp.com/IDPhIsjDI1319xKoThG5JD" target="_blank" rel="noopener" onclick="(window.dataLayer=window.dataLayer||[]).push({event:'unirse_grupo_whatsapp'})">📲 Sumate a nuestro grupo de WhatsApp</a> &nbsp;|&nbsp; 🔧 Herramientas profesionales
    </div>
    <header class="header">
        <div class="container">
            <a href="/index.html" class="logo-img-link"><img src="/sticker.webp" alt="San Ou" class="header-logo"></a>
            <nav class="nav">
                <a href="/index.html#inicio" class="nav-link">Inicio</a>
                <a href="/index.html#productos" class="nav-link">Productos</a>
                <a href="/mayorista.html" class="nav-link">Mayorista</a>
                <a href="/index.html#contacto" class="nav-link">Contacto</a>
            </nav>
            <div class="header-right">
                <div class="social-icons">
                    <a href="https://wa.me/${WA}" target="_blank" class="social-icon si-wa"><i class="fab fa-whatsapp"></i></a>
                    <a href="https://www.instagram.com/sanou.arg" target="_blank" class="social-icon si-ig"><i class="fab fa-instagram"></i></a>
                    <a href="https://www.facebook.com/profile.php?id=61578990548942" target="_blank" class="social-icon si-fb"><i class="fab fa-facebook-f"></i></a>
                </div>
            </div>
        </div>
    </header>`;
}

function footerCategorias(actual) {
  const links = Object.keys(CATS).map(k =>
    `<a href="${catUrl(k).replace(SITE, '')}"${k === actual ? ' class="seo-cat-actual"' : ''}>${esc(CATS[k].nombre)}</a>`).join('\n                ');
  return `
    <!-- GRUPO DE WHATSAPP (pedido de Nicolás 18/12: que entre gente al grupo) -->
    <section class="grupo-wa">
        <div class="container">
            <a class="grupo-wa-card" href="https://chat.whatsapp.com/IDPhIsjDI1319xKoThG5JD" target="_blank" rel="noopener" onclick="(window.dataLayer=window.dataLayer||[]).push({event:'unirse_grupo_whatsapp'})">
                <i class="fab fa-whatsapp" aria-hidden="true"></i>
                <span class="grupo-wa-txt"><strong>Sumate al grupo de WhatsApp de San Ou</strong>
                <small>Todos los días publicamos herramientas con foto y precio. Entrás con un toque.</small></span>
                <span class="grupo-wa-btn">Unirme</span>
            </a>
        </div>
    </section>
    <section class="seo-otras-cats">
        <div class="container">
            <h2>Todas las categorías</h2>
            <nav class="seo-cat-links">
                ${links}
            </nav>
        </div>
    </section>
    <footer class="footer">
        <div class="container">
            <p class="seo-footer-line">San Ou — Herramientas hidráulicas. Importador directo, más de 12 años. Envíos a todo el país.</p>
            <div class="seo-footer-botones">
                <a href="/index.html" class="seo-btn-sec"><i class="fas fa-store"></i> Ir a la tienda</a>
                <a href="https://wa.me/${WA}" target="_blank" class="seo-btn-wa"><i class="fab fa-whatsapp"></i> Consultar por WhatsApp</a>
            </div>
        </div>
    <nav class="pie-legal" aria-label="Información legal" style="max-width:1100px;margin:0 auto;padding:18px 16px 26px;display:flex;flex-wrap:wrap;justify-content:center;gap:8px 18px;font:500 13px/1.4 Inter,system-ui,sans-serif;text-align:center">
        <a href="/terminos.html" style="color:#9aa0a6;text-decoration:none">Términos y Condiciones</a>
        <a href="/privacidad.html" style="color:#9aa0a6;text-decoration:none">Política de Privacidad</a>
        <a href="/envios.html" style="color:#9aa0a6;text-decoration:none">Envíos y Garantía</a>
        <a href="/arrepentimiento.html" style="color:#FFD700;font-weight:700;text-decoration:underline">Botón de arrepentimiento</a>
    </nav>
    </footer>
</body>
</html>`;
}

// ── Página de PRODUCTO ──
function paginaProducto(p) {
  const cat = CATS[p.category] || CATS.otros;
  const url = prodUrl(p);
  const img = imgAbs(p);
  const desc = (p.desc || `${p.name} — herramienta hidráulica profesional San Ou.`).slice(0, 300);
  // Meta descripción: arranca con el nombre del producto (tipo + modelo = palabra clave) y cierra
  // con un llamado a la acción; 140–155 caracteres.
  const cta = ' Consultá stock y envíos a todo el país.';
  let metaDesc = cortar(`${p.name}: ${desc}`, 155 - cta.length) + cta;
  if (metaDesc.length < 140) metaDesc = cortar(`${p.name}: ${desc} Importador directo.`, 155 - cta.length) + cta;
  if (metaDesc.length < 140) { const cta2 = ' Consultá stock, precio y envíos a todo el país.'; metaDesc = cortar(`${p.name}: ${desc}`, 155 - cta2.length) + cta2; }
  // Title: palabra clave primero, marca al final, ≤60 caracteres (la característica solo si entra).
  const conBadge = `${p.name} — ${p.badge || ''} | San Ou`;
  const title = (p.badge && conBadge.length <= 60) ? conBadge : cortar(p.name, 51) + ' | San Ou';
  const kw = `${p.name}, ${cat.kw}`;
  const specs = (p.allSpecs && p.allSpecs.length ? p.allSpecs : (p.specs || []));
  const pr = PRECIOS[String(p.sheetName || p.name).trim().toLowerCase()];
  const sinStock = pr ? pr.sinStock : p.inStock === false;

  const jsonld = [
    {
      '@context': 'https://schema.org', '@type': 'Product',
      name: p.name, image: [img], description: desc,
      sku: 'SANOU-' + p.id,
      brand: { '@type': 'Brand', name: 'San Ou' },
      category: cat.nombre,
      ...(p.badge ? { additionalProperty: [{ '@type': 'PropertyValue', name: 'Característica', value: p.badge }] } : {}),
      offers: { '@type': 'Offer', ...(pr && pr.precio > 0 ? { price: String(pr.precio) } : {}), priceCurrency: 'ARS',
        availability: sinStock ? 'https://schema.org/BackOrder' : 'https://schema.org/InStock', url, itemCondition: 'https://schema.org/NewCondition', seller: { '@type': 'Organization', name: 'San Ou' } }
    },
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Inicio', item: SITE + '/' },
        { '@type': 'ListItem', position: 2, name: cat.nombre, item: catUrl(p.category) },
        { '@type': 'ListItem', position: 3, name: p.name, item: url }
      ]
    }
  ];

  const specsHTML = specs.length ? `
                <h2>Especificaciones: ${esc(p.name)}</h2>
                <div class="guia-table-wrap">
                    <table class="guia-table">
                        <tbody>
                            ${specs.map(s => `<tr><td>${esc(s.l)}</td><td>${esc(s.v)}</td></tr>`).join('\n                            ')}
                        </tbody>
                    </table>
                </div>` : '';

  // relacionados: hasta 6 de la misma categoría
  const rel = PRODS.filter(x => x.category === p.category && x.id !== p.id).slice(0, 6);
  const relHTML = rel.length ? `
                <h2>Más de ${esc(cat.nombre)}</h2>
                <div class="seo-rel-grid">
                    ${rel.map(r => `<a class="seo-rel-card" href="/producto/${prodSlug(r)}.html">
                        <div class="seo-rel-img"><img src="${imgRoot(r)}" alt="${esc(r.name)}" loading="lazy"></div>
                        <span>${esc(r.name)}</span>
                    </a>`).join('\n                    ')}
                </div>` : '';

  const waTxt = encodeURIComponent('Hola San Ou! Quiero consultar por: ' + p.name);

  return head({ title, desc: metaDesc, kw, url, image: img, ogType: 'product', jsonld })
    + header() + `
    <main class="seo-page">
        <div class="container">
            <nav class="seo-breadcrumb">
                <a href="/index.html">Inicio</a> <i class="fas fa-angle-right"></i>
                <a href="/categoria/${cat.slug}.html">${esc(cat.nombre)}</a> <i class="fas fa-angle-right"></i>
                <span>${esc(p.name)}</span>
            </nav>
            <article class="seo-producto">
                <div class="seo-prod-media"><img src="${imgRoot(p)}" alt="${esc(p.name)} — ${esc(seoCat(p.category).kp)} San Ou"></div>
                <div class="seo-prod-info">
                    ${p.badge ? `<span class="seo-badge">${esc(p.badge)}</span>` : ''}
                    <h1>${esc(p.name)}</h1>
                    <p class="seo-lead">${esc(desc)}</p>
                    <div class="seo-precio" id="precioVivo" data-sheet="${esc(p.sheetName || p.name)}">
                        ${precioFichaHTML(pr)}
                    </div>
                    <div class="seo-prod-cta">
                        <a class="seo-btn-primary" href="/index.html#producto-${p.id}"><i class="fas fa-store"></i> Ver y comprar en la tienda</a>
                        <a class="seo-btn-wa" href="https://wa.me/${WA}?text=${waTxt}" target="_blank"><i class="fab fa-whatsapp"></i> Consultar por WhatsApp</a>
                    </div>
                    <ul class="seo-compra">
                        <li><i class="fas fa-credit-card"></i><span><b>Pagá como quieras:</b> Mercado Pago (tarjeta, débito, cuotas o dinero en cuenta) o transferencia con precio especial.</span></li>
                        <li><i class="fas fa-truck"></i><span><b>Envíos a todo el país:</b> CABA $5.500 · GBA desde $7.000 · Interior por Vía Cargo.</span></li>
                        <li><i class="fas fa-warehouse"></i><span><b>Retiro sin cargo</b> en nuestro depósito (Versalles, CABA), lunes a viernes de 9 a 16:30.</span></li>
                        <li><i class="fas fa-shield-halved"></i><span><b>Garantía por desperfectos de fábrica:</b> no cubre daños por mal uso, golpes o sobrecarga (en esos casos no hay cambio ni reembolso). <a href="/envios.html">Envíos y garantía</a></span></li>
                    </ul>
                </div>
            </article>
            ${specsHTML}
            ${relHTML}
        </div>
    </main>
    <script src="/catalogo-fuente.js" defer></script>
    <script src="/precio-seo.js?v=20261118c" defer></script>` + footerCategorias(p.category);
}

// ── Página de CATEGORÍA ──
const seoCat = key => SEO_CATS[key] || SEO_CATS.otros;
// Preguntas frecuentes por categoría (datos del catálogo: rangos y modelos reales). [pregunta, respuesta, [productos a linkear]]
const FAQ_GENERALES = [
  ['¿Hacen envíos? ¿Puedo retirar?', 'Sí. Capital (CABA) $5.500 y GBA desde $7.000, con tarifa fija según la zona; al interior enviamos por Vía Cargo con costo a coordinar. También podés retirar sin cargo en nuestro depósito de Versalles (CABA), de lunes a viernes de 9 a 16:30.', []],
  ['¿Cómo pago?', 'Comprás desde la web con Mercado Pago (tarjeta, débito, cuotas o dinero en cuenta) o por transferencia, que tiene precio especial. Si preferís, consultanos antes por WhatsApp.', []],
];
const FAQ_CAT = {
  pinzas: [
    ['¿Qué pinza hidráulica necesito para un cable de 95 mm²?', 'Para 95 mm² sirve la HHY-120A (10–120 mm²). Si además vas a crimpar secciones más grandes, la HHY-300A llega hasta 300 mm².', ['Pinza Hidráulica HHY-120A', 'Pinza Hidráulica HHY-300A']],
    ['¿Cómo elijo el modelo según la sección del cable?', 'Fijate el rango en mm² de cada modelo: HHYJ-50 (6–50), HHY-70A (6–70), HHY-120A (10–120), HHY-300A (16–300), HHY-400A (16–400) y HHY-500 con bomba (16–500). Elegí uno que cubra la sección más grande que uses.', ['Pinza Hidráulica HHYJ-50', 'Pinza Hidráulica HHY-70A 6-70 mm²', 'Pinza Hidráulica HHY-400A', 'Pinza Hidráulica HHY-500 + Bomba']],
    ['¿Qué diferencia hay entre una pinza manual y una hidráulica?', 'La hidráulica hace la fuerza por vos: con poco esfuerzo deja la terminal firme y pareja, algo que en secciones grandes no se logra con una pinza mecánica. Por eso se usa en instalaciones eléctricas e industriales.', []],
    ['¿Cómo se crimpa una terminal?', 'Tenemos una guía paso a paso en la web: <a href="/guia-como-crimpar-cables.html">cómo crimpar cables</a>, y otra para <a href="/guia-crimpadoras-hidraulicas.html">elegir la crimpadora</a>.', []],
  ],
  dobladoras: [
    ['¿Qué dobladora necesito según el diámetro del caño?', 'HHW-2J y HHW-2 doblan caños de 1/2" a 2"; la HHW-3J llega hasta 3". Para caños chicos de 10 a 25 mm está la HHW-25S manual.', ['Dobladora de Caños HHW-2J', 'Dobladora de Caños HHW-3J', 'Dobladora de Caños Manual HHW-25S']],
    ['¿Manual o hidráulica?', 'La manual sirve para diámetros chicos y trabajos ocasionales. Para caños grandes o mucho volumen conviene la hidráulica, que dobla sin esfuerzo.', ['Dobladora de Caños Manual HHW-2']],
  ],
  cortahierro: [
    ['¿Qué diámetro de hierro corta cada cortadora?', 'La HHG-16 corta hasta Ø16 mm y la HHG-22 de Ø4 a 22 mm.', ['Cortadora Hidráulica HHG-16', 'Cortadora Hidráulica HHG-22']],
    ['¿Tienen cuchillas de repuesto?', 'Sí, para la HHG-22 vendemos el juego de cuchillas por separado.', ['Juego de Cuchillas para Cortadora de Barras HHG-22']],
  ],
  sacabocados: [
    ['¿Qué sacabocados necesito según el agujero?', 'El HHK-8 y el HHK-8C perforan de Ø22 a 60 mm; el HHK-15, de Ø63 a 114 mm.', ['Sacabocados Hidráulico HHK-8', 'Sacabocados Hidráulico HHK-15']],
    ['¿Venden matrices sueltas?', 'Sí: el juego de matrices de 22 a 60 mm y matrices individuales para el HHK-8.', ['Juego de Matrices 22 a 60 mm para Sacabocados HHK-8']],
  ],
  cilindros: [
    ['¿Qué capacidad de cilindro necesito?', 'Hay de 10, 20, 30, 50 y 100 toneladas (HHYG-10D a HHYG-100D). Elegí uno con margen sobre la fuerza que vas a aplicar.', ['Cilindro Hidráulico HHYG-10D', 'Cilindro Hidráulico HHYG-50D', 'Cilindro Hidráulico HHYG-100D']],
    ['¿Con qué bomba los uso?', 'Funcionan con la bomba hidráulica manual HHB-700 (700 bar).', ['Bomba Hidráulica Manual HHB-700']],
  ],
  bombas: [
    ['¿Para qué sirve la bomba HHB-700?', 'Es una bomba manual de 700 bar para alimentar cilindros y herramientas hidráulicas de cabezal separado.', ['Bomba Hidráulica Manual HHB-700', 'Cilindro Hidráulico HHYG-20D']],
  ],
};
function faqCatHTML(key) {
  const items = (FAQ_CAT[key] || []).concat(FAQ_GENERALES);
  const link = n => { const p = PRODS.find(x => x.name === n); return p ? `<a href="/producto/${prodSlug(p)}.html">${esc(p.name)}</a>` : ''; };
  const html = items.map(([q, a, ps]) => {
    const ls = ps.map(link).filter(Boolean);
    return `<details class="seo-faq-item"><summary>${esc(q)}</summary><p>${a}${ls.length ? ' Ver: ' + ls.join(', ') + '.' : ''}</p></details>`;
  }).join('\n                ');
  const ld = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: items.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a.replace(/<[^>]+>/g, '') } })) };
  return { html: `<section class="seo-cat-faq"><h2>Preguntas frecuentes</h2>\n                ${html}\n            </section>`, ld };
}

function paginaCategoria(key) {
  const cat = CATS[key];
  const seo = seoCat(key);
  const url = catUrl(key);
  const prods = PRODS.filter(p => p.category === key);
  const enStock = prods.filter(p => p.inStock !== false);
  const sinStock = prods.filter(p => p.inStock === false);
  const ordenados = enStock.concat(sinStock);
  const img = prods.length ? imgAbs(prods[0]) : SITE + '/sticker.png';
  const metaDesc = seo.desc;

  const jsonld = [
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Inicio', item: SITE + '/' },
        { '@type': 'ListItem', position: 2, name: cat.nombre, item: url }
      ]
    },
    {
      '@context': 'https://schema.org', '@type': 'ItemList',
      name: cat.nombre,
      itemListElement: ordenados.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.name, url: prodUrl(p) }))
    }
  ];
  const faq = faqCatHTML(key);
  jsonld.push(faq.ld);

  const cards = ordenados.map(p => `<a class="seo-cat-card" href="/producto/${prodSlug(p)}.html">
                    <div class="seo-cat-card-img"><img src="${imgRoot(p)}" alt="${esc(p.name)} — ${esc(seo.kp)}" loading="lazy">${p.inStock === false ? '<span class="seo-chip-out">Reserva 20 días</span>' : ''}</div>
                    <div class="seo-cat-card-body">
                        <h3>${esc(p.name)}</h3>
                        ${p.badge ? `<span class="seo-badge sm">${esc(p.badge)}</span>` : ''}
                        ${p.desc ? `<p>${esc(p.desc.slice(0, 110))}${p.desc.length > 110 ? '…' : ''}</p>` : ''}
                        ${precioTarjetaHTML(p)}
                        <span class="seo-ver">Ver producto <i class="fas fa-angle-right"></i></span>
                    </div>
                </a>`).join('\n                ');

  return head({ title: seo.title, desc: metaDesc, kw: seo.kp + ', ' + cat.kw, url, image: img, ogType: 'website', jsonld })
    + header() + `
    <main class="seo-page">
        <div class="container">
            <nav class="seo-breadcrumb">
                <a href="/index.html">Inicio</a> <i class="fas fa-angle-right"></i>
                <span>${esc(cat.nombre)}</span>
            </nav>
            <header class="seo-cat-head">
                <span class="seo-tag">Categoría</span>
                <h1>${esc(seo.h1)}</h1>
                <p class="seo-lead">${esc(seo.intro)}</p>
            </header>
            <h2 class="seo-cat-h2">${esc(seo.h2)}</h2>
            <div class="seo-cat-grid">
                ${cards}
            </div>
            ${faq.html}
        </div>
    </main>
    <script src="/catalogo-fuente.js" defer></script>
    <script src="/precio-seo.js?v=20261118c" defer></script>` + footerCategorias(key);
}

// ── Escribir archivos ──
(async () => {
await cargarPrecios();
const dirCat = path.join(ROOT, 'categoria');
const dirProd = path.join(ROOT, 'producto');
fs.mkdirSync(dirCat, { recursive: true });
fs.mkdirSync(dirProd, { recursive: true });

const urls = [];
Object.keys(CATS).forEach(k => {
  const html = paginaCategoria(k);
  fs.writeFileSync(path.join(dirCat, CATS[k].slug + '.html'), html, 'utf8');
  urls.push({ loc: catUrl(k), pri: '0.8', freq: 'weekly' });
});
let nProd = 0;
PRODS.forEach(p => {
  const html = paginaProducto(p);
  fs.writeFileSync(path.join(dirProd, prodSlug(p) + '.html'), html, 'utf8');
  urls.push({ loc: prodUrl(p), pri: '0.7', freq: 'weekly' });
  nProd++;
});

// ── sitemap.xml ──
const hoy = new Date().toISOString().slice(0, 10);
const fijas = [
  { loc: SITE + '/', pri: '1.0', freq: 'weekly' },
  // mayorista.html no va: tiene noindex a propósito (la lista se comparte por link).
  { loc: SITE + '/mayoristas.html', pri: '0.6', freq: 'monthly' },
  { loc: SITE + '/guia-crimpadoras-hidraulicas.html', pri: '0.7', freq: 'monthly' },
  { loc: SITE + '/guia-como-crimpar-cables.html', pri: '0.7', freq: 'monthly' },
  { loc: SITE + '/envios.html', pri: '0.5', freq: 'yearly' },
  { loc: SITE + '/terminos.html', pri: '0.3', freq: 'yearly' },
  { loc: SITE + '/arrepentimiento.html', pri: '0.3', freq: 'yearly' },
  { loc: SITE + '/privacidad.html', pri: '0.3', freq: 'yearly' },
];
const all = fijas.concat(urls);
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${all.map(u => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${hoy}</lastmod>
    <changefreq>${u.freq}</changefreq>
    <priority>${u.pri}</priority>
  </url>`).join('\n')}
</urlset>
`;
fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), xml, 'utf8');

// Lista de recortes PNG que existen (recortes/lista.json): la tienda solo pide los que están,
// así no hay pedidos 404 por productos sin recorte. Se regenera sola con el workflow.
try {
  const recs = fs.readdirSync(path.join(ROOT, 'recortes')).filter(f => /\.png$/i.test(f)).map(f => f.replace(/\.png$/i, '')).sort();
  fs.writeFileSync(path.join(ROOT, 'recortes', 'lista.json'), JSON.stringify(recs), 'utf8');
} catch (e) { console.warn('recortes/lista.json:', e.message); }

console.log('Categorías:', Object.keys(CATS).length, '| Productos:', nProd, '| con precio real:', Object.keys(PRECIOS).length ? PRODS.filter(p => (PRECIOS[String(p.sheetName || p.name).trim().toLowerCase()] || {}).precio > 0).length : 0, '| URLs en sitemap:', all.length);
})();
