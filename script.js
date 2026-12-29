// ─── KLAVIYO ─────────────────────────────────────────────────────
const KL_KEY = 'Ygitdg';
let klUserEmail = localStorage.getItem('kl_email') || null;
let klUserName  = localStorage.getItem('kl_name')  || null;
let klModalMostrado = false;

// ─── CLIENTES → CRM PRIVADO (Google Sheets) ─────────────────────
// Escribe en la MISMA planilla privada del CRM (pestaña Clientes),
// vía el Apps Script del panel. Ya NO usa la planilla publicada.
const CLIENTES_URL = 'https://script.google.com/macros/s/AKfycbxMW0TTu37oiDySEaGgF--ZLXoz3JNEWhoHvzGViQ4vVQMJGX5AeIi-9C4IcY1Uc1P2/exec';

// ─── ESTADÍSTICAS → CRM (eventos de la web) ─────────────────────
// Registra visitas, clicks en categorías, vistas de producto, carrito,
// compras y carritos abandonados en la planilla del CRM. Fire-and-forget.
function _sesionId() {
    try {
        let s = localStorage.getItem('sanou_sid');
        if (!s) { s = 's' + Date.now() + Math.floor(Math.random()*1e5); localStorage.setItem('sanou_sid', s); }
        return s;
    } catch (e) { return 's0'; }
}
function _fuenteTrafico() {
    try {
        const r = (document.referrer || '').toLowerCase();
        if (!r || r.indexOf(location.host) >= 0) return 'directo';
        if (/instagram|ig\./.test(r)) return 'instagram';
        if (/facebook|fb\./.test(r))  return 'facebook';
        if (/tiktok/.test(r))         return 'tiktok';
        if (/google/.test(r))         return 'google';
        if (/whatsapp|wa\.me/.test(r))return 'whatsapp';
        try { return new URL(document.referrer).hostname.replace(/^www\./,''); } catch(e){ return 'otro'; }
    } catch (e) { return 'directo'; }
}
// Cuenta una acción UNA sola vez por persona y por día. Devuelve true si HOY ya se contó.
// (visita/categoria/producto/carrito: si la persona repite en el día, no se vuelve a mandar.)
function _yaContadoHoy(clave) {
    try {
        const hoy = new Date().toISOString().slice(0, 10);
        let o = {};
        try { o = JSON.parse(localStorage.getItem('sanou_ev') || '{}'); } catch (e) {}
        if (o.dia !== hoy) o = { dia: hoy, hechas: {} };   // día nuevo: se reinicia
        if (o.hechas[clave]) return true;                  // ya contado hoy
        o.hechas[clave] = 1;
        localStorage.setItem('sanou_ev', JSON.stringify(o));
        return false;
    } catch (e) { return false; }   // si el storage falla, mejor contar que perder el dato
}
function sanouTrack(tipo, item, extra) {
    if (!CLIENTES_URL) return;
    try {
        extra = extra || {};
        // Deduplicado por persona/día: la visita cuenta 1 por día; producto/categoría/carrito, 1 por ítem por día.
        // Las compras y abandonos NO se deduplican acá (cada uno importa).
        const claveDia = { visita: 'visita', categoria: 'categoria|' + (item || ''),
                           producto: 'producto|' + (item || ''), carrito: 'carrito|' + (item || '') }[tipo];
        if (claveDia && _yaContadoHoy(claveDia)) return;
        const params = new URLSearchParams({
            action: 'evento_add', tab: 'Clientes',
            tipo: tipo, item: item || '', sesion: _sesionId(),
            fuente: extra.fuente || '',
            contacto: extra.contacto || '',
            monto: (extra.monto != null) ? String(extra.monto) : '',
            // Datos de la persona / dispositivo (para las estadísticas)
            pais:     extra.pais     || '',
            region:   extra.region   || '',
            ciudad:   extra.ciudad   || '',
            disp:     extra.disp     || '',
            so:       extra.so       || '',
            nav:      extra.nav      || '',
            idioma:   extra.idioma   || '',
            pantalla: extra.pantalla || ''
        });
        const url = CLIENTES_URL + '?' + params.toString();
        // sendBeacon aguanta el cierre de la página (para el carrito abandonado)
        if (navigator.sendBeacon) navigator.sendBeacon(url);
        else fetch(url, { mode: 'no-cors', keepalive: true });
    } catch (e) { /* silencioso */ }
}
// ── Datos del dispositivo (se leen del navegador, sin API) ──
function _dispositivo() {
    const ua = navigator.userAgent || '';
    if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return 'Tablet';
    if (/Mobi|iPhone|Android.*Mobile|Windows Phone|iPod/i.test(ua)) return 'Móvil';
    return 'Escritorio';
}
function _sistemaOp() {
    const ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
    if (/Android/i.test(ua))          return 'Android';
    if (/Windows/i.test(ua))          return 'Windows';
    if (/Mac OS X|Macintosh/i.test(ua)) return 'macOS';
    if (/Linux/i.test(ua))            return 'Linux';
    return 'Otro';
}
function _navegador() {
    const ua = navigator.userAgent || '';
    if (/Edg\//i.test(ua))                     return 'Edge';
    if (/OPR\/|Opera/i.test(ua))               return 'Opera';
    if (/SamsungBrowser/i.test(ua))            return 'Samsung Internet';
    if (/CriOS/i.test(ua))                     return 'Chrome';
    if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) return 'Chrome';
    if (/Firefox\/|FxiOS/i.test(ua))           return 'Firefox';
    if (/Safari/i.test(ua) && /Version\//i.test(ua)) return 'Safari';
    return 'Otro';
}
function _datosDispositivo() {
    let pantalla = '', idioma = '';
    try { pantalla = window.screen ? (screen.width + 'x' + screen.height) : ''; } catch (e) {}
    try { idioma = (navigator.language || '').slice(0, 10); } catch (e) {}
    return { disp: _dispositivo(), so: _sistemaOp(), nav: _navegador(), idioma: idioma, pantalla: pantalla };
}
// ── Geo por IP (país / provincia / ciudad). Best-effort, cacheado por sesión, nunca frena la visita. ──
function _geoVisita() {
    return new Promise((resolve) => {
        try {
            const cache = sessionStorage.getItem('sanou_geo');
            if (cache) return resolve(JSON.parse(cache));
        } catch (e) {}
        let listo = false;
        const done = (g) => {
            if (listo) return; listo = true;
            try { sessionStorage.setItem('sanou_geo', JSON.stringify(g)); } catch (e) {}
            resolve(g);
        };
        // Si tarda más de 2s, mandamos la visita igual (sin geo).
        setTimeout(() => done({}), 2000);
        // Propio (Vercel, /api/geo): sin servicios de terceros (ipwho.is/geojs los bloqueaba McAfee WebAdvisor).
        fetch('/api/geo', { cache: 'no-store' })
            .then(r => r.ok ? r.json() : {})
            .then(d => done(d && (d.pais || d.ciudad) ? { pais: d.pais || '', region: d.region || '', ciudad: d.ciudad || '' } : {}))
            .catch(() => done({}));
    });
}
// Carrito abandonado: si se va con productos y no compró en esta sesión, lo registramos una vez.
let _compraHecha = false, _abandonoEnviado = false;
function registrarAbandono() {
    try {
        if (_compraHecha || _abandonoEnviado) return;
        if (!Array.isArray(cart) || cart.length === 0) return;
        _abandonoEnviado = true;
        const total = cart.reduce((s, i) => s + (i.price || 0) * i.qty, 0);
        const detalle = cart.map(i => `${i.qty}x ${i.name}`).join(', ');
        const contacto = [localStorage.getItem('kl_name'), localStorage.getItem('kl_email'), localStorage.getItem('kl_phone')]
            .filter(Boolean).join(' · ');
        sanouTrack('abandono', detalle, { monto: total, contacto: contacto });
    } catch (e) { /* silencioso */ }
}

// Guarda/actualiza el cliente en el CRM. Fire-and-forget (no-cors).
// El backend hace upsert por email (no duplica si ya existe).
// ─── ANTI-BOTS (honeypot) ───────────────────────────────────────
// Campo oculto en cada formulario: una persona no lo ve ni lo completa; un bot que llena todo, sí.
// Si viene con texto, el backend responde "ok" pero no guarda nada. Nombre neutro y autocomplete off
// para que el autocompletar del navegador no lo llene (no debe bloquear a clientes reales).
function _hp() {
    try { const c = [...document.querySelectorAll('input[name="hp_campo"]')].find(i => i.value); return c ? c.value.slice(0, 40) : ''; }
    catch (e) { return ''; }
}
document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('form').forEach(f => {
        if (f.querySelector('input[name="hp_campo"]')) return;
        const i = document.createElement('input');
        i.type = 'text'; i.name = 'hp_campo'; i.tabIndex = -1; i.autocomplete = 'off';
        i.setAttribute('aria-hidden', 'true');
        i.style.cssText = 'position:absolute;left:-9999px;top:auto;width:1px;height:1px;opacity:0;pointer-events:none';
        f.appendChild(i);
    });
});

function guardarClienteEnSheet(datos) {
    if (!CLIENTES_URL) return;
    try {
        const params = new URLSearchParams({
            action:   'add',
            tab:      'Clientes',
            nombre:   datos.nombre   || '',
            email:    datos.email    || '',
            telefono: datos.telefono || '',
            empresa:  datos.empresa  || '',
            ciudad:   datos.ciudad   || '',
            origen:   'web',
            notas:    datos.origen   || 'registro web',
            web:      _hp()
        });
        fetch(CLIENTES_URL + '?' + params.toString(), { mode: 'no-cors' }).catch(() => {});   // sin conexión: no frenar ni tirar error
    } catch (e) { /* silencioso: no frenar al cliente si falla la red */ }
}

// ─── CUENTAS: login / registro (misma cuenta en todos los dispositivos) ──
// JSONP: necesitamos LEER la respuesta del servidor (no-cors no deja).
function crmJsonp(params) {
    return new Promise((resolve, reject) => {
        const cb = 'cb_' + Date.now() + Math.floor(Math.random() * 100000);
        const s = document.createElement('script');
        // Si un bloqueador (Brave, Edge/Firefox estricto, uBlock) corta el <script> de Google, se reintenta con fetch (14/12/2026).
        const porFetch = motivo => fetch(CLIENTES_URL + '?' + new URLSearchParams(Object.assign({}, params, { web: _hp(), _: Date.now() })).toString(), { cache: 'no-store' })
            .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
            .then(resolve, () => reject(new Error(motivo)));
        const to = setTimeout(() => { limpiar(); porFetch('timeout'); }, 15000);
        function limpiar() { clearTimeout(to); try { delete window[cb]; } catch (e) { window[cb] = undefined; } if (s.parentNode) s.parentNode.removeChild(s); }
        window[cb] = (data) => { limpiar(); resolve(data); };
        const usp = new URLSearchParams(Object.assign({}, params, { web: _hp(), callback: cb, _: Date.now() }));
        s.src = CLIENTES_URL + '?' + usp.toString();
        s.onerror = () => { limpiar(); porFetch('network'); };
        document.body.appendChild(s);
    });
}
// Encripta la contraseña (PBKDF2). El texto plano NUNCA sale del dispositivo.
async function hashClave(email, pass) {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt: enc.encode('sanou::cuenta::' + String(email).trim().toLowerCase()), iterations: 150000, hash: 'SHA-256' },
        key, 256);
    return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function guardarSesionCliente(c, clave) {
    // Sesión de la cuenta (email + contraseña encriptada): la usa "Mis compras" y el checkout.
    // Solo en sessionStorage: se borra al cerrar la pestaña (no queda guardada en el celu).
    if (clave) { try { sessionStorage.setItem('sanou_cta', JSON.stringify({ email: c.email || '', clave })); } catch (e) {} }
    localStorage.setItem('kl_email', c.email || '');
    localStorage.setItem('kl_cuenta', '1');   // 21/12: solo un login/registro real cuenta como "cuenta" (comprar o suscribirse guarda el email pero no abre sesión)
    localStorage.setItem('kl_name', c.nombre || '');
    localStorage.setItem('kl_phone', c.telefono || '');
    if (c.empresa) localStorage.setItem('kl_empresa', c.empresa);
    if (c.ciudad) localStorage.setItem('kl_ciudad', c.ciudad);
    klUserEmail = c.email || null; klUserName = c.nombre || null;
    if (typeof actualizarSeccionRegistro === 'function') actualizarSeccionRegistro();
    if (typeof actualizarBotonCuenta === 'function') actualizarBotonCuenta();
    renderCuenta();
}
function formAccesoHTML(modo) {
    if (modo === 'registro') {
        return `
        <p class="cuenta-intro">Creá tu cuenta para guardar tus datos y ver tus presupuestos desde cualquier dispositivo.</p>
        <form class="cuenta-form" onsubmit="hacerRegistro(event)">
            <input type="text"  id="acNombre"  placeholder="Nombre y apellido *" required autocomplete="name">
            <input type="email" id="acEmail"   placeholder="Email *" required autocomplete="email">
            <input type="tel" inputmode="tel" id="acTel"     placeholder="Teléfono / WhatsApp *" required autocomplete="tel">
            <input type="text"  id="acEmpresa" placeholder="Empresa / Rubro (opcional)" autocomplete="organization">
            <input type="password" id="acPass" placeholder="Contraseña (mín. 6) *" required minlength="6" autocomplete="new-password">
            <div class="cuenta-err" id="acErr"></div>
            <button type="submit" class="cuenta-submit" id="acBtn">Crear mi cuenta</button>
            <span class="cuenta-legal">¿Ya tenés cuenta? <a href="#" onclick="mostrarLogin(event)">Entrá acá</a></span>
        </form>`;
    }
    return `
        <p class="cuenta-intro">Entrá a tu cuenta para ver tus datos y presupuestos en cualquier celu o compu.</p>
        <form class="cuenta-form" onsubmit="hacerLogin(event)">
            <input type="email"    id="acEmail" placeholder="Email *" required autocomplete="email">
            <input type="password" id="acPass"  placeholder="Contraseña *" required autocomplete="current-password">
            <div class="cuenta-err" id="acErr"></div>
            <button type="submit" class="cuenta-submit" id="acBtn">Entrar</button>
            <span class="cuenta-legal">¿No tenés cuenta? <a href="#" onclick="mostrarRegistro(event)">Creala acá</a></span>
        </form>`;
}
function mostrarLogin(e)    { if (e) e.preventDefault(); document.getElementById('cuentaBody').innerHTML = formAccesoHTML('login'); }
function mostrarRegistro(e) { if (e) e.preventDefault(); document.getElementById('cuentaBody').innerHTML = formAccesoHTML('registro'); }

async function hacerLogin(e) {
    e.preventDefault();
    const btn = document.getElementById('acBtn'), err = document.getElementById('acErr');
    const email = document.getElementById('acEmail').value.trim();
    const pass  = document.getElementById('acPass').value;
    if (!email || !pass) return;
    err.textContent = ''; btn.disabled = true; btn.textContent = 'Entrando…';
    try {
        const clave = await hashClave(email, pass);
        const r = await crmJsonp({ action: 'login', tab: 'Clientes', email, clave });
        if (r && r.ok) { guardarSesionCliente(r.cliente, clave); }
        else { err.textContent = (r && r.error) || 'No se pudo entrar.'; btn.disabled = false; btn.textContent = 'Entrar'; }
    } catch (x) { err.textContent = 'Error de conexión. Reintentá.'; btn.disabled = false; btn.textContent = 'Entrar'; }
}
async function hacerRegistro(e) {
    e.preventDefault();
    const btn = document.getElementById('acBtn'), err = document.getElementById('acErr');
    const nombre  = document.getElementById('acNombre').value.trim();
    const email   = document.getElementById('acEmail').value.trim();
    const tel     = document.getElementById('acTel').value.trim();
    const empresa = document.getElementById('acEmpresa').value.trim();
    const pass    = document.getElementById('acPass').value;
    if (!nombre || !email || !tel || pass.length < 6) { err.textContent = 'Completá los datos (contraseña de 6+).'; return; }
    err.textContent = ''; btn.disabled = true; btn.textContent = 'Creando…';
    try {
        const clave = await hashClave(email, pass);
        const r = await crmJsonp({ action: 'registrar', tab: 'Clientes', nombre, email, telefono: tel, empresa, clave });
        if (r && r.ok) {
            klPush(['identify', { '$email': email, '$first_name': nombre, '$phone_number': tel }]);
            guardarSesionCliente(r.cliente, clave);
        } else { err.textContent = (r && r.error) || 'No se pudo crear la cuenta.'; btn.disabled = false; btn.textContent = 'Crear mi cuenta'; }
    } catch (x) { err.textContent = 'Error de conexión. Reintentá.'; btn.disabled = false; btn.textContent = 'Crear mi cuenta'; }
}

// ─── MI CUENTA ───────────────────────────────────────────────────
function clienteRegistrado() { return !!localStorage.getItem('kl_email') && localStorage.getItem('kl_cuenta') === '1'; }

function openCuenta() {
    renderCuenta();
    document.getElementById('cuentaOverlay').classList.add('active');
    document.getElementById('cuentaPanel').classList.add('active');
    document.body.style.overflow = 'hidden';
}
function closeCuenta() {
    document.getElementById('cuentaOverlay').classList.remove('active');
    document.getElementById('cuentaPanel').classList.remove('active');
    document.body.style.overflow = '';
}

function actualizarBotonCuenta() {
    const btn = document.getElementById('cuentaBtn');
    if (btn) btn.classList.toggle('logueado', clienteRegistrado());
}

function formularioCuentaHTML(pref) {
    pref = pref || {};
    return `
        <p class="cuenta-intro">Registrate para que te reconozcamos, guardar tus favoritos y recibir ofertas.</p>
        <form class="cuenta-form" onsubmit="registrarCliente(event)">
            <input type="text"  id="ccNombre"   placeholder="Nombre y apellido *" value="${pref.nombre||''}" required autocomplete="name">
            <input type="email" id="ccEmail"    placeholder="Email *" value="${pref.email||''}" required autocomplete="email">
            <input type="tel" inputmode="tel" id="ccTelefono" placeholder="Teléfono / WhatsApp *" value="${pref.telefono||''}" required autocomplete="tel">
            <input type="text"  id="ccEmpresa"  placeholder="Empresa / Rubro (opcional)" value="${pref.empresa||''}" autocomplete="organization">
            <input type="text"  id="ccCiudad"   placeholder="Ciudad (opcional)" value="${pref.ciudad||''}" autocomplete="address-level2">
            <button type="submit" class="cuenta-submit">Crear mi cuenta</button>
            <span class="cuenta-legal">Tus datos son solo para contactarte. No los compartimos.</span>
        </form>
    `;
}

function renderCuenta() {
    const body = document.getElementById('cuentaBody');
    if (!body) return;
    const email = localStorage.getItem('kl_email');
    if (!email || !clienteRegistrado()) {
        body.innerHTML = formAccesoHTML('login');
        const em = document.getElementById('acEmail'); if (em && email && !em.value) em.value = email;   // el email que dejó al comprar
        return;
    }

    const nombre   = localStorage.getItem('kl_name')    || '';
    const telefono = localStorage.getItem('kl_phone')   || '';
    const empresa  = localStorage.getItem('kl_empresa') || '';
    const ciudad   = localStorage.getItem('kl_ciudad')  || '';
    const dato = (etq, val) => val ? `<div class="cuenta-dato"><span>${etq}</span><strong>${val}</strong></div>` : '';
    const faltaTel = !telefono;
    body.innerHTML = `
        <div class="cuenta-saludo">
            <div class="cuenta-avatar">${(nombre || email).charAt(0).toUpperCase()}</div>
            <div class="cuenta-saludo-txt">
                <div class="cuenta-hola">¡Hola${nombre ? ', ' + nombre : ''}!</div>
                <div class="cuenta-mail">${email}</div>
            </div>
        </div>
        <div class="cuenta-datos">
            ${dato('Teléfono', telefono)}
            ${dato('Empresa / Rubro', empresa)}
            ${dato('Ciudad', ciudad)}
        </div>
        <button class="cuenta-completar${faltaTel ? '' : ' cuenta-ghost'}" onclick="editarCuenta()">
            ${faltaTel ? 'Completar mis datos' : 'Editar mis datos'}
        </button>
        <button class="cuenta-completar" onclick="verMisCompras()"><i class="fas fa-receipt"></i> Mis compras</button>
        <div class="cuenta-acciones">
            <button onclick="closeCuenta(); openFavs();"><i class="fas fa-heart"></i> Mis favoritos</button>
            <button onclick="closeCuenta(); openOrders();"><i class="fas fa-history"></i> Mis pedidos</button>
        </div>
        <button class="cuenta-logout" onclick="cerrarSesionCliente()"><i class="fas fa-sign-out-alt"></i> Cerrar sesión</button>
    `;
}

