const crypto = require('crypto');
// Pruebas del backend real (apps-script-crm.gs) contra planillas SIMULADAS en memoria.
// No toca Google, ni la planilla real, ni Telegram, ni GitHub: todos los servicios están falsificados.
// Uso: node tests/test-gs.js
// El .gs no está en el repo (está en .gitignore): si no existe (por ejemplo en GitHub Actions), se saltea.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const GS = process.env.GS_PATH || path.join(__dirname, '..', 'apps-script-crm.gs');
if (!fs.existsSync(GS)) { console.log('SKIP test-gs: apps-script-crm.gs no está (normal en CI: el .gs no se versiona).'); process.exit(0); }

// ── Simulación de Google Sheets ──
class Rango {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  getValues() { const out = []; for (let i = 0; i < this.nr; i++) { const fila = this.sh.rows[this.r - 1 + i] || []; const o = []; for (let j = 0; j < this.nc; j++) { const v = fila[this.c - 1 + j]; o.push(v === undefined ? '' : v); } out.push(o); } return out; }
  getDisplayValues() { return this.getValues().map(f => f.map(v => v === true ? 'TRUE' : v === false ? 'FALSE' : String(v))); }
  getValue() { return this.getValues()[0][0]; }
  setValue(v) { const i = this.r - 1; while (this.sh.rows.length <= i) this.sh.rows.push([]); this.sh.rows[i][this.c - 1] = v; return this; }
  setValues(m) { m.forEach((f, i) => f.forEach((v, j) => new Rango(this.sh, this.r + i, this.c + j, 1, 1).setValue(v))); return this; }
  setFontWeight() { return this; }
}
class Hoja {
  constructor(nombre, rows, id) { this.nombre = nombre; this.rows = rows || []; this.id = id || 0; }
  getName() { return this.nombre; }
  getSheetId() { return this.id; }
  getLastRow() { return this.rows.length; }
  getLastColumn() { return this.rows.reduce((m, f) => Math.max(m, f.length), 0); }
  getDataRange() { return new Rango(this, 1, 1, this.getLastRow(), Math.max(this.getLastColumn(), 1)); }
  getRange(r, c, nr, nc) { return new Rango(this, r, c, nr || 1, nc || 1); }
  appendRow(f) { this.rows.push(f.slice()); return this; }
  deleteRow(i) { this.rows.splice(i - 1, 1); }
  setFrozenRows() {}
}
class Planilla {
  constructor(hojas) { this.hojas = hojas; }
  getSheetByName(n) { return this.hojas.find(h => h.nombre === n) || null; }
  getSheets() { return this.hojas; }
  insertSheet(n) { const h = new Hoja(n); this.hojas.push(h); return h; }
}

function entorno() {
  const cache = new Map();
  const props = { PANEL_PASS_HASH: 'hashdeprueba', TG_TOKEN: '', TG_CHAT: '', GH_TOKEN: '', MP_ACCESS_TOKEN: '' };
  const fetches = [];
  const planillas = {};
  const drive = { archivos: {} };
  drive.carpeta = { getId: () => 'carpeta1', createFile: blob => { const id = 'archivo' + Object.keys(drive.archivos).length + 'xxxxxx';
    const f = { getId: () => id, getName: () => blob.nombre, getParents: () => { let d = false; return { hasNext: () => !d, next: () => { d = true; return drive.carpeta; } }; }, getBlob: () => ({ getContentType: () => blob.mime, getBytes: () => blob.bytes || [] }) };
    drive.archivos[id] = f; return f; } };
  const ctx = {
    console,
    SpreadsheetApp: { openById: id => planillas[id] || (planillas[id] = new Planilla([])) },
    CacheService: { getScriptCache: () => ({ get: k => (cache.has(k) ? cache.get(k) : null), put: (k, v) => cache.set(k, String(v)), remove: k => cache.delete(k), getAll: ks => Object.fromEntries(ks.filter(k => cache.has(k)).map(k => [k, cache.get(k)])), putAll: o => Object.entries(o).forEach(([k, v]) => cache.set(k, String(v))), removeAll: ks => ks.forEach(k => cache.delete(k)) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); } }) },
    ContentService: { MimeType: { JSON: 'json', JAVASCRIPT: 'js' }, createTextOutput: t => ({ texto: t, setMimeType(m) { this.mime = m; return this; } }) },
    Utilities: {
      formatDate: (d, tz, f) => new Date(d).toISOString().slice(0, 16).replace('T', ' '),
      base64Encode: s => Buffer.from(String(s)).toString('base64'),
      base64Decode: s => Buffer.from(String(s), 'base64'),
      base64EncodeWebSafe: b => Buffer.from(b.map(x => x & 255)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      computeDigest: (alg, texto) => [...crypto.createHash('sha256').update(String(texto), 'utf8').digest()].map(x => (x > 127 ? x - 256 : x)),
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      getUuid: () => crypto.randomUUID(),
      sleep: () => {},
      newBlob: (b, mime, nombre) => ({ getDataAsString: () => Buffer.from(b).toString('utf8'), getBytes: () => [...Buffer.from(b)].map(x => (x > 127 ? x - 256 : x)), mime, nombre }),
    },
    DriveApp: {
      getFolderById: id => drive.carpeta,
      createFolder: () => drive.carpeta,
      getFileById: id => drive.archivos[id],
    },
    UrlFetchApp: { fetch: (url, opt) => { fetches.push(url); return { getResponseCode: () => 200, getContentText: () => '{}' }; } },
    ScriptApp: { getService: () => ({ getUrl: () => 'https://exec.test' }) },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(GS, 'utf8'), ctx, { filename: 'apps-script-crm.gs' });
  // Planillas de prueba con los mismos IDs que usa el código (no se conecta a nada real).
  planillas[ctx.CRM_ID] = new Planilla([]);
  planillas[ctx.PRECIOS_ID] = new Planilla([new Hoja('Precios', [
    ['Nombre', 'Precios', 'Stock', 'Precio mercado libre', 'DESTACADO', 'Costo USD'],
    ['Pinza Prueba A', '$80.000', true, '$89.999', false, 41.5],
    ['Pinza "B", con coma', '$10.000', false, '', true, 7],
  ])]);
  planillas[ctx.MAYORISTA_ID] = new Planilla([new Hoja('Mayorista', [
    ['Producto', 'Mínimo', 'Mayorista', 'Unitario', 'Nota'], ['PINZAS'], ['Pinza Prueba A', '6', 70000, 80000, ''],
  ], ctx.MAYORISTA_GID)]);
  const llamar = (params, body) => {
    const out = ctx.manejar({ parameter: params, postData: body ? { contents: JSON.stringify(body) } : undefined });
    const t = out.texto; const m = t.match(/^[\w.$]+\(([\s\S]*)\);$/);
    return { raw: t, json: JSON.parse(m ? m[1] : t) };
  };
  // El CRM opera con un token de sesión que da panel_login (la clave fija ya no autoriza).
  const AUTH = llamar({ action: 'panel_login', h: props.PANEL_PASS_HASH }).json.token;
  return { ctx, planillas, cache, fetches, llamar, props, drive, AUTH };
}

// ── Mini framework ──
let ok = 0, fallas = 0;
function test(nombre, fn) {
  try { fn(); ok++; console.log('  ✓ ' + nombre); }
  catch (e) { fallas++; console.log('  ✗ ' + nombre + '\n      ' + e.message); }
}
function igual(a, b, msg) { if (a !== b) throw new Error((msg || '') + ` esperado ${JSON.stringify(b)}, vino ${JSON.stringify(a)}`); }
function verdad(v, msg) { if (!v) throw new Error(msg || 'esperaba verdadero'); }
const filasDe = (env, tab) => (env.planillas[env.ctx.CRM_ID].getSheetByName(tab) || { rows: [] }).rows.length - 1;

console.log('test-gs: backend real contra planillas simuladas');

test('version responde la marca de la entrega', () => {
  const { llamar } = entorno();
  verdad(/^v\d+/.test(llamar({ action: 'version' }).json.version));
});

test('acción privada sin clave → No autorizado; con la clave → ok', () => {
  const { llamar, AUTH } = entorno();
  igual(llamar({ action: 'list', tab: 'Clientes' }).json.error, 'No autorizado');
  igual(llamar({ action: 'list', tab: 'Clientes', auth: AUTH }).json.ok, true);
});

test('pestaña inválida se rechaza', () => {
  const { llamar, AUTH } = entorno();
  verdad(/inválida/i.test(llamar({ action: 'list', tab: 'Hackeo', auth: AUTH }).json.error));
});

test('alta pública de cotización guarda una fila', () => {
  const env = entorno();
  igual(env.llamar({ action: 'add', tab: 'Cotizaciones', cliente: 'Ana', telefono: '1155550000', detalle: '1x Pinza', monto: '80000' }).json.ok, true);
  igual(filasDe(env, 'Cotizaciones'), 1);
});

