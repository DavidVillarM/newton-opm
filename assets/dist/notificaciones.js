(function () {
  'use strict';

  // Campana de notificaciones (OPM y Mi ficha). Datos: /notificaciones (ver class-nc-notificaciones.php).
  const CFG = window.NC_NOTIF || {};
  const API = String(CFG.apiUrl || '/wp-json/conducta/v1').replace(/\/$/, '');
  const ESPERA_MS = 60000;

  async function api(path, body) {
    const url = API + path + (path.includes('?') ? '&' : '?') + 'nc_ts=' + Date.now();
    const opts = { credentials: 'same-origin', cache: 'no-store', headers: { 'X-WP-Nonce': CFG.nonce || '' } };
    if (body) {
      opts.method = 'POST';
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(url, opts);
    if (!res.ok) throw new Error(res.statusText);
    return res.json();
  }

  function el(tag, css, text) {
    const e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text != null) e.textContent = String(text);
    return e;
  }

  function fecha(s) {
    const d = new Date(String(s || '').replace(' ', 'T'));
    if (isNaN(d)) return '';
    return d.toLocaleDateString('es-PY', { day: '2-digit', month: '2-digit' }) + ' '
      + d.toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });
  }

  function urlSegura(u) {
    try {
      const x = new URL(u, window.location.href);
      return (x.protocol === 'https:' || x.protocol === 'http:') && x.origin === window.location.origin ? x.href : '';
    } catch (e) { return ''; }
  }

  const SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
    + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/>'
    + '<path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';

  let caja = el('div', 'position:relative;display:inline-flex;align-items:center;margin-right:8px;font-family:inherit');
  caja.className = 'nc-notif';
  let boton = el('button', 'position:relative;background:transparent;border:0;cursor:pointer;padding:6px;'
    + 'color:inherit;display:inline-flex;align-items:center;border-radius:8px');
  boton.type = 'button';
  boton.title = 'Notificaciones';
  boton.setAttribute('aria-label', 'Notificaciones');
  boton.innerHTML = SVG;
  const cuenta = el('span', 'position:absolute;top:0;right:0;min-width:16px;height:16px;padding:0 4px;border-radius:8px;'
    + 'background:#d92d20;color:#fff;font-size:11px;line-height:16px;text-align:center;font-weight:600;display:none');
  boton.appendChild(cuenta);
  let panel = el('div', 'position:absolute;top:100%;right:0;margin-top:6px;width:340px;max-width:calc(100vw - 24px);'
    + 'max-height:420px;overflow:auto;background:#fff;color:#1d2433;border:1px solid #d9dde3;border-radius:10px;'
    + 'box-shadow:0 8px 24px rgba(0,0,0,.15);z-index:100000;display:none;text-align:left');
  caja.appendChild(boton);
  caja.appendChild(panel);

  function ponerCuenta(n) {
    n = Number(n) || 0;
    cuenta.textContent = n > 99 ? '99+' : String(n);
    cuenta.style.display = n > 0 ? 'block' : 'none';
  }

  let oscuro = false;   // en el OPM, colores del tema (claro/oscuro)
  const C = k => (oscuro ? { borde: 'var(--opm-border)', texto: 'inherit', suave: 'var(--opm-muted)', nueva: 'rgba(37,99,235,.08)' }
    : { borde: '#eef0f3', texto: '#374151', suave: '#9ca3af', nueva: '#f3f7ff' })[k];

  function pintar(data) {
    panel.textContent = '';
    const cab = el('div', 'display:flex;justify-content:space-between;align-items:center;padding:10px 12px;'
      + 'border-bottom:1px solid ' + C('borde') + ';font-weight:600;font-size:14px');
    cab.appendChild(el('span', '', 'Notificaciones'));
    if (data.no_leidas > 0) {
      const todas = el('button', 'background:none;border:0;color:#1a56db;cursor:pointer;font-size:12px;padding:0',
        'Marcar todas como leídas');
      todas.type = 'button';
      todas.addEventListener('click', async () => {
        try { ponerCuenta((await api('/notificaciones/leer', { todas: true })).no_leidas); abrir(); } catch (e) { /* nada */ }
      });
      cab.appendChild(todas);
    }
    panel.appendChild(cab);
    const items = data.items || [];
    if (!items.length) {
      panel.appendChild(el('div', 'padding:16px 12px;color:' + C('suave') + ';font-size:13px', 'No tenés notificaciones.'));
      return;
    }
    items.forEach(n => {
      const fila = el('div', 'padding:10px 12px;border-bottom:1px solid ' + C('borde') + ';cursor:pointer;font-size:13px;'
        + (n.leida ? '' : 'background:' + C('nueva')));
      const t = el('div', 'font-weight:' + (n.leida ? '500' : '700') + ';margin-bottom:2px', n.titulo);
      fila.appendChild(t);
      fila.appendChild(el('div', 'color:' + C('texto') + ';white-space:pre-line', n.mensaje));
      fila.appendChild(el('div', 'color:' + C('suave') + ';font-size:11px;margin-top:4px', fecha(n.created_at)));
      fila.addEventListener('click', async () => {
        if (!n.leida) {
          try { ponerCuenta((await api('/notificaciones/leer', { ids: [n.id] })).no_leidas); } catch (e) { /* nada */ }
        }
        const u = urlSegura(n.url);
        if (u) {
          const destino = new URL(u);
          const mismaPagina = destino.pathname === window.location.pathname && destino.search === window.location.search;
          window.location.href = u;
          if (mismaPagina && destino.hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
          cerrar();
        } else {
          abrir();
        }
      });
      panel.appendChild(fila);
    });
  }

  // En el OPM se usa la campana que ya trae el encabezado (#opm-notif-wrap; app.js abre y cierra con .is-open).
  let wrapOpm = null;
  const estaAbierto = () => (wrapOpm ? wrapOpm.classList.contains('is-open') : panel.style.display === 'block');

  async function abrir() {
    if (wrapOpm) {
      wrapOpm.classList.add('is-open');
      // fijo en pantalla: el contenedor del OPM recorta lo que sale de él
      const r = boton.getBoundingClientRect();
      panel.style.position = 'fixed';
      panel.style.top = Math.round(r.bottom + 8) + 'px';
      panel.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + 'px';
    } else {
      panel.style.display = 'block';
    }
    try { const d = await api('/notificaciones?limit=30'); ponerCuenta(d.no_leidas); pintar(d); }
    catch (e) { panel.textContent = ''; panel.appendChild(el('div', 'padding:12px;font-size:13px', 'No se pudieron cargar.')); }
  }
  function cerrar() { if (wrapOpm) wrapOpm.classList.remove('is-open'); else panel.style.display = 'none'; }

  boton.addEventListener('click', e => {
    e.stopPropagation();
    if (estaAbierto()) cerrar(); else abrir();
  });
  document.addEventListener('click', e => { if (!wrapOpm && !caja.contains(e.target)) cerrar(); });

  function adoptarOpm(wrap) {
    const b = wrap.querySelector('#opm-notif-btn');
    const pn = wrap.querySelector('.opm-notif-panel');
    if (!b || !pn || wrap.dataset.ncNotif) return false;
    wrap.dataset.ncNotif = '1';
    wrapOpm = wrap;
    boton = b;
    panel = pn;
    panel.style.cssText = 'padding:0;width:300px;z-index:1000;max-width:calc(100vw - 24px);max-height:420px;overflow:auto;text-align:left';
    cuenta.style.top = '2px';
    cuenta.style.right = '2px';
    boton.style.position = 'relative';
    boton.appendChild(cuenta);
    panel.addEventListener('click', e => e.stopPropagation());
    // app.js ya alterna .is-open; aquí solo se cargan los datos al abrir.
    boton.addEventListener('click', () => setTimeout(() => { if (estaAbierto()) abrir(); }, 0));
    oscuro = true;
    return true;
  }

  async function refrescar() {
    if (document.hidden) return;
    try { ponerCuenta((await api('/notificaciones/resumen')).no_leidas); } catch (e) { /* sin sesión o sin red */ }
  }

  // Ubicación: en el OPM, junto a las acciones del encabezado (React lo vuelve a dibujar: se observa).
  // En Mi ficha, fija arriba a la derecha.
  function colocar() {
    if (CFG.contexto === 'opm') {
      const w = document.getElementById('opm-notif-wrap');
      if (w && !w.dataset.ncNotif) { adoptarOpm(w); refrescar(); }
      return;
    }
    if (!caja.parentNode) {
      caja.style.cssText += ';position:fixed;top:12px;right:12px;z-index:99999;background:#fff;border-radius:50%;'
        + 'box-shadow:0 2px 8px rgba(0,0,0,.15);margin:0';
      const bar = document.getElementById('wpadminbar');
      if (bar) caja.style.top = (bar.offsetHeight + 12) + 'px';
      document.body.appendChild(caja);
    }
  }

  function iniciar() {
    colocar();
    if (CFG.contexto === 'opm') new MutationObserver(colocar).observe(document.body, { childList: true, subtree: true });
    refrescar();
    setInterval(refrescar, ESPERA_MS);
    document.addEventListener('visibilitychange', refrescar);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