// ─── MIS COMPRAS (14/12/2026): pedidos de la web guardados en el CRM, por email + contraseña ───
try { localStorage.removeItem('sanou_cta'); } catch (e) {}   // limpieza: versión del 14/12 que la guardaba de forma permanente
function _sesionCta() { try { return JSON.parse(sessionStorage.getItem('sanou_cta') || 'null'); } catch (e) { return null; } }
function _escH(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
async function verMisCompras(claveNueva) {
    const body = document.getElementById('cuentaBody');
    if (!body) return;
    const email = localStorage.getItem('kl_email') || '';
    let s = _sesionCta();
    if (claveNueva) s = { email, clave: claveNueva };
    if (!s || !s.clave || String(s.email).toLowerCase() !== email.toLowerCase()) {
        // Sesión vieja (sin contraseña guardada): se pide una vez.
        body.innerHTML = `
            <p class="cuenta-intro">Para ver tus compras, confirmá tu contraseña.</p>
            <form class="cuenta-form" onsubmit="confirmarClaveCompras(event)">
                <input type="password" id="acPass" placeholder="Contraseña *" required autocomplete="current-password">
                <div class="cuenta-err" id="acErr"></div>
                <button type="submit" class="cuenta-submit" id="acBtn">Ver mis compras</button>
                <span class="cuenta-legal"><a href="#" onclick="event.preventDefault(); renderCuenta();">Volver</a></span>
            </form>`;
        return;
    }
    body.innerHTML = '<div class="panel-empty"><i class="fas fa-spinner fa-spin"></i><p>Buscando tus compras…</p></div>';
    try {
        const r = await crmJsonp({ action: 'mis_pedidos', tab: 'Pedidos', email: s.email, clave: s.clave });
        if (!r || !r.ok) {
            try { sessionStorage.removeItem('sanou_cta'); } catch (e) {}
            const sinClave = r && /no tiene contraseña/i.test(r.error || '');
            body.innerHTML = sinClave
                ? `<div class="panel-empty"><p>Ese email lo usaste para comprar o consultar, pero todavía no tiene una cuenta con contraseña. Escribinos por WhatsApp y te la activamos.</p></div><a class="cuenta-completar" href="https://wa.me/5491131751517?text=${encodeURIComponent('Hola! Quiero activar mi cuenta de la web con el email ' + s.email)}" target="_blank" rel="noopener">Activar por WhatsApp</a>`
                : `<div class="panel-empty"><p>${_escH((r && r.error) || 'No pudimos ver tus compras.')}</p></div><button class="cuenta-completar" onclick="verMisCompras()">Probar de nuevo</button>`;
            return;
        }
        try { sessionStorage.setItem('sanou_cta', JSON.stringify(s)); } catch (e) {}
        const lista = r.pedidos || [];
        body.innerHTML = `
            <button class="cuenta-volver" onclick="renderCuenta()"><i class="fas fa-arrow-left"></i> Mi cuenta</button>
            <h3 class="cuenta-subtit">Mis compras</h3>
            ${lista.length ? lista.map(o => `
                <div class="order-card">
                    <div class="order-card-header">
                        <span class="order-date"><i class="fas fa-clock"></i> ${_escH(o.fecha)}</span>
                        <span class="order-total">${o.monto ? fmt(o.monto) : ''}</span>
                    </div>
                    <p class="order-det">${_escH(o.detalle)}</p>
                    <div class="order-meta">${o.estado ? `<span class="order-estado">${_escH(o.estado)}</span>` : ''}${o.pago ? `<span>${_escH(o.pago)}</span>` : ''}${o.entrega ? `<span>${_escH(o.entrega)}</span>` : ''}</div>
                </div>`).join('') : '<div class="panel-empty"><i class="fas fa-inbox"></i><p>Todavía no tenés compras con este email.</p></div>'}`;
    } catch (x) {
        body.innerHTML = '<div class="panel-empty"><p>Error de conexión. Probá de nuevo.</p></div><button class="cuenta-completar" onclick="verMisCompras()">Reintentar</button>';
    }
}
async function confirmarClaveCompras(e) {
    e.preventDefault();
    const btn = document.getElementById('acBtn');
    btn.disabled = true; btn.textContent = 'Verificando…';
    const clave = await hashClave(localStorage.getItem('kl_email') || '', document.getElementById('acPass').value);
    verMisCompras(clave);
}

function editarCuenta() {
    const body = document.getElementById('cuentaBody');
    if (!body) return;
    body.innerHTML = formularioCuentaHTML({
        nombre:   localStorage.getItem('kl_name')    || '',
        email:    localStorage.getItem('kl_email')   || '',
        telefono: localStorage.getItem('kl_phone')   || '',
        empresa:  localStorage.getItem('kl_empresa') || '',
        ciudad:   localStorage.getItem('kl_ciudad')  || ''
    });
}

function registrarCliente(e) {
    e.preventDefault();
    const nombre   = document.getElementById('ccNombre').value.trim();
    const email    = document.getElementById('ccEmail').value.trim();
    const telefono = document.getElementById('ccTelefono').value.trim();
    const empresa  = document.getElementById('ccEmpresa').value.trim();
    const ciudad   = document.getElementById('ccCiudad').value.trim();
    if (!email || !nombre || !telefono) return;

    // Identidad local (para "Mi cuenta" y el saludo)
    klUserEmail = email; klUserName = nombre;
    localStorage.setItem('kl_email', email);
    localStorage.setItem('kl_name', nombre);
    localStorage.setItem('kl_phone', telefono);
    localStorage.setItem('kl_empresa', empresa);
    localStorage.setItem('kl_ciudad', ciudad);

    // Guardar en tu Google Sheets (pestaña Clientes)
    guardarClienteEnSheet({ nombre, email, telefono, empresa, ciudad, origen: 'registro web' });
    // Identificar también en Klaviyo
    klPush(['identify', { '$email': email, '$first_name': nombre, '$phone_number': telefono }]);

    actualizarSeccionRegistro();
    actualizarBotonCuenta();
    renderCuenta();
}

function cerrarSesionCliente() {
    ['kl_email','kl_name','kl_phone','kl_empresa','kl_ciudad','kl_cuenta','sanou_envio','sanou_pedido_transf'].forEach(k => localStorage.removeItem(k));
    try { sessionStorage.removeItem('sanou_cta'); } catch (e) {}
    klUserEmail = null; klUserName = null;
    actualizarSeccionRegistro();
    actualizarBotonCuenta();
    renderCuenta();
}

function abrirKlModal() {
    if (klUserEmail || klModalMostrado) return;
    // No tapar un formulario que la persona ya abrió (pagar con Mercado Pago o pedir presupuesto).
    if (document.querySelector('#mpModal.active, #ppModal.active')) return;
    klModalMostrado = true;
    cerrarIosNotif();
    document.getElementById('klOverlay').classList.add('active');
    setTimeout(() => document.getElementById('klModal').classList.add('active'), 10);
}

function cerrarKlModal() {
    document.getElementById('klModal').classList.remove('active');
    document.getElementById('klOverlay').classList.remove('active');
}

// Franja "¿Te guardamos el carrito?" dentro del carrito: visible si hay productos y todavía no dejó el email.
function actualizarKlFranja() {
    const f = document.getElementById('klFranja'); if (!f) return;
    f.hidden = !!klUserEmail || !(typeof cart !== 'undefined' && cart.length);
}
function guardarEmailFranja(e) {
    e.preventDefault();
    const v = (document.getElementById('klFranjaEmail').value || '').trim(); if (!v) return;
    const em = document.getElementById('klEmail'); if (em) em.value = v;
    guardarEmailKlaviyo(e);
    actualizarKlFranja();
}

function abrirKlModalDesdeNotif() {
    cerrarIosNotif();
    klModalMostrado = false;
    abrirKlModal();
}

function cerrarIosNotif() {
    const n = document.getElementById('iosNotif');
    if (!n) return;
    n.classList.remove('show');
    n.classList.add('hide');
}

// Permite descartar la notificación deslizándola hacia arriba con el dedo (celu)
function initIosNotifSwipe() {
    const n = document.getElementById('iosNotif');
    if (!n) return;
    let startY = 0, dy = 0, dragging = false;

    n.addEventListener('touchstart', e => {
        startY = e.touches[0].clientY;
        dy = 0;
        dragging = true;
        n.style.transition = 'none';
    }, { passive: true });

    n.addEventListener('touchmove', e => {
        if (!dragging) return;
        dy = e.touches[0].clientY - startY;
        if (dy > 0) dy = dy * 0.25; // resistencia si arrastra hacia abajo
        n.style.transform = `translateX(-50%) translateY(${dy}px)`;
    }, { passive: true });

    n.addEventListener('touchend', () => {
        if (!dragging) return;
        dragging = false;
        n.style.transition = 'transform 0.25s ease, opacity 0.25s ease';
        if (dy < -40) {
            // deslizó lo suficiente hacia arriba: descartar
            n.style.transform = 'translateX(-50%) translateY(-140px)';
            n.style.opacity = '0';
            setTimeout(() => {
                cerrarIosNotif();
                n.style.transform = '';
                n.style.opacity = '';
                n.style.transition = '';
            }, 250);
        } else {
            // no llegó: vuelve a su lugar
            n.style.transform = '';
            setTimeout(() => { n.style.transition = ''; }, 260);
        }
    });

    // Si fue un deslizamiento (no un toque), no abrir el modal por el onclick
    n.addEventListener('click', e => {
        if (Math.abs(dy) > 10) { e.stopImmediatePropagation(); e.preventDefault(); }
    }, true);
}

// Mostrar notificación iOS al entrar
window.addEventListener('load', () => {
    // Actualizar sección visible de registro
    actualizarSeccionRegistro();

    const titleEl = document.getElementById('iosNotifTitle');
    const msgEl   = document.getElementById('iosNotifMsg');

    if (klUserEmail) {
        // Usuario ya registrado: saludo personalizado por su nombre
        if (titleEl) titleEl.textContent = klUserName ? `¡Hola, ${klUserName}. Bienvenido a San Ou! 👋` : '¡Bienvenido de nuevo a San Ou! 👋';
        if (msgEl)   msgEl.textContent   = 'Mirá las ofertas y productos nuevos 🔧';
    } else {
        // Usuario nuevo: invitación a dejar el mail
        if (titleEl) titleEl.textContent = '¡Bienvenido a San Ou! 👋';
        if (msgEl)   msgEl.textContent   = 'Dejá tu mail y recibí ofertas exclusivas';
    }

    initIosNotifSwipe();
    actualizarBotonCuenta();

    setTimeout(() => {
        const n = document.getElementById('iosNotif');
        if (n) n.classList.add('show');
        // Auto-cerrar a los 6 segundos
        setTimeout(() => cerrarIosNotif(), 6000);
    }, 3500);
});

function actualizarSeccionRegistro() {
    const barra      = document.getElementById('registrate');
    const inner      = document.getElementById('ecbInner');
    const registered = document.getElementById('ecbRegistered');
    if (!inner || !registered) return;
    // Siempre ocultamos el cartel de "ya estás suscripto".
    registered.style.display = 'none';
    if (klUserEmail) {
        // Ya suscripto: no mostramos nada (ni formulario ni cartel).
        if (barra) barra.style.display = 'none';
    } else {
        // Visitante nuevo: mostramos el formulario para suscribirse.
        if (barra) barra.style.display = '';
        inner.style.display = '';
    }
}

function registrarseDesdeSeccion(e) {
    e.preventDefault();
    const email  = document.getElementById('ecbEmail').value.trim();
    const nombre = document.getElementById('ecbNombre').value.trim();
    if (!email) return;

    klUserEmail = email;
    klUserName  = nombre;
    localStorage.setItem('kl_email', email);
    if (nombre) localStorage.setItem('kl_name', nombre);

    klPush(['identify', { '$email': email, '$first_name': nombre || '' }]);
    guardarClienteEnSheet({ nombre, email, origen: 'barra registro' });
    if (typeof actualizarBotonCuenta === 'function') actualizarBotonCuenta();

    actualizarSeccionRegistro();
    cerrarIosNotif();
    cerrarKlModal();
    klTrackCart();
}

function klPush(args) {
    if (window.klaviyo) window.klaviyo.push(args);
    else { window._klOnsite = window._klOnsite || []; window._klOnsite.push(args); }
}

function guardarEmailKlaviyo(e) {
    e.preventDefault();
    const email = document.getElementById('klEmail').value.trim();
    const nombre = document.getElementById('klNombre').value.trim();
    if (!email) return;

    klUserEmail = email;
    klUserName  = nombre;
    localStorage.setItem('kl_email', email);
    if (nombre) localStorage.setItem('kl_name', nombre);

    // Identificar en Klaviyo
    klPush(['identify', { '$email': email, '$first_name': nombre || '' }]);
    guardarClienteEnSheet({ nombre, email, origen: 'popup carrito' });
    if (typeof actualizarBotonCuenta === 'function') actualizarBotonCuenta();

    cerrarKlModal();
    actualizarSeccionRegistro();
    klTrackCart();

    // Si había una compra rápida pendiente, ejecutarla ahora
    const modal = document.getElementById('klModal');
    const pendingId = modal?.dataset.pendingQuickBuy;
    if (pendingId) {
        delete modal.dataset.pendingQuickBuy;
        setTimeout(() => _doQuickBuy(parseInt(pendingId)), 300);
    }
}

function klTrackCart() {
    if (!klUserEmail || cart.length === 0) return;
    const items = cart.map(p => ({
        ProductID: String(p.id),
        ProductName: p.name,
        ProductCategories: [p.category],
        ItemPrice: p.price || 0,
        Quantity: p.qty,
        RowTotal: (p.price || 0) * p.qty,
    }));
    const total = cart.reduce((s, p) => s + (p.price || 0) * p.qty, 0);
    klPush(['track', 'Added to Cart', {
        '$value': total,
        'AddedItemProductName': items[items.length - 1]?.ProductName || '',
        'CheckoutURL': window.location.href,
        'Items': items,
    }]);
}

function suscribirNewsletter(e) {
    e.preventDefault();
    const email = document.getElementById('fnEmail').value.trim();
    if (!email) return;
    klUserEmail = email;
    localStorage.setItem('kl_email', email);
    klPush(['identify', { '$email': email }]);
    klPush(['track', 'Newsletter Signup', { '$email': email }]);
    const btn = e.target.querySelector('.fn-btn');
    btn.textContent = '¡Listo!';
    btn.style.background = '#25D366';
    setTimeout(() => { btn.textContent = 'Suscribirme'; btn.style.background = ''; }, 3000);
}

// ─── CONFIGURACIÓN ──────────────────────────────────────────────
// Reemplazá este número con tu WhatsApp (código de país + número, sin + ni espacios)
const WHATSAPP_NUMBER = '5491131751517';

// URL de la hoja de Google Sheets publicada como CSV (Archivo → Publicar en la web → CSV)
// Dejá vacío ('') para usar los precios del código
const PRICES_CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vTtIfGdbPDoIrVhs0zQPEB_wu_rMGz5280eSTygqqTKpjqaFpcZLWN0fSet_4wKgzcZNNEuk2PfK-i0/pub?output=csv';

// ─── PRODUCTOS ──────────────────────────────────────────────────
const products = window.SANOU_PRODUCTOS || [];
// Un producto SIN FOTOS no se publica: queda apartado hasta que fotos.json (lo actualiza el CRM
// al subir fotos) diga que tiene; ahí se suma a la tienda antes de dibujar.
const SIN_FOTOS = [];
for (let i = products.length - 1; i >= 0; i--) if (!getImgs(products[i]).length) SIN_FOTOS.unshift(products.splice(i, 1)[0]);

const CAT_NAMES = window.SANOU_CAT_NAMES || {};

// ─── ESTADO ─────────────────────────────────────────────────────
const CART_KEY = 'sanou_cart';
let cart = (() => {
    try { return JSON.parse(localStorage.getItem(CART_KEY) || '[]'); }
    catch(e) { return []; }
})();

function saveCart() {
    try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); }
    catch(e) {}
    // Checkout: "Sumá a tu pedido" muestra SOLO los complementos reales de SANOU_COMBOS, con el precio ya sincronizado.
    try {
        const ids = [...new Set(cart.flatMap(i => SANOU_COMBOS[i.id] || []))].filter(id => !cart.some(i => i.id === id));
        const sug = ids.map(id => products.find(p => p.id === id)).filter(p => p && p.price > 0)
            .map(p => ({ id: p.id, name: p.name, sheetName: p.sheetName, price: p.price, precioTransfer: p.precioTransfer, inStock: p.inStock,
                         icon: p.icon, imgs: p.imgs, ext: p.ext, folder: p.folder, catFolder: p.catFolder, category: p.category }));
        localStorage.setItem('sanou_sugeridos', JSON.stringify(sug.slice(0, 3)));
    } catch(e) {}
}

// Re-sincroniza precio/stock de los ítems del carrito con los precios REALES ya cargados del Sheet.
// El carrito guarda una copia del producto; sin esto, un ítem agregado antes de que cargaran los
// precios (o restaurado del localStorage) quedaría con el precio viejo/placeholder.
function syncCartPrices() {
    if (!Array.isArray(cart) || !cart.length) return;
    let changed = false;
    cart.forEach(item => {
        const prod = products.find(p => p.id === item.id);
        if (!prod) return;
        if (item.price !== prod.price) { item.price = prod.price; changed = true; }
        item.precioTransfer = prod.precioTransfer;
        item.oldPrice = prod.oldPrice;
        item.inStock = prod.inStock;
    });
    if (changed) saveCart();
}

// ─── FORMATO ────────────────────────────────────────────────────
function fmt(n) {
    return '$' + n.toLocaleString('es-AR');
}

// ─── RENDER PRODUCTOS ───────────────────────────────────────────
function specsRows(specs) {
    if (!specs || specs.length === 0) return '';
    return specs.map(s => `
        <div class="spec-row">
            <span class="spec-label">${s.l}</span>
            <span class="spec-value">${s.v}</span>
        </div>`).join('');
}

// Precio con transferencia (descuento sobre el precio normal). Se muestra el ahorro exacto en pesos.
function transferHTML(p) {
    const t = p.precioTransfer;
    if (!(t > 0) || !(p.price > t)) return '';
    return `<div class="price-transfer"><i class="fas fa-building-columns" aria-hidden="true"></i><span>Con transferencia</span> <b>${fmt(t)}</b> <em>Ahorrás ${fmt(p.price - t)}</em></div>`;
}
function totalTransfer(lista) {
    return lista.reduce((s, i) => s + ((i.precioTransfer > 0 ? i.precioTransfer : i.price) || 0) * (i.qty || 1), 0);
}
function priceHTML(p) {
    if (!(p.price > 0)) return '';
    if (p.oldPrice > 0) {
        return `<div class="product-price-bar">
                   <span class="price-label">Precio</span>
                   <div class="price-values price-values--stack">
                       <span class="price-old">${fmt(p.oldPrice)}</span>
                       <span class="price-amount">${fmt(p.price)}</span>
                   </div>
               </div>${transferHTML(p)}`;
    }
    return `<div class="product-price-bar">
               <span class="price-label">Precio</span>
               <div class="price-values"><span class="price-amount">${fmt(p.price)}</span></div>
           </div>${transferHTML(p)}`;
}