test('doble clic / reintento con el mismo cid NO duplica', () => {
  const env = entorno();
  const p = { action: 'add', tab: 'Cotizaciones', cid: 'cabc123xyz', cliente: 'Ana', telefono: '1155550000', detalle: '1x Pinza', monto: '80000' };
  const a = env.llamar(p).json, b = env.llamar(p).json;
  igual(a.id, 'cabc123xyz'); igual(b.id, 'cabc123xyz'); igual(filasDe(env, 'Cotizaciones'), 1);
});

test('cliente mayorista: el CRM lo marca y lo guarda; la web no puede marcarse sola', () => {
  const env = entorno();
  const id = env.llamar({ action: 'add', tab: 'Clientes', nombre: 'Santi', telefono: '1155550001', auth: env.AUTH }).json.id;
  igual(env.llamar({ action: 'update', tab: 'Clientes', id, tipo: 'Mayorista', auth: env.AUTH }).json.ok, true);
  const fila = env.llamar({ action: 'list', tab: 'Clientes', auth: env.AUTH }).json.rows.find(r => r.id === id);
  igual(fila.tipo, 'Mayorista');
  env.llamar({ action: 'add', tab: 'Clientes', nombre: 'Pícaro', telefono: '1155550002', tipo: 'Mayorista' });
  const otra = env.llamar({ action: 'list', tab: 'Clientes', auth: env.AUTH }).json.rows.find(r => r.nombre === 'Pícaro');
  verdad(otra && !otra.tipo, 'alta pública sin tipo');
});

test('honeypot completo → responde ok pero no guarda nada', () => {
  const env = entorno();
  igual(env.llamar({ action: 'add', tab: 'Clientes', nombre: 'Bot', email: 'bot@x.com', web: 'http://spam' }).json.ok, true);
  igual(filasDe(env, 'Clientes'), -1);
});

test('límite por persona: la alta 16 del mismo teléfono en 10 min se frena con mensaje amable', () => {
  const env = entorno();
  let ultimo;
  for (let i = 0; i < 16; i++) ultimo = env.llamar({ action: 'add', tab: 'Cotizaciones', cliente: 'Ana', telefono: '1155550000', detalle: 'item ' + i, monto: '1' }).json;
  igual(ultimo.ok, false); verdad(/Esperá un momento/.test(ultimo.error), 'mensaje amable');
  igual(filasDe(env, 'Cotizaciones'), 15);
});

test('el CRM (con clave) no tiene límite', () => {
  const env = entorno();
  let r;
  for (let i = 0; i < 40; i++) r = env.llamar({ action: 'add', tab: 'Seguimientos', auth: env.AUTH, cliente: 'X', telefono: '1', motivo: 'm' + i }).json;
  igual(r.ok, true); igual(filasDe(env, 'Seguimientos'), 40);
});

test('fuerza bruta del panel: muchos intentos fallidos se frenan pero NO te dejan afuera', () => {
  const env = entorno();
  let r, esperas = 0;
  env.ctx.Utilities.sleep = () => { esperas++; };
  for (let i = 0; i < 35; i++) r = env.llamar({ action: 'panel_login', h: 'mal' + i }).json;
  igual(r.ok, false); verdad(!r.token, 'sin token con clave mala');
  verdad(esperas >= 4, 'pasados 30 fallidos cada intento espera');
  const bien = env.llamar({ action: 'panel_login', h: env.props.PANEL_PASS_HASH }).json;
  igual(bien.ok, true); verdad(/^ses_[0-9a-f]{64}$/.test(bien.token), 'la clave correcta entra igual');
});

test('sesiones: la clave fija no autoriza, el token sí, y Salir lo anula', () => {
  const env = entorno();
  igual(env.llamar({ action: 'list', tab: 'Clientes', auth: env.props.PANEL_PASS_HASH }).json.error, 'No autorizado');
  igual(env.llamar({ action: 'list', tab: 'Clientes', auth: env.AUTH }).json.ok, true);
  igual(env.llamar({ action: 'panel_logout', tok: env.AUTH }).json.ok, true);
  igual(env.llamar({ action: 'list', tab: 'Clientes', auth: env.AUTH }).json.error, 'No autorizado');
});

test('sesiones: mil ingresos de un robot no cierran el celu ni la compu', () => {
  const env = entorno(), H = env.props.PANEL_PASS_HASH;
  const celu = env.llamar({ action: 'panel_login', h: H, dev: 'd_celu0000000000000001' }).json;
  const compu = env.llamar({ action: 'panel_login', h: H, dev: 'd_compu000000000000001' }).json;
  igual(celu.dias, 90);
  for (let i = 0; i < 120; i++) env.llamar({ action: 'panel_login', h: H });   // otro sistema entrando sin dispositivo
  igual(env.llamar({ action: 'list', tab: 'Clientes', auth: celu.token }).json.ok, true, 'celu');
  igual(env.llamar({ action: 'list', tab: 'Clientes', auth: compu.token }).json.ok, true, 'compu');
});

test('sesiones: volver a entrar en el mismo dispositivo reemplaza su sesión (no suma)', () => {
  const env = entorno(), H = env.props.PANEL_PASS_HASH;
  const a = env.llamar({ action: 'panel_login', h: H, dev: 'd_celu0000000000000001' }).json.token;
  const b = env.llamar({ action: 'panel_login', h: H, dev: 'd_celu0000000000000001' }).json.token;
  igual(env.llamar({ action: 'list', tab: 'Clientes', auth: a }).json.error, 'No autorizado');
  igual(env.llamar({ action: 'list', tab: 'Clientes', auth: b }).json.ok, true);
  for (let i = 0; i < 60; i++) env.llamar({ action: 'panel_login', h: H, dev: 'd_otro' + String(i).padStart(14, '0') });
  verdad(Object.keys(JSON.parse(env.props.PANEL_SESIONES).s).length <= 40, 'tope de dispositivos');
  verdad(env.props.PANEL_SESIONES.length < 8000, 'entra en una propiedad de script');
});

test('sesiones: se renuevan solas con el uso y vencen a los 90 días sin usar', () => {
  const env = entorno(), H = env.props.PANEL_PASS_HASH;
  const t = env.llamar({ action: 'panel_login', h: H, dev: 'd_celu0000000000000001' }).json.token;
  const D = vm.runInContext('Date', env.ctx), real = D.now; let ahora = real();
  D.now = () => ahora;
  try {
    ahora += 80 * 864e5;   // 80 días después: sigue entrando y se renueva
    igual(env.llamar({ action: 'list', tab: 'Clientes', auth: t }).json.ok, true);
    ahora += 80 * 864e5;   // 160 días desde el ingreso, 80 desde el último uso
    igual(env.llamar({ action: 'list', tab: 'Clientes', auth: t }).json.ok, true);
    ahora += 91 * 864e5;   // 91 días sin usarla
    igual(env.llamar({ action: 'list', tab: 'Clientes', auth: t }).json.error, 'No autorizado');
  } finally { D.now = real; }
});

test('sesiones: cambiar la clave anula todos los dispositivos', () => {
  const env = entorno();
  igual(env.llamar({ action: 'list', tab: 'Clientes', auth: env.AUTH }).json.ok, true);
  env.props.PANEL_PASS_HASH = 'otraclavenueva';
  igual(env.llamar({ action: 'list', tab: 'Clientes', auth: env.AUTH }).json.error, 'No autorizado');
});

test('precios: formato argentino con miles y centavos', () => {
  const env = entorno(), pn = env.ctx.precioNumero;
  igual(pn('$84.999'), 84999); igual(pn('12.500,50'), 12501); igual(pn(12500.5), 12501);
  igual(pn('1.234.567'), 1234567); igual(pn('85000'), 85000); igual(pn(''), 0); igual(pn(null), 0);
});

test('borrar / actualizar con id vacío NO toca ninguna fila', () => {
  const env = entorno();
  const sh = env.planillas[env.ctx.CRM_ID].insertSheet('Clientes');
  sh.appendRow(env.ctx.TABS.Clientes.map(c => c.h));
  sh.appendRow(['', '', 'Fila sin id cargada a mano']);
  igual(env.llamar({ action: 'delete', tab: 'Clientes', id: '', auth: env.AUTH }).json.deleted, false);
  igual(env.llamar({ action: 'update', tab: 'Clientes', id: '', nombre: 'Pisado', auth: env.AUTH }).json.updated, false);
  igual(sh.rows.length, 2); igual(sh.rows[1][2], 'Fila sin id cargada a mano');
});

test('borrar por id borra la fila correcta', () => {
  const env = entorno();
  const a = env.llamar({ action: 'add', tab: 'Pedidos', auth: env.AUTH, cliente: 'A' }).json.id;
  env.llamar({ action: 'add', tab: 'Pedidos', auth: env.AUTH, cliente: 'B' });
  igual(env.llamar({ action: 'delete', tab: 'Pedidos', id: a, auth: env.AUTH }).json.deleted, true);
  const sh = env.planillas[env.ctx.CRM_ID].getSheetByName('Pedidos');
  igual(sh.rows.length, 2); igual(sh.rows[1][2], 'B');
});

