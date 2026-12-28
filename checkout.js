/* ═════════ FINALIZAR COMPRA ═════════
   Página propia (como la de Suple Market): medio de pago, datos, entrega y resumen fijo.
   - Mercado Pago: pide la preferencia al backend (precio normal) y redirige al pago.
   - Transferencia: guarda el pedido en el CRM (precio de la planilla) y abre WhatsApp para los datos bancarios.
   El backend recalcula SIEMPRE los precios con la planilla: lo que se ve acá es solo informativo. */
(function () {
    'use strict';
    const API = 'https://script.google.com/macros/s/AKfycbxMW0TTu37oiDySEaGgF--ZLXoz3JNEWhoHvzGViQ4vVQMJGX5AeIi-9C4IcY1Uc1P2/exec';
    const WHATSAPP = '5491131751517';
    const CART_KEY = 'sanou_cart';
    // Mismas zonas y precios que envios.html y el backend (MP_ZONAS).
    const ZONAS = {
        capital: { n: 'Capital (CABA)', p: 5500 },
        gba1: { n: 'GBA 1', p: 7000 },
        gba2: { n: 'GBA 2', p: 9000 },
        gba3: { n: 'GBA 3', p: 15000 }
    };
    const PARTIDOS = {
        gba1: ['Avellaneda', 'General San Martín', 'Hurlingham', 'Ituzaingó', 'La Matanza Norte (San Justo, Ramos Mejía, Lomas del Mirador, Isidro Casanova, Tapiales)', 'Lanús', 'Lomas de Zamora', 'Morón', 'San Fernando', 'San Isidro', 'Tres de Febrero', 'Vicente López'],
        gba2: ['Almirante Brown', 'Berazategui', 'Esteban Echeverría', 'Ezeiza', 'Florencio Varela', 'José C. Paz', 'La Matanza Sur (Laferrere, González Catán, Virrey del Pino)', 'Malvinas Argentinas', 'Merlo', 'Moreno', 'Quilmes', 'San Miguel', 'Tigre'],
        gba3: ['Berisso', 'Cañuelas', 'Ensenada', 'Escobar (Garín, Maschwitz)', 'General Rodríguez', 'La Plata', 'Marcos Paz', 'Pilar (Derqui, Villa Rosa)', 'Presidente Perón (Guernica)', 'San Vicente']
    };
    const PROVINCIAS = ['Catamarca', 'Chaco', 'Chubut', 'Córdoba', 'Corrientes', 'Entre Ríos', 'Formosa', 'Jujuy', 'La Pampa', 'La Rioja', 'Mendoza', 'Misiones', 'Neuquén', 'Río Negro', 'Salta', 'San Juan', 'San Luis', 'Santa Cruz', 'Santa Fe', 'Santiago del Estero', 'Tierra del Fuego', 'Tucumán'];

    const $ = id => document.getElementById(id);
    const fmt = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

    let cart = [];
    try { cart = JSON.parse(ls.get(CART_KEY) || '[]').filter(i => i && i.name && i.qty > 0); } catch (e) { cart = []; }

    // Estado de la entrega: zona = 'retiro' | 'capital' | 'gba1' | 'gba2' | 'gba3' | 'interior' | '' (falta definir)
    const st = { pago: 'mp', entrega: 'retiro', zona: 'retiro', lugar: '', conocioClave: '', conocioPrevio: null };

    // Primera foto del producto (misma regla que la tienda: productos/<categoría>/<carpeta>/1.jpg).
    function fotoDe(p) {
        if (!p.imgs) return '';
        const base = `productos/${p.catFolder || p.category}/${p.folder || p.name}/`;
        return Array.isArray(p.imgs) ? (p.imgs[0] ? base + p.imgs[0] : '') : base + '1.' + (p.ext || 'jpg');
    }
    function precioTr(i) { return i.precioTransfer > 0 ? i.precioTransfer : i.price; }
    function totales() {
        const sub = cart.reduce((s, i) => s + (i.price || 0) * i.qty, 0);
        const subTr = cart.reduce((s, i) => s + (precioTr(i) || 0) * i.qty, 0);
        const envio = ZONAS[st.zona] ? ZONAS[st.zona].p : 0;
        const esTr = st.pago === 'transferencia';
        return { sub, subTr, envio, ahorro: esTr ? sub - subTr : 0, total: (esTr ? subTr : sub) + envio, totalMp: sub + envio };
    }

    // ── Pintar resumen ──
    function pintar() {
        const t = totales();
        $('ckItems').innerHTML = cart.map(i => `<li class="ck-item"><span class="ck-item-ico">${fotoDe(i) ? `<img src="${esc(fotoDe(i))}" alt="" width="52" height="52" loading="lazy" decoding="async" onerror="this.outerHTML='<i class=&quot;fas ${esc(i.icon || 'fa-screwdriver-wrench')}&quot; aria-hidden=&quot;true&quot;></i>'">` : `<i class="fas ${esc(i.icon || 'fa-screwdriver-wrench')}" aria-hidden="true"></i>`}<em>${i.qty}</em></span><span class="ck-item-nom">${esc(i.name)}${i.inStock === false ? '<small class="ck-item-res">Reserva · entrega en 20 días</small>' : ''}</span><span class="ck-item-pr">${fmt((st.pago === 'transferencia' ? precioTr(i) : i.price) * i.qty)}</span></li>`).join('');
        $('ckSubtotal').textContent = fmt(st.pago === 'transferencia' ? t.subTr : t.sub);
        const envDet = $('ckEnvioDet'), envMon = $('ckEnvioMonto');
        if (st.entrega === 'retiro') { envDet.textContent = 'Retiro en el depósito'; envMon.textContent = 'Sin cargo'; }
        else if (ZONAS[st.zona]) { envDet.textContent = ZONAS[st.zona].n + (st.lugar ? ' · ' + st.lugar : ''); envMon.textContent = fmt(t.envio); }
        else if (st.zona === 'interior') { envDet.textContent = 'Interior · Vía Cargo'; envMon.textContent = 'A coordinar'; }
        else { envDet.textContent = 'Completá tu localidad'; envMon.textContent = 'A calcular'; }
        document.querySelectorAll('.ck-zc').forEach(z => z.classList.toggle('on', st.entrega === 'envio' && z.dataset.z === st.zona));
        $('ckAhorroFila').hidden = !(t.ahorro > 0);
        $('ckAhorro').textContent = '−' + fmt(t.ahorro);
        const antes = $('ckTotalAntes');
        antes.hidden = !(t.ahorro > 0); antes.textContent = fmt(t.totalMp);
        $('ckTotal').textContent = fmt(t.total);
        $('ckPrecioMp').innerHTML = fmt(t.sub);
        $('ckPrecioTr').innerHTML = t.sub > t.subTr ? `${fmt(t.subTr)}<small>Ahorrás ${fmt(t.sub - t.subTr)}</small>` : fmt(t.subTr);
        $('ckCuotas').hidden = st.pago !== 'mp';
        pintarSugeridos();
        const btn = $('ckBtn');
        btn.classList.toggle('es-mp', st.pago === 'mp');
        $('ckBtnTxt').textContent = st.pago === 'mp' ? 'Pago seguro' : 'Confirmar pedido';
        $('ckLegal').textContent = st.pago === 'mp'
            ? 'Te llevamos al sitio seguro de Mercado Pago. No vemos ni guardamos los datos de tu tarjeta.'
            : 'Reservamos tu pedido y te mostramos el alias y el CVU para transferir.';
    }

    // ── "Sumá a tu pedido": complementos reales (SANOU_COMBOS de la tienda) que guardó la tienda con su precio ──
    let sugeridos = [];
    try { sugeridos = JSON.parse(ls.get('sanou_sugeridos') || '[]').filter(p => p && p.id && p.name && p.price > 0); } catch (e) { sugeridos = []; }
    function pintarSugeridos() {
        const lista = sugeridos.filter(p => !cart.some(i => i.id === p.id));
        $('ckSug').hidden = !lista.length;
        $('ckSugLista').innerHTML = lista.map(p => `<li class="ck-sug"><span class="ck-item-ico">${fotoDe(p) ? `<img src="${esc(fotoDe(p))}" alt="" width="44" height="44" loading="lazy" decoding="async">` : `<i class="fas ${esc(p.icon || 'fa-screwdriver-wrench')}" aria-hidden="true"></i>`}</span><span class="ck-sug-nom">${esc(p.name)}<small>${fmt(st.pago === 'transferencia' ? precioTr(p) : p.price)}</small></span><button type="button" class="ck-sug-btn" data-sug="${p.id}" aria-label="Sumar ${esc(p.name)} al pedido"><i class="fas fa-plus" aria-hidden="true"></i> Sumar</button></li>`).join('');
    }
    document.addEventListener('click', ev => {
        const b = ev.target.closest('[data-sug]');
        if (!b) return;
        const p = sugeridos.find(x => String(x.id) === b.dataset.sug);
        if (!p || cart.some(i => i.id === p.id)) return;
        cart.push(Object.assign({}, p, { qty: 1 }));
        ls.set(CART_KEY, JSON.stringify(cart));
        if (typeof gtag !== 'undefined') gtag('event', 'add_to_cart', { currency: 'ARS', value: p.price, items: [{ item_id: String(p.id), item_name: p.name, price: p.price, quantity: 1 }] });
        if (window.sanouMeta) window.sanouMeta('AddToCart', { currency: 'ARS', value: p.price, content_type: 'product', content_ids: ['sanou-' + p.id] });
        pintar();
    });

    // ── Detección de zona por localidad (API pública Georef, como en Suple Market) ──
    function partidoDe(depto, localidad) {
        const d = norm(depto);
        if (d === 'la matanza') {
            const l = norm(localidad);
            if (['san justo', 'ramos mejia', 'lomas del mirador', 'isidro casanova', 'tapiales'].includes(l)) return { zona: 'gba1', lugar: 'La Matanza Norte' };
            if (['gregorio de laferrere', 'laferrere', 'gonzalez catan', 'virrey del pino'].includes(l)) return { zona: 'gba2', lugar: 'La Matanza Sur' };
            return null;   // otra localidad de La Matanza: que elija Norte o Sur
        }
        for (const z of Object.keys(PARTIDOS)) for (const p of PARTIDOS[z]) if (norm(p.replace(/\s*\(.*\)$/, '')) === d) return { zona: z, lugar: p.replace(/\s*\(.*\)$/, '') };
        return { zona: 'interior', lugar: depto };   // partido de Buenos Aires fuera de las zonas
    }
    let busca = null, timer = 0;
    async function detectar(texto) {
        const q = norm(texto);
        if (q.length < 3) return null;
        if (['caba', 'capital', 'capital federal', 'ciudad autonoma de buenos aires', 'ciudad de buenos aires'].includes(q)) return { zona: 'capital', lugar: 'CABA' };
        if (busca) busca.abort();
        busca = new AbortController();
        const r = await fetch('https://apis.datos.gob.ar/georef/api/localidades?max=20&campos=nombre,departamento.nombre,provincia.id,provincia.nombre&nombre=' + encodeURIComponent(texto.trim()), { signal: busca.signal });
        if (!r.ok) return null;
        const list = ((await r.json()).localidades) || [];
        const amba = l => l.provincia.id === '02' || l.provincia.id === '06';
        const pick = list.find(l => amba(l) && norm(l.nombre) === q) || list.find(l => amba(l) && (norm(l.nombre).includes(q) || q.includes(norm(l.nombre)))) || list.find(l => norm(l.nombre) === q);
        if (!pick) return null;
        if (pick.provincia.id === '02') return { zona: 'capital', lugar: pick.nombre };
        if (pick.provincia.id === '06') { const z = partidoDe(pick.departamento && pick.departamento.nombre || '', pick.nombre); return z ? { zona: z.zona, lugar: pick.nombre + (z.lugar && z.lugar !== pick.nombre ? ' (' + z.lugar + ')' : '') } : { zona: '', ambiguo: true, lugar: pick.nombre }; }
        return { zona: 'interior', lugar: pick.nombre + ', ' + pick.provincia.nombre };
    }
    function zonaMsg(html, ok) { const el = $('ckZona'); el.innerHTML = html; el.classList.toggle('ok', !!ok); }
    function mostrarManual(mostrar) {
        $('ckProvCampo').hidden = !mostrar;
        if (!mostrar) $('ckPartCampo').hidden = true;
    }
    function aplicarZona(z) {
        st.zona = z.zona; st.lugar = z.lugar || '';
        if (ZONAS[z.zona]) zonaMsg(`<span class="ck-zona-precio">Tu envío sale <b>${fmt(ZONAS[z.zona].p)}</b></span><small>${ZONAS[z.zona].n} · ${esc(st.lugar)} <button type="button" id="ckCambiar">¿No es tu zona?</button></small>`, true);
        else if (z.zona === 'interior') zonaMsg(`<span class="ck-zona-precio">Envío por Vía Cargo: <b>a coordinar</b></span><small>${esc(st.lugar)} · te pasamos el costo por WhatsApp <button type="button" id="ckCambiar">Cambiar</button></small>`, true);
        const b = $('ckCambiar'); if (b) b.onclick = () => { mostrarManual(true); $('ckProv').focus(); };
        pintar();
    }
    // Al escribir la localidad se borra la cotización anterior; se cotiza con el botón "Cotizar envío".
    function onLocalidad() {
        if (st.entrega !== 'envio') return;
        st.zona = ''; st.lugar = '';
        zonaMsg(''); pintar();
    }
    async function cotizarEnvio() {
        if (st.entrega !== 'envio') return;
        const v = $('ckLoc').value;
        if (norm(v).length < 3) { marcar('ckLoc', 'Escribí tu localidad o barrio para cotizar.'); $('ckLoc').focus(); return; }
        const b = $('ckCotizar'); b.disabled = true;
        st.zona = ''; st.lugar = '';
        zonaMsg('<i class="fas fa-circle-notch fa-spin"></i> Cotizando…'); pintar();
        try {
            const z = await detectar(v);
            if (z && z.zona) { mostrarManual(false); aplicarZona(z); }
            else if (z && z.ambiguo) { zonaMsg(`<b>${esc(z.lugar)}</b> es de La Matanza: elegí si es Norte o Sur.`); mostrarManual(true); $('ckProv').value = 'BA'; onProv(); }
            else { zonaMsg('No reconocimos esa localidad. Elegí tu provincia y partido:'); mostrarManual(true); }
        } catch (e) { if (e.name !== 'AbortError') { zonaMsg('Elegí tu provincia y partido:'); mostrarManual(true); } }
        b.disabled = false;
    }
    function onProv() {
        const v = $('ckProv').value;
        $('ckPartCampo').hidden = v !== 'BA';
        if (v === 'CABA') aplicarZona({ zona: 'capital', lugar: 'CABA' });
        else if (v === 'BA') { if ($('ckPart').value) onPart(); else { st.zona = ''; zonaMsg('Elegí tu partido para ver el costo.'); pintar(); } }
        else if (v) aplicarZona({ zona: 'interior', lugar: v });
        else { st.zona = ''; pintar(); }
    }
    function onPart() {
        const v = $('ckPart').value; if (!v) return;
        const [z, i] = v.split('|');
        aplicarZona({ zona: z, lugar: PARTIDOS[z][+i].replace(/\s*\(.*\)$/, '') });
    }

    // ── Validación ──
    function marcar(id, msg) {
        const campo = $(id).closest('.ck-campo');
        campo.classList.toggle('es-error', !!msg);
        let e = campo.querySelector('.ck-campo-err');
        if (msg) { if (!e) { e = document.createElement('span'); e.className = 'ck-campo-err'; campo.appendChild(e); } e.textContent = msg; }
        else if (e) e.remove();
        return !msg;
    }
    // ── Cuenta (opcional) ──
    // Misma contraseña encriptada que "Mi cuenta" de la tienda (PBKDF2): el texto plano nunca sale del celu.
    async function hashClave(email, pass) {
        const enc = new TextEncoder();
        const key = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
        const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode('sanou::cuenta::' + String(email).trim().toLowerCase()), iterations: 150000, hash: 'SHA-256' }, key, 256);
        return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
    }
    // La sesión de la cuenta vive solo en sessionStorage (se borra al cerrar la pestaña).
    function sesionCuenta() { try { return JSON.parse(sessionStorage.getItem('sanou_cta') || 'null'); } catch (e) { return null; } }
    function guardarCuenta(c, clave) {
        ls.set('kl_name', c.nombre || ''); ls.set('kl_email', c.email || ''); ls.set('kl_phone', c.telefono || '');
        try { sessionStorage.setItem('sanou_cta', JSON.stringify({ email: c.email, clave })); } catch (e) {}
    }
    function pintarCuenta() {
        const s = sesionCuenta();
        $('ckLogueado').hidden = !s;
        document.querySelector('.ck-cuenta-tabs').hidden = !!s;
        $('ckCuentaTxt').hidden = !!s;
        if (s) { $('ckLogueadoMail').textContent = s.email; st.cuenta = 'logueado'; }
        $('ckEntrar').hidden = st.cuenta !== 'entrar';
        $('ckPassWrap').hidden = st.cuenta !== 'crear';
        $('ckCuentaTxt').textContent = st.cuenta === 'crear' ? 'Con tus datos de abajo y una contraseña creamos tu cuenta al confirmar la compra.'
            : st.cuenta === 'entrar' ? 'Entrá con tu cuenta y completamos tus datos solos.'
            : 'No hace falta cuenta para comprar. Si la creás, guardamos tus datos y ves tus compras en "Mi cuenta".';
    }
    async function entrarCuenta() {
        const email = $('ckLogEmail').value.trim(), pass = $('ckLogPass').value, err = $('ckLogErr'), btn = $('ckLogBtn');
        err.textContent = '';
        if (!email || !pass) { err.textContent = 'Escribí tu email y contraseña.'; return; }
        btn.disabled = true; btn.textContent = 'Entrando…';
        try {
            const clave = await hashClave(email, pass);
            const r = await jsonp({ action: 'login', tab: 'Clientes', email, clave });
            if (!r || !r.ok) throw new Error((r && r.error) || 'No se pudo entrar.');
            guardarCuenta(r.cliente, clave);
            $('ckNombre').value = r.cliente.nombre || $('ckNombre').value;
            $('ckEmail').value = r.cliente.email || email;
            $('ckTel').value = r.cliente.telefono || $('ckTel').value;
            pintarCuenta();
            chequearConocio();
        } catch (x) {
            err.textContent = /timeout|network/.test(String(x.message)) ? 'No pudimos conectarnos. Probá de nuevo.' : x.message;
        }
        btn.disabled = false; btn.textContent = 'Entrar y completar mis datos';
    }

    // ── «¿Cómo nos conociste?» (solo en la primera compra) ──
    // Se pregunta al backend si ese email o celular ya compró; si ya compró, no se muestra (el backend usa su primera respuesta).
    function conocioClave() {
        const em = $('ckEmail').value.trim().toLowerCase(), tel = $('ckTel').value.replace(/\D/g, '');
        return (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em) ? em : '') + '|' + (tel.length >= 8 ? tel.slice(-10) : '');
    }
    function mostrarConocio(ver) {
        $('ckConocioWrap').hidden = !ver;
        if (!ver) ['ckConocio', 'ckConocioRed', 'ckConocioOtro'].forEach(id => { $(id).value = ''; marcar(id, ''); });
        pintarConocio();
    }
    function pintarConocio() {
        const c = $('ckConocio').value;
        $('ckConocioRedWrap').hidden = c !== 'Redes sociales';
        $('ckConocioOtroWrap').hidden = c !== 'Otros';
    }
    let _conocioPend = null;
    async function chequearConocio() {
        const clave = conocioClave();
        if (clave === '|') return;                                   // todavía no hay email ni celular válidos
        if (clave === st.conocioClave && st.conocioPrevio !== null) return;
        if (_conocioPend && _conocioPend.clave === clave) return _conocioPend.p;
        const [em, tel] = clave.split('|');
        const p = jsonp({ action: 'conocio_check', tab: 'Clientes', email: em, telefono: tel })
            .then(r => { st.conocioPrevio = !!(r && r.ok && r.previo); })
            .catch(() => { st.conocioPrevio = false; })                // sin conexión: se pregunta (si ya compró, el backend igual usa la primera respuesta)
            .then(() => { if (conocioClave() === clave) { st.conocioClave = clave; mostrarConocio(!st.conocioPrevio); } _conocioPend = null; });
        _conocioPend = { clave, p };
        return p;
    }

    function validar() {
        const v = id => $(id).value.trim();
        const reglas = [
            ['ckNombre', v('ckNombre').split(' ').filter(Boolean).length >= 2 ? '' : 'Escribí nombre y apellido.'],
            ['ckTel', v('ckTel').replace(/\D/g, '').length >= 8 ? '' : 'Celular con código de área (ej: 11 2345-6789).'],
            ['ckEmail', /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v('ckEmail')) ? '' : 'Revisá el email.']
        ];
        if (!$('ckConocioWrap').hidden) {
            const c = $('ckConocio').value;
            reglas.push(['ckConocio', c ? '' : 'Elegí cómo nos conociste.']);
            if (c === 'Redes sociales') reglas.push(['ckConocioRed', $('ckConocioRed').value ? '' : 'Elegí en qué red social.']);
            if (c === 'Otros') reglas.push(['ckConocioOtro', v('ckConocioOtro').length >= 2 ? '' : 'Contanos cómo nos conociste.']);
        }
        if (st.cuenta === 'crear') reglas.push(['ckPass', $('ckPass').value.length >= 6 ? '' : 'La contraseña tiene que tener 6 caracteres o más.']);
        if ($('ckFactA').checked) reglas.push(
            ['ckRazon', v('ckRazon').length >= 3 ? '' : 'Razón social o nombre.'],
            ['ckCuit', cuitOk(v('ckCuit')) ? '' : 'Revisá el CUIT (11 números).'],
            ['ckDomF', v('ckDomF').length >= 5 ? '' : 'Domicilio fiscal.']
        );
        if (st.entrega === 'envio') reglas.push(
            ['ckDni', /^\d{7,9}$/.test(v('ckDni').replace(/\D/g, '')) ? '' : 'DNI de 7 u 8 números.'],
            ['ckCp', /^(\d{4}|[A-Z]\d{4}[A-Z]{3})$/.test(v('ckCp').toUpperCase().replace(/\s/g, '')) ? '' : 'Código postal de 4 números (ej: 1406) o CPA (ej: C1406ABC).'],
            ['ckDir', v('ckDir').length >= 5 ? '' : 'Calle y número.'],
            ['ckLoc', v('ckLoc').length >= 3 ? '' : 'Localidad o barrio.']
        );
        let primero = null;
        reglas.forEach(([id, msg]) => { if (!marcar(id, msg) && !primero) primero = id; });
        if (primero) { $(primero).focus(); return false; }
        if (st.entrega === 'envio' && !st.zona) { error('Tocá "Cotizar envío" para calcular el costo antes de pagar.'); $('ckCotizar').focus(); return false; }
        return true;
    }
    // CUIT válido: 11 números y dígito verificador correcto.
    function cuitOk(c) {
        c = String(c || '').replace(/\D/g, '');
        if (c.length !== 11) return false;
        const m = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
        let s = 0; for (let i = 0; i < 10; i++) s += m[i] * +c[i];
        let v = 11 - (s % 11); if (v === 11) v = 0; if (v === 10) v = 9;
        return v === +c[10];
    }
    function error(t) { const e = $('ckError'); e.textContent = t || ''; e.hidden = !t; }

    // ── Backend (JSONP, igual que la tienda) ──
    function jsonp(params) {
        return new Promise((resolve, reject) => {
            const cb = 'ck_' + Date.now() + Math.floor(Math.random() * 1e5);
            const s = document.createElement('script');
            const hp = (document.querySelector('input[name="hp_campo"]') || {}).value || '';
            // Si un bloqueador (Brave, Edge/Firefox estricto, uBlock) corta el <script> de Google, se reintenta con fetch (14/12/2026).
            // Es seguro reintentar: el pedido y el pago usan el mismo cid (el backend no duplica).
            const porFetch = motivo => fetch(API + '?' + new URLSearchParams(Object.assign({}, params, { web: hp, _: Date.now() })).toString(), { cache: 'no-store' })
                .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
                .then(resolve, () => reject(new Error(motivo)));
            const to = setTimeout(() => { fin(); porFetch('timeout'); }, 25000);
            function fin() { clearTimeout(to); try { delete window[cb]; } catch (e) { window[cb] = undefined; } s.remove(); }
            window[cb] = d => { fin(); resolve(d); };
            s.src = API + '?' + new URLSearchParams(Object.assign({}, params, { web: hp, callback: cb, _: Date.now() })).toString();
            s.onerror = () => { fin(); porFetch('network'); };
            document.body.appendChild(s);
        });
    }
    function cid(str) { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0; return h.toString(36) + '-' + Math.floor(Date.now() / 3600000).toString(36); }

    async function enviar(e) {
        e.preventDefault();
        error('');
        if (conocioClave() !== st.conocioClave || st.conocioPrevio === null) { $('ckBtn').disabled = true; try { await chequearConocio(); } finally { $('ckBtn').disabled = false; } }
        if (!validar()) return;
        const datos = {
            nombre: $('ckNombre').value.trim(), telefono: $('ckTel').value.trim(), email: $('ckEmail').value.trim(),
            zona: st.entrega === 'retiro' ? 'retiro' : st.zona
        };
        if (!$('ckConocioWrap').hidden) Object.assign(datos, { conocio: $('ckConocio').value, conocio_red: $('ckConocio').value === 'Redes sociales' ? $('ckConocioRed').value : '', conocio_otro: $('ckConocio').value === 'Otros' ? $('ckConocioOtro').value.trim() : '' });
        if ($('ckFactA').checked) Object.assign(datos, { fa: '1', razon: $('ckRazon').value.trim(), cuit: $('ckCuit').value.replace(/\D/g, ''), condiva: $('ckIva').value, domfiscal: $('ckDomF').value.trim() });
        if (st.entrega === 'envio') Object.assign(datos, { dni: $('ckDni').value.replace(/\D/g, ''), cp: $('ckCp').value.trim(), direccion: $('ckDir').value.trim(), localidad: $('ckLoc').value.trim(), lugar: st.lugar });
        const items = cart.map(i => ({ nombre: i.sheetName || i.name, qty: i.qty }));   // el backend busca por el nombre de la planilla (auditoría 10/12)
        ls.set('kl_name', datos.nombre); ls.set('kl_email', datos.email); ls.set('kl_phone', datos.telefono);
        if (st.entrega === 'envio') ls.set('sanou_envio', JSON.stringify({ dni: datos.dni, cp: datos.cp, direccion: datos.direccion, localidad: datos.localidad, t: Date.now() }));
        const btn = $('ckBtn'), txt = $('ckBtnTxt').textContent;
        btn.disabled = true; $('ckBtnTxt').textContent = 'Procesando…';
        try {
            // Crear cuenta (si la eligió): antes del pedido, así la cuenta queda con sus datos.
            // Si no se puede (ej. el email ya existe), avisamos y no seguimos: puede entrar o comprar sin cuenta.
            if (st.cuenta === 'crear') {
                $('ckBtnTxt').textContent = 'Creando tu cuenta…';
                const clave = await hashClave(datos.email, $('ckPass').value);
                const rc = await jsonp({ action: 'registrar', tab: 'Clientes', nombre: datos.nombre, email: datos.email, telefono: datos.telefono, clave });
                if (!rc || !rc.ok) throw new Error(((rc && rc.error) || 'No pudimos crear la cuenta.') + ' Si preferís, elegí "Sin cuenta" y comprá igual.');
                guardarCuenta(rc.cliente, clave); st.cuenta = 'logueado'; pintarCuenta();
                $('ckBtnTxt').textContent = 'Procesando…';
            }
            const accion = st.pago === 'mp' ? 'mp_preferencia' : 'pedido_transferencia';
            const utm = window.sanouUtmParams ? window.sanouUtmParams() : {};   // campaña de origen (Instagram, etc.)
            const r = await jsonp(Object.assign({ action: accion, tab: 'Clientes', items: JSON.stringify(items), cid: cid(JSON.stringify(datos) + '|' + JSON.stringify(items) + '|' + st.pago)   /* todos los datos: si corrige algo y reintenta, es otro pedido (auditoría 24/11) */ }, utm, datos));
            if (!r || !r.ok) throw new Error((r && r.error) || 'No pudimos procesar el pedido.');
            if (typeof gtag !== 'undefined') gtag('event', 'begin_checkout', { value: r.total, currency: 'ARS', payment_type: st.pago });
            if (st.pago === 'mp') { try { sessionStorage.setItem('sanou_wa_mp', JSON.stringify({ msg: mensajeWa('', datos, r.total).trim(), t: Date.now() })); } catch (e) {} $('ckBtnTxt').textContent = 'Abriendo Mercado Pago…'; window.location.href = r.init_point; return; }
            gracias(r, datos);
        } catch (err) {
            const m = String(err && err.message || '');
            if (/conociste/.test(m)) { st.conocioPrevio = false; st.conocioClave = conocioClave(); mostrarConocio(true); $('ckConocio').focus(); }
            error(/timeout|network/.test(m) ? 'No pudimos conectarnos. Revisá tu conexión y probá de nuevo.' : m);
            btn.disabled = false; $('ckBtnTxt').textContent = txt;
        }
    }

    function gracias(r, d) {
        const det = cart.map(i => `${i.qty}x ${i.name}`).join(', ');
        const entrega = d.zona === 'retiro' ? 'Retiro en el depósito (Marcelo Gamboa 6306, Versalles)'
            : `${ZONAS[d.zona] ? 'Envío ' + ZONAS[d.zona].n : 'Envío por Vía Cargo'} — ${d.direccion}, ${d.localidad} (CP ${d.cp})`;
        st.pedido = r.pedido; st.ut = r.ut;
        // Meta: compra confirmada por transferencia (la de Mercado Pago sale de pago.html al aprobarse).
        if (window.sanouMeta) window.sanouMeta('Purchase', { currency: 'ARS', value: Math.round(Number(r.total) || 0), content_type: 'product',
            contents: cart.map(i => ({ id: 'sanou-' + i.id, quantity: i.qty })), content_ids: cart.map(i => 'sanou-' + i.id) }, 'compra-' + r.pedido);
        // GTM: pedido confirmado por transferencia = purchase (la de Mercado Pago sale de pago.html) (15/12/2026)
        if (window.sanouDL) window.sanouDL('purchase', { transaction_id: String(r.pedido), currency: 'ARS', value: Math.round(Number(r.total) || 0), payment_type: 'transferencia',
            items: cart.map(i => ({ item_id: String(i.id), item_name: i.name, price: Math.round(Number(i.price) || 0), quantity: Number(i.qty) || 1, item_brand: 'San Ou' })) });
        const num = '#' + String(r.pedido).slice(-6).toUpperCase();   // número corto para el cliente (el CRM lo encuentra igual)
        $('ckGrNum').textContent = num;
        $('ckGrDet').innerHTML = `<span>Pedido <b>${esc(num)}</b></span><span>Productos: <b>${esc(det)}</b></span><span>Entrega: <b>${esc(entrega)}</b></span><span>Total a transferir: <b class="ck-gr-total">${fmt(r.total)}</b></span>`;
        $('ckImporte').textContent = fmt(r.total);
        const msg = mensajeWa(`Hola San Ou! Hice el pedido ${num} en la web y pagué con transferencia. Te mando el comprobante.`, d, r.total);
        ponerBotonWa(linkWa(msg));
        try { localStorage.removeItem(CART_KEY); } catch (e) {}
        // Guardado 3 días: si el celu recarga la página al volver de la app del banco, el cliente
        // vuelve a ver sus datos y puede subir el comprobante igual (21/12/2026).
        ls.set(PED_KEY, JSON.stringify({ pedido: r.pedido, ut: r.ut, num, det: $('ckGrDet').innerHTML, importe: fmt(r.total), wa: waUrl, t: Date.now() }));
        mostrarGracias();
    }
    // ── Mensaje de WhatsApp del pedido (pedido de Nicolás 28/12/2026) ──
    // Se abre con api.whatsapp.com y no con wa.me: el atajo wa.me reescribe el texto al redirigir y cambia
    // cada emoji por «�» (verificado: %F0%9F%9A%9A → %EF%BF%BD). Los datos van uno por renglón y los vacíos no se muestran.
    // El link completo (con los datos del cliente) no va en el href: Google Analytics registra la URL de los
    // links de salida. Se abre al tocar; el href solo lleva el número, por si el navegador no corre JS.
    let waUrl = '';
    function ponerBotonWa(url) {
        waUrl = url || ''; const a = $('ckGrWa');
        a.href = `https://api.whatsapp.com/send?phone=${WHATSAPP}`;
        a.onclick = e => { if (!waUrl) return; e.preventDefault(); window.open(waUrl, '_blank', 'noopener'); };
    }
    function linkWa(msg) { return `https://api.whatsapp.com/send?phone=${WHATSAPP}&text=${encodeURIComponent(msg)}`; }
    function provinciaDe(d) {
        if (d.zona === 'capital') return 'Ciudad de Buenos Aires (CABA)';
        if (/^gba/.test(d.zona || '')) return 'Buenos Aires';
        const l = String(d.lugar || '').trim();
        return d.zona === 'interior' && l ? (l.includes(', ') ? l.slice(l.lastIndexOf(', ') + 2) : l) : '';
    }
    function mensajeWa(saludo, d, total) {
        const prods = cart.map(i => `• ${i.qty} x ${i.name}`).join('\n');
        const envio = d.zona === 'retiro' ? 'Retiro en el depósito (Marcelo Gamboa 6306, Versalles)'
            : (ZONAS[d.zona] ? 'Envío a ' + ZONAS[d.zona].n : 'Envío al interior por Vía Cargo (costo a coordinar)');
        const L = [];
        const dato = (k, v) => { v = String(v == null ? '' : v).trim(); if (v) L.push(`${k}: ${v}`); };
        dato('Nombre', d.nombre); dato('DNI', d.dni); dato('Teléfono', d.telefono); dato('Email', d.email);
        if (d.zona !== 'retiro') { dato('Dirección', d.direccion); dato('Código postal', d.cp); dato('Localidad', d.localidad); dato('Provincia', provinciaDe(d)); }
        return `${saludo}\n\n🛒 *Productos*\n${prods}\n\n🚚 ${envio}\n💰 Total: ${fmt(total)}`
            + (L.length ? `\n\n📦 *${d.zona === 'retiro' ? 'Datos de contacto' : 'Datos para el envío'}*\n${L.join('\n')}` : '');
    }
    const PED_KEY = 'sanou_pedido_transf';
    function mostrarGracias() {
        $('ckForm').hidden = true; document.querySelector('.ck-titulo').textContent = 'Pedido confirmado';
        $('ckGracias').hidden = false;
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    // ── Comprobante de transferencia: foto (achicada) o PDF, por POST al backend ──
    // Tipo real del archivo: algunos celulares y Windows lo mandan vacío o genérico; se mira la extensión.
    function tipoArchivo(file) {
        const t = String(file.type || '').toLowerCase(), ext = (String(file.name || '').toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
        if (t === 'application/pdf' || ext === 'pdf') return 'application/pdf';
        if (/hei[cf]/.test(t) || ext === 'heic' || ext === 'heif') return 'image/heic';
        if (/^image\//.test(t)) return t;
        if (/^(jpe?g|png|webp)$/.test(ext)) return 'image/' + (ext === 'jpg' ? 'jpeg' : ext);
        return '';
    }
    // Archivo tal cual (PDF, o HEIC que el navegador no sabe abrir), con el tipo correcto.
    function leerCrudo(file, mime) {
        return new Promise((resolve, reject) => {
            if (file.size > 4 * 1024 * 1024) return reject(new Error(mime === 'application/pdf' ? 'El PDF es muy grande (máximo 4 MB). Mandalo por WhatsApp.' : 'La foto es muy grande. Sacale una captura de pantalla al comprobante y subí esa.'));
            const fr = new FileReader();
            fr.onload = () => resolve('data:' + mime + ';base64,' + String(fr.result).split(',')[1]);
            fr.onerror = () => reject(new Error('No se pudo leer el archivo. Probá de nuevo o mandalo por WhatsApp.'));
            fr.readAsDataURL(file);
        });
    }
    function leerArchivo(file) {
        const mime = tipoArchivo(file);
        if (mime === 'application/pdf') return leerCrudo(file, mime);
        if (!mime) return Promise.reject(new Error('Ese archivo no es una foto ni un PDF. Subí la captura o el PDF del comprobante.'));
        return new Promise((resolve, reject) => {
            const img = new Image(), url = URL.createObjectURL(file);
            img.onload = () => {
                const max = 1600, k = Math.min(1, max / Math.max(img.width, img.height));
                const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
                resolve(c.toDataURL('image/jpeg', 0.85));
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                // HEIC de iPhone en Chrome/Android/Windows: el navegador no la abre, se manda igual tal cual.
                if (mime === 'image/heic') return leerCrudo(file, mime).then(resolve, reject);
                reject(new Error('No se pudo abrir la foto. Probá con una captura de pantalla o mandala por WhatsApp.'));
            };
            img.src = url;
        });
    }
    async function subirComprobante(file) {
        const txt = $('ckCompTxt'), msg = $('ckCompMsg'), lbl = $('ckCompBtn');
        lbl.classList.add('es-cargando'); txt.textContent = 'Subiendo…'; msg.textContent = ''; msg.classList.remove('es-error'); $('ckGrWa').classList.remove('es-destacado');
        try {
            if (!st.pedido || !st.ut) throw new Error('No encontramos los datos del pedido en este navegador. Mandanos el comprobante por WhatsApp.');
            const data = await leerArchivo(file);
            const ctl = window.AbortController ? new AbortController() : null, corte = ctl && setTimeout(() => ctl.abort(), 60000);
            let res;
            try { res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'subir_comprobante', pedido: st.pedido, ut: st.ut, data }), signal: ctl ? ctl.signal : undefined }); }
            catch (e) { throw new Error(e && e.name === 'AbortError' ? 'La subida tardó demasiado. Revisá tu conexión y probá de nuevo, o mandalo por WhatsApp.' : 'No pudimos conectarnos. Revisá tu conexión y probá de nuevo, o mandalo por WhatsApp.'); }
            finally { if (corte) clearTimeout(corte); }
            let j = null; try { j = await res.json(); } catch (e) {}
            if (!j || !j.ok) throw new Error((j && j.error) || 'No se pudo subir. Probá de nuevo o mandalo por WhatsApp.');
            try { localStorage.removeItem(PED_KEY); } catch (e) {}
            lbl.classList.remove('es-cargando'); lbl.classList.add('es-ok');
            txt.textContent = '¡Comprobante recibido!'; lbl.querySelector('i').className = 'fas fa-check';
            msg.textContent = 'Listo. Lo revisamos y te avisamos por WhatsApp cuando el pedido esté en camino.';
            $('ckComp').disabled = true;
        } catch (e) {
            lbl.classList.remove('es-cargando'); txt.textContent = 'Subir comprobante';
            const m = String(e && e.message || '');
            msg.textContent = (m && !/Exception|DriveApp|Failed to fetch|NetworkError|JSON/i.test(m)) ? m : 'No se pudo subir. Probá de nuevo o mandalo por WhatsApp.';
            msg.classList.add('es-error'); msg.setAttribute('role', 'alert');
            $('ckGrWa').classList.add('es-destacado');   // la alternativa queda a mano
            if (window.sanouDL) window.sanouDL('comprobante_error', { motivo: m.slice(0, 90) });
        }
    }

    // ── Inicio ──
    function init() {
        $('ckComp').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; if (f) subirComprobante(f); e.target.value = ''; });
        if (!cart.length) {
            let ped = null; try { ped = JSON.parse(ls.get(PED_KEY) || 'null'); } catch (e) {}
            if (ped && ped.pedido && ped.ut && Date.now() - (ped.t || 0) < 3 * 864e5) {
                st.pedido = ped.pedido; st.ut = ped.ut;
                $('ckGrNum').textContent = ped.num; $('ckGrDet').innerHTML = ped.det; $('ckImporte').textContent = ped.importe; ponerBotonWa(ped.wa);
                activarCopiar(); mostrarGracias(); return;
            }
            $('ckVacio').hidden = false; return;
        }
        $('ckForm').hidden = false;
        // Si vino de "transferencia" en el carrito, arrancar con esa opción.
        if (/[?&]pago=transferencia/.test(location.search)) { st.pago = 'transferencia'; document.querySelector('input[name="pago"][value="transferencia"]').checked = true; }
        $('ckNombre').value = ls.get('kl_name') || '';
        $('ckEmail').value = ls.get('kl_email') || '';
        $('ckTel').value = ls.get('kl_phone') || '';
        try { let env = JSON.parse(ls.get('sanou_envio') || 'null');
            // DNI y dirección guardados vencen a los 30 días (o si son de antes de que se guardara la fecha).
            if (env && !(env.t > Date.now() - 30 * 864e5)) { env = null; try { localStorage.removeItem('sanou_envio'); } catch (e) {} }
            if (env) { $('ckDni').value = env.dni || ''; $('ckCp').value = env.cp || ''; $('ckDir').value = env.direccion || ''; $('ckLoc').value = env.localidad || ''; } } catch (e) {}
        $('ckProv').innerHTML = '<option value="">Elegí tu provincia…</option><option value="CABA">Ciudad de Buenos Aires (CABA)</option><option value="BA">Buenos Aires</option><optgroup label="Resto del país">' + PROVINCIAS.map(p => `<option value="${p}">${p}</option>`).join('') + '</optgroup>';
        $('ckPart').innerHTML = '<option value="">Elegí tu partido…</option>' + Object.keys(PARTIDOS).map(z => `<optgroup label="${ZONAS[z].n} · ${fmt(ZONAS[z].p)}">${PARTIDOS[z].map((p, i) => `<option value="${z}|${i}">${p}</option>`).join('')}</optgroup>`).join('') + '<option value="otro">Otro partido (Vía Cargo, a coordinar)</option>';
        document.querySelectorAll('input[name="pago"]').forEach(r => r.addEventListener('change', () => { st.pago = r.value; pintar(); }));
        document.querySelectorAll('input[name="entrega"]').forEach(r => r.addEventListener('change', () => {
            st.entrega = r.value;
            $('ckRetiro').hidden = r.value !== 'retiro';
            $('ckEnvio').hidden = r.value !== 'envio';
            if (r.value === 'retiro') { st.zona = 'retiro'; st.lugar = ''; pintar(); }
            else { st.zona = ''; onLocalidad(); if (norm($('ckLoc').value).length >= 3) cotizarEnvio(); }
            error('');
        }));
        st.cuenta = sesionCuenta() ? 'logueado' : 'sin';
        document.querySelectorAll('input[name="cuenta"]').forEach(r => r.addEventListener('change', () => { st.cuenta = r.value; pintarCuenta(); if (r.value === 'entrar') $('ckLogEmail').focus(); else if (r.value === 'crear') $('ckPass').focus(); }));
        $('ckLogBtn').addEventListener('click', entrarCuenta);
        $('ckLogPass').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); entrarCuenta(); } });
        $('ckSalir').addEventListener('click', () => {
            try { ['kl_name', 'kl_email', 'kl_phone', 'kl_empresa', 'kl_ciudad', 'kl_cuenta', 'sanou_envio', 'sanou_pedido_transf', 'sanou_presupuesto', 'sanou_orders'].forEach(k => localStorage.removeItem(k)); sessionStorage.removeItem('sanou_cta'); } catch (e) {}
            $('ckNombre').value = ''; $('ckEmail').value = ''; $('ckTel').value = '';
            ['ckDni', 'ckCp', 'ckDir', 'ckLoc', 'ckLogEmail', 'ckLogPass', 'ckPass', 'ckRazon', 'ckCuit', 'ckDomF'].forEach(id => { if ($(id)) $(id).value = ''; });
            st.cuenta = 'sin'; document.querySelector('input[name="cuenta"][value="sin"]').checked = true; pintarCuenta();
            st.conocioClave = ''; st.conocioPrevio = null; mostrarConocio(false);
        });
        pintarCuenta();
        $('ckFactA').addEventListener('change', () => { $('ckFact').hidden = !$('ckFactA').checked; if ($('ckFactA').checked) $('ckRazon').focus(); });
        $('ckLoc').addEventListener('input', onLocalidad);
        $('ckLoc').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); cotizarEnvio(); } });
        $('ckCotizar').addEventListener('click', cotizarEnvio);
        $('ckProv').addEventListener('change', onProv);
        $('ckPart').addEventListener('change', () => { if ($('ckPart').value === 'otro') aplicarZona({ zona: 'interior', lugar: 'Buenos Aires' }); else onPart(); });
        // Filtro al escribir: DNI solo números; celular números, +, espacios, guiones y paréntesis; CP letras y números en mayúscula.
        const filtrar = (id, re, max, mayus) => $(id).addEventListener('input', () => { const el = $(id); let x = el.value.replace(re, ''); if (mayus) x = x.toUpperCase(); if (max) x = x.slice(0, max); if (x !== el.value) el.value = x; });
        filtrar('ckDni', /\D/g, 9); filtrar('ckTel', /[^\d+\s()\-]/g, 25); filtrar('ckCp', /[^A-Za-z0-9]/g, 8, true);
        ['ckNombre', 'ckTel', 'ckEmail', 'ckDni', 'ckCp', 'ckDir', 'ckLoc', 'ckRazon', 'ckCuit', 'ckDomF'].forEach(id => $(id).addEventListener('input', () => { if ($(id).closest('.ck-campo').classList.contains('es-error')) marcar(id, ''); }));
        ['ckEmail', 'ckTel'].forEach(id => $(id).addEventListener('change', chequearConocio));
        $('ckConocio').addEventListener('change', () => { pintarConocio(); marcar('ckConocio', ''); if ($('ckConocio').value === 'Redes sociales') $('ckConocioRed').focus(); else if ($('ckConocio').value === 'Otros') $('ckConocioOtro').focus(); });
        $('ckConocioRed').addEventListener('change', () => marcar('ckConocioRed', ''));
        $('ckConocioOtro').addEventListener('input', () => marcar('ckConocioOtro', ''));
        chequearConocio();                                             // si ya vienen el email/celular guardados
        $('ckForm').addEventListener('submit', enviar);
        activarCopiar();
        // Volver con "atrás" desde Mercado Pago: reactivar el botón.
        window.addEventListener('pageshow', ev => { if (ev.persisted) { $('ckBtn').disabled = false; pintar(); } });
        pintar();
    }
    function activarCopiar() {
        // Copiar alias / CVU / importe (como en Suple Market): el botón confirma "Copiado ✓".
        document.querySelectorAll('.ck-copiar').forEach(b => b.addEventListener('click', async () => {
            let v = $(b.dataset.copiar).textContent.trim();
            if (b.dataset.soloNumeros) v = v.replace(/\D/g, '');
            try { await navigator.clipboard.writeText(v); } catch (e) { const t = document.createElement('textarea'); t.value = v; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (e2) {} t.remove(); }
            b.textContent = 'Copiado ✓'; b.classList.add('ok');
            setTimeout(() => { b.textContent = 'Copiar'; b.classList.remove('ok'); }, 1800);
        }));
    }
    init();
})();