// Carpetas con "+" (ej. "HHY-500 + Bomba"): en la URL el "+" va como %2B; si no, Vercel lo toma como espacio y la foto da 404.
function segURL(s) { return String(s).replace(/\+/g, '%2B'); }
function getImgs(p) {
    if (!p.imgs || p.imgs === 0) return [];
    const catFolder = segURL(p.catFolder || p.category);
    const folder = segURL(p.folder || p.name);
    if (Array.isArray(p.imgs)) {
        return p.imgs.map(f => `productos/${catFolder}/${folder}/${f}`);
    }
    const ext = p.ext || 'jpg';
    return Array.from({ length: p.imgs }, (_, i) =>
        `productos/${catFolder}/${folder}/${i + 1}.${ext}`
    );
}

// ¿El dispositivo NO tiene hover (celular/tablet táctil)? Ahí el recorte 3D se muestra siempre.
function _sinHover(){ try { return matchMedia('(hover:none)').matches; } catch(e){ return false; } }
// ── Config del efecto 3D por producto: hacia dónde SOBRESALE y qué tan grande ──
// 'o' = punto de anclaje (transform-origin/object-position). La herramienta CRECE hacia el
// lado opuesto del anclaje. Ej: 'left bottom' → crece hacia ARRIBA y DERECHA.
//   'center bottom' → costados + arriba (base en la línea)
//   'center center' → todo alrededor (costados, arriba y abajo)
//   'left bottom'   → arriba + derecha    | 'right bottom' → arriba + izquierda
//   'left top'      → abajo + derecha     | 'right top'    → abajo + izquierda
// 'escala' = cuánto se agranda al pasar el mouse.
// Config del efecto 3D por producto (por dónde sobresale y cuánto crece).
// Estos son los valores por defecto/históricos; los que Nicolás edita desde el CRM viven
// en recortes.json y TIENEN PRIORIDAD (se cargan más abajo en RECORTE_JSON).
const RECORTE_CFG = {
    'HHY-120A':               { o: 'center bottom', escala: 1.55 },  // costados + arriba
    'HHY-300CF + Bomba':      { o: 'center center', escala: 1.35 },  // todo alrededor
    'HHY-500 + Bomba':        { o: 'left bottom',   escala: 1.45 },  // arriba + derecha (más grande)
    'Cortadora de Varilla 22mm': { o: 'left top',   escala: 1.35 }   // abajo + derecha
};
// Config editada desde el CRM (recortes.json): { "<folder>": { x, y, escala } } con x/y en %.
let RECORTE_JSON = {};
// Devuelve la config a aplicar para un producto: primero lo que se editó en el CRM,
// después lo hardcodeado, y si no hay nada, un default según la forma de la imagen.
function _cfgDe(folder, img){
    const j = RECORTE_JSON[folder];
    if (j && typeof j.x === 'number') return { o: j.x + '% ' + j.y + '%', escala: j.escala || 1.35 };
    const h = RECORTE_CFG[folder];
    if (h) return h;
    const ratio = img && img.naturalWidth ? img.naturalWidth / img.naturalHeight : 1;
    return ratio > 1.05 ? { o: 'center center', escala: 1.3 }   // ancho: todo alrededor
                        : { o: 'center bottom', escala: 1.3 };  // vertical: costados + arriba
}
// Aplica a la FOTO normal el encuadre editado en el CRM (recortes.json): object-fit (cover/contain)
// y object-position (qué parte se ve cuando recorta). Si no hay config, queda el default del CSS.
function _baseLoaded(img){
    const folder = img.getAttribute('data-folder') || '';
    const j = RECORTE_JSON[folder];
    if (!j) return;
    if (j.ffit) { img.style.objectFit = j.ffit; img.style.background = (j.ffit === 'contain') ? '#fff' : ''; }
    if (j.fpos) { img.style.objectPosition = j.fpos; img.style.transformOrigin = j.fpos; }
    if (j.fzoom) img.style.setProperty('--fzoom', j.fzoom);
}
// Encuadre de las fotos de CATEGORÍA: cada categoría muestra la foto de un producto.
// Reusamos el encuadre (fpos = qué parte se ve / fzoom = acercamiento) que se edita en el CRM
// con "Encuadre foto" de ese producto. Si algún día se edita aparte, una entrada "cat:<slug>"
// en recortes.json tiene prioridad. Las categorías con foto compuesta (mordazas, motores, otros)
// no tienen producto y quedan centradas.
const CAT_FOTO_FOLDER = {
    pinzas: 'HHY-70A', dobladoras: 'HHW-2J', cortahierro: 'Cortadora de Varilla 22mm',
    bombas: 'HHB-700', sacabocados: 'HHK-8', cilindros: 'HHYG-10D',
    cortadoras: '120HS', extractores: 'HHL-5', punzonadoras: 'HHM-60'
};
function aplicarEncuadreCategorias(){
    document.querySelectorAll('.category-card[data-cat]').forEach(card => {
        const cat = card.getAttribute('data-cat');
        const j = RECORTE_JSON['cat:' + cat] || RECORTE_JSON[CAT_FOTO_FOLDER[cat]];
        if (!j) return;
        if (j.fpos)  card.style.backgroundPosition = j.fpos;
        if (j.fzoom && j.fzoom > 1) card.style.backgroundSize = Math.round(j.fzoom * 100) + '%';
    });
}
// Trae recortes.json (lo que Nicolás editó en el CRM) y reaplica a lo ya cargado (recortes 3D + fotos).
(function cargarRecortesJSON(){
    fetch('recortes.json?_=' + Date.now())
        .then(r => r.ok ? r.json() : {})
        .then(j => {
            RECORTE_JSON = j || {};
            document.querySelectorAll('.prod-pop.pop-ok').forEach(_popLoaded);
            document.querySelectorAll('.prod-base').forEach(_baseLoaded);
            aplicarEncuadreCategorias();
        })
        .catch(() => {});
})();
function _popClase(folder){ return 'prod-pop'; }
// Precarga los recortes de las tarjetas ya renderizadas (solo en compu, donde se usa el hover),
// en segundo plano, para que al pasar el mouse aparezcan al instante (sin esperar la descarga).
function precargarPops(){
    if (_sinHover()) return;
    const cargar = () => {
        document.querySelectorAll('.prod-pop[data-pop]').forEach(pop => {
            pop.src = pop.getAttribute('data-pop');
            pop.removeAttribute('data-pop');
        });
    };
    if ('requestIdleCallback' in window) requestIdleCallback(cargar, { timeout: 1500 });
    else setTimeout(cargar, 500);
}
// Al cargar el recorte, aplica su configuración (o una por defecto según la forma).
function _popLoaded(img){
    img.classList.add('pop-ok');
    const folder = img.getAttribute('data-folder') || '';
    const cfg = _cfgDe(folder, img);
    img.style.objectPosition = cfg.o;
    img.style.transformOrigin = cfg.o;
    img.style.setProperty('--pop-scale', cfg.escala);
    // Marcamos la tarjeta con una clase simple (evita usar :has() en CSS, que friza la página).
    const card = img.closest('.product-card, .feat-card');
    if (card) card.classList.add('tiene-pop');
}
// Recortes que existen (recortes/lista.json, lo genera gen-seo-paginas.js): solo se piden esos,
// así los productos sin recorte no generan pedidos 404. Si la lista no carga, se comporta como antes.
let _recLista = null;
try { fetch('recortes/lista.json?_=' + Math.floor(Date.now() / 3600000)).then(r => r.ok ? r.json() : null).then(a => { if (Array.isArray(a)) _recLista = new Set(a); }).catch(() => {}); } catch (e) {}
function _hayRecorte(folder) { return !_recLista || _recLista.has(String(folder)); }
function cardMedia(p) {
    const imgs = getImgs(p);
    // Recorte transparente opcional (carpeta /recortes/<folder>.png): al pasar el mouse,
    // la herramienta "sale" del marco. Se carga solo al hacer hover; si no existe, se ignora.
    const folder = p.folder || p.name;
    // El recorte se carga recién al pasar el mouse (data-pop), para no pedir imágenes de más.
    // En el celular (sin hover) el recorte se muestra SIEMPRE → se carga directo (src).
    // En la compu se carga en segundo plano/al pasar el mouse (data-pop).
    const _rec = `recortes/${encodeURIComponent(folder)}.png`;
    // FD_PNG_ALRAS: el recorte se muestra SIEMPRE (como en destacados), al ras izquierda+abajo.
    const _alras = (typeof FD_PNG_ALRAS !== 'undefined') && FD_PNG_ALRAS.indexOf(folder) !== -1;
    const _srcAttr = (_alras || _sinHover()) ? `src="${_rec}"` : `data-pop="${_rec}"`;
    const pop = !_hayRecorte(folder) ? '' : `<img class="prod-pop${_alras ? ' prod-pop-alras' : ''}" alt="" aria-hidden="true" data-folder="${String(folder).replace(/"/g,'&quot;')}" ${_srcAttr} onload="_popLoaded(this)" onerror="this.remove()">`;
    if (imgs.length > 0) {
        const fdata = `data-folder="${String(folder).replace(/"/g,'&quot;')}"`;
        return `<div class="product-media${_alras ? ' product-media-alras' : ''}"><img class="prod-base" ${fdata} src="${imgs[0]}" alt="${p.name}" loading="lazy" onload="_baseLoaded(this)" onerror="this.parentElement.outerHTML='<div class=\\'product-media product-media-icon\\'><i class=\\'fas ${p.icon}\\'></i></div>'">${pop}</div>`;
    }
    return `<div class="product-media product-media-icon"><i class="fas ${p.icon}"></i></div>`;
}
// Carga el recorte (para el efecto hover) recién cuando el mouse entra a la tarjeta:
// así los productos sin recorte no hacen ningún pedido de más.
document.addEventListener('mouseover', function (e) {
    const card = e.target.closest && e.target.closest('.product-card, .feat-card');
    if (!card) return;
    const pop = card.querySelector('.prod-pop[data-pop]');
    if (pop) { if (!_hayRecorte(pop.dataset.folder)) { pop.remove(); return; } pop.src = pop.getAttribute('data-pop'); pop.removeAttribute('data-pop'); }
}, { passive: true });

function getVideo(p) {
    if (!p.video) return null;
    if (typeof p.video === 'string') return p.video; // URL de YouTube o ruta explícita
    const catFolder = p.catFolder || p.category;
    const folder = p.folder || p.name;
    return `productos/${segURL(catFolder)}/${segURL(folder)}/video.mp4`;
}

function buildVideoContent(url) {
    const yt = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]+)/);
    if (yt) {
        return `<iframe src="https://www.youtube.com/embed/${yt[1]}?rel=0&modestbranding=1" allowfullscreen allow="autoplay; encrypted-media"></iframe>`;
    }
    return `<video src="${url}" controls playsinline></video>`;
}

function modalMedia(p) {
    const imgs = getImgs(p);
    const videoSrc = getVideo(p);
    const items = [
        ...imgs.map(src => ({ type: 'img', src })),
        ...(videoSrc ? [{ type: 'video', src: videoSrc }] : [])
    ];

    if (items.length === 0) {
        return `<div class="modal-icon"><i class="fas ${p.icon}"></i></div>`;
    }
    if (items.length === 1 && items[0].type === 'img') {
        return `<div class="modal-img" style="--fondo:url('${items[0].src}')"><img src="${items[0].src}" alt="${p.name}" onerror="this.parentElement.outerHTML='<div class=\\'modal-icon\\'><i class=\\'fas ${p.icon}\\'></i></div>'"></div>`;
    }

    const slides = items.map((item, i) => {
        const active = i === 0 ? ' active' : '';
        const inner = item.type === 'video'
            ? buildVideoContent(item.src)
            : `<img src="${item.src}" alt="${p.name} ${i + 1}" onerror="this.style.display='none'">`;
        // --fondo: la misma foto, difuminada, rellena el alto extra en compu (la foto entra entera)
        const fondo = item.type === 'video' ? '' : ` style="--fondo:url('${item.src}')"`;
        return `<div class="carousel-slide${active}"${fondo}>${inner}</div>`;
    }).join('');

    const dots = items.map((_, i) =>
        `<button class="carousel-dot${i === 0 ? ' active' : ''}" onclick="carouselGo(${i})"></button>`
    ).join('');

    return `
        <div class="modal-carousel" id="modalCarousel" data-current="0" data-total="${items.length}">
            <div class="carousel-track">${slides}</div>
            <button class="carousel-prev" onclick="carouselStep(-1)"><i class="fas fa-chevron-left"></i></button>
            <button class="carousel-next" onclick="carouselStep(1)"><i class="fas fa-chevron-right"></i></button>
            <div class="carousel-dots">${dots}</div>
        </div>`;
}

function carouselStep(dir) {
    const el = document.getElementById('modalCarousel');
    if (!el) return;
    const total = parseInt(el.dataset.total);
    const current = parseInt(el.dataset.current);
    carouselGo((current + dir + total) % total);
}

function carouselGo(idx) {
    const el = document.getElementById('modalCarousel');
    if (!el) return;
    el.dataset.current = idx;
    el.querySelectorAll('.carousel-slide').forEach((s, i) => s.classList.toggle('active', i === idx));
    el.querySelectorAll('.carousel-dot').forEach((d, i) => d.classList.toggle('active', i === idx));
}

let _currentFilter = 'all';
let productsShuffled = []; // copia mezclada SOLO para la vista "Todas las categorías"

// Badge de descuento (%) calculado con el precio propio vs. el de mercado libre
function discountBadge(p) {
    if (p.price > 0 && p.oldPrice > p.price) {
        const off = Math.round((1 - p.price / p.oldPrice) * 100);
        if (off >= 1) return `<span class="discount-badge">-${off}%</span>`;
    }
    return '';
}

// Tarjeta de producto (compartida entre la grilla de productos y la de destacados)
function stockChipHTML(p) {
    if (p.inStock === false)
        return '<span class="stock-chip stock-chip--reserva"><i class="fas fa-clock"></i> Sin stock · Reservalo: entrega en 20 días</span>';
    // quedan: unidades exactas que quedan (se carga en catalogo-productos.js).
    if (p.quedan === 1)
        return '<span class="stock-chip stock-chip--low"><i class="fas fa-fire"></i> ¡Queda 1 sola en stock!</span>';
    if (p.quedan > 1)
        return `<span class="stock-chip stock-chip--low"><i class="fas fa-fire"></i> ¡Quedan solo ${p.quedan} en stock!</span>`;
    if (p.lowStock)
        return '<span class="stock-chip stock-chip--low"><i class="fas fa-fire"></i> ¡Pocas unidades!</span>';
    return '<span class="stock-chip"><i class="fas fa-check"></i> En stock</span>';
}

// Aviso de stock SOLO cuando cambia la compra (reserva / pocas unidades); "En stock" ya no se muestra.
function avisoStockCard(p) {
    if (p.inStock === false) return '<p class="pc-aviso pc-aviso--reserva"><i class="fas fa-clock"></i> Sin stock · entrega en 20 días</p>';
    if (p.quedan === 1) return '<p class="pc-aviso"><i class="fas fa-fire"></i> ¡Queda 1 sola!</p>';
    if (p.quedan > 1) return `<p class="pc-aviso"><i class="fas fa-fire"></i> ¡Quedan solo ${p.quedan}!</p>`;
    if (p.lowStock) return '<p class="pc-aviso"><i class="fas fa-fire"></i> ¡Pocas unidades!</p>';
    return '';
}
// Tarjeta del catálogo, compacta: foto, nombre, el dato principal, precio y botones de compra.
// La descripción y la ficha técnica completas se ven al abrir el producto.
function productCardHTML(p) {
    const isFav = getFavs().includes(p.id);
    return `
        <div class="product-card pc-compacta${p.inStock === false ? ' a-reserva' : ''}" id="pc-${p.id}" onclick="openModal(${p.id})" style="cursor:pointer">
            ${discountBadge(p)}
            <button class="fav-icon-btn${isFav ? ' active' : ''}" data-id="${p.id}" onclick="event.stopPropagation(); toggleFav(${p.id})" title="Guardar en favoritos">
                <i class="fas fa-heart"></i>
            </button>
            ${cardMedia(p)}
            <div class="product-info">
                <h3 class="product-name">${p.name}</h3>
                ${p.badge ? `<p class="pc-dato">${p.badge}</p>` : ''}
                ${avisoStockCard(p)}
                <div class="pc-abajo">
                ${priceHTML(p)}
                <div class="product-buttons" onclick="event.stopPropagation()">
                    <button class="btn-add-cart" id="add-${p.id}" onclick="addToCart(${p.id})" >
                        <i class="fas fa-cart-plus" aria-hidden="true"></i> ${p.inStock === false ? 'Reservar' : 'Agregar al carrito'}
                    </button>
                    <button class="btn-quick-buy btn-comprar-ahora" onclick="quickBuy(${p.id})" >
                        <i class="fas fa-bolt" aria-hidden="true"></i> ${p.inStock === false ? 'Reservar ahora' : 'Comprar ahora'}
                    </button>
                </div>
                <button class="pc-ver" onclick="event.stopPropagation(); openModal(${p.id})">Ver detalles <i class="fas fa-arrow-right"></i></button>
                </div>
            </div>
        </div>`;
}

function renderProducts(filter, showAll = false) {
    _currentFilter = filter;
    // "all" usa la copia mezclada; cada categoría mantiene su orden original
    let list = filter === 'all'
        ? (productsShuffled.length ? productsShuffled : products)
        : products.filter(p => p.category === filter || (p.extraCategories && p.extraCategories.includes(filter)));
    // Los productos SIN stock van al final de todo (en "Todas" y en cada categoría). Orden estable.
    list = [...list].sort((a, b) => (a.inStock === false ? 1 : 0) - (b.inStock === false ? 1 : 0));
    const grid = document.getElementById('productsGrid');
    const verMasWrap = document.getElementById('verMasWrap');

    if (list.length === 0) {
        grid.innerHTML = '<div class="tienda-vacio"><i class="fas fa-box-open"></i><h4>Todavía no hay productos en esta categoría</h4><p>Mirá el resto del catálogo o consultanos por lo que necesitás.</p><div class="tienda-vacio-btns"><button type="button" onclick="filterProducts(\'all\')">Ver todos los productos</button><a href="https://wa.me/5491131751517?text=Hola%20San%20Ou!%20Busco%20una%20herramienta." target="_blank" rel="noopener"><i class="fab fa-whatsapp"></i> Consultar</a></div></div>';
        if (verMasWrap) verMasWrap.style.display = 'none';
        return;
    }

    const limite = window.innerWidth <= 768 ? 4 : 8;
    const mostrar = (showAll || list.length <= limite) ? list : list.slice(0, limite);

    grid.innerHTML = mostrar.map(productCardHTML).join('');
    precargarPops();   // deja los recortes listos para que el hover sea instantáneo

    // Contador de productos
    const countEl = document.getElementById('productCount');
    if (countEl) {
        countEl.textContent = list.length === products.length
            ? `${list.length} productos`
            : `${list.length} producto${list.length !== 1 ? 's' : ''}`;
        countEl.style.display = 'inline';
    }

    // Mostrar u ocultar botón "Ver más"
    if (verMasWrap) {
        verMasWrap.style.display = (!showAll && list.length > limite) ? 'flex' : 'none';
    }
}

function mostrarTodosProductos() {
    renderProducts(_currentFilter, true);
    document.getElementById('verMasWrap').style.display = 'none';
}