test('listar Clientes nunca expone la columna clave', () => {
  const env = entorno();
  env.llamar({ action: 'registrar', tab: 'Clientes', nombre: 'Ana', email: 'ana@x.com', clave: 'HASHSECRETO' });
  const rows = env.llamar({ action: 'list', tab: 'Clientes', auth: env.AUTH }).json.rows;
  igual(rows.length, 1); verdad(!('clave' in rows[0]), 'no debe venir clave'); verdad(!JSON.stringify(rows).includes('HASHSECRETO'));
});

test('catálogo público: 5 columnas, SIN Costo USD, CSV bien escapado', () => {
  const { llamar } = entorno();
  const j = llamar({ action: 'catalogo', tab: 'Clientes' }).json;
  igual(j.ok, true);
  const l = j.csv.split('\n');
  igual(l[0], 'Nombre,Precios,Stock,Precio mercado libre,DESTACADO');
  verdad(!/costo|41\.5/i.test(j.csv), 'no debe filtrar el costo');
  igual(l[1], 'Pinza Prueba A,$80.000,TRUE,$89.999,FALSE');
  igual(l[2], '"Pinza ""B"", con coma",$10.000,FALSE,,TRUE');
});

test('catálogo: la caché se invalida al guardar un producto desde el CRM', () => {
  const env = entorno();
  env.llamar({ action: 'catalogo', tab: 'Clientes' });
  verdad(env.cache.has('catalogo_csv'));
  env.llamar({ action: 'productos_save', tab: 'Clientes', auth: env.AUTH, nombre: 'Pinza Prueba A', precio: '85000' });
  verdad(!env.cache.has('catalogo_csv'), 'caché vieja');
  verdad(env.llamar({ action: 'catalogo', tab: 'Clientes' }).json.csv.includes('$85.000'));
});

test('stock: la cantidad se guarda en la columna G y acomoda el tilde En stock', () => {
  const env = entorno();
  const prod = () => env.llamar({ action: 'productos_list', tab: 'Clientes', auth: env.AUTH }).json;
  const de = (n) => { const j = prod(); return j.rows.find(x => x.nombre === n); };
  env.llamar({ action: 'productos_save', tab: 'Clientes', auth: env.AUTH, nombre: 'Pinza Prueba A', cantidad: '5' });
  let a = de('Pinza Prueba A'); igual(a.cantidad, 5); igual(a.stock, true);
  env.llamar({ action: 'productos_save', tab: 'Clientes', auth: env.AUTH, nombre: 'Pinza Prueba A', cantidad: '0' });
  a = de('Pinza Prueba A'); igual(a.cantidad, 0); igual(a.stock, false);
  env.llamar({ action: 'productos_save', tab: 'Clientes', auth: env.AUTH, nombre: 'Pinza Prueba A', stock: 'true' });
  a = de('Pinza Prueba A'); igual(a.cantidad, ''); igual(a.stock, true);
  env.llamar({ action: 'productos_save', tab: 'Clientes', auth: env.AUTH, nombre: 'Pinza Prueba A', cantidad: '3' });
  env.llamar({ action: 'productos_save', tab: 'Clientes', auth: env.AUTH, nombre: 'Pinza Prueba A', stock: 'false' });
  a = de('Pinza Prueba A'); igual(a.cantidad, 0); igual(a.stock, false);
  const csv = env.llamar({ action: 'catalogo', tab: 'Clientes' }).json.csv;
  verdad(!/cantidad/i.test(csv.split('\n')[0]), 'la cantidad no sale en el catálogo público');
});

test('lista mayorista pública con caché que se borra al guardar', () => {
  const env = entorno();
  igual(env.llamar({ action: 'mayorista_list' }).json.rows.length, 2);
  verdad(env.cache.has('may_list'));
  env.llamar({ action: 'mayorista_save', tab: 'Clientes', auth: env.AUTH, row: '3', producto: 'Pinza Prueba A', mayorista: '71000' });
  verdad(!env.cache.has('may_list'));
});

test('JSONP: un callback con código inyectado se ignora (devuelve JSON plano)', () => {
  const { llamar } = entorno();
  const r = llamar({ action: 'version', callback: 'alert(1);//' });
  verdad(r.raw.startsWith('{'), 'no debe envolver con el callback');
  const ok2 = llamar({ action: 'version', callback: 'cb_123' });
  verdad(ok2.raw.startsWith('cb_123('));
});

test('campos larguísimos se recortan (no llenan la planilla de basura)', () => {
  const env = entorno();
  env.llamar({ action: 'add', tab: 'Clientes', nombre: 'x'.repeat(5000), email: 'a@b.com' });
  igual(env.planillas[env.ctx.CRM_ID].getSheetByName('Clientes').rows[1][2].length, 500);
});

test('Mercado Pago apagado (sin token) responde un mensaje claro', () => {
  const { llamar } = entorno();
  const r = llamar({ action: 'mp_preferencia', tab: 'Clientes', items: '[]' }).json;
  igual(r.ok, false); verdad(/no están habilitados/.test(r.error));
});

// ── Checkout (v26): pedido por transferencia y datos obligatorios del envío ──
const PEDIDO = { action: 'pedido_transferencia', tab: 'Clientes', items: JSON.stringify([{ nombre: 'Pinza HHY-70A', qty: 2 }]),
  nombre: 'Ana Pérez', email: 'ana@ejemplo.com', telefono: '1155550000', cid: 'abc123', conocio: 'Mercado Libre' };
function conProductos() { const env = entorno(); env.ctx.productosPorNombre = () => ({ 'pinza hhy-70a': { precio: 80000, stock: true } }); return env; }

test('transferencia con retiro: guarda el pedido al precio de la planilla, sin pedir DNI', () => {
  const env = conProductos();
  const r = env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro' })).json;
  igual(r.ok, true); igual(r.total, 160000); igual(filasDe(env, 'Pedidos'), 1);
});

test('transferencia con envío: sin DNI o sin dirección se rechaza y no guarda', () => {
  const env = conProductos();
  const sinDni = env.llamar(Object.assign({}, PEDIDO, { zona: 'gba1', direccion: 'Calle 123', localidad: 'Morón', cp: '1708' })).json;
  igual(sinDni.ok, false); verdad(/DNI/.test(sinDni.error));
  const sinDir = env.llamar(Object.assign({}, PEDIDO, { zona: 'gba1', dni: '30111222', cp: '1708' })).json;
  igual(sinDir.ok, false); verdad(/dirección/i.test(sinDir.error));
  verdad(filasDe(env, 'Pedidos') <= 0);   // no se guardó nada
});

test('transferencia con envío completo: suma el envío de la zona y guarda dirección y DNI', () => {
  const env = conProductos();
  const r = env.llamar(Object.assign({}, PEDIDO, { zona: 'gba1', dni: '30.111.222', direccion: 'Calle 123', localidad: 'Morón', cp: '1708' })).json;
  igual(r.ok, true); igual(r.total, 167000);
  const sh = env.planillas[env.ctx.CRM_ID].getSheetByName('Pedidos'), h = sh.rows[0], f = sh.rows[1];
  const col = t => f[h.indexOf(t)];
  igual(col('DNI'), '30111222'); igual(col('Dirección de envío'), 'Calle 123, Morón (CP 1708)');
  igual(col('Origen'), 'web'); igual(col('Medio de pago'), 'Transferencia'); igual(col('Estado del pago'), 'Esperando transferencia');
  igual(col('Estado'), 'Pendiente'); igual(col('Envío'), 'Sí'); igual(col('Monto envío'), 7000);
  igual(col('Monto'), '160000', 'Monto = productos (el envío va aparte, como en el CRM)');
  igual(JSON.parse(col('Productos (JSON)'))[0].u, 80000);
});

test('transferencia: doble clic con el mismo cid NO duplica el pedido', () => {
  const env = conProductos();
  const p = Object.assign({}, PEDIDO, { zona: 'retiro' });
  env.llamar(p); const b = env.llamar(p).json;
  igual(b.ok, true); igual(filasDe(env, 'Pedidos'), 1);
});

// ── v27: comprobantes, detalle del pago de MP y notificaciones push ──
test('retiro: queda como "Retiro en el depósito" y sin envío', () => {
  const env = conProductos();
  env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro' }));
  const sh = env.planillas[env.ctx.CRM_ID].getSheetByName('Pedidos'), h = sh.rows[0], f = sh.rows[1];
  igual(f[h.indexOf('Entrega')], 'Retiro en el depósito'); igual(f[h.indexOf('Envío')], 'No');
});