// ─── FICHA DE PRODUCTO: "Cómo comprar" y "Combinalo con" (19/11/2026) ───────────────
// Datos reales de envios.html: pagos, zonas de envío con precio fijo, retiro en el depósito y garantía de fábrica.
// No se promete fecha exacta de entrega (depende del transporte).
// Garantía (pedido de Nicolás, 03/12/2026): solo por desperfectos de fábrica; el mal uso no tiene cambio ni reembolso.
// Si la ficha ya trae su propia característica "Garantía" (ej. un producto sin garantía), manda esa.
const GARANTIA_TXT = 'Cubre únicamente desperfectos de fábrica. No cubre daños por mal uso, golpes, sobrecarga o uso distinto al previsto: en esos casos no corresponde cambio ni reembolso.';
function garantiaHTML(p) {
    if ((p.allSpecs || p.specs || []).some(s => /^garant/i.test(s.l))) return '';
    return `<p class="mf-garantia"><i class="fas fa-shield-halved" aria-hidden="true"></i><span><b>Garantía de fábrica.</b> ${GARANTIA_TXT}</span></p>`;
}
function compraInfoHTML(p) {
    return `<div class="compra-info" aria-label="Cómo comprar">
        <div class="ci-row"><i class="fas fa-credit-card" aria-hidden="true"></i><div><b>Pagá como quieras</b><span>Mercado Pago: tarjeta, débito, cuotas o dinero en cuenta · Transferencia con precio especial</span></div></div>
        <div class="ci-row"><i class="fas fa-truck" aria-hidden="true"></i><div><b>Envíos a todo el país</b><span>CABA $5.500 · GBA desde $7.000 · Interior por Vía Cargo</span></div></div>
        <div class="ci-row"><i class="fas fa-warehouse" aria-hidden="true"></i><div><b>Retiro sin cargo</b><span>En nuestro depósito (Versalles, CABA) · Lunes a viernes de 9 a 16:30</span></div></div>
        <div class="ci-row"><i class="fas fa-shield-halved" aria-hidden="true"></i><div><b>Garantía por desperfectos de fábrica</b><span>No cubre mal uso (sin cambio ni reembolso) · <a href="envios.html" target="_blank" rel="noopener">Envíos y garantía</a></span></div></div>
    </div>`;
}
// Complementos REALES, solo cuando la ficha lo confirma (cilindros: "bomba recomendada"; HHM-60: no incluye bomba;
// CH-70: bomba externa no incluida; juego de matrices y pernos del HHK-8; cuchillas de la HHG-22; conformadores de 4 mm para la HHY-70A).
const SANOU_COMBOS = { 19: [13], 20: [13], 21: [13], 22: [13], 23: [13], 33: [13], 87: [13], 13: [19, 22], 16: [56, 62], 8: [55], 1: [54] };
function combosHTML(p) {
    const ids = (SANOU_COMBOS[p.id] || []).filter(id => products.some(x => x.id === id && x.price > 0));
    if (!ids.length || !(p.price > 0)) return '';
    return `<div class="combo-box"><h3 class="combo-tit"><i class="fas fa-link" aria-hidden="true"></i> Combinalo con</h3>${ids.map(id => {
        const c = products.find(x => x.id === id); const img = (getImgs(c) || [])[0];
        const tot = p.price + c.price, totT = (p.precioTransfer > 0 ? p.precioTransfer : p.price) + (c.precioTransfer > 0 ? c.precioTransfer : c.price);
        return `<div class="combo-item">
            ${img ? `<img src="${img}" alt="${c.name}" loading="lazy" width="64" height="64">` : ''}
            <div class="combo-txt"><button type="button" class="combo-nom" onclick="openModal(${c.id})">${c.name}</button><span>${fmt(c.price)}</span></div>
            <div class="combo-tot"><small>Los 2: <b>${fmt(tot)}</b>${totT < tot ? ` · transferencia ${fmt(totT)}` : ''}</small>
            <button type="button" class="combo-btn" onclick="addToCart(${p.id}); addToCart(${c.id}); closeModal()"><i class="fas fa-cart-plus" aria-hidden="true"></i> Agregar los 2</button></div>
        </div>`; }).join('')}</div>`;
}

// "Qué incluye": sale SOLO de la ficha técnica (características que dicen incluye / contenido / matrices / accesorios).
function incluyeTexto(p) {
    const s = (p.allSpecs || p.specs || []).find(x => /^(incluye|incluido|contenido|matrices incluidas|accesorios incluidos|conformadores incluidos|presentaci[oó]n)/i.test(x.l) && !/^(s[ií]|no)$/i.test(String(x.v).trim()) && !/^no /i.test(String(x.v).trim()));
    if (!s) return '';
    const v = String(s.v).trim();
    if (/^(incluye|incluido|presentaci|contenido)/i.test(s.l)) return v.charAt(0).toLowerCase() + v.slice(1);
    return s.l.replace(/\s*incluid[oa]s?$/i, '').toLowerCase() + ': ' + v;   // "matrices: 6 / 10 / 16 mm²"
}

// ─── MODAL DE DETALLE ────────────────────────────────────────────
// Precio de la ficha. Si los precios del Sheet todavía no llegaron (link compartido que abre el
// producto directo), muestra "Cargando precio…" y se actualiza solo cuando llegan: nunca
// "Consultá el precio" para un producto que tiene precio publicado.
let _preciosListos = false;
function precioFichaHTML(p) {
    const precio = p.price > 0
        ? `<div class="mf-precio">${p.oldPrice > p.price ? `<span class="price-old">${fmt(p.oldPrice)}</span>` : ''}<span class="mf-precio-n">${fmt(p.price)}</span>${p.precioTransfer > 0 && p.price > p.precioTransfer ? `<span class="mf-trans"><b>${fmt(p.precioTransfer)}</b> por transferencia <em>(ahorrás ${fmt(p.price - p.precioTransfer)})</em></span>` : ''}</div>`
        : (_preciosListos ? '<div class="modal-consultar">Consultá el precio por WhatsApp</div>' : '<div class="modal-consultar mf-precio-cargando" aria-live="polite">Cargando precio…</div>');
    return precio + stockChipHTML(p);
}
// Barra fija de compra (solo celular): aparece cuando los botones de la ficha quedan fuera de la vista.
function barraPrecioHTML(p) {
    if (p.precioTransfer > 0 && p.price > p.precioTransfer) return `<b>${fmt(p.precioTransfer)}</b><small>por transferencia</small>`;
    if (p.price > 0) return `<b>${fmt(p.price)}</b>`;
    return '';
}
let _mfBarraObs = null;
function activarBarraCompra() {
    const modal = document.getElementById('productModal');
    const barra = modal && modal.querySelector('.mf-barra'), botones = modal && modal.querySelector('.modal-buttons');
    if (_mfBarraObs) { _mfBarraObs.disconnect(); _mfBarraObs = null; }
    if (!barra || !botones || !('IntersectionObserver' in window)) return;
    _mfBarraObs = new IntersectionObserver(([e]) => {
        // Se muestra solo cuando los botones ya quedaron arriba (no antes de llegar a ellos).
        const pasados = !e.isIntersecting && e.boundingClientRect.top < (e.rootBounds ? e.rootBounds.top : 0) + 10;
        barra.classList.toggle('visible', pasados);
    }, { root: modal, threshold: 0 });
    _mfBarraObs.observe(botones);
}
function refrescarFichaAbierta() {
    const modal = document.getElementById('productModal');
    const m = (location.hash || '').match(/^#producto-(\d+)$/);
    if (!modal || !modal.classList.contains('active') || !m) return;
    const p = products.find(x => x.id === parseInt(m[1], 10));
    const fila = modal.querySelector('.mf-precio-fila');
    if (p && fila) fila.innerHTML = precioFichaHTML(p);
    const bp = modal.querySelector('.mf-barra-precio');
    if (p && bp) bp.innerHTML = barraPrecioHTML(p);
}

function openModal(id) {
    const p = products.find(x => x.id === id);
    if (!p) return;   // si el producto no existe, no hacemos nada (evita que se corte el JS)
    sanouTrack('producto', p.name);
    // GA4 — vista de producto
    if (typeof gtag !== 'undefined') {
        gtag('event', 'view_item', {
            items: [{ item_id: String(p.id), item_name: p.name, item_category: p.category, price: p.price || 0 }]
        });
    }
    document.getElementById('modalBody').innerHTML = `
        <div class="modal-product">
            ${discountBadge(p)}
            ${modalMedia(p)}
            <div class="modal-details">
                <span class="product-badge">${p.badge || CAT_NAMES[p.category]}</span>
                <h2 class="modal-title">${p.name}</h2>
                <div class="mf-precio-fila">
                    ${precioFichaHTML(p)}
                </div>
                ${incluyeTexto(p) ? `<div class="mf-incluye"><i class="fas fa-box-open" aria-hidden="true"></i> <span>Incluye ${incluyeTexto(p)}</span></div>` : ''}
                <div class="modal-buttons">
                    <button class="btn-add-cart" onclick="addToCart(${p.id}); closeModal()" >
                        <i class="fas fa-cart-shopping" aria-hidden="true"></i> ${p.inStock === false ? 'Reservar' : 'Agregar al carrito'}
                    </button>
                    <button class="btn-quick-buy mf-rapida btn-comprar-ahora" onclick="quickBuy(${p.id})" >
                        <i class="fas fa-bolt" aria-hidden="true"></i> ${p.inStock === false ? 'Reservar ahora' : 'Comprar ahora'}
                    </button>
                    <a class="btn-wa-ficha" href="https://api.whatsapp.com/send?phone=${WHATSAPP_NUMBER}&text=${encodeURIComponent('Hola San Ou! Me interesa: ' + p.name)}" target="_blank" rel="noopener" onclick="sanouTrack('whatsapp', ${JSON.stringify(p.name).replace(/"/g, '&quot;')})">
                        <i class="fab fa-whatsapp" aria-hidden="true"></i> Consultar por WhatsApp
                    </a>
                </div>
                ${combosHTML(p)}
                <details class="mf-acc"${window.innerWidth > 700 ? ' open' : ''}>
                    <summary><i class="fas fa-list-ul" aria-hidden="true"></i> Características técnicas</summary>
                    <div class="mf-acc-cuerpo">
                        <p class="modal-desc">${p.desc}</p>
                        ${p.instagram ? `<a class="btn-ig-video" href="${p.instagram}" target="_blank" rel="noopener"><i class="fab fa-instagram"></i> Ver video en Instagram</a>` : ''}
                        <div class="specs-table modal-specs">${specsRows(p.allSpecs || p.specs)}</div>
                        ${garantiaHTML(p)}
                    </div>
                </details>
                ${incluyeTexto(p) ? `<details class="mf-acc"><summary><i class="fas fa-box-open" aria-hidden="true"></i> Qué incluye</summary><div class="mf-acc-cuerpo"><p class="modal-desc">${incluyeTexto(p)}</p></div></details>` : ''}
                <details class="mf-acc">
                    <summary><i class="fas fa-truck" aria-hidden="true"></i> Envíos, pagos y garantía</summary>
                    <div class="mf-acc-cuerpo">${compraInfoHTML(p)}</div>
                </details>
            </div>
        </div>
        <div class="mf-barra" aria-hidden="true">
            <div class="mf-barra-precio">${barraPrecioHTML(p)}</div>
            <button class="btn-quick-buy btn-comprar-ahora" tabindex="-1" onclick="quickBuy(${p.id})"><i class="fas fa-bolt" aria-hidden="true"></i> ${p.inStock === false ? 'Reservar ahora' : 'Comprar ahora'}</button>
        </div>
    `;
    document.getElementById('modalOverlay').classList.add('active');
    document.getElementById('productModal').classList.add('active');
    document.getElementById('productModal').scrollTop = 0;
    activarBarraCompra();
    document.body.style.overflow = 'hidden';
    history.replaceState(null, '', '#producto-' + id);
}

function closeModal() {
    document.getElementById('modalOverlay').classList.remove('active');
    document.getElementById('productModal').classList.remove('active');
    document.body.style.overflow = '';
    history.replaceState(null, '', window.location.pathname);
}

// ─── FILTRAR ────────────────────────────────────────────────────
function filterProducts(filter) {
    if (filter && filter !== 'all') sanouTrack('categoria', CAT_NAMES[filter] || filter);
    // Reflejar la categoría seleccionada en el dropdown de filtro
    const opt = document.querySelector('.filter-option[data-filter="' + filter + '"]');
    const labelEl = document.getElementById('filterDropdownLabel');
    if (labelEl) labelEl.textContent = opt ? opt.textContent.trim()
        : (filter === 'all' ? 'Todas las categorías' : (CAT_NAMES[filter] || filter));
    document.querySelectorAll('.filter-option').forEach(o =>
        o.classList.toggle('active', o.dataset.filter === filter));

    document.getElementById('searchInput').value = '';
    toggleGuiaBanner(filter);
    renderProducts(filter, true); // con filtro: mostrar TODOS, sin botón "Ver más"
    irAProductos();
}

// Lleva a la grilla de productos de forma CONFIABLE (al tocar una categoría o con un link #categoria-X).
// Problema: las secciones de arriba ("Cómo se crimpa", fotos, destacados) terminan de cargar DESPUÉS del
// salto, crecen y empujan los productos para abajo → la pantalla quedaba en la guía de crimpado.
// Solución: salto directo (sin scroll suave) y, durante unos segundos, si la página cambia de alto se
// vuelve a alinear con "Productos". Se suelta apenas la persona scrollea o toca la pantalla.
let _irProdCancel = null;
function irAProductos() {
    const el = document.getElementById('productos');
    if (!el) return;
    if (_irProdCancel) _irProdCancel();
    const headerH = 90; // alto aprox. del header fijo (igual que scroll-padding-top)
    const alinear = () => {
        const y = Math.max(0, el.getBoundingClientRect().top + window.pageYOffset - headerH);
        if (Math.abs(window.pageYOffset - y) < 2) return;
        try { window.scrollTo({ top: y, behavior: 'instant' }); }
        catch (e) { window.scrollTo(0, y); }
    };
    alinear();
    let ro = null, iv = null, fin = null;
    const soltar = () => {
        if (ro) ro.disconnect();
        clearInterval(iv); clearTimeout(fin);
        ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach(ev => window.removeEventListener(ev, soltar, true));
        _irProdCancel = null;
    };
    _irProdCancel = soltar;
    ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach(ev => window.addEventListener(ev, soltar, { capture: true, passive: true }));
    if ('ResizeObserver' in window) { ro = new ResizeObserver(alinear); ro.observe(document.body); }
    iv = setInterval(alinear, 150);   // respaldo (fuentes, imágenes, pin de GSAP)
    fin = setTimeout(soltar, 3500);
}

// Abrir/cerrar reseñas largas de Google
function toggleReview(btn) {
    const p = btn.previousElementSibling;
    if (!p) return;
    const open = p.classList.toggle('open');
    btn.textContent = open ? 'Ver menos' : 'Ver más';
}

// Muestra el banner de la guía de crimpadoras solo en "Todas" o "Pinzas"
function toggleGuiaBanner(filter) {
    const banner = document.getElementById('guiaBanner');
    if (!banner) return;
    banner.style.display = (filter === 'all' || filter === 'pinzas') ? '' : 'none';
}

// ─── COMPARADOR DE HERRAMIENTAS (estilo Apple) ──────────────────
let compareSlots = [null, null, null]; // hasta 3 columnas (ids de producto)

function compareOptions(selectedId) {
    let html = '<option value="">— Elegí una herramienta —</option>';
    Object.keys(CAT_NAMES).forEach(cat => {
        const items = products.filter(p => p.category === cat);
        if (!items.length) return;
        html += `<optgroup label="${CAT_NAMES[cat]}">`;
        items.forEach(p => {
            html += `<option value="${p.id}"${p.id === selectedId ? ' selected' : ''}>${p.name}</option>`;
        });
        html += '</optgroup>';
    });
    return html;
}

// 2 columnas en celular, 3 en computadora
function visibleCols() {
    return window.matchMedia('(max-width: 700px)').matches ? 2 : 3;
}

// Tarjeta de producto: foto + nombre + precio. NO es fija: se va al bajar.
function compareColCard(slotIdx) {
    const id = compareSlots[slotIdx];
    const p = id ? products.find(x => x.id === id) : null;
    if (!p) {
        return `<div class="cmp-colcard cmp-colcard--empty">
            <div class="cmp-img cmp-img--placeholder"><i class="fas fa-plus"></i></div>
        </div>`;
    }
    const imgs = getImgs(p);
    const img = imgs.length
        ? `<img src="${imgs[0]}" alt="${p.name}" class="cmp-img" onerror="this.outerHTML='<div class=\\'cmp-img cmp-img--icon\\'><i class=\\'fas ${p.icon}\\'></i></div>'">`
        : `<div class="cmp-img cmp-img--icon"><i class="fas ${p.icon}"></i></div>`;
    const badge = discountBadge(p);
    const price = p.price > 0
        ? `<div class="cmp-price">${p.oldPrice > p.price ? `<span class="cmp-price-old">${fmt(p.oldPrice)}</span>` : ''}<span class="cmp-price-now">${fmt(p.price)}</span></div>`
        : `<div class="cmp-price cmp-price--consult">Consultar precio</div>`;
    return `<div class="cmp-colcard">
        <div class="cmp-img-wrap">${badge}${img}</div>
        <div class="cmp-name">${p.name}</div>
        ${price}
    </div>`;
}

// Barra compacta: selector + botones. Esta SÍ queda fija arriba al bajar.
function compareColBar(slotIdx) {
    const id = compareSlots[slotIdx];
    const p = id ? products.find(x => x.id === id) : null;
    const select = `<div class="cmp-select-wrap"><select class="cmp-select" onchange="setCompareSlot(${slotIdx}, this.value)">${compareOptions(id)}</select><i class="fas fa-chevron-down"></i></div>`;
    const actions = p ? `<div class="cmp-col-actions">
            <button class="cmp-btn cmp-btn--buy" onclick="quickBuy(${p.id})">Comprar</button>
            <button class="cmp-btn cmp-btn--link" onclick="openModal(${p.id})">Más información <i class="fas fa-chevron-right"></i></button>
        </div>` : '';
    return `<div class="cmp-colbar">${select}${actions}</div>`;
}

// Agrupa las specs en secciones que se van revelando al bajar
function specGroup(label) {
    const l = label.toLowerCase();
    if (/(peso|medida|dimension|tama|largo|ancho|alto|empaque)/.test(l)) return 'Dimensiones y peso';
    if (/(modelo|aplica|material|marca|incluye|contenido)/.test(l)) return 'General';
    return 'Especificaciones';
}
const SPEC_GROUP_ORDER = ['General', 'Especificaciones', 'Dimensiones y peso'];

let _cmpCols = null;

function renderCompare() {
    const n = visibleCols();
    _cmpCols = n;
    const sel = compareSlots.slice(0, n).map(id => id ? products.find(p => p.id === id) : null);
    const active = sel.filter(Boolean);
    // unión de etiquetas de specs en orden de aparición
    const labels = [];
    active.forEach(p => (p.allSpecs || p.specs || []).forEach(s => {
        if (!labels.includes(s.l)) labels.push(s.l);
    }));

    // fila 1: tarjetas (se van al bajar) — fila 2: barra compacta (queda fija)
    let html = sel.map((_, i) => compareColCard(i)).join('');
    html += sel.map((_, i) => compareColBar(i)).join('');

    if (!labels.length) {
        html += `<div class="cmp-empty-msg">Elegí al menos una herramienta para ver sus características.</div>`;
    } else {
        // fila de precio
        html += sel.map(p => {
            if (!p) return '<div class="cmp-cell cmp-cell--empty"><span class="cmp-val">—</span><span class="cmp-lbl">Precio</span></div>';
            if (!(p.price > 0)) return '<div class="cmp-cell"><span class="cmp-val cmp-val--muted">Consultar</span><span class="cmp-lbl">Precio</span></div>';
            return `<div class="cmp-cell">${p.oldPrice > p.price ? `<span class="cmp-cell-old">${fmt(p.oldPrice)}</span>` : ''}<span class="cmp-val cmp-val--price">${fmt(p.price)}</span><span class="cmp-lbl">Precio</span></div>`;
        }).join('');

        // secciones de características
        const groups = {};
        labels.forEach(l => { const g = specGroup(l); (groups[g] = groups[g] || []).push(l); });
        SPEC_GROUP_ORDER.forEach(g => {
            if (!groups[g] || !groups[g].length) return;
            html += `<div class="cmp-section">${g}</div>`;
            groups[g].forEach(l => {
                html += sel.map(p => {
                    const spec = p ? (p.allSpecs || p.specs || []).find(s => s.l === l) : null;
                    const val = spec ? spec.v : '—';
                    return `<div class="cmp-cell${spec ? '' : ' cmp-cell--empty'}">
                        <span class="cmp-val">${val}</span>
                        <span class="cmp-lbl">${l}</span>
                    </div>`;
                }).join('');
            });
        });
    }
    document.getElementById('compareTable').innerHTML = html;
}

// Si cambia el tamaño de pantalla y cambia la cantidad de columnas, re-dibujar
window.addEventListener('resize', () => {
    const m = document.getElementById('compareModal');
    if (!m || !m.classList.contains('active')) return;
    if (visibleCols() !== _cmpCols) renderCompare();
});

function setCompareSlot(i, val) {
    compareSlots[i] = val ? parseInt(val, 10) : null;
    renderCompare();
}

function openCompare() {
    // por defecto arranca comparando las dos primeras crimpadoras
    if (compareSlots.every(x => x === null)) {
        const pinzas = products.filter(p => p.category === 'pinzas');
        compareSlots = [pinzas[0] ? pinzas[0].id : null, pinzas[1] ? pinzas[1].id : null, null];
    }
    renderCompare();
    document.getElementById('compareOverlay').classList.add('active');
    document.getElementById('compareModal').classList.add('active');
    document.body.style.overflow = 'hidden';
    const sc = document.querySelector('.compare-scroll');
    if (sc) sc.scrollTop = 0;
}

function closeCompare() {
    document.getElementById('compareOverlay').classList.remove('active');
    document.getElementById('compareModal').classList.remove('active');
    document.body.style.overflow = '';
}

// ─── BUSCADOR ────────────────────────────────────────────────────
function searchProducts(query) {
    const q = query.trim().toLowerCase();
    if (!q) return;
    const grid = document.getElementById('productsGrid');
    const list = products.filter(p =>
        p.name.toLowerCase().includes(q) ||
        p.desc.toLowerCase().includes(q) ||
        (CAT_NAMES[p.category] || '').toLowerCase().includes(q) ||
        (p.badge || '').toLowerCase().includes(q)
    );
    document.querySelectorAll('.filter-btn').forEach(btn => btn.classList.remove('active'));
    if (list.length === 0) {
        const qSeguro = String(query).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        grid.innerHTML = `<div class="tienda-vacio"><i class="fas fa-magnifying-glass"></i><h4>No encontramos "${qSeguro}"</h4><p>Probá con el modelo (ej. HHY-70A) o el tipo de herramienta. Si no lo tenemos a la vista, te lo conseguimos.</p><div class="tienda-vacio-btns"><button type="button" onclick="filterProducts('all')">Ver todos los productos</button><a href="https://wa.me/5491131751517?text=${encodeURIComponent('Hola San Ou! Busco: ' + query)}" target="_blank" rel="noopener"><i class="fab fa-whatsapp"></i> Preguntar por WhatsApp</a></div></div>`;
    } else {
        grid.innerHTML = list.map(productCardHTML).join('');   // misma tarjeta compacta que el catálogo
    }
    irAProductos();
}

// ─── CARRITO ─────────────────────────────────────────────────────
function addToCart(id) {
    const product = products.find(p => p.id === id);
    // Sin stock = se vende como RESERVA, con entrega en 20 días (se avisa acá, en el carrito y en el pago).
    if (product && product.inStock === false && typeof showToast === 'function') showToast('Va como reserva: entrega en 20 días.');
    if (product) sanouTrack('carrito', product.name);
    // GA4 — agregar al carrito
    if (typeof gtag !== 'undefined') {
        gtag('event', 'add_to_cart', {
            currency: 'ARS',
            value: product.price || 0,
            items: [{ item_id: String(product.id), item_name: product.name, item_category: product.category, price: product.price || 0, quantity: 1 }]
        });
    }
    const existing = cart.find(i => i.id === id);
    // Klaviyo — mostrar modal si no tenemos email aún
    setTimeout(() => {
        if (!klUserEmail) actualizarKlFranja();   // franja dentro del carrito (antes: modal que tapaba el carrito)
        else klTrackCart();
    }, 600);

    if (existing) {
        existing.qty++;
    } else {
        cart.push({ ...product, qty: 1 });
    }

    saveCart();
    updateCartUI();
    openCart();

    // Feedback visual en el botón
    const btn = document.getElementById(`add-${id}`);
    if (btn) {
        btn.classList.add('added');
        const antes = btn.innerHTML;   // "Agregar al carrito" o "Reservar"
        btn.innerHTML = '<i class="fas fa-check"></i> ¡Agregado!';
        setTimeout(() => {
            btn.classList.remove('added');
            btn.innerHTML = antes;
        }, 1800);
    }
}

function changeQty(id, delta) {
    const item = cart.find(i => i.id === id);
    if (!item) return;
    item.qty += delta;
    if (item.qty <= 0) cart = cart.filter(i => i.id !== id);
    saveCart();
    updateCartUI();
}

function removeFromCart(id) {
    cart = cart.filter(i => i.id !== id);
    saveCart();
    updateCartUI();
}

function clearCart() {
    cart = [];
    saveCart();
    updateCartUI();
}

function updateCartUI() {
    try { actualizarKlFranja(); } catch (e) {}
    const total    = cart.reduce((s, i) => s + i.price * i.qty, 0);
    const count    = cart.reduce((s, i) => s + i.qty, 0);
    const itemsEl  = document.getElementById('cartItems');
    const countEl  = document.getElementById('cartCount');
    const totalEl  = document.getElementById('cartTotal');
    const totalRow = document.getElementById('cartTotalRow');
    if (!countEl || !itemsEl || !totalEl) return;   // páginas sin carrito (cotizar.html)

    countEl.textContent = count;

    if (cart.length === 0) {
        itemsEl.innerHTML = `<div class="cart-empty cart-empty-estado"><i class="fas fa-cart-shopping" aria-hidden="true"></i><p><strong>Tu carrito está vacío</strong>Sumá herramientas y armá tu presupuesto en un minuto.</p><button type="button" class="cart-empty-btn" onclick="closeCart(); irAProductos();">Ver productos</button></div>`;
        if (totalRow) totalRow.style.display = 'none';
        return;
    }

    if (totalRow) totalRow.style.display = 'flex';
    totalEl.textContent = fmt(total);
    const trEl = document.getElementById('cartTotalTransfer');
    if (trEl) {
        const tt = totalTransfer(cart);
        trEl.innerHTML = tt < total ? `<span><i class="fas fa-building-columns" aria-hidden="true"></i> Con transferencia</span><b>${fmt(tt)}</b>` : '';
        trEl.style.display = tt < total ? 'flex' : 'none';
    }

    itemsEl.innerHTML = cart.map(item => {
        const prod = products.find(p => p.id === item.id);
        const imgs = prod ? getImgs(prod) : [];
        const media = imgs.length
            ? `<img src="${imgs[0]}" alt="${item.name}" class="cart-item-img" loading="lazy" onerror="this.outerHTML='<div class=\\'cart-item-icon\\'><i class=\\'fas ${item.icon}\\'></i></div>'">`
            : `<div class="cart-item-icon"><i class="fas ${item.icon}"></i></div>`;
        return `
        <div class="cart-item">
            ${media}
            <div class="cart-item-info">
                <div class="cart-item-name">${item.name}</div>
                ${item.inStock === false ? '<div class="cart-item-reserva"><i class="fas fa-clock"></i> Reserva · entrega en 20 días</div>' : ''}
                <div class="cart-item-unit">Precio unitario: ${fmt(item.price)}</div>
                <div class="cart-item-subtotal">Subtotal: ${fmt(item.price * item.qty)}</div>
                <div class="cart-item-controls">
                    <button class="qty-btn" onclick="changeQty(${item.id}, -1)"><i class="fas fa-minus"></i></button>
                    <span class="qty-num">${item.qty}</span>
                    <button class="qty-btn" onclick="changeQty(${item.id}, 1)"><i class="fas fa-plus"></i></button>
                    <button class="cart-item-remove" onclick="removeFromCart(${item.id})" title="Eliminar">
                        <i class="fas fa-trash"></i>
                    </button>
                </div>
            </div>
        </div>
    `;
    }).join('');
}

// ─── ABRIR / CERRAR CARRITO ──────────────────────────────────────
function openCart() {
    document.getElementById('cartSidebar').classList.add('active');
    document.getElementById('cartOverlay').classList.add('active');
    document.body.style.overflow = 'hidden';
    // (El email se pide al agregar un producto; al abrir el carrito ya no, para no tapar "Pagar con Mercado Pago".)
}

function closeCart() {
    document.getElementById('cartSidebar').classList.remove('active');
    document.getElementById('cartOverlay').classList.remove('active');
    document.body.style.overflow = '';
}

// ─── WHATSAPP: CARRITO COMPLETO ──────────────────────────────────
// ─── PEDIR PRESUPUESTO (web → PDF + CRM) ─────────────────────────
function pedirPresupuesto() {
    if (cart.length === 0) { alert('Agregá al menos un producto al carrito.'); return; }
    if (typeof cerrarKlModal === 'function') cerrarKlModal();   // que la ventana del email no quede encima del formulario

    // Si ya está logueado / tiene sus datos guardados, no le volvemos a pedir nada:
    // generamos el presupuesto directo.
    const nombreG   = (localStorage.getItem('kl_name')  || '').trim();
    const emailG    = (localStorage.getItem('kl_email') || '').trim();
    const telefonoG = (localStorage.getItem('kl_phone') || '').trim();
    if (nombreG && emailG && telefonoG) {
        emitirPresupuesto({
            nombre: nombreG, email: emailG, telefono: telefonoG,
            empresa: (localStorage.getItem('kl_empresa') || '').trim(), cuit: ''
        });
        return;
    }

    const set = (id, v) => { const e = document.getElementById(id); if (e && v) e.value = v; };
    set('ppNombre',   localStorage.getItem('kl_name'));
    set('ppEmail',    localStorage.getItem('kl_email'));
    set('ppTelefono', localStorage.getItem('kl_phone'));
    set('ppEmpresa',  localStorage.getItem('kl_empresa'));
    document.getElementById('ppOverlay').classList.add('active');
    document.getElementById('ppModal').classList.add('active');
    document.body.style.overflow = 'hidden';
    setTimeout(() => { const n = document.getElementById('ppNombre'); if (n && !n.value) n.focus(); }, 120);
}
function cerrarPresupuesto() {
    document.getElementById('ppOverlay').classList.remove('active');
    document.getElementById('ppModal').classList.remove('active');
    document.body.style.overflow = '';
}
// ─── PAGO ONLINE — Mercado Pago (Checkout Pro) ──────────────────
// La web solo manda qué productos y cuántos; los precios los pone el backend con la planilla real.
const MP_ZONAS = { retiro: 0, capital: 5500, gba1: 7000, gba2: 9000, gba3: 15000, interior: 0 };
function mpItemsCarrito() {
    syncCartPrices();
    return cart.map(p => {
        const prod = products.find(x => x.id === p.id);
        return { nombre: (prod && (prod.sheetName || prod.name)) || p.name, qty: p.qty,
                 precio: (prod && prod.price > 0) ? prod.price : (p.price || 0), inStock: !(prod && prod.inStock === false) };
    });
}
function abrirPagoMP() {
    return irAFinalizarCompra();   // el pago ahora se hace en checkout.html (antes era esta ventana)
    if (cart.length === 0) { alert('Agregá al menos un producto al carrito.'); return; }
    if (typeof cerrarKlModal === 'function') cerrarKlModal();   // que la ventana del email no quede encima del pago
    const items = mpItemsCarrito();
    const sinPrecio = items.filter(i => !(i.precio > 0)).map(i => i.nombre);
    if (sinPrecio.length) {
        const msg = 'Estos productos no tienen precio para pagar online: ' + sinPrecio.join(', ') + '. Pedí presupuesto o consultanos por WhatsApp.';
        if (typeof showToast === 'function') showToast(msg); else alert(msg);
        return;
    }
    const set = (id, v) => { const e = document.getElementById(id); if (e && v && !e.value) e.value = v; };
    set('mpNombre',   localStorage.getItem('kl_name'));
    set('mpEmail',    localStorage.getItem('kl_email'));
    set('mpTelefono', localStorage.getItem('kl_phone'));
    mpMensaje('');
    mpActualizarResumen();
    document.getElementById('mpOverlay').classList.add('active');
    document.getElementById('mpModal').classList.add('active');
    document.body.style.overflow = 'hidden';
    if (typeof gtag !== 'undefined') gtag('event', 'begin_checkout', { currency: 'ARS', value: items.reduce((s, i) => s + i.precio * i.qty, 0) });
}
function cerrarPagoMP() {
    document.getElementById('mpOverlay').classList.remove('active');
    document.getElementById('mpModal').classList.remove('active');
    document.body.style.overflow = '';
}
function mpMensaje(texto, tipo) {
    const el = document.getElementById('mpEstadoMsg'); if (!el) return;
    el.textContent = texto || '';
    el.className = 'mp-estado' + (tipo ? ' mp-estado--' + tipo : '');
}
function mpActualizarResumen() {
    const el = document.getElementById('mpResumen'); if (!el) return;
    const items = mpItemsCarrito();
    const subtotal = items.reduce((s, i) => s + i.precio * i.qty, 0);
    const zona = (document.getElementById('mpZona') || {}).value || 'retiro';
    const envio = MP_ZONAS[zona] || 0;
    const filas = items.map(i => `<div class="mp-fila"><span>${i.qty}x ${i.nombre}</span><b>${fmt(i.precio * i.qty)}</b></div>`).join('');
    const envioTxt = zona === 'interior' ? 'a coordinar' : (envio ? fmt(envio) : 'sin cargo');
    el.innerHTML = filas +
        `<div class="mp-fila"><span>Envío</span><b>${envioTxt}</b></div>` +
        `<div class="mp-fila mp-fila--total"><span>Total a pagar</span><b>${fmt(subtotal + envio)}</b></div>`;
}
async function confirmarPagoMP(e) {
    e.preventDefault();
    if (cart.length === 0) return;
    const nombre   = document.getElementById('mpNombre').value.trim();
    const telefono = document.getElementById('mpTelefono').value.trim();
    const email    = document.getElementById('mpEmail').value.trim();
    const zona     = document.getElementById('mpZona').value;
    if (!nombre || !telefono || !email) return;
    const btn = document.getElementById('mpSubmit');
    btn.disabled = true; btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Preparando el pago…';
    mpMensaje('Conectando con Mercado Pago…', 'cargando');
    const items = mpItemsCarrito().map(i => ({ nombre: i.nombre, qty: i.qty }));
    // recordar identidad (igual que el presupuesto) y guardar el lead
    localStorage.setItem('kl_email', email); localStorage.setItem('kl_name', nombre); localStorage.setItem('kl_phone', telefono);
    guardarClienteEnSheet({ nombre, email, telefono, empresa: '', origen: 'pago web' });
    try {
        const r = await crmJsonp({
            action: 'mp_preferencia', tab: 'Clientes',
            items: JSON.stringify(items), zona, nombre, email, telefono,
            cid: sanouCid(telefono + '|' + JSON.stringify(items) + '|' + zona),
            ...(window.sanouUtmParams ? window.sanouUtmParams() : {})   // campaña de origen (Instagram, etc.)
        });
        if (r && r.ok && r.init_point) {
            sanouTrack('compra', cart.map(i => `${i.qty}x ${i.name}`).join(', '), { monto: r.total, contacto: [nombre, email].filter(Boolean).join(' · ') });
            _compraHecha = true;
            try { localStorage.setItem('sanou_mp_ref', r.ref || ''); } catch (err) {}
            mpMensaje('Te llevamos a Mercado Pago…', 'cargando');
            window.location.href = r.init_point;   // siempre init_point (no existe sandbox)
            return;
        }
        const err = (r && r.error) || '';
        mpMensaje(/desconocida|No autorizado/i.test(err) ? 'Los pagos online todavía no están habilitados. Pedí presupuesto o escribinos por WhatsApp.'
                  : (err || 'No pudimos iniciar el pago. Probá de nuevo o escribinos por WhatsApp.'), 'error');
    } catch (err) {
        mpMensaje('No pudimos conectar con Mercado Pago. Revisá tu conexión y probá de nuevo.', 'error');
    }
    btn.disabled = false; btn.innerHTML = '<i class="fas fa-lock"></i> Ir a pagar';
}
function _ddmmaaaa(f) { return String(f.getDate()).padStart(2,'0') + '/' + String(f.getMonth()+1).padStart(2,'0') + '/' + f.getFullYear(); }

function generarPresupuestoWeb(e) {
    e.preventDefault();
    if (cart.length === 0) return;
    const nombre   = document.getElementById('ppNombre').value.trim();
    const telefono = document.getElementById('ppTelefono').value.trim();
    const email    = document.getElementById('ppEmail').value.trim();
    const empresa  = document.getElementById('ppEmpresa').value.trim();
    const cuit     = document.getElementById('ppCuit').value.trim();
    if (!nombre || !telefono || !email) return;
    emitirPresupuesto({ nombre, telefono, email, empresa, cuit });
}

// Genera el presupuesto (PDF + guarda en CRM + vacía carrito) con los datos del cliente,
// vengan del formulario o de la sesión ya iniciada.
function emitirPresupuesto({ nombre, telefono, email, empresa, cuit }) {
    if (cart.length === 0) return;

    // Ítems con precio FINAL c/IVA (mismo criterio que el cotizador del CRM).
    // Tomamos el precio REAL vigente del producto (por id); si ya cargó el Sheet, nunca usa el
    // placeholder viejo del carrito. Así el presupuesto no cotiza un precio equivocado.
    syncCartPrices();
    const items = cart.map(p => {
        const prod = products.find(x => x.id === p.id);
        const precio = (prod && prod.price > 0) ? prod.price : (p.price || 0);
        return { nombre: p.name, cantidad: p.qty, precioFinal: precio };
    });
    const total = items.reduce((s, i) => s + i.precioFinal * i.cantidad, 0);
    const numero = 'P-' + String(Date.now()).slice(-6);
    const hoy = new Date(); const vence = new Date(hoy); vence.setDate(vence.getDate() + 7);
    const contacto = [telefono, email].filter(Boolean).join(' / ');

    // Mismo formato que presupuesto.html / cotizador del CRM
    const datos = {
        numero,
        fechaEmision: _ddmmaaaa(hoy),
        fechaVence: _ddmmaaaa(vence),
        cliente: { razon: empresa ? (nombre + ' — ' + empresa) : nombre, cuit, condIva: 'Consumidor Final', contacto, dom: '' },
        items, envio: 0, obs: '',
        totalTransferencia: totalTransfer(cart.map(p => { const prod = products.find(x => x.id === p.id) || p; return { price: prod.price, precioTransfer: prod.precioTransfer, qty: p.qty }; }))
    };

    // recordar identidad para "Mi cuenta"
    localStorage.setItem('kl_email', email); localStorage.setItem('kl_name', nombre); localStorage.setItem('kl_phone', telefono);
    if (empresa) localStorage.setItem('kl_empresa', empresa);
    if (typeof actualizarBotonCuenta === 'function') actualizarBotonCuenta();

    // guardar el presupuesto para la pestaña que lo va a mostrar/imprimir
    try { localStorage.setItem('sanou_presupuesto', JSON.stringify(datos)); } catch (err) {}

    // guardar lead + presupuesto en el CRM (con los datos para regenerarlo igual)
    guardarClienteEnSheet({ nombre, email, telefono, empresa, origen: 'presupuesto web' });
    guardarCotizacionWeb({ datos, total });

    if (typeof gtag !== 'undefined') gtag('event', 'presupuesto_web', { value: total, currency: 'ARS' });
    if (typeof saveOrder === 'function') saveOrder(cart, total);
    _compraHecha = true;   // así no cuenta como carrito abandonado
    sanouTrack('compra', cart.map(i => `${i.qty}x ${i.name}`).join(', '), { monto: total, contacto: [nombre, email].filter(Boolean).join(' · ') });
    cerrarPresupuesto();

    // ya pidió el presupuesto → vaciamos el carrito
    clearCart();

    // abrir el presupuesto (misma plantilla que el CRM) → se descarga/imprime como PDF
    window.open('presupuesto.html', '_blank');
}
// Id idempotente: el mismo contenido en la misma hora da el mismo id, así un doble clic o un
// reintento no crean dos cotizaciones (el backend devuelve la que ya existe).
function sanouCid(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0;
    return 'c' + h.toString(36) + Math.floor(Date.now() / 3600000).toString(36);
}
function guardarCotizacionWeb(d) {
    if (!CLIENTES_URL) return;
    try {
        const detalle = (d.datos.items || []).map(i => `${i.cantidad}x ${i.nombre}`).join(', ');
        const telefono = (d.datos.cliente.contacto || '').replace(/[^\d]/g, '');
        const params = new URLSearchParams({
            action: 'add', tab: 'Cotizaciones', web: _hp(),
            cid:      sanouCid(telefono + '|' + detalle + '|' + Math.round(d.total)),
            cliente:  (d.datos.cliente.razon || '').split(' — ')[0],
            telefono: telefono,
            detalle:  detalle,
            monto:    String(Math.round(d.total)),
            estado:   'Abierta',
            notas:    'web|' + JSON.stringify(d.datos),   // datos completos para reabrir el mismo PDF desde el CRM
            ...(window.sanouUtmParams ? window.sanouUtmParams() : {})   // campaña de origen (Instagram, etc.)
        });
        const url = CLIENTES_URL + '?' + params.toString();
        // Si falla la red, se reintenta una vez a los 3 s (gracias al cid no se duplica).
        fetch(url, { mode: 'no-cors', keepalive: true })
            .catch(() => setTimeout(() => { fetch(url, { mode: 'no-cors', keepalive: true }).catch(() => {}); }, 3000));
    } catch (e) { /* silencioso */ }
}

function checkoutWhatsApp() {
    if (cart.length === 0) return;
    const total = cart.reduce((s, i) => s + i.price * i.qty, 0);

    let msg = '🛠 *Hola San Ou! Quiero cotizar los siguientes productos:*\n\n';
    cart.forEach(item => {
        msg += `▪ *${item.name}*\n`;
        msg += `  Cantidad: ${item.qty}\n`;
        msg += `  Precio unitario: ${fmt(item.price)}\n`;
        msg += `  Subtotal: ${fmt(item.price * item.qty)}\n\n`;
    });
    msg += `💰 *Total estimado: ${fmt(total)}*\n`;
    const totalTr = totalTransfer(cart);
    if (totalTr < total) msg += `🏦 *Con transferencia: ${fmt(totalTr)}* (ahorrás ${fmt(total - totalTr)})\n`;
    msg += `\n`;
    msg += '¿Pueden confirmar disponibilidad, stock y formas de pago? ¡Muchas gracias!';

    // Guardar en historial
    saveOrder(cart, total);
    _compraHecha = true;   // consulta enviada → no es carrito abandonado
    sanouTrack('compra', cart.map(i => `${i.qty}x ${i.name}`).join(', '), { monto: total });

    window.open(`https://api.whatsapp.com/send?phone=${WHATSAPP_NUMBER}&text=${encodeURIComponent(msg)}`, '_blank');

    // ya envió la consulta → vaciamos el carrito
    clearCart();

    // Página de gracias (conversión Google Ads / Analytics)
    setTimeout(() => { window.location.href = 'gracias.html'; }, 500);
}

// ─── WHATSAPP: COMPRA RÁPIDA ─────────────────────────────────────
function quickBuy(id) {
    // Compra rápida = pagar ya con Mercado Pago: suma el producto al carrito (si no estaba) y abre el pago.
    // Sin precio cargado no se puede cobrar online → sigue yendo a WhatsApp, como antes.
    const p = products.find(x => x.id === id);
    // Si los precios de la planilla todavía no llegaron, se espera a que carguen y se sigue a pagar
    // (antes un toque rápido mandaba a WhatsApp porque el precio todavía estaba en 0).
    if ((!p || !(p.price > 0)) && !_preciosListos && typeof _cargaPrecios !== 'undefined') {
        _cargaPrecios.then(() => quickBuy(id)); return;
    }
    if (!p) return;
    if (!(p.price > 0)) { _doQuickBuy(id); return; }
    if (typeof closeModal === 'function') { try { closeModal(); } catch (e) {} }
    if (!cart.some(i => i.id === id)) addToCart(id);
    irAFinalizarCompra();
}
// Página de "Finalizar compra" (medio de pago, datos, retiro o envío): checkout.html
function irAFinalizarCompra() {
    if (cart.length === 0) { alert('Agregá al menos un producto al carrito.'); return; }
    if (typeof cerrarKlModal === 'function') cerrarKlModal();
    syncCartPrices();
    saveCart();
    window.location.href = 'checkout.html';
}

function _doQuickBuy(id) {
    const p = products.find(x => x.id === id);
    // GA4 — compra rápida
    if (typeof gtag !== 'undefined') {
        gtag('event', 'compra_rapida', {
            currency: 'ARS',
            value: p.price || 0,
            items: [{ item_id: String(p.id), item_name: p.name, item_category: p.category, price: p.price || 0 }]
        });
    }
    let msg = `🛠 *Hola San Ou! Me interesa este producto:*\n\n`;
    msg += `▪ *${p.name}*\n`;
    msg += `  Categoría: ${CAT_NAMES[p.category]}\n`;
    msg += `  Precio de referencia: ${fmt(p.price)}\n\n`;
    msg += '¿Pueden confirmar disponibilidad, stock y formas de pago? ¡Muchas gracias!';

    window.open(`https://api.whatsapp.com/send?phone=${WHATSAPP_NUMBER}&text=${encodeURIComponent(msg)}`, '_blank');

    // Página de gracias (conversión Google Ads / Analytics)
    setTimeout(() => { window.location.href = 'gracias.html'; }, 500);
}

// ─── MENÚ MOBILE ────────────────────────────────────────────────
function toggleMenu() {
    const nav = document.getElementById('nav');
    const header = document.querySelector('.header');
    const icon = document.getElementById('menuToggle').querySelector('i');
    nav.classList.toggle('open');
    icon.className = nav.classList.contains('open') ? 'fas fa-times' : 'fas fa-bars';
    if (nav.classList.contains('open')) {
        nav.style.top = header.getBoundingClientRect().bottom + 'px';
    }
}

document.querySelectorAll('.nav-link').forEach(link => {
    link.addEventListener('click', () => {
        document.getElementById('nav').classList.remove('open');
        document.getElementById('menuToggle').querySelector('i').className = 'fas fa-bars';
    });
});

// ─── HEADER SCROLL ──────────────────────────────────────────────
// Botón volver arriba
window.addEventListener('scroll', () => {
    const btn = document.getElementById('backToTop');
    if (btn) btn.classList.toggle('visible', window.scrollY > 400);
});

window.addEventListener('scroll', () => {
    const h = document.getElementById('header');   // páginas sin header (cotizar.html) no deben tirar error
    if (h) h.style.padding = '0';
});

// ─── PRECIOS DESDE GOOGLE SHEETS ─────────────────────────────────
// Parser de una línea CSV (respeta campos entre comillas con comas adentro)
function parseCsvLine(line) {
    const out = []; let cur = ''; let inQ = false;
    for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (inQ) {
            if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else { inQ = false; } }
            else cur += c;
        } else {
            if (c === '"') inQ = true;
            else if (c === ',') { out.push(cur); cur = ''; }
            else cur += c;
        }
    }
    out.push(cur);
    return out;
}