test('comprobante: se guarda en Drive, queda en el pedido y el CRM lo puede ver con la clave', () => {
  const env = conProductos();
  const r = env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro' })).json;
  const foto = 'data:image/jpeg;base64,' + Buffer.from('jpegfalso').toString('base64');
  verdad(/^[0-9a-f]{32}$/.test(r.ut), 'el pedido devuelve su clave secreta');
  igual(env.llamar({}, { action: 'subir_comprobante', pedido: r.pedido, data: foto }).json.ok, false, 'sin la clave del pedido no se acepta');
  igual(env.llamar({}, { action: 'subir_comprobante', pedido: r.pedido, ut: 'f'.repeat(32), data: foto }).json.ok, false, 'clave equivocada');
  const up = env.llamar({}, { action: 'subir_comprobante', pedido: r.pedido, ut: r.ut, data: foto }).json;
  igual(up.ok, true);
  verdad(/Ya recibimos/.test(env.llamar({}, { action: 'subir_comprobante', pedido: r.pedido, ut: r.ut, data: foto }).json.error), 'no pisa un comprobante ya subido');
  const sh = env.planillas[env.ctx.CRM_ID].getSheetByName('Pedidos'), h = sh.rows[0], f = sh.rows[1];
  igual(f[h.indexOf('Estado del pago')], 'Comprobante recibido');
  const idArch = f[h.indexOf('Comprobante')]; verdad(!!idArch);
  igual(env.llamar({ action: 'comprobante_ver', tab: 'Pedidos', id: idArch }).json.error, 'No autorizado');
  igual(env.llamar({ action: 'comprobante_ver', tab: 'Pedidos', id: idArch, auth: env.AUTH }).json.mime, 'image/jpeg');
});

test('comprobante: pedido inexistente o archivo que no es foto/PDF se rechaza', () => {
  const env = conProductos();
  const r = env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro' })).json;
  igual(env.llamar({}, { action: 'subir_comprobante', pedido: 'ctrnoexiste1', data: 'data:image/jpeg;base64,AAAA' }).json.ok, false);
  igual(env.llamar({}, { action: 'subir_comprobante', pedido: r.pedido, ut: r.ut, data: 'data:text/html;base64,AAAA' }).json.ok, false);
});

test('comprobante: acepta HEIC de iPhone y PDF', () => {
  const env = conProductos();
  const r = env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro' })).json;
  igual(env.llamar({}, { action: 'subir_comprobante', pedido: r.pedido, ut: r.ut, data: 'data:image/heic;base64,' + Buffer.from('heic').toString('base64') }).json.ok, true);
  const env2 = conProductos(), r2 = env2.llamar(Object.assign({}, PEDIDO, { zona: 'retiro' })).json;
  igual(env2.llamar({}, { action: 'subir_comprobante', pedido: r2.pedido, ut: r2.ut, data: 'data:application/pdf;base64,' + Buffer.from('%PDF').toString('base64') }).json.ok, true);
});

test('comprobante: si Drive falla, mensaje claro al cliente, aviso en la app (no Telegram) y el pedido sigue esperando', () => {
  const env = conProductos();
  const r = env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro' })).json;
  env.ctx.DriveApp.createFolder = () => { throw new Error('No cuentas con el permiso para llamar a DriveApp.createFolder.'); };
  env.ctx.DriveApp.getFolderById = () => { throw new Error('sin permiso'); };
  delete env.props.COMPROB_FOLDER;
  const antes = env.fetches.length;
  const j = env.llamar({}, { action: 'subir_comprobante', pedido: r.pedido, ut: r.ut, data: 'data:image/jpeg;base64,AAAA' }).json;
  igual(j.ok, false);
  verdad(/WhatsApp/.test(j.error) && !/Exception|DriveApp/.test(j.error), 'mensaje claro, sin el error técnico');
  verdad(!env.fetches.slice(antes).some(u => /telegram/.test(u)), 'nada va a Telegram');
  verdad(/COMPROBANTE/.test(env.ctx.CacheService.getScriptCache().get('push_ultimos') || ''), 'llega el aviso a la app');
  const sh = env.planillas[env.ctx.CRM_ID].getSheetByName('Pedidos'), h = sh.rows[0], f = sh.rows[1];
  igual(f[h.indexOf('Estado del pago')], 'Esperando transferencia');
});

test('detalle del pago de Mercado Pago: tarjeta, cuotas y lo que te queda', () => {
  const env = entorno();
  igual(env.ctx.detallePagoMP({ payment_type_id: 'credit_card', payment_method_id: 'visa', card: { last_four_digits: '4242' }, installments: 3, transaction_details: { net_received_amount: 95000.4 } }),
    'Tarjeta de crédito Visa · ···· 4242 · 3 cuotas · te queda $95.000');
  igual(env.ctx.detallePagoMP({ payment_type_id: 'account_money', payment_method_id: 'account_money', installments: 1 }), 'Dinero en cuenta de Mercado Pago');
});