async function loadPricesFromSheet() {
    if (!PRICES_CSV_URL) return;
    try {
        // Timeout: si el Sheet no responde en 7s, abortamos para NO colgar
        // el arranque del catálogo (antes esto dejaba la página muerta).
        // Catálogo desde el backend (sin columnas internas); respaldo: CSV publicado. Ver catalogo-fuente.js
        let text;
        if (typeof window.sanouCatalogoCsv === 'function') text = await window.sanouCatalogoCsv();
        else {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 7000);
            const res = await fetch(PRICES_CSV_URL, { signal: ctrl.signal });
            clearTimeout(t);
            text = await res.text();
        }
        const rows = text.trim().split('\n').slice(1); // saltar encabezado
        // Columnas fijas: 0=Nombre, 1=Precios, 2=Stock, 3=Precio mercado libre, 4=DESTACADO
        rows.forEach(row => {
            if (!row.trim()) return;
            const f = parseCsvLine(row);
            const nombre = (f[0] || '').trim().replace(/^"|"$/g, '');
            if (!nombre) return;
            const product = products.find(p => (p.sheetName || p.name).toLowerCase() === nombre.toLowerCase());
            if (!product) return;

            const precio      = (f[1] || '').trim();
            const stockRaw    = (f[2] || '').trim().toLowerCase();
            const oldPriceRaw = (f[3] || '').trim();
            const destRaw     = (f[4] || '').trim().toLowerCase();

            const priceVal    = precio      ? parseInt(precio.replace(/[$\.,]/g, ''))      : 0;
            // Un precio menor a $100 en la planilla es un valor de relleno (ej. "$1"): se toma como vacío,
            // así se usa el de Mercado Libre y el producto se puede comprar online (pedido de Nicolás, 14/12/2026).
            const _precioOk   = priceVal >= 100;
            const oldPriceVal = oldPriceRaw ? parseInt(oldPriceRaw.replace(/[$\.,]/g, '')) : 0;
            // Planilla = precio con transferencia. Precio normal (web / Mercado Pago) = +10%, a la centena.
            const lista = v => (typeof window.sanouPrecioLista === 'function') ? window.sanouPrecioLista(v) : v;
            if (_precioOk) {
                product.precioTransfer = priceVal;
                product.price = lista(priceVal);
                product.oldPrice = oldPriceVal > product.price * 1.03 ? oldPriceVal : 0;   // "antes" solo si es al menos 3% mayor (si no, el tachado casi igual queda raro)
            } else if (oldPriceVal > 0) {   // sin precio en la planilla: el de ML es el normal y transferencia = 10% menos
                product.price = oldPriceVal; product.oldPrice = 0;
                product.precioTransfer = (typeof window.sanouTransferDeLista === 'function') ? window.sanouTransferDeLista(oldPriceVal) : 0;
            }

            if (stockRaw) product.inStock = (stockRaw === 'true' || stockRaw === 'si');
            product.featured = (destRaw === 'true' || destRaw === 'si');
        });
    } catch (e) {
        console.warn('No se pudieron cargar precios desde Google Sheets:', e);
    }
}

// ─── PRODUCTOS DESTACADOS ────────────────────────────────────────
const FEATURED_IDS = [1, 3, 8];
let featuredCurrent = 0;
let featuredTimer = null;
let featuredCount = 0;

// Destacados = productos marcados en el Sheet (columna DESTACADO).
// Si todavía no hay ninguno marcado, usa los fijos como respaldo.
function getDestacados() {
    const feat = products.filter(p => p.featured);
    if (feat.length) return feat;
    return FEATURED_IDS.map(id => products.find(p => p.id === id)).filter(Boolean);
}

function featuredPrev() { if (featuredCount > 0) featuredGo((featuredCurrent - 1 + featuredCount) % featuredCount); }
function featuredNext() { if (featuredCount > 0) featuredGo((featuredCurrent + 1) % featuredCount); }

// Destacados: grilla limpia de tarjetas (foto en recuadro blanco + categoría + nombre + spec + botón).
function renderFeatured() {
    const grid = document.getElementById('featuredGrid');
    if (!grid) return;
    const items = getDestacados();
    featuredCount = items.length;
    if (!items.length) { grid.innerHTML = ''; return; }
    grid.innerHTML = items.map(featuredCardHTML).join('');
}
// Folders que en DESTACADOS usan el recorte PNG (fondo blanco) con la base cortada al ras abajo
// (parece que el producto continúa por debajo de la línea). Se puede sumar más productos acá.
const FD_PNG_ALRAS = ['Tijera Manual Hasta Hhd-500 Mm'];

function featuredCardHTML(p) {
    const isFav = getFavs().includes(p.id);
    const cat = (CAT_NAMES[p.category] || '');
    const folder = p.folder || p.name;
    const fdata = `data-folder="${String(folder).replace(/"/g, '&quot;')}"`;
    const imgs = getImgs(p);
    let mediaBlock;
    if (FD_PNG_ALRAS.includes(folder) && imgs.length) {
        // Recorte PNG sobre blanco, cortado al ras en el borde de abajo del recuadro.
        const rec = `recortes/${encodeURIComponent(folder)}.png`;
        mediaBlock = `<div class="fd-media fd-media-png" ${fdata}><img class="fd-png" src="${rec}" alt="${p.name}" loading="lazy" onerror="this.src='${imgs[0]}'; this.classList.remove('fd-png'); this.parentElement.classList.remove('fd-media-png')"></div>`;
    } else {
        const inner = imgs.length
            ? `<img class="prod-base" ${fdata} src="${imgs[0]}" alt="${p.name}" loading="lazy" onload="_baseLoaded(this)" onerror="this.parentElement.innerHTML='<i class=\\'fas ${p.icon} fd-icon\\'></i>'">`
            : `<i class="fas ${p.icon} fd-icon"></i>`;
        mediaBlock = `<div class="fd-media">${inner}</div>`;
    }
    const spec = p.badge ? `<span class="fd-spec">${p.badge}</span>` : '';
    return `<div class="fd-card" onclick="openModal(${p.id})" style="cursor:pointer">
        <button class="fav-icon-btn${isFav ? ' active' : ''}" data-id="${p.id}" onclick="event.stopPropagation(); toggleFav(${p.id})" title="Guardar en favoritos"><i class="fas fa-heart"></i></button>
        ${mediaBlock}
        <div class="fd-info pc-compacta">
            <span class="fd-cat">${cat}</span>
            <h3 class="fd-name">${p.name}</h3>
            ${spec}
            <div class="pc-abajo">
                ${priceHTML(p)}
                <div class="product-buttons" onclick="event.stopPropagation()">
                    <button class="btn-add-cart" id="add-fd-${p.id}" onclick="addToCart(${p.id})" >
                        <i class="fas fa-cart-plus" aria-hidden="true"></i> ${p.inStock === false ? 'Reservar' : 'Agregar al carrito'}
                    </button>
                    <button class="btn-quick-buy btn-comprar-ahora" onclick="quickBuy(${p.id})" >
                        <i class="fas fa-bolt" aria-hidden="true"></i> ${p.inStock === false ? 'Reservar ahora' : 'Comprar ahora'}
                    </button>
                </div>
                <button class="pc-ver" onclick="event.stopPropagation(); openModal(${p.id})">Ver detalles <i class="fas fa-arrow-right"></i></button>
            </div>
        </div>
    </div>`;
}

// Carrusel de destacados: se mueve solo (auto), y en el celular se puede deslizar con el dedo.
// Se pausa mientras el usuario arrastra o pasa el mouse, y retoma solo.
let _featRAF = null;
function initFeaturedMarquee() {
    const m = document.getElementById('featuredMarquee');
    if (!m) return;
    if (_featRAF) { cancelAnimationFrame(_featRAF); _featRAF = null; }
    let paused = false, resumeTimer = null;
    const speed = 0.5;   // px por frame (~30px/s)
    const pausar   = () => { paused = true; clearTimeout(resumeTimer); };
    const retomar  = (ms) => { clearTimeout(resumeTimer); resumeTimer = setTimeout(() => paused = false, ms || 0); };
    m._pausar = pausar; m._retomar = retomar;   // para las flechas ◀ ▶
    if (!m.dataset.marqueeInit) {
        m.dataset.marqueeInit = '1';
        m.addEventListener('mouseenter', pausar);
        m.addEventListener('mouseleave', () => retomar(0));
        m.addEventListener('touchstart', pausar, { passive: true });
        m.addEventListener('touchend',   () => retomar(2000), { passive: true });
        m.addEventListener('pointerdown', pausar);
        m.addEventListener('pointerup',   () => retomar(1500));
    }
    let pos = m.scrollLeft || 0;   // acumulador flotante (scrollLeft redondea a entero)
    let half = m.scrollWidth / 2;  // cacheado: leer scrollWidth cada frame fuerza reflow
    const recalc = () => { half = m.scrollWidth / 2; };
    if (!m.dataset.marqueeResize) { m.dataset.marqueeResize = '1'; window.addEventListener('resize', recalc); }
    setTimeout(recalc, 1500);      // recalcular cuando ya cargaron las imágenes
    function step() {
        if (half > 0 && !paused) {
            pos += speed;
            if (pos >= half) pos -= half;            // loop sin cortes
            m.scrollLeft = pos;
        } else if (paused) {
            pos = m.scrollLeft;                       // mientras arrastra el usuario, seguimos su posición
        }
        _featRAF = requestAnimationFrame(step);
    }
    step();
}

// Flechas del carrusel de destacados: mueven una tarjeta a cada lado y pausan el auto-scroll.
// Loop infinito: al llegar a una punta, salta media vuelta (hay 2 copias) para que nunca se trabe.
function featScroll(dir){
    const m = document.getElementById('featuredMarquee');
    if (!m) return;
    if (m._pausar) m._pausar();
    const half = m.scrollWidth / 2;
    const card = m.querySelector('.feat-card');
    const step = (card ? card.offsetWidth : 210) + 24;
    let target = m.scrollLeft + dir * step;
    if (half > 0) {
        if (target < 0) target += half;
        else if (target > half) target -= half;
    }
    m.scrollLeft = target;   // movimiento directo (confiable en el webview y aunque el rAF esté pausado)
    if (m._retomar) m._retomar(3500);
}

// Destacados: carrusel arriba + un botón que despliega/cierra la grilla completa.
// Cerrado: solo el botón "Ver todos los productos destacados".
// Abierto: se muestran todos + botón "Cerrar productos destacados" debajo.
let destacadosOpen = false;
function renderDestacadosGrid() {
    const grid = document.getElementById('destacadosGrid');
    const wrap = document.getElementById('verMasDestacadosWrap');
    const btn  = document.getElementById('btnDestacados');
    if (!grid || !wrap || !btn) return;
    const list = getDestacados();
    if (list.length === 0) { grid.innerHTML = ''; wrap.style.display = 'none'; return; }
    wrap.style.display = 'flex';
    if (destacadosOpen) {
        grid.innerHTML = list.map(productCardHTML).join('');
        btn.innerHTML = 'Cerrar productos destacados <i class="fas fa-chevron-up"></i>';
    } else {
        grid.innerHTML = '';
        btn.innerHTML = 'Ver todos los productos destacados <i class="fas fa-chevron-down"></i>';
    }
}

function toggleDestacados() {
    destacadosOpen = !destacadosOpen;
    renderDestacadosGrid();
    // Al cerrar, volver al inicio de la sección destacados
    if (!destacadosOpen) {
        document.getElementById('destacados')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

// ─── FILTER DROPDOWN ─────────────────────────────────────────────
// Abre/cierra el desplegable con un estado explícito (antes "toggle": si algo lo había cerrado antes,
// elegir una categoría lo volvía a ABRIR y el siguiente toque parecía no responder).
function setFilterDropdown(open) {
    const menu  = document.getElementById('filterDropdownMenu');
    const btn   = document.getElementById('filterDropdownBtn');
    const arrow = document.getElementById('filterArrow');
    if (!menu || !btn) return;
    menu.classList.toggle('open', open);
    btn.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (arrow) arrow.classList.toggle('open', open);
}
function toggleFilterDropdown() {
    const menu = document.getElementById('filterDropdownMenu');
    setFilterDropdown(!(menu && menu.classList.contains('open')));
}

function selectFilter(cat, label) {
    document.getElementById('filterDropdownLabel').textContent = label;
    document.querySelectorAll('.filter-option').forEach(o => o.classList.toggle('active', o.dataset.filter === cat));
    setFilterDropdown(false);
    // Actualizar URL con la categoría seleccionada
    if (cat === 'all') {
        history.replaceState(null, '', window.location.pathname);
    } else {
        history.replaceState(null, '', '#categoria-' + cat);
    }
    filterProducts(cat);
}

// Cerrar al hacer click fuera
document.addEventListener('click', e => {
    const wrap = document.getElementById('filterBar');
    if (wrap && !wrap.contains(e.target)) setFilterDropdown(false);
});

// ─── MAYORISTAS ──────────────────────────────────────────────────
function enviarMayorista() {
    const nombre    = document.getElementById('mayoristaNombre').value.trim();
    const localidad = document.getElementById('mayoristaLocalidad').value.trim();
    const rubro     = document.getElementById('mayoristaRubro').value.trim();
    const msg       = document.getElementById('mayoristaMsg').value.trim();

    let texto = `🏪 *Consulta de Revendedor / Mayorista*\n\n`;
    if (nombre)    texto += `👤 *Nombre:* ${nombre}\n`;
    if (localidad) texto += `📍 *Localidad:* ${localidad}\n`;
    if (rubro)     texto += `🔧 *Rubro:* ${rubro}\n`;
    if (msg)       texto += `\n💬 *Mensaje:*\n${msg}\n`;
    texto += `\n¡Quiero más información sobre precios mayoristas y cómo ser revendedor de San Ou!`;

    window.open('https://api.whatsapp.com/send?phone=' + WHATSAPP_NUMBER + '&text=' + encodeURIComponent(texto), '_blank');
}

// ─── CATÁLOGO PDF ────────────────────────────────────────────────
function openCatalog() {
    const base = window.location.href.replace(/[^\/]*$/, '');

    function firstImg(p) {
        const catFolder = p.catFolder || p.category;
        const folder    = p.folder || p.name;
        if (Array.isArray(p.imgs)) return base + `productos/${segURL(catFolder)}/${segURL(folder)}/${p.imgs[0]}`;
        const ext = p.ext || 'jpg';
        return base + `productos/${segURL(catFolder)}/${segURL(folder)}/1.${ext}`;
    }

    const catOrder = Object.keys(CAT_NAMES).filter(k => k !== 'otros');   // incluye las categorías agregadas desde el CRM

    let body = '';
    catOrder.forEach(cat => {
        const prods = products.filter(p => p.category === cat || (p.extraCategories || []).includes(cat));
        if (!prods.length) return;
        body += `<div class="cat-section">
            <div class="cat-header">${CAT_NAMES[cat] || cat}</div>
            <div class="prods-grid">`;
        prods.forEach(p => {
            const img = firstImg(p);
            const price = p.price ? `$${p.price.toLocaleString('es-AR')}` : 'Consultar precio';
            const allSpecsList = p.allSpecs || p.specs || [];
            const specs = allSpecsList.map(s =>
                `<tr><td class="sl">${s.l}</td><td class="sv">${s.v}</td></tr>`).join('');
            body += `<div class="pc">
                <div class="pi"><img src="${img}" alt="${p.name}" onerror="this.src='';this.parentElement.innerHTML='<div class=ni>⚙</div>'"></div>
                <div class="pd">
                    <span class="pb">${p.badge || CAT_NAMES[p.category] || ''}</span>
                    <h3 class="pn">${p.name}</h3>
                    ${p.desc ? `<p class="pdesc">${p.desc}</p>` : ''}
                    ${specs ? `<table class="st"><tbody>${specs}</tbody></table>` : ''}
                    <div class="pp">${price}</div>
                </div>
            </div>`;
        });
        body += `</div></div>`;
    });

    const logoUrl = base + 'Logo 2.png';
    const html = `<!DOCTYPE html><html lang="es"><head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Catálogo San Ou</title>
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.0/css/all.min.css">
<script src="https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js"></script>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:Arial,sans-serif;background:#f2f2f2;color:#111}
/* COVER */
.cover{background:#0D0D0D;color:#fff;padding:60px 24px;text-align:center;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center}
.cover img{height:140px;margin-bottom:10px}
.cover .slogan{font-size:1.3rem;font-weight:900;margin-bottom:24px;line-height:1.3}
.cover .slogan-white{color:#fff}
.cover .slogan-yellow{color:#FFD700;display:block}
.cover .line{width:60px;height:4px;background:#FFD700;margin:18px auto}
.cover h1{font-size:2.4rem;color:#FFD700;letter-spacing:4px;margin-bottom:6px}
.cover .sub{color:#aaa;font-size:0.9rem;margin-bottom:4px}
.cover .contact{margin-top:28px;width:100%;max-width:780px}
.cover .contact-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;text-align:left}
.cover .contact-item{display:flex;align-items:center;gap:12px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,215,0,0.2);border-radius:10px;padding:14px 16px}
.cover .contact-icon{font-size:1.4rem;width:28px;flex-shrink:0;display:flex;align-items:center;justify-content:center}
.icon-wa{color:#25D366}
.icon-mail{color:#1a73e8}
.icon-web{color:#aaa}
.icon-loc{color:#ea4335}
.icon-ig{background:linear-gradient(45deg,#f09433,#e6683c,#dc2743,#cc2366,#bc1888);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text}
.icon-tt{color:#fff}
.cover .contact-label{font-size:0.65rem;color:#888;text-transform:uppercase;letter-spacing:1px;margin-bottom:3px}
.cover .contact-val{font-size:0.88rem;color:#fff;font-weight:700}
/* SECTION */
.cat-section{margin-bottom:4px}
.cat-header{background:#FFD700;color:#0D0D0D;font-size:0.95rem;font-weight:900;padding:9px 16px;text-transform:uppercase;letter-spacing:2px}
/* GRID */
.prods-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;background:#ddd;margin-bottom:4px}
/* CARD */
.pc{background:#fff;display:flex;flex-direction:column}
.pi{width:100%;height:160px;overflow:hidden;background:#f5f5f5;display:flex;align-items:center;justify-content:center}
.pi img{width:100%;height:100%;object-fit:contain}
.ni{font-size:3rem;color:#ccc;display:flex;align-items:center;justify-content:center;width:100%;height:100%}
.pd{padding:10px;display:flex;flex-direction:column;gap:5px;flex:1}
.pb{display:inline-block;background:#FFF8CC;color:#7a5c00;border:1px solid #FFD700;border-radius:3px;font-size:0.6rem;font-weight:700;padding:2px 6px;text-transform:uppercase;letter-spacing:1px}
.pn{font-size:0.85rem;font-weight:800;line-height:1.3;color:#111}
.pdesc{font-size:0.67rem;color:#777;line-height:1.4}
.st{width:100%;border-collapse:collapse;font-size:0.65rem;margin-top:2px}
.st tr{border-bottom:1px solid #f0f0f0}
.sl{color:#999;padding:3px 4px 3px 0;font-weight:600;width:52%}
.sv{color:#333;font-weight:700;text-align:right;padding:3px 0}
.pp{margin-top:auto;padding-top:6px;font-size:0.9rem;font-weight:900;color:#7a5c00;border-top:1px solid #f0f0f0}
/* FOOTER */
.cat-footer{background:#0D0D0D;color:#aaa;text-align:center;padding:18px;font-size:0.78rem;margin-top:4px}
.cat-footer b{color:#FFD700}
/* DOWNLOAD BAR */
.dl-bar{position:sticky;top:0;z-index:999;background:#FFD700;display:flex;align-items:center;justify-content:center;gap:12px;padding:10px 16px;box-shadow:0 2px 12px rgba(0,0,0,0.2);flex-wrap:wrap}
.dl-bar p{font-size:0.8rem;font-weight:600;color:#0D0D0D;text-align:center}
.dl-btn{background:#0D0D0D;color:#FFD700;border:none;padding:9px 22px;border-radius:50px;font-size:0.9rem;font-weight:900;cursor:pointer;display:flex;align-items:center;gap:8px;transition:opacity 0.2s;white-space:nowrap}
.dl-btn:hover{opacity:0.85}
/* MOBILE */
@media(max-width:640px){
    .cover{padding:40px 16px;min-height:auto}
    .cover img{height:90px}
    .cover .slogan{font-size:1rem}
    .cover h1{font-size:1.6rem;letter-spacing:2px}
    .cover .contact-grid{grid-template-columns:1fr 1fr;gap:8px}
    .cover .contact-val{font-size:0.78rem}
    .prods-grid{grid-template-columns:1fr 1fr;gap:3px}
    .pi{height:130px}
    .pn{font-size:0.78rem}
    .pd{padding:8px}
    .dl-bar p{display:none}
    .dl-btn{width:100%;justify-content:center}
}
@media(max-width:380px){
    .prods-grid{grid-template-columns:1fr}
    .pi{height:180px}
    .cover .contact-grid{grid-template-columns:1fr}
}
@media print{
    .dl-bar{display:none}
    body{background:#fff}
    .cover{page-break-after:always}
    .pc{page-break-inside:avoid}
}
</style></head><body>
<div class="cover">
    <img src="${logoUrl}" alt="San Ou" onerror="this.style.display='none'">
    <p class="slogan"><span class="slogan-white">Equipate con</span><span class="slogan-yellow">herramientas de verdad</span></p>
    <div class="line"></div>
    <h1>CATÁLOGO</h1>
    <p class="sub">Herramientas hidráulicas e industriales</p>
    <div class="line"></div>
    <div class="contact">
        <div class="contact-grid">
            <div class="contact-item">
                <span class="contact-icon"><i class="fab fa-whatsapp icon-wa"></i></span>
                <div><div class="contact-label">WhatsApp</div><div class="contact-val">+54 9 11 3175-1517</div></div>
            </div>
            <div class="contact-item">
                <span class="contact-icon"><i class="fas fa-envelope icon-mail"></i></span>
                <div><div class="contact-label">Email</div><div class="contact-val">ventas@sanou.com.ar</div></div>
            </div>
            <div class="contact-item">
                <span class="contact-icon"><i class="fas fa-globe icon-web"></i></span>
                <div><div class="contact-label">Web</div><div class="contact-val">sanou.com.ar</div></div>
            </div>
            <div class="contact-item">
                <span class="contact-icon"><i class="fas fa-location-dot icon-loc"></i></span>
                <div><div class="contact-label">Dirección</div><div class="contact-val">Marcelo Camboa 6306, Bs. As.</div></div>
            </div>
            <div class="contact-item">
                <span class="contact-icon"><i class="fab fa-instagram icon-ig"></i></span>
                <div><div class="contact-label">Instagram</div><div class="contact-val">@sanou.arg</div></div>
            </div>
            <div class="contact-item">
                <span class="contact-icon"><i class="fab fa-tiktok icon-tt"></i></span>
                <div><div class="contact-label">TikTok</div><div class="contact-val">@san.ou</div></div>
            </div>
        </div>
    </div>
</div>
${body}
<div class="cat-footer"><b>San Ou</b> — Herramientas hidráulicas profesionales &nbsp;|&nbsp; sanou.com.ar &nbsp;|&nbsp; +54 9 11 3175-1517</div>
<script>
function descargarPDF() {
    const btn = document.getElementById('dlBtn');
    btn.textContent = '⏳ Generando...';
    btn.disabled = true;
    const bar = document.querySelector('.dl-bar');
    bar.style.display = 'none';
    html2pdf().set({
        margin: 0,
        filename: 'catalogo-sanou.pdf',
        image: { type: 'jpeg', quality: 0.95 },
        html2canvas: { scale: 2, useCORS: true, allowTaint: true },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
    }).from(document.body).save().then(() => {
        bar.style.display = 'flex';
        btn.textContent = '⬇ Descargar PDF';
        btn.disabled = false;
    });
}
<\/script>
</body></html>`;

    const win = window.open('', '_blank');
    win.document.write(html);
    win.document.close();
}

// ─── WHATSAPP WIDGET ─────────────────────────────────────────────
(function() {
    const timeEl = document.getElementById('waBubbleTime');
    if (timeEl) {
        const now = new Date();
        timeEl.textContent = now.getHours().toString().padStart(2,'0') + ':' + now.getMinutes().toString().padStart(2,'0');
    }
})();

let _waAutoCloseTimer = null;

function cancelarWaAutoClose() {
    if (_waAutoCloseTimer) { clearTimeout(_waAutoCloseTimer); _waAutoCloseTimer = null; }
}

function toggleWaWidget() {
    const popup = document.getElementById('waWidgetPopup');
    if (!popup) return;
    const isOpen = popup.classList.contains('open');
    if (isOpen) {
        cancelarWaAutoClose();
        popup.style.opacity = '0';
        popup.style.transform = 'scale(0.85) translateY(20px)';
        setTimeout(() => { popup.classList.remove('open'); }, 280);
    } else {
        popup.classList.add('open');
        // forzar reflow para que la transición funcione
        requestAnimationFrame(() => {
            popup.style.opacity = '1';
            popup.style.transform = 'scale(1) translateY(0)';
        });
        const input = document.getElementById('waWidgetInput');
        if (input) {
            input.focus();
            // Si el cliente empieza a escribir, no lo cerramos automáticamente
            input.addEventListener('input', cancelarWaAutoClose, { once: true });
        }
        // Auto-cerrar a los 6s si el cliente no lo cierra ni interactúa
        cancelarWaAutoClose();
        _waAutoCloseTimer = setTimeout(() => {
            if (popup.classList.contains('open')) toggleWaWidget();
        }, 6000);
    }
}

function sendWaMessage() {
    const input = document.getElementById('waWidgetInput');
    const msg = input.value.trim();
    // GA4 — mensaje por widget WhatsApp
    if (typeof gtag !== 'undefined') {
        gtag('event', 'whatsapp_widget', { event_category: 'contacto', event_label: msg || '(sin mensaje)' });
    }
    const prefix = 'Hola San Ou!! quisiera hacer una consulta.\n\n';
    const text = encodeURIComponent(msg ? prefix + msg : prefix);
    window.open('https://api.whatsapp.com/send?phone=' + WHATSAPP_NUMBER + '&text=' + text, '_blank');
    input.value = '';
}

// ─── INIT ────────────────────────────────────────────────────────
// ─── ARRANQUE DEL CATÁLOGO ───────────────────────────────────────
// IMPORTANTE: el catálogo NO debe depender de que carguen los precios.
// Si el fetch al Sheet se cuelga (red lenta/inestable), igual dibujamos
// todo, así los botones y productos SIEMPRE funcionan. Cuando llegan los
// precios, se refresca la vista con los valores reales.
let _catalogoDibujado = false;

function dibujarCatalogo() {
    if (_catalogoDibujado) return;
    _catalogoDibujado = true;
    try {
        // Copia MEZCLADA solo para la vista "Todas las categorías".
        productsShuffled = products.slice();
        for (let i = productsShuffled.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [productsShuffled[i], productsShuffled[j]] = [productsShuffled[j], productsShuffled[i]];
        }

        const hash = window.location.hash;

        // Abrir categoría si viene en la URL (#categoria-XXX)
        const catMatch = hash.match(/^#categoria-(\w+)$/);
        if (catMatch && CAT_NAMES[catMatch[1]]) {
            const cat = catMatch[1];
            toggleGuiaBanner(cat);
            renderProducts(cat, true);
            renderFeatured();
            renderDestacadosGrid();
            const lbl = document.getElementById('filterDropdownLabel');
            if (lbl) lbl.textContent = CAT_NAMES[cat];
            document.querySelectorAll('.filter-option').forEach(o => o.classList.toggle('active', o.dataset.filter === cat));
            irAProductos();
            return;
        }

        renderProducts('all');
        renderFeatured();
        renderDestacadosGrid();

        // Abrir producto si viene en la URL (#producto-ID)
        const match = hash.match(/^#producto-(\d+)$/);
        if (match) {
            const id = parseInt(match[1]);
            setTimeout(() => openModal(id), 500);
        }
    } catch (e) {
        console.warn('Error dibujando el catálogo:', e);
    }
}

// Refresca la vista actual (para mostrar precios/stock reales al llegar el Sheet).
function refrescarCatalogo() {
    try {
        renderProducts(_currentFilter, _currentFilter !== 'all');
        renderFeatured();
        renderDestacadosGrid();
    } catch (e) { console.warn('Error refrescando el catálogo:', e); }
}

// Solo nombres de foto válidos (ej. 1.webp): nunca se mete otra cosa en el HTML.
const fotosValidas = l => Array.isArray(l) ? l.filter(f => /^[\w.-]{1,80}\.(jpe?g|png|webp)$/i.test(String(f))) : [];
// Fotos: lee fotos.json (lo mantiene el CRM) y actualiza qué fotos tiene cada producto.
async function loadFotosManifest() {
    try {
        const r = await fetch('fotos.json?_=' + Date.now(), { cache: 'no-store' });
        if (!r.ok) return;
        const man = await r.json();
        products.forEach(p => {
            const key = (p.catFolder || p.category) + '/' + (p.folder || p.name);
            const f = fotosValidas(man[key]); if (f.length) p.imgs = f;   // sobreescribe con las fotos reales
        });
        // Los que estaban apartados por no tener fotos se publican apenas tengan la primera.
        for (let i = SIN_FOTOS.length - 1; i >= 0; i--) {
            const p = SIN_FOTOS[i], key = (p.catFolder || p.category) + '/' + (p.folder || p.name);
            const f = fotosValidas(man[key]); if (f.length) { p.imgs = f; products.push(SIN_FOTOS.splice(i, 1)[0]); }
        }
    } catch (e) { /* si falla, quedan las fotos del catálogo */ }
}

// Foto de la tarjeta para las categorías nuevas (producto completo, que no se corte).
const CAT_FOTO_EXTRA = {
    'separador-de-bridas': 'productos/separador-de-bridas/separador-de-bridas-hidraulico-10tn-hhp-/3.webp',
    repuestos: 'productos/repuestos/juego-de-matrices-22-a-60-mm-para-sacabo/5.webp'
};
// Categorías agregadas desde el CRM (catalogo-extra.js): tarjeta en "Categorías" y opción en el filtro.
// La foto de la tarjeta es la primera foto de un producto de esa categoría.
function sumarCategoriasExtra() {
    const grid = document.querySelector('.categories-grid'), menu = document.getElementById('filterDropdownMenu');
    Object.keys(CAT_NAMES).forEach(cat => {
        if (grid) {
            let card = grid.querySelector(`[data-cat="${cat}"]`);
            if (!card) {
                card = document.createElement('div');
                card.className = 'category-card'; card.dataset.cat = cat; card.onclick = () => filterProducts(cat);
                const h = document.createElement('h3'); h.textContent = CAT_NAMES[cat]; card.appendChild(h);
                grid.insertBefore(card, grid.querySelector('[data-cat="otros"]'));
                card.dataset.extra = '1';
            }
            if (card.dataset.extra && !card.style.backgroundImage) {
                // Foto elegida a mano (producto entero, fondo blanco); si no hay, la 1ª foto de un producto.
                const fija = CAT_FOTO_EXTRA[cat];
                const p = products.find(x => x.category === cat && getImgs(x).length);
                const src = fija || (p && getImgs(p)[0]);
                if (src) {
                    card.style.backgroundImage = `url("${encodeURI(src).replace(/%252B/g, '%2B')}")`;
                    // Se ve ENTERA (sin recortar) sobre fondo blanco, como las demás tarjetas.
                    card.style.backgroundSize = 'contain';
                    card.style.backgroundRepeat = 'no-repeat';
                    card.style.backgroundColor = '#fff';
                }
            }
        }
        if (menu && !menu.querySelector(`[data-filter="${cat}"]`)) {
            const o = document.createElement('div');
            o.className = 'filter-option'; o.dataset.filter = cat; o.textContent = CAT_NAMES[cat];
            o.onclick = () => selectFilter(cat, CAT_NAMES[cat]);
            menu.insertBefore(o, menu.querySelector('[data-filter="otros"]'));
        }
    });
}
sumarCategoriasExtra();

// Cargar precios + manifest de fotos y luego dibujar (o refrescar si la red de seguridad ya dibujó).
const _cargaPrecios = loadPricesFromSheet().finally(() => { _preciosListos = true; refrescarFichaAbierta(); });
Promise.all([_cargaPrecios, loadFotosManifest()]).finally(() => {
    sumarCategoriasExtra();   // ya con las fotos reales: fondo de las categorías nuevas
    syncCartPrices();   // corrige precios viejos/placeholder del carrito con los reales del Sheet
    if (typeof updateCartUI === 'function') updateCartUI();
    if (_catalogoDibujado) refrescarCatalogo();
    else dibujarCatalogo();
});

// Red de seguridad: pase lo que pase, a los 4s el catálogo se muestra.
setTimeout(dibujarCatalogo, 4000);

// Abrir widget WhatsApp automáticamente al entrar (solo desktop)
window.addEventListener('load', () => {
    if (window.innerWidth >= 769) {
        setTimeout(() => {
            const popup = document.getElementById('waWidgetPopup');
            if (popup && !popup.classList.contains('open')) {
                toggleWaWidget();
            }
        }, 2500);
    }

    // Mostrar el carrito que haya quedado guardado de una visita anterior
    updateCartUI();

    // Iniciar módulos nuevos
    initWishlist();
    initStagger();
    initStats();
    initScrollReveal();
    injectStructuredData();

    // Estadísticas: registrar la visita (una vez por carga) y preparar el aviso de carrito abandonado.
    // Junta dispositivo/navegador al toque y país/ciudad por IP (best-effort). La visita se manda igual.
    _geoVisita().then(geo => sanouTrack('visita', location.pathname, Object.assign({ fuente: _fuenteTrafico() }, _datosDispositivo(), geo)));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') registrarAbandono(); });
    window.addEventListener('pagehide', registrarAbandono);
});

// ─────────────────────────────────────────────────────────────────
// REVEAL SUAVE AL SCROLLEAR (secciones intermedias)
// ─────────────────────────────────────────────────────────────────
function initScrollReveal() {
    if (!('IntersectionObserver' in window)) return; // sin soporte: todo visible, no tocar nada

    const selectors = [
        '.why-us-item', '.feature-card', '.review-card',
        '.about-split', '.cta-pedido-inner', '.ubicacion-card', '.mail-card',
        '.leave-review-cta'
    ];
    const els = document.querySelectorAll(selectors.join(','));
    if (!els.length) return;

    // Estado inicial oculto (con transición CSS como mecanismo de animación)
    els.forEach(el => {
        el.style.opacity = '0';
        el.style.transform = 'translateY(24px)';
        el.style.transition = 'opacity 0.55s ease, transform 0.55s ease';
    });

    let revealed = 0;
    // Seguridad: solo si el observer no reveló NADA en 3s (falló), mostrar todo
    const safety = setTimeout(() => {
        if (revealed === 0) {
            els.forEach(el => { el.style.opacity = '1'; el.style.transform = 'none'; });
        }
    }, 3000);
    const obs = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            const el = entry.target;
            // Pequeño escalonado entre elementos hermanos visibles a la vez
            const delay = (Array.prototype.indexOf.call(el.parentElement.children, el) % 4) * 90;
            setTimeout(() => {
                el.style.opacity = '1';
                el.style.transform = 'none';
            }, delay);
            obs.unobserve(el);
            revealed++;
            if (revealed === els.length) clearTimeout(safety);
        });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });

    els.forEach(el => obs.observe(el));
}