test('push: la firma ES256 del aviso es válida (verificada con la criptografía de Node)', () => {
  const env = entorno();
  const v = env.ctx.vapidClaves();
  const jwt = env.ctx.vapidJwt('https://fcm.googleapis.com', v);
  const [hd, cl, sig] = jwt.split('.');
  const pub = Buffer.from(v.pub, 'base64url');
  igual(pub.length, 65);
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' });
  verdad(crypto.verify('sha256', Buffer.from(hd + '.' + cl), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')), 'firma inválida');
  igual(JSON.parse(Buffer.from(cl, 'base64url')).aud, 'https://fcm.googleapis.com');
  igual(env.ctx.vapidClaves().pub, v.pub, 'la clave se genera una sola vez');
});

test('push: solo se aceptan servicios de notificación reales y solo con la clave del CRM', () => {
  const env = entorno();
  igual(env.llamar({ action: 'push_suscribir', tab: 'Pedidos', endpoint: 'https://fcm.googleapis.com/fcm/send/abc' }).json.error, 'No autorizado');
  igual(env.llamar({ action: 'push_suscribir', tab: 'Pedidos', endpoint: 'https://malo.com/x', auth: env.AUTH }).json.ok, false);
  igual(env.llamar({ action: 'push_suscribir', tab: 'Pedidos', endpoint: 'https://fcm.googleapis.com/fcm/send/abc', auth: env.AUTH }).json.ok, true);
});

test('push: una compra web avisa a los dispositivos suscriptos', () => {
  const env = conProductos();
  env.llamar({ action: 'push_suscribir', tab: 'Pedidos', endpoint: 'https://fcm.googleapis.com/fcm/send/abc', auth: env.AUTH });
  let enviados = [];
  env.ctx.UrlFetchApp.fetchAll = reqs => { enviados = reqs; return reqs.map(() => ({ getResponseCode: () => 201, getContentText: () => '' })); };
  env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro' }));
  igual(enviados.length, 1); verdad(/^vapid t=.+, k=/.test(enviados[0].headers.Authorization));
  const av = env.llamar({ action: 'push_ultimos', tab: 'Pedidos', auth: env.AUTH }).json.avisos;
  verdad(/transferencia/i.test(av[0].t));
  // El permiso de avisos (lo que guarda la app) solo lee avisos: no abre el resto del CRM.
  const EP = 'https://fcm.googleapis.com/fcm/send/abc';
  const pt = env.llamar({ action: 'push_token', tab: 'Pedidos', auth: env.AUTH, endpoint: EP }).json.pt;
  verdad(/^[0-9a-f]{64}$/.test(pt), 'permiso por dispositivo');
  igual(env.llamar({ action: 'push_ultimos', tab: 'Pedidos', pt }).json.ok, true);
  igual(env.llamar({ action: 'push_ultimos', tab: 'Pedidos', pt: 'otro' }).json.error, 'No autorizado');
  igual(env.llamar({ action: 'list', tab: 'Pedidos', pt }).json.error, 'No autorizado');
  igual(env.llamar({ action: 'push_token', tab: 'Pedidos', endpoint: EP }).json.error, 'No autorizado');
  // Al desactivar el dispositivo, su permiso queda revocado.
  env.llamar({ action: 'push_baja', tab: 'Pedidos', auth: env.AUTH, endpoint: EP });
  igual(env.llamar({ action: 'push_ultimos', tab: 'Pedidos', pt }).json.error, 'No autorizado');
});

test('factura A: CUIT inválido se rechaza; con datos válidos queda en el pedido', () => {
  const env = conProductos();
  const malo = env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro', fa: '1', razon: 'Talleres SRL', cuit: '30710771820', condiva: 'Responsable Inscripto', domfiscal: 'Calle 1, CABA' })).json;
  igual(malo.ok, false); verdad(/factura A/.test(malo.error));
  const ok2 = env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro', cid: 'fact1', fa: '1', razon: 'Talleres SRL', cuit: '30-71077182-7', condiva: 'Responsable Inscripto', domfiscal: 'Calle 1, CABA' })).json;
  igual(ok2.ok, true);
  const sh = env.planillas[env.ctx.CRM_ID].getSheetByName('Pedidos'), h = sh.rows[0], f = sh.rows[1];
  igual(f[h.indexOf('Facturación')], 'Factura A · Talleres SRL · CUIT 30-71077182-7 · Responsable Inscripto · Calle 1, CABA');
});

test('compra web: el comprador queda en Usuarios, vinculado al pedido, sin duplicarse', () => {
  const env = conProductos();
  env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro', cid: 'uno1' }));
  env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro', cid: 'dos2', fa: '1', razon: 'Ana Pérez SRL', cuit: '30-71077182-7', condiva: 'Responsable Inscripto', domfiscal: 'Calle 1, CABA' }));
  const cli = env.planillas[env.ctx.CRM_ID].getSheetByName('Clientes'), hc = cli.rows[0];
  igual(cli.rows.length - 1, 1, 'un solo usuario aunque compre dos veces');
  const fila = cli.rows[1];
  igual(fila[hc.indexOf('Email')], 'ana@ejemplo.com'); igual(fila[hc.indexOf('CUIT')], '30-71077182-7'); igual(fila[hc.indexOf('Origen')], 'web');
  const ped = env.planillas[env.ctx.CRM_ID].getSheetByName('Pedidos'), hp = ped.rows[0];
  igual(String(ped.rows[1][hp.indexOf('ClienteID')]), String(fila[0]));
  igual(String(ped.rows[2][hp.indexOf('ClienteID')]), String(fila[0]));
});

// ── Auditoría 24/11/2026: datos de clientes que llegan del público ──
test('alta pública con un email que ya existe: no pisa datos ni pone contraseña; suma las notas', () => {
  const env = entorno();
  env.llamar({ action: 'add', tab: 'Clientes', auth: env.AUTH, nombre: 'Ana Real', email: 'ana@ejemplo.com', telefono: '1155550000', ciudad: '', notas: 'cliente vip' });
  env.llamar({ action: 'add', tab: 'Clientes', nombre: 'Atacante', email: 'ANA@ejemplo.com', telefono: '1199990000', ciudad: 'Rosario', notas: 'popup carrito', clave: 'hash-del-atacante' });
  const cli = env.planillas[env.ctx.CRM_ID].getSheetByName('Clientes'), h = cli.rows[0], f = cli.rows[1];
  igual(cli.rows.length - 1, 1, 'no duplica');
  igual(f[h.indexOf('Nombre')], 'Ana Real'); igual(String(f[h.indexOf('Teléfono')]), '1155550000');
  igual(f[h.indexOf('Ciudad')], 'Rosario', 'completa lo vacío');
  igual(f[h.indexOf('Notas')], 'cliente vip · popup carrito');
  verdad(!f[h.indexOf('clave')] && !f[h.indexOf('Clave')], 'no se puede poner contraseña por alta pública');
});
test('registrar con un email ya cargado sin contraseña: no se reclama ni devuelve datos', () => {
  const env = entorno();
  env.llamar({ action: 'add', tab: 'Clientes', auth: env.AUTH, nombre: 'Ana Real', email: 'ana@ejemplo.com', telefono: '1155550000' });
  const r = env.llamar({ action: 'registrar', tab: 'Clientes', email: 'ana@ejemplo.com', clave: 'x'.repeat(64), nombre: 'Otro' }).json;
  igual(r.ok, false); verdad(!r.cliente, 'no devuelve los datos del dueño'); verdad(/WhatsApp/.test(r.error));
});
test('texto público que empieza con = + - @ se guarda como texto (sin fórmulas)', () => {
  const env = entorno();
  env.llamar({ action: 'add', tab: 'Clientes', nombre: '=IMPORTDATA("http://x")', email: 'b@ejemplo.com', telefono: '+54 11 5555 0000' });
  const cli = env.planillas[env.ctx.CRM_ID].getSheetByName('Clientes'), h = cli.rows[0], f = cli.rows[1];
  igual(f[h.indexOf('Nombre')], "'=IMPORTDATA(\"http://x\")"); igual(String(f[h.indexOf('Teléfono')]), "'+54 11 5555 0000");
});

// ── v30: categorías y productos nuevos desde el CRM ──
function conRepo() {
  const env = entorno(); const repo = {};
  env.ctx.GH_TOKEN = 'token-de-prueba';
  env.ctx.Utilities.newBlob = (b) => ({ getDataAsString: () => Buffer.from(b).toString('utf8'), getBytes: () => [...Buffer.from(b)] });
  env.ctx.Utilities.base64Encode = (s) => Buffer.from(String(s), 'utf8').toString('base64');
  env.ctx.ghApi = (method, path, payload) => {
    const ruta = path.replace(/^contents\//, '').replace(/\?.*$/, '');
    if (method === 'get') return repo[ruta] ? { code: 200, json: { content: repo[ruta].b64, sha: 'sha' + repo[ruta].v } } : { code: 404, json: null };
    repo[ruta] = { b64: payload.content, v: (repo[ruta] ? repo[ruta].v : 0) + 1, msg: payload.message }; return { code: 200, json: {} };
  };
  env.repo = repo; return env;
}
const textoRepo = (env, r) => Buffer.from(env.repo[r].b64, 'base64').toString('utf8');

test('catálogo: nueva categoría y nuevo producto quedan en la web y en la planilla', () => {
  const env = conRepo();
  igual(env.llamar({ action: 'cat_agregar', tab: 'Clientes', nombre: 'Llaves de impacto' }).json.error, 'No autorizado');
  const c = env.llamar({ action: 'cat_agregar', tab: 'Clientes', auth: env.AUTH, nombre: 'Llaves de impacto', existentes: 'pinzas,otros' }).json;
  igual(c.ok, true); igual(c.key, 'llaves-de-impacto');
  const p = env.llamar({ action: 'prod_agregar', tab: 'Clientes', auth: env.AUTH, nombre: 'Llave de Impacto LI-500', categoria: c.key, precio: '$150.000', stock: 'true',
    desc: 'Llave neumática', specs: JSON.stringify([{ l: 'Torque', v: '500 Nm' }, { l: '', v: 'vacío' }]), idmax: '50' }).json;
  igual(p.ok, true); igual(p.producto.id, 51); igual(p.producto.specs.length, 1);
  // la fila nueva en la planilla de precios
  const filas = env.planillas[env.ctx.PRECIOS_ID].getSheetByName('Precios').rows;
  const fila = filas[filas.length - 1]; igual(fila[0], 'Llave de Impacto LI-500'); igual(fila[1], 150000); igual(fila[2], true);
  // el archivo generado suma la categoría (antes de "Otros") y el producto a la web
  const w = { SANOU_CAT_NAMES: { pinzas: 'Crimpadoras', otros: 'Otros' }, SANOU_PRODUCTOS: [{ id: 1, name: 'Pinza' }] };
  vm.runInNewContext(textoRepo(env, 'catalogo-extra.js'), { window: w });
  igual(Object.keys(w.SANOU_CAT_NAMES).join(','), 'pinzas,llaves-de-impacto,otros');
  igual(w.SANOU_PRODUCTOS.length, 2); igual(w.SANOU_PRODUCTOS[1].name, 'Llave de Impacto LI-500'); igual(w.SANOU_PRODUCTOS[1].price, 0);
  // no se repiten nombres
  verdad(/Ya hay un producto/.test(env.llamar({ action: 'prod_agregar', tab: 'Clientes', auth: env.AUTH, nombre: 'Llave de Impacto LI-500', categoria: c.key }).json.error));
  verdad(/Ya existe/.test(env.llamar({ action: 'cat_agregar', tab: 'Clientes', auth: env.AUTH, nombre: 'llaves de impacto' }).json.error));
});

test('catálogo: editar y borrar solo productos agregados desde el CRM', () => {
  const env = conRepo();
  const p = env.llamar({ action: 'prod_agregar', tab: 'Clientes', auth: env.AUTH, nombre: 'Producto Nuevo X1', categoria: 'otros', precio: '1000', idmax: '50' }).json.producto;
  igual(env.llamar({ action: 'prod_editar', tab: 'Clientes', auth: env.AUTH, id: p.id, desc: 'Nueva descripción', badge: 'Nuevo' }).json.producto.desc, 'Nueva descripción');
  // los productos de siempre también se editan (quedan en "ediciones")
  igual(env.llamar({ action: 'prod_editar', tab: 'Clientes', auth: env.AUTH, id: 3, desc: 'Ficha nueva', specs: JSON.stringify([{ l: 'A', v: '1' }, { l: 'B', v: '2' }, { l: 'C', v: '3' }, { l: 'D', v: '4' }]) }).json.ok, true);
  igual(env.llamar({ action: 'prod_borrar', tab: 'Clientes', auth: env.AUTH, id: p.id }).json.ok, true);
  const filas = env.planillas[env.ctx.PRECIOS_ID].getSheetByName('Precios').rows;
  verdad(!filas.some(f => f[0] === 'Producto Nuevo X1'), 'se borró la fila de la planilla');
  verdad(!/Producto Nuevo X1/.test(textoRepo(env, 'catalogo-extra.js')), 'se sacó del catálogo');
});

test('catálogo: producto de siempre → editar ficha, sacar de la web y volver a publicar', () => {
  const env = conRepo();
  env.llamar({ action: 'prod_editar', tab: 'Clientes', auth: env.AUTH, id: 2, desc: 'Nueva "ficha"', badge: 'Oferta', categoria: 'pinzas',
    specs: JSON.stringify([{ l: 'A', v: '1' }, { l: 'B', v: '2' }, { l: 'C', v: '3' }, { l: 'D', v: '4' }]) });
  igual(env.llamar({ action: 'prod_borrar', tab: 'Clientes', auth: env.AUTH, id: 3 }).json.oculto, true);
  const filas = () => env.planillas[env.ctx.PRECIOS_ID].getSheetByName('Precios').rows.length;
  const antes = filas();
  const w = () => { const x = { SANOU_CAT_NAMES: { pinzas: 'P', otros: 'O' }, SANOU_PRODUCTOS: [{ id: 2, name: 'Dos', category: 'pinzas', desc: 'vieja', specs: [] }, { id: 3, name: 'Tres', category: 'pinzas' }] };
    vm.runInNewContext(textoRepo(env, 'catalogo-extra.js'), { window: x }); return x; };
  let x = w();
  igual(x.SANOU_PRODUCTOS.length, 1, 'el 3 sale de la web');
  igual(x.SANOU_BORRADOS[0].id, 3);
  igual(x.SANOU_PRODUCTOS[0].desc, 'Nueva ″ficha″'); igual(x.SANOU_PRODUCTOS[0].badge, 'Oferta');
  igual(x.SANOU_PRODUCTOS[0].allSpecs.length, 4); igual(x.SANOU_PRODUCTOS[0].specs.length, 3, 'la tarjeta muestra las 3 primeras');
  igual(filas(), antes, 'la fila de la planilla queda');
  igual(env.llamar({ action: 'prod_restaurar', tab: 'Clientes', auth: env.AUTH, id: 3 }).json.ok, true);
  x = w(); igual(x.SANOU_PRODUCTOS.length, 2, 'vuelve a la web');
});

test('recorte 3D: solo PNG, con la clave, y se guarda en recortes/<carpeta>.png', () => {
  const env = conRepo();
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString('base64');
  igual(env.llamar({ action: 'recorte_subir', tab: 'Clientes', folder: 'HHY-70A', data: png }).json.error, 'No autorizado');
  verdad(/PNG/.test(env.llamar({ action: 'recorte_subir', tab: 'Clientes', auth: env.AUTH, folder: 'HHY-70A', data: Buffer.from('jpg').toString('base64') }).json.error));
  verdad(/inválido/.test(env.llamar({ action: 'recorte_subir', tab: 'Clientes', auth: env.AUTH, folder: '../x', data: png }).json.error));
  igual(env.llamar({ action: 'recorte_subir', tab: 'Clientes', auth: env.AUTH, folder: 'HHY-70A', data: png }).json.recorte, 'HHY-70A.png');
  verdad(!!env.repo['recortes/HHY-70A.png'], 'quedó en el repo');
});

// GitHub "atrasado": el listado de la carpeta tarda en reflejar lo subido/borrado (lo que le pasaba a Nicolás).
function conRepoAtrasado() {
  const env = conRepo(); const archivos = {}; let foto = null;   // foto = listado viejo congelado
  const base = env.ctx.ghApi;
  env.ctx.ghApi = (method, path, payload) => {
    const ruta = decodeURIComponent(path.replace(/^contents\//, '').replace(/\?.*$/, ''));
    if (/^productos\//.test(ruta)) {
      if (method === 'get' && !/\.\w+$/.test(ruta)) {   // listado de carpeta: devuelve el viejo si está congelado
        const lista = foto || Object.keys(archivos).filter(k => k.startsWith(ruta + '/')).map(k => ({ type: 'file', name: k.split('/').pop() }));
        return { code: 200, json: lista };
      }
      if (method === 'get') return archivos[ruta] ? { code: 200, json: { sha: 's' } } : { code: 404, json: null };
      if (method === 'put') { if (archivos[ruta]) return { code: 422, json: {} }; archivos[ruta] = 1; return { code: 201, json: {} }; }
      if (method === 'delete') { delete archivos[ruta]; return { code: 200, json: {} }; }
    }
    return base(method, path, payload);
  };
  env.congelar = () => { foto = Object.keys(archivos).map(k => ({ type: 'file', name: k.split('/').pop() })); };
  env.archivos = archivos; return env;
}
const subir = env => env.llamar({ action: 'foto_subir', tab: 'Clientes', auth: env.AUTH, catFolder: 'repuestos', folder: 'x', data: 'AAAA' }).json;
const listar = env => env.llamar({ action: 'fotos_list', tab: 'Clientes', auth: env.AUTH, catFolder: 'repuestos', folder: 'x' }).json.fotos;
test('fotos: subir varias seguidas con GitHub atrasado no repite nombres', () => {
  const env = conRepoAtrasado();
  env.congelar();   // el listado sigue vacío aunque se suban fotos
  igual(subir(env).foto, '1.webp'); igual(subir(env).foto, '2.webp'); igual(subir(env).foto, '3.webp');
  igual(listar(env).join(','), '1.webp,2.webp,3.webp', 'aparecen aunque GitHub no las liste todavía');
});
test('fotos: una foto borrada no vuelve a aparecer aunque GitHub todavía la liste', () => {
  const env = conRepoAtrasado();
  subir(env); subir(env); subir(env);
  env.congelar();   // GitHub sigue mostrando las 3
  igual(env.llamar({ action: 'foto_borrar', tab: 'Clientes', auth: env.AUTH, catFolder: 'repuestos', folder: 'x', filename: '2.webp' }).json.borrada, true);
  igual(listar(env).join(','), '1.webp,3.webp');
  const man = JSON.parse(Buffer.from(env.repo['fotos.json'].b64, 'base64').toString('utf8'));
  igual(man['repuestos/x'].join(','), '1.webp,3.webp', 'el índice de la web tampoco la tiene');
});

// Velocidad: las listas se guardan en memoria y se vuelven a leer cuando algo cambia.
test('velocidad: la lista se reusa de memoria y se refresca al agregar/editar/borrar', () => {
  const env = entorno(); const { llamar, AUTH } = env;
  const id = llamar({ action: 'add', tab: 'Clientes', auth: AUTH, nombre: 'Ana' }).json.id;
  igual(llamar({ action: 'list', tab: 'Clientes', auth: AUTH }).json.rows.length, 1);
  env.planillas[env.ctx.CRM_ID].getSheetByName('Clientes').rows.push([ 'rmano', '', 'Editado a mano' ]);
  igual(llamar({ action: 'list', tab: 'Clientes', auth: AUTH }).json.rows.length, 1, 'sale de memoria (sin releer la planilla)');
  llamar({ action: 'update', tab: 'Clientes', auth: AUTH, id, nombre: 'Ana María' });
  const filas = llamar({ action: 'list', tab: 'Clientes', auth: AUTH }).json.rows;
  igual(filas.length, 2, 'después de un cambio se relee'); igual(filas[0].nombre, 'Ana María');
  llamar({ action: 'delete', tab: 'Clientes', auth: AUTH, id });
  igual(llamar({ action: 'list', tab: 'Clientes', auth: AUTH }).json.rows.length, 1);
});
test('velocidad: un alta pública desde la web también refresca las listas', () => {
  const { llamar, AUTH } = entorno();
  igual(llamar({ action: 'list', tab: 'Pedidos', auth: AUTH }).json.rows.length, 0);
  llamar({ action: 'add', tab: 'Cotizaciones', cliente: 'Web', telefono: '1155556666', detalle: 'x', monto: '1' });
  igual(llamar({ action: 'list', tab: 'Cotizaciones', auth: AUTH }).json.rows.length, 1);
});
test('velocidad: inicio trae todo junto, sin claves, y pide autorización', () => {
  const { llamar, AUTH } = entorno();
  llamar({ action: 'registrar', nombre: 'Leo', email: 'leo@x.com', clave: 'secreta123', telefono: '1144443333' });
  igual(llamar({ action: 'inicio', tab: 'Clientes' }).json.error, 'No autorizado');
  const d = llamar({ action: 'inicio', tab: 'Clientes', auth: AUTH }).json.datos;
  verdad(Array.isArray(d.Clientes) && Array.isArray(d.Pedidos) && Array.isArray(d.Seguimientos) && Array.isArray(d.Cotizaciones) && Array.isArray(d.productos));
  verdad(d.Clientes.length >= 1 && !('clave' in d.Clientes[0]), 'nunca manda la clave');
  igual(d.productos.length, 2);
});
test('velocidad: una lista grande se guarda en trozos y vuelve igual', () => {
  const env = entorno(); const { llamar, AUTH } = env;
  const hoja = env.ctx.hoja('Clientes');
  for (let i = 0; i < 400; i++) hoja.rows.push(['r' + i, '', 'Cliente ' + i + ' ' + 'ñ'.repeat(200)]);
  const a = llamar({ action: 'list', tab: 'Clientes', auth: AUTH }).json.rows;
  verdad([...env.cache.keys()].filter(k => /^lc_.*_l_Clientes_\d+$/.test(k)).length > 1, 'en varios trozos');
  const b = llamar({ action: 'list', tab: 'Clientes', auth: AUTH }).json.rows;
  igual(JSON.stringify(a), JSON.stringify(b)); igual(b.length, 400);
});

test('reserva: un producto sin stock se puede comprar y queda anotado como reserva a 20 días', () => {
  const env = entorno(); env.ctx.productosPorNombre = () => ({ 'pinza hhy-70a': { precio: 70000, stock: false } });
  const r = env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro' })).json;
  igual(r.ok, true); igual(r.total, 140000);
  const h = env.planillas[env.ctx.CRM_ID].getSheetByName('Pedidos'), tit = h.rows[0], fila = h.rows[1];
  const col = t => fila[tit.indexOf(t)];
  verdad(/RESERVA, entrega en 20 días/.test(col('Detalle')), 'el detalle dice reserva');
  verdad(/RESERVA: entrega en 20 días/.test(col('Entrega')), 'la entrega avisa los 20 días');
  igual(JSON.parse(col('Productos (JSON)'))[0].r, 1);
});

// ── Leads de Instagram (v37): lista.html → "Te asesoramos" ──
const LEAD = { action: 'lead_add', tab: 'Clientes', nombre: 'Juan Gómez', whatsapp: '11 3175-1517', rubro: 'Electricista',
  trabajo: 'Crimpar terminales de 95 mm²', utm_source: 'instagram', utm_medium: 'dm', utm_campaign: 'lista', pagina: '/lista.html', t: '9000' };
const filaLead = env => { const h = env.planillas[env.ctx.CRM_ID].getSheetByName('Leads'); const tit = h.rows[0]; return t => h.rows[h.rows.length - 1][tit.indexOf(t)]; };

test('leads: el formulario guarda el lead con rubro, trabajo, utm y página de origen', () => {
  const env = entorno();
  const r = env.llamar(LEAD).json;
  igual(r.ok, true); verdad(/^l\d+/.test(r.id), 'devuelve id');
  const col = filaLead(env);
  igual(col('Nombre'), 'Juan Gómez'); igual(col('WhatsApp'), '1131751517'); igual(col('Rubro'), 'Electricista');
  igual(col('utm_source'), 'instagram'); igual(col('utm_medium'), 'dm'); igual(col('utm_campaign'), 'lista');
  igual(col('Página de origen'), '/lista.html'); igual(col('Estado'), 'Nuevo'); igual(filasDe(env, 'Leads'), 1);
});
test('leads: el texto se sanea (invisibles y fórmulas = + - @) y los utm raros se limpian', () => {
  const env = entorno();
  env.llamar(Object.assign({}, LEAD, { nombre: '=HYPERLINK("x")​ Ana', trabajo: '+cmd|calc @A1', utm_campaign: 'li<s>ta"x', whatsapp: '‪+54 9 11 2222-3333‬' })).json;
  const col = filaLead(env);
  verdad(!/^[=+\-@]/.test(col('Nombre')) && !/​/.test(col('Nombre')), 'nombre sin fórmula ni invisibles: ' + col('Nombre'));
  verdad(!/^[=+\-@]/.test(col('Trabajo a realizar')), 'trabajo sin fórmula');
  igual(col('utm_campaign'), 'listax'); igual(col('WhatsApp'), '5491122223333');
});
test('leads: campo trampa, bot rápido y datos inválidos no guardan nada', () => {
  const env = entorno();
  igual(env.llamar(Object.assign({}, LEAD, { web: 'spam' })).json.ok, true);
  igual(env.llamar(Object.assign({}, LEAD, { t: '300' })).json.ok, true);
  igual(filasDe(env, 'Leads') > 0 ? filasDe(env, 'Leads') : 0, 0, 'trampas: ninguna fila');
  verdad(/WhatsApp/.test(env.llamar(Object.assign({}, LEAD, { whatsapp: '123' })).json.error));
  verdad(/rubro/.test(env.llamar(Object.assign({}, LEAD, { rubro: 'Hacker' })).json.error));
  verdad(/nombre/.test(env.llamar(Object.assign({}, LEAD, { nombre: ' ' })).json.error));
});
test('leads: el mismo WhatsApp no duplica y tiene límite de envíos', () => {
  const env = entorno();
  const a = env.llamar(LEAD).json, b = env.llamar(LEAD).json;
  igual(b.id, a.id); igual(b.repetido, true); igual(filasDe(env, 'Leads'), 1);
  const c = env.llamar(LEAD).json;   // 3.º intento en 10 min: todavía entra (devuelve el mismo)
  igual(c.ok, true);
  const d = env.llamar(LEAD).json;   // 4.º: límite por WhatsApp
  igual(d.ok, false); verdad(/Demasiadas/.test(d.error));
  igual(env.llamar(Object.assign({}, LEAD, { whatsapp: '1144445555' })).json.ok, true, 'otro número sí entra');
});
test('leads: listar y pasar a cliente exigen la clave del CRM', () => {
  const env = entorno(); env.llamar(LEAD);
  igual(env.llamar({ action: 'list', tab: 'Leads' }).json.error, 'No autorizado');
  igual(env.llamar({ action: 'add', tab: 'Leads', nombre: 'x' }).json.error, 'No autorizado');
  igual(env.llamar({ action: 'lead_a_cliente', tab: 'Clientes', id: 'l1' }).json.error, 'No autorizado');
  const rows = env.llamar({ action: 'list', tab: 'Leads', auth: env.AUTH }).json.rows;
  igual(rows.length, 1); igual(rows[0].utmcampaign, 'lista');
});
test('leads: pasar a cliente crea el usuario y lo vincula por ID (sin duplicar)', () => {
  const env = entorno();
  const id = env.llamar(LEAD).json.id;
  const r = env.llamar({ action: 'lead_a_cliente', tab: 'Clientes', id, auth: env.AUTH }).json;
  igual(r.ok, true); igual(r.existente, false); verdad(r.clienteid);
  const cli = env.llamar({ action: 'list', tab: 'Clientes', auth: env.AUTH }).json.rows;
  igual(cli.length, 1); igual(cli[0].id, r.clienteid); igual(String(cli[0].telefono), '1131751517'); igual(cli[0].origen, 'lead');
  const lead = env.llamar({ action: 'list', tab: 'Leads', auth: env.AUTH }).json.rows[0];
  igual(lead.clienteid, r.clienteid); igual(lead.estado, 'Cliente');
  const r2 = env.llamar({ action: 'lead_a_cliente', tab: 'Clientes', id, auth: env.AUTH }).json;
  igual(r2.clienteid, r.clienteid); igual(env.llamar({ action: 'list', tab: 'Clientes', auth: env.AUTH }).json.rows.length, 1, 'idempotente');
  igual(env.llamar({ action: 'lead_a_cliente', tab: 'Clientes', id: 'nada', auth: env.AUTH }).json.ok, false);
});
test('leads: si el WhatsApp ya es un usuario, se vincula a ese', () => {
  const env = entorno();
  env.llamar({ action: 'add', tab: 'Clientes', nombre: 'Juan G (taller)', telefono: '54 9 11 3175-1517', auth: env.AUTH });
  const cid = env.llamar({ action: 'list', tab: 'Clientes', auth: env.AUTH }).json.rows[0].id;
  const id = env.llamar(LEAD).json.id;
  const r = env.llamar({ action: 'lead_a_cliente', tab: 'Clientes', id, auth: env.AUTH }).json;
  igual(r.existente, true); igual(r.clienteid, cid);
  igual(env.llamar({ action: 'list', tab: 'Clientes', auth: env.AUTH }).json.rows.length, 1);
});
test('leads: un lead nuevo avisa al CRM (push que abre Leads) y viene en inicio', () => {
  const env = entorno();
  env.llamar({ action: 'push_suscribir', tab: 'Pedidos', endpoint: 'https://fcm.googleapis.com/fcm/send/abc', auth: env.AUTH });
  let enviados = [];
  env.ctx.UrlFetchApp.fetchAll = reqs => { enviados = reqs; return reqs.map(() => ({ getResponseCode: () => 201, getContentText: () => '' })); };
  env.llamar(LEAD);
  igual(enviados.length, 1, 'se manda el aviso');
  const av = env.llamar({ action: 'push_ultimos', tab: 'Pedidos', auth: env.AUTH }).json.avisos[0];
  verdad(/Nuevo lead: Juan Gómez/.test(av.t)); igual(av.s, 'leads'); verdad(/Electricista/.test(av.b));
  enviados = []; env.llamar(LEAD); igual(enviados.length, 0, 'el mismo WhatsApp repetido no vuelve a avisar');
  const d = env.llamar({ action: 'inicio', tab: 'Clientes', auth: env.AUTH }).json.datos;
  igual(d.Leads.length, 1);
});
test('utm: el pedido por transferencia y el presupuesto web guardan la campaña', () => {
  const env = conProductos();
  igual(env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro', utm_source: 'instagram', utm_medium: 'dm', utm_campaign: '=lista' })).json.ok, true);
  const p = env.llamar({ action: 'list', tab: 'Pedidos', auth: env.AUTH }).json.rows[0];
  igual(p.utmsource, 'instagram'); igual(p.utmmedium, 'dm'); igual(p.utmcampaign, 'lista');
  env.llamar({ action: 'add', tab: 'Cotizaciones', cliente: 'Ana', telefono: '1155550000', detalle: '1x Pinza', monto: '1', utm_source: 'instagram', utm_campaign: 'lista' });
  const c = env.llamar({ action: 'list', tab: 'Cotizaciones', auth: env.AUTH }).json.rows[0];
  igual(c.utmsource, 'instagram'); igual(c.utmcampaign, 'lista');
  // sin utm: columnas vacías
  env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro', cid: 'otro999' }));
  igual(env.llamar({ action: 'list', tab: 'Pedidos', auth: env.AUTH }).json.rows[1].utmcampaign, '');
});
test('utm: Mercado Pago lleva la campaña en la preferencia y la graba en el pedido pagado', () => {
  const env = conProductos(); let body = null;
  env.ctx.MP_TOKEN = 'TEST';
  env.ctx.mpApi = (m, path, b) => {
    if (m === 'post') { body = b; return { code: 201, json: { init_point: 'https://mp.test/x' } }; }
    return { code: 200, json: { id: 777, status: 'approved', status_detail: 'accredited', transaction_amount: 176000, external_reference: 'web-1',
      payment_type_id: 'credit_card', metadata: Object.assign({}, body.metadata) } };
  };
  igual(env.llamar(Object.assign({}, PEDIDO, { action: 'mp_preferencia', zona: 'retiro', utm_source: 'instagram', utm_medium: 'dm', utm_campaign: 'lista' })).json.ok, true);
  igual(body.metadata.utm_campaign, 'lista');
  env.ctx.mpRegistrarPago('777');
  const p = env.llamar({ action: 'list', tab: 'Pedidos', auth: env.AUTH }).json.rows[0];
  igual(p.utmsource, 'instagram'); igual(p.utmcampaign, 'lista');
});


// ── v49: «¿Cómo nos conociste?» solo en la primera compra ──
const colPed = (env, fila, t) => { const sh = env.planillas[env.ctx.CRM_ID].getSheetByName('Pedidos'); return sh.rows[fila][sh.rows[0].indexOf(t)]; };
test('conoció: primera compra sin respuesta se rechaza y no guarda nada', () => {
  const env = conProductos();
  const p = Object.assign({}, PEDIDO, { zona: 'retiro' }); delete p.conocio;
  const r = env.llamar(p).json;
  igual(r.ok, false); verdad(/conociste/.test(r.error)); verdad(filasDe(env, 'Pedidos') <= 0);
});
test('conoció: Redes sociales exige cuál y Otros exige texto', () => {
  const env = conProductos();
  igual(env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro', conocio: 'Redes sociales' })).json.ok, false);
  igual(env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro', conocio: 'Otros' })).json.ok, false);
  igual(env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro', conocio: 'Cualquiera' })).json.ok, false);
  igual(env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro', conocio: 'Redes sociales', conocio_red: 'TikTok', cid: 'r1x' })).json.ok, true);
  igual(colPed(env, 1, 'Cómo nos conoció'), 'Redes sociales · TikTok');
});
test('conoció: Otros guarda el texto limpio', () => {
  const env = conProductos();
  igual(env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro', conocio: 'Otros', conocio_otro: '  un <b>cartel</b>  en la ruta ' })).json.ok, true);
  igual(colPed(env, 1, 'Cómo nos conoció'), 'Otros · un bcartel/b en la ruta');
});
test('conoció: si ya compró (por email o por celular) no se pregunta y usa la primera respuesta', () => {
  const env = conProductos();
  env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro', conocio: 'Facebook' }));
  igual(env.llamar({ action: 'conocio_check', tab: 'Clientes', email: 'ANA@ejemplo.com' }).json.previo, true);
  igual(env.llamar({ action: 'conocio_check', tab: 'Clientes', telefono: '+54 9 11 5555-0000' }).json.previo, true);
  igual(env.llamar({ action: 'conocio_check', tab: 'Clientes', email: 'otro@ejemplo.com', telefono: '1199998888' }).json.previo, false);
  // Segunda compra con otro email pero el mismo celular, sin respuesta (o con otra): queda la primera.
  const r = env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro', email: 'ana2@ejemplo.com', cid: 'segunda1', conocio: 'Conocidos' })).json;
  igual(r.ok, true); igual(colPed(env, 2, 'Cómo nos conoció'), 'Facebook');
  const p3 = Object.assign({}, PEDIDO, { zona: 'retiro', cid: 'tercera1' }); delete p3.conocio;
  igual(env.llamar(p3).json.ok, true); igual(colPed(env, 3, 'Cómo nos conoció'), 'Facebook');
});
test('conoció: conocio_check no devuelve la respuesta (solo si ya compró)', () => {
  const env = conProductos();
  env.llamar(Object.assign({}, PEDIDO, { zona: 'retiro', conocio: 'Facebook' }));
  const r = env.llamar({ action: 'conocio_check', tab: 'Clientes', email: 'ana@ejemplo.com' }).json;
  igual(JSON.stringify(r).indexOf('Facebook'), -1);
});
test('conoció: la consulta tiene límite propio (4 por email cada 10 min)', () => {
  const env = conProductos();
  for (let i = 0; i < 4; i++) igual(env.llamar({ action: 'conocio_check', tab: 'Clientes', email: 'x@ejemplo.com' }).json.ok, true);
  const r = env.llamar({ action: 'conocio_check', tab: 'Clientes', email: 'x@ejemplo.com' }).json;
  igual(r.ok, false); verdad(/Demasiadas/.test(r.error));
});
test('conoció: un pedido cancelado no cuenta como compra previa', () => {
  const env = conProductos();
  env.llamar({ action: 'add', tab: 'Pedidos', auth: env.AUTH, cliente: 'Ana', telefono: '1155550000', estado: 'Cancelado', conocio: 'Facebook', detalle: '1x Pinza HHY-70A', monto: '1' });
  igual(env.llamar({ action: 'conocio_check', tab: 'Clientes', telefono: '1155550000' }).json.previo, false);
});
test('conoció: Mercado Pago lo lleva en la preferencia y lo graba en el pedido pagado', () => {
  const env = conProductos(); let body = null;
  env.ctx.MP_TOKEN = 'TEST';
  env.ctx.mpApi = (m, path, b) => {
    if (m === 'post') { body = b; return { code: 201, json: { init_point: 'https://mp.test/x' } }; }
    return { code: 200, json: { id: 778, status: 'approved', status_detail: 'accredited', transaction_amount: 176000, external_reference: 'web-2',
      payment_type_id: 'credit_card', metadata: Object.assign({}, body.metadata) } };
  };
  igual(env.llamar(Object.assign({}, PEDIDO, { action: 'mp_preferencia', zona: 'retiro', conocio: 'Redes sociales', conocio_red: 'Instagram' })).json.ok, true);
  igual(body.metadata.conocio, 'Redes sociales · Instagram');
  env.ctx.mpRegistrarPago('778');
  igual(env.llamar({ action: 'list', tab: 'Pedidos', auth: env.AUTH }).json.rows[0].conocio, 'Redes sociales · Instagram');
});
test('conoció: el pedido cargado a mano en el CRM guarda el canal', () => {
  const env = conProductos();
  env.llamar({ action: 'add', tab: 'Pedidos', auth: env.AUTH, cliente: 'Juan', telefono: '1144443333', estado: 'Entregado', conocio: 'Mercado Libre', detalle: '1x Pinza HHY-70A', monto: '80000' });
  igual(env.llamar({ action: 'list', tab: 'Pedidos', auth: env.AUTH }).json.rows[0].conocio, 'Mercado Libre');
  igual(env.llamar({ action: 'conocio_check', tab: 'Clientes', telefono: '11 4444-3333' }).json.previo, true);
});

console.log(`\n${ok} OK, ${fallas} con error`);
process.exit(fallas ? 1 : 0);