// ─────────────────────────────────────────────────────────────────
// 4. SHARE BUTTON
// ─────────────────────────────────────────────────────────────────
function shareProduct(id) {
    const p = products.find(x => x.id === id);
    if (!p) return;
    const url = `${location.origin}${location.pathname}?p=${id}`;
    if (navigator.share) {
        navigator.share({ title: p.name, text: `Mirá este producto de San Ou: ${p.name}`, url });
    } else {
        navigator.clipboard.writeText(url).then(() => {
            showToast('🔗 Link copiado al portapapeles');
        });
    }
}

// Auto-abrir producto desde URL param ?p=ID
(function checkUrlProduct() {
    const params = new URLSearchParams(location.search);
    const pid = parseInt(params.get('p'));
    if (pid) {
        // Esperar a que los productos carguen
        // Espera a que ESE producto exista: los que no tenían fotos en el catálogo (51 a 101) se suman
        // recién cuando llega fotos.json. Antes abría a los 300 ms y no encontraba nada (15/12/2026).
        let intentos = 0;
        const tryOpen = () => {
            if (products.some(x => x.id === pid)) {
                openModal(pid);
                history.replaceState(null, '', location.pathname);
            } else if (++intentos < 100) {
                setTimeout(tryOpen, 100);
            }
        };
        setTimeout(tryOpen, 300);
    }
})();

function showToast(msg) {
    let t = document.getElementById('sanouToast');
    if (!t) {
        t = document.createElement('div');
        t.id = 'sanouToast';
        t.className = 'sanou-toast';
        document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    setTimeout(() => t.classList.remove('show'), 2800);
}

// Inyectar botón compartir en el modal (se llama desde openModal)
const _origOpenModal = openModal;
openModal = function(id) {
    _origOpenModal(id);
    // Agregar botón share + corazón al modal luego de renderizar
    setTimeout(() => {
        const details = document.querySelector('.modal-details');
        if (!details || details.querySelector('.modal-share-row')) return;
        const p = products.find(x => x.id === id);
        const isFav = getFavs().includes(id);
        const row = document.createElement('div');
        row.className = 'modal-share-row';
        row.innerHTML = `
            <button class="btn-share-modal" onclick="shareProduct(${id})">
                <i class="fas fa-share-alt"></i> Compartir
            </button>
            <button class="btn-fav-modal ${isFav ? 'active' : ''}" id="favModalBtn-${id}" onclick="toggleFav(${id})">
                <i class="fas fa-heart"></i> ${isFav ? 'Guardado' : 'Guardar'}
            </button>`;
        const btns = details.querySelector('.modal-buttons');
        if (btns) btns.after(row);
    }, 50);
};

// ─────────────────────────────────────────────────────────────────
// 5. STAGGER ANIMACIONES (anime.js)
// ─────────────────────────────────────────────────────────────────
function initStagger() {
    if (typeof anime === 'undefined') return;

    // Stagger en category cards al entrar en viewport
    const catObserver = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                catObserver.disconnect();
                const cats = document.querySelectorAll('.category-card');
                // Safety: asegurar visibilidad si la animación falla
                const safety = setTimeout(() => {
                    cats.forEach(c => { c.style.opacity = '1'; c.style.transform = 'none'; });
                }, 2000);
                anime({
                    targets: '.category-card',
                    opacity: [0, 1],
                    translateY: [30, 0],
                    scale: [0.92, 1],
                    duration: 500,
                    easing: 'easeOutExpo',
                    delay: anime.stagger(70),
                    complete() { clearTimeout(safety); }
                });
            }
        });
    }, { threshold: 0.1 });

    const catGrid = document.querySelector('.categories-grid');
    if (catGrid) {
        catObserver.observe(catGrid);
    }

    // Stagger en product cards al filtrar (hook en renderProducts)
    const _origRender = window.renderProducts;
    if (typeof renderProducts !== 'undefined') {
        const origRenderProducts = renderProducts;
        window.renderProducts = function(...args) {
            origRenderProducts(...args);
            setTimeout(() => staggerProductCards(), 30);
        };
    }
}

function staggerProductCards() {
    const cards = document.querySelectorAll('.product-card');
    if (!cards.length) return;

    // Garantizar visibilidad siempre, incluso si anime.js falla
    cards.forEach(c => {
        c.style.opacity = '1';
        c.style.transform = 'none';
    });

    if (typeof anime === 'undefined') return;

    // Pre-set solo translateY (no opacity) para que las cards no queden invisibles si la animación falla
    cards.forEach(c => { c.style.transform = 'translateY(20px)'; });

    // Safety fallback: si anime no completa en 1500ms, forzar estado final
    const safety = setTimeout(() => {
        cards.forEach(c => { c.style.opacity = '1'; c.style.transform = 'none'; });
    }, 1500);

    anime({
        targets: '.product-card',
        opacity: [0, 1],
        translateY: [20, 0],
        duration: 400,
        easing: 'easeOutExpo',
        delay: anime.stagger(45),
        complete() { clearTimeout(safety); }
    });
}

// ─────────────────────────────────────────────────────────────────
// 6. CONTADORES ANIMADOS
// ─────────────────────────────────────────────────────────────────
function initStats() {
    const statsBar = document.querySelector('.stats-bar');
    if (!statsBar) return;

    let fired = false;

    function runCounters() {
        if (fired) return;
        fired = true;

        document.querySelectorAll('.stat-num').forEach(el => {
            const target = parseInt(el.dataset.target);
            if (typeof anime !== 'undefined') {
                anime({
                    targets: el,
                    innerHTML: [0, target],
                    duration: 1800,
                    easing: 'easeOutExpo',
                    round: 1
                });
            } else {
                // Fallback sin anime.js
                let current = 0;
                const step = Math.ceil(target / 40);
                const timer = setInterval(() => {
                    current = Math.min(current + step, target);
                    el.textContent = current;
                    if (current >= target) clearInterval(timer);
                }, 40);
            }
        });

        if (typeof anime !== 'undefined') {
            anime({
                targets: '.stat-item',
                opacity: [0, 1],
                translateY: [20, 0],
                duration: 600,
                easing: 'easeOutExpo',
                delay: anime.stagger(120)
            });
        }
    }

    // Observer con threshold bajo para que dispare fácil
    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                runCounters();
                observer.disconnect();
            }
        });
    }, { threshold: 0.05 });

    observer.observe(statsBar);

    // Fallback: si después de 3s no disparó el observer, mostrar igual
    setTimeout(() => { if (!fired) runCounters(); }, 3000);
}

// ─────────────────────────────────────────────────────────────────
// 8. WISHLIST / FAVORITOS
// ─────────────────────────────────────────────────────────────────
function getFavs() {
    try { return JSON.parse(localStorage.getItem('sanou_favs') || '[]'); }
    catch(e) { return []; }
}
function saveFavs(arr) {
    localStorage.setItem('sanou_favs', JSON.stringify(arr));
    updateFavCount();
}
function updateFavCount() {
    const n = getFavs().length;
    const el = document.getElementById('favCount');
    if (!el) return;
    el.textContent = n;
    el.style.display = n > 0 ? 'flex' : 'none';
}
function toggleFav(id) {
    let favs = getFavs();
    const idx = favs.indexOf(id);
    if (idx === -1) {
        favs.push(id);
        showToast('❤️ Guardado en favoritos');
    } else {
        favs.splice(idx, 1);
        showToast('🤍 Eliminado de favoritos');
    }
    saveFavs(favs);
    // Actualizar botones de fav en cards
    document.querySelectorAll(`.fav-icon-btn[data-id="${id}"]`).forEach(btn => {
        btn.classList.toggle('active', favs.includes(id));
    });
    // Actualizar botón en modal si está abierto
    const favModalBtn = document.getElementById(`favModalBtn-${id}`);
    if (favModalBtn) {
        favModalBtn.classList.toggle('active', favs.includes(id));
        favModalBtn.innerHTML = `<i class="fas fa-heart"></i> ${favs.includes(id) ? 'Guardado' : 'Guardar'}`;
    }
}

function initWishlist() {
    updateFavCount();
    // Inyectar ícono fav en cards (se hace al renderizar)
    const origCardHTML = window._origCardHTML; // no existe aún, ver hook abajo
}

function openFavs() {
    const favs = getFavs();
    const panel = document.getElementById('favPanel');
    const body  = document.getElementById('favBody');
    const favProds = products.filter(p => favs.includes(p.id));
    if (favProds.length === 0) {
        body.innerHTML = '<div class="panel-empty"><i class="fas fa-heart-broken"></i><p>Todavía no guardaste favoritos.</p></div>';
    } else {
        body.innerHTML = favProds.map(p => {
            const imgs = getImgs(p);
            const imgSrc = imgs[0] || '';
            return `<div class="panel-product-row" onclick="openModal(${p.id}); closeFavs()">
                ${imgSrc ? `<img src="${imgSrc}" alt="${p.name}" class="panel-prod-img">` : `<div class="panel-prod-icon"><i class="fas ${p.icon}"></i></div>`}
                <div class="panel-prod-info">
                    <strong>${p.name}</strong>
                    <span>${p.price > 0 ? fmt(p.price) : 'Consultar precio'}</span>
                </div>
                <button class="panel-remove-btn" onclick="event.stopPropagation(); toggleFav(${p.id}); openFavs()">
                    <i class="fas fa-times"></i>
                </button>
            </div>`;
        }).join('');
    }
    document.getElementById('favOverlay').classList.add('active');
    panel.classList.add('active');
    document.body.style.overflow = 'hidden';
}
function closeFavs() {
    document.getElementById('favPanel').classList.remove('active');
    document.getElementById('favOverlay').classList.remove('active');
    document.body.style.overflow = '';
}

// ─────────────────────────────────────────────────────────────────
// 10. HISTORIAL DE PEDIDOS
// ─────────────────────────────────────────────────────────────────
function saveOrder(cartItems, total) {
    const orders = JSON.parse(localStorage.getItem('sanou_orders') || '[]');
    orders.unshift({
        id: Date.now(),
        date: new Date().toLocaleDateString('es-AR', { day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit' }),
        items: cartItems.map(i => ({ name: i.name, qty: i.qty, price: i.price })),
        total
    });
    // Guardar máximo 20 pedidos
    localStorage.setItem('sanou_orders', JSON.stringify(orders.slice(0, 20)));
}

function openOrders() {
    const orders = JSON.parse(localStorage.getItem('sanou_orders') || '[]');
    const body = document.getElementById('ordersBody');
    if (orders.length === 0) {
        body.innerHTML = '<div class="panel-empty"><i class="fas fa-inbox"></i><p>Todavía no enviaste pedidos.</p></div>';
    } else {
        body.innerHTML = orders.map(o => `
            <div class="order-card">
                <div class="order-card-header">
                    <span class="order-date"><i class="fas fa-clock"></i> ${o.date}</span>
                    <span class="order-total">${fmt(o.total)}</span>
                </div>
                <ul class="order-items">
                    ${o.items.map(i => `<li><span>${i.name}</span><span>x${i.qty} · ${fmt(i.price * i.qty)}</span></li>`).join('')}
                </ul>
            </div>`).join('');
    }
    document.getElementById('ordersOverlay').classList.add('active');
    document.getElementById('ordersPanel').classList.add('active');
    document.body.style.overflow = 'hidden';
}
function closeOrders() {
    document.getElementById('ordersPanel').classList.remove('active');
    document.getElementById('ordersOverlay').classList.remove('active');
    document.body.style.overflow = '';
}

// ─────────────────────────────────────────────────────────────────
// 11. STRUCTURED DATA (JSON-LD)
// ─────────────────────────────────────────────────────────────────
function injectStructuredData() {
    // La Organización/Store (nombre, dirección, horarios, redes) ya está en el <head>.
    // Acá inyectamos el schema de cada producto (con imágenes) para SEO / visibilidad en IA.
    const productSchemas = products.map(p => {
        const imgs = getImgs(p);
        const offer = {
            "@type": "Offer",
            "priceCurrency": "ARS",
            "availability": p.inStock === false
                ? "https://schema.org/OutOfStock"
                : "https://schema.org/InStock",
            "url": `https://sanou.com.ar/?p=${p.id}`,
            "seller": { "@type": "Organization", "name": "San Ou" }
        };
        if (p.price > 0) offer.price = p.price;

        const prod = {
            "@context": "https://schema.org",
            "@type": "Product",
            "name": p.name,
            "description": p.desc || '',
            "category": CAT_NAMES[p.category] || '',
            "brand": { "@type": "Brand", "name": "San Ou" },
            "offers": offer
        };
        if (imgs.length) prod.image = imgs.map(src => 'https://sanou.com.ar/' + encodeURI(src).replace(/%252B/g, '%2B'));
        return prod;
    });

    const script = document.createElement('script');
    script.type = 'application/ld+json';
    script.textContent = JSON.stringify(productSchemas);
    document.head.appendChild(script);
}

document.addEventListener('DOMContentLoaded', () => {
    initHeroVideo();
});

// ─── VIDEO HERO ROTATIVO (22/12/2026) ─────────────────────────────
// Siempre está el video del ÚLTIMO contenedor que llegó (fijo). Los demás rotan solos:
// cada semana entran 3 distintos de la lista ROTAN (primero las pinzas, después el resto).
// Para sumar videos: agregarlos al final de ROTAN (mp4 540x960 sin audio + poster .webp).
// Cuando llegue otro contenedor, cambiar FIJO por el video nuevo.
const HERO_FIJO = { v: 'videos-portada/contenedor-maersk.mp4', p: 'videos-portada/contenedor-maersk.webp' };
const HERO_ROTAN = [
    { v: 'video1 70mm.mp4', p: 'hero-poster-1.webp' },
    { v: 'video2.mp4', p: 'hero-poster-2.webp' },
    { v: 'video4.mp4', p: 'hero-poster-4.webp' },
    ...['cortadora-cable', 'punzonadora', 'bomba-cilindro', 'pinza-crimpando', 'tijera-cortacable', 'sacabocados-caja',
        'pinza-cabezal', 'crimpadora-maletin', 'pinza-unboxing'].map(n => ({ v: 'videos-portada/' + n + '.mp4', p: 'videos-portada/' + n + '.webp' }))
];
// Los videos de esta semana: el fijo + 3 de la rotación (cambian cada lunes, iguales para todos los visitantes).
function videosHeroSemana(fecha) {
    const semana = Math.floor(((fecha || new Date()).getTime() / 864e5 + 3) / 7);   // +3: la semana arranca el lunes
    const n = HERO_ROTAN.length, desde = (semana * 3) % n;
    return [HERO_FIJO, HERO_ROTAN[desde % n], HERO_ROTAN[(desde + 1) % n], HERO_ROTAN[(desde + 2) % n]];
}
function initHeroVideo() {
    const video = document.getElementById('heroVideo');
    if (!video) return;

    const lista = videosHeroSemana();
    const elegido = lista[Math.floor(Math.random() * lista.length)];
    const chosen = elegido.v;
    // Poster WebP liviano (primer cuadro del mismo video): se pinta enseguida y no espera a los MB del video.
    if (!video.getAttribute('poster')) video.setAttribute('poster', elegido.p);

    // Apenas está el primer cuadro (poster liviano) se saca la tuerca de "cargando": se ve la imagen al instante.
    const pantalla = video.closest('.iphone-screen');
    if (pantalla) {
        const pre = new Image();
        pre.onload = () => pantalla.classList.add('video-listo');
        pre.src = elegido.p;
    }

    // El video (1–4 MB, 540p sin audio, con "faststart": arranca a reproducir mientras baja)
    // se pide enseguida, sin esperar a que termine de cargar toda la página (antes esperaba al
    // evento "load" y tardaba mucho en celu y en compu).
    const cargar = () => {
        if (video.dataset.cargado) return;
        video.dataset.cargado = '1';
        video.preload = 'auto';
        video.src = chosen;
        video.load();
        video.play().catch(() => {});
    };
    if ('requestIdleCallback' in window) requestIdleCallback(cargar, { timeout: 600 });
    else setTimeout(cargar, 200);
}

// ─────────────────────────────────────────────────────────────────
// RED DE SEGURIDAD ANTI-BLOQUEO
// Evita que la página quede "trabada" (un panel/overlay invisible tapando
// los botones, o el scroll bloqueado) y haya que refrescar.
// ─────────────────────────────────────────────────────────────────
(function () {
    const OVERLAYS = ['modalOverlay','cartOverlay','compareOverlay','ppOverlay','klOverlay','favOverlay','ordersOverlay','cuentaOverlay'];
    const PANELES  = ['productModal','cartSidebar','compareModal','ppModal','klModal','favPanel','ordersPanel','cuentaPanel'];
    function algunOverlayActivo() {
        return OVERLAYS.some(id => { const el = document.getElementById(id); return el && el.classList.contains('active'); });
    }
    // Cierra TODO y libera el scroll.
    window.cerrarTodosLosPaneles = function () {
        OVERLAYS.concat(PANELES).forEach(id => { const el = document.getElementById(id); if (el) el.classList.remove('active'); });
        document.body.style.overflow = '';
    };
    // Escape cierra todo (desktop).
    document.addEventListener('keydown', e => { if (e.key === 'Escape') window.cerrarTodosLosPaneles(); });
    // Watchdog: si el scroll quedó bloqueado pero NO hay ningún panel abierto, lo liberamos.
    // (cubre el caso en que un cierre no restauró el scroll y la página "se siente" trabada.)
    setInterval(() => {
        if (!algunOverlayActivo() && document.body.style.overflow === 'hidden') {
            document.body.style.overflow = '';
        }
    }, 1200);
    // Al volver por atrás/adelante o recuperar la pestaña, saneamos el estado.
    window.addEventListener('pageshow', () => { if (!algunOverlayActivo()) document.body.style.overflow = ''; });
})();
