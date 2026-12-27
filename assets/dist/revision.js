(function () {
  'use strict';

  // Exámenes > Revisar exámenes: pedidos de cambio de clave que los alumnos hacen desde Mi ficha.
  // Cada docente ve los pedidos de sus materias (administradores: todos), agrupados por examen y pregunta.
  // Datos: GET /revision/pedidos, POST /revision/pedidos/decidir, GET|POST /revision/config (ver class-nc-revision.php).

  const API = (String(window.NC_APP && window.NC_APP.apiUrl || '').startsWith('http'))
    ? String(window.NC_APP.apiUrl || '').replace(/\/$/, '')
    : (window.location.origin + String(window.NC_APP && window.NC_APP.apiUrl || '')).replace(/\/$/, '');
  const nonce = (window.NC_APP && window.NC_APP.nonce) || '';

  async function api(path, opts) {
    opts = opts || {};
    const method = (opts.method || 'GET').toUpperCase();
    let url = API + path;
    if (method === 'GET') url += (url.includes('?') ? '&' : '?') + 'nc_ts=' + Date.now();
    const headers = { 'X-WP-Nonce': nonce };
    if (opts.body) headers['Content-Type'] = 'application/json';
    const res = await fetch(url, { method, credentials: 'same-origin', cache: 'no-store', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json().catch(() => ({})) : await res.text();
    if (!res.ok) throw new Error((data && data.message) || res.statusText);
    return data;
  }

  function esc(s) {
    if (s == null) return '';
    const t = document.createElement('textarea');
    t.textContent = String(s);
    return t.innerHTML;
  }

  function fecha(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
    return m ? m[3] + '/' + m[2] + '/' + m[1] : '';
  }

  function pide(p) {
    if (p.tipo === 'otra') return 'La correcta es ' + p.opciones.join('');
    if (p.tipo === 'ninguna') return 'Ninguna es correcta: anular';
    if (p.tipo === 'varias') return 'Son correctas ' + p.opciones.join(', ') + ': anular';
    return p.tipo;
  }

  const ESTADO_TXT = { pendiente: 'Pendiente', aceptado: 'Aceptado', rechazado: 'Rechazado' };
  const ESTADO_COLOR = { pendiente: '#b45309', aceptado: '#15803d', rechazado: '#b91c1c' };
  const TH = 'padding:6px 8px;text-align:left;border:1px solid #ddd;white-space:nowrap';
  const TD = 'padding:6px 8px;border:1px solid #ddd;vertical-align:top';

  let st = { estado: 'pendiente', examen_id: '', datos: null };
  let root = null;

  async function render(container) {
    if (!container) return;
    root = container;
    if (window.NC_AppState) window.NC_AppState.persistRoute({ mainTab: 'puntajes-main', examenesSub: 'revisar' });
    container.innerHTML = `
      <div class="nc-card">
        <h3 style="margin:0 0 6px">Revisar exámenes</h3>
        <p style="margin:0 0 12px;opacity:.8">Pedidos de cambio que hicieron los alumnos desde Mi ficha, pregunta por pregunta.
          Aceptar un pedido no cambia los puntajes: la clave se corrige en nw-sys y se vuelve a publicar.</p>
        <div class="nc-row nc-row-wrap" style="gap:12px;align-items:flex-end;margin-bottom:12px">
          <div class="nc-field"><label>Estado</label>
            <select id="nc-rev-estado">
              <option value="pendiente">Pendientes</option>
              <option value="resueltos">Resueltos</option>
              <option value="aceptado">Aceptados</option>
              <option value="rechazado">Rechazados</option>
              <option value="todos">Todos</option>
            </select></div>
          <div class="nc-field"><label>Examen</label><select id="nc-rev-examen"><option value="">Todos</option></select></div>
        </div>
        <div id="nc-rev-config"></div>
      </div>
      <div id="nc-rev-lista"><div class="nc-card"><p>Cargando…</p></div></div>`;
    const selEstado = container.querySelector('#nc-rev-estado');
    const selExamen = container.querySelector('#nc-rev-examen');
    selEstado.value = st.estado;
    selEstado.onchange = () => { st.estado = selEstado.value; st.examen_id = ''; cargar(); };
    selExamen.onchange = () => { st.examen_id = selExamen.value; pintar(); };
    await cargar();
  }

  async function cargar() {
    const lista = root.querySelector('#nc-rev-lista');
    lista.innerHTML = '<div class="nc-card"><p>Cargando…</p></div>';
    try {
      st.datos = await api('/revision/pedidos?estado=' + encodeURIComponent(st.estado));
    } catch (e) {
      lista.innerHTML = '<div class="nc-card"><p style="color:#b00">' + esc(e.message) + '</p></div>';
      return;
    }
    const selExamen = root.querySelector('#nc-rev-examen');
    selExamen.innerHTML = '<option value="">Todos</option>' + (st.datos.examenes || []).map(x =>
      `<option value="${x.id}">${esc(x.nombre)}${x.fecha ? ' · ' + fecha(x.fecha) : ''}</option>`).join('');
    selExamen.value = st.examen_id;
    if (st.datos.es_admin) pintarConfig();
    pintar();
  }

  function pintar() {
    const lista = root.querySelector('#nc-rev-lista');
    const items = (st.datos && st.datos.items || []).filter(p => !st.examen_id || String(p.examen_id) === String(st.examen_id));
    if (!items.length) {
      lista.innerHTML = '<div class="nc-card"><p style="margin:0">' + (st.estado === 'pendiente'
        ? 'No hay pedidos pendientes en sus materias.' : 'No hay pedidos con este filtro.') + '</p></div>';
      return;
    }
    const examenes = new Map((st.datos.examenes || []).map(x => [x.id, x]));
    const porExamen = new Map();
    items.forEach(p => {
      if (!porExamen.has(p.examen_id)) porExamen.set(p.examen_id, new Map());
      const preg = porExamen.get(p.examen_id);
      if (!preg.has(p.n)) preg.set(p.n, []);
      preg.get(p.n).push(p);
    });
    lista.innerHTML = '';
    porExamen.forEach((preg, eid) => {
      const ex = examenes.get(eid) || { nombre: 'Examen ' + eid, fecha: '' };
      const card = document.createElement('div');
      card.className = 'nc-card';
      card.style.marginTop = '12px';
      card.innerHTML = `<h4 style="margin:0 0 10px">${esc(ex.nombre)}${ex.fecha ? ' · ' + fecha(ex.fecha) : ''}</h4>`;
      [...preg.keys()].sort((a, b) => a - b).forEach(n => card.appendChild(bloquePregunta(preg.get(n))));
      lista.appendChild(card);
    });
  }

  function resumen(ps) {
    const c = {};
    ps.forEach(p => { const k = pide(p); c[k] = (c[k] || 0) + 1; });
    return Object.keys(c).sort((a, b) => c[b] - c[a]).map(k => c[k] + ' × ' + k).join(' · ');
  }

  function bloquePregunta(ps) {
    const p0 = ps[0];
    const box = document.createElement('div');
    box.style.cssText = 'border:1px solid #e5e7eb;border-radius:8px;padding:10px;margin-bottom:10px';
    const filas = ps.map(p => `
      <tr>
        <td style="${TD}"><input type="checkbox" data-id="${p.id}" ${p.estado === 'pendiente' ? 'checked' : ''}></td>
        <td style="${TD}">${esc(p.alumno)}${p.ci ? '<br><small style="opacity:.7">CI ' + esc(p.ci) + '</small>' : ''}</td>
        <td style="${TD};text-align:center">${esc(p.marcada || '-')}</td>
        <td style="${TD}">${esc(pide(p))}</td>
        <td style="${TD}">${esc(p.motivo || '')}</td>
        <td style="${TD};color:${ESTADO_COLOR[p.estado] || '#333'};font-weight:600">${esc(ESTADO_TXT[p.estado] || p.estado)}
          ${p.revisor ? '<br><small style="opacity:.7;font-weight:400">' + esc(p.revisor) + (p.revisado_at ? ' · ' + fecha(p.revisado_at) : '') + '</small>' : ''}</td>
        <td style="${TD}">${esc(p.respuesta || '')}</td>
      </tr>`).join('');
    box.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:8px 16px;align-items:baseline;margin-bottom:8px">
        <b>Pregunta ${p0.n}</b>
        <span>${esc(p0.materia || 'Sin materia')}</span>
        <span>Clave: <b>${esc(p0.clave || '—')}</b></span>
        <span style="opacity:.8">${ps.length} ${ps.length === 1 ? 'pedido' : 'pedidos'}: ${esc(resumen(ps))}</span>
      </div>
      <div style="overflow-x:auto">
        <table style="border-collapse:collapse;width:100%;font-size:14px">
          <thead><tr>
            <th style="${TH}"><input type="checkbox" data-todos title="Marcar todos"></th>
            <th style="${TH}">Alumno</th><th style="${TH}">Marcó</th><th style="${TH}">Pide</th>
            <th style="${TH}">Motivo</th><th style="${TH}">Estado</th><th style="${TH}">Respuesta</th>
          </tr></thead>
          <tbody>${filas}</tbody>
        </table>
      </div>
      <div style="margin-top:8px">
        <textarea rows="2" style="width:100%;box-sizing:border-box" placeholder="Respuesta para los alumnos marcados (obligatoria para rechazar)"></textarea>
        <div class="nc-row nc-row-wrap" style="gap:8px;margin-top:6px">
          <button type="button" class="nc-btn" data-estado="aceptado" style="background:#15803d;color:#fff">Aceptar marcados</button>
          <button type="button" class="nc-btn" data-estado="rechazado" style="background:#b91c1c;color:#fff">Rechazar marcados</button>
          <button type="button" class="nc-btn" data-estado="pendiente">Volver a pendiente</button>
          <span data-msg style="align-self:center"></span>
        </div>
      </div>`;
    const todos = box.querySelector('[data-todos]');
    const checks = [...box.querySelectorAll('tbody input[type=checkbox]')];
    todos.checked = checks.length > 0 && checks.every(c => c.checked);
    todos.onchange = () => checks.forEach(c => { c.checked = todos.checked; });
    const msg = box.querySelector('[data-msg]');
    const txt = box.querySelector('textarea');
    box.querySelectorAll('button[data-estado]').forEach(btn => {
      btn.onclick = async () => {
        const ids = checks.filter(c => c.checked).map(c => Number(c.dataset.id));
        if (!ids.length) { msg.textContent = 'Marcá al menos un alumno.'; return; }
        const estado = btn.dataset.estado;
        if (estado === 'rechazado' && !txt.value.trim()) { msg.textContent = 'Escribí por qué se rechaza: el alumno lo va a ver.'; txt.focus(); return; }
        box.querySelectorAll('button').forEach(b => { b.disabled = true; });
        msg.textContent = 'Guardando…';
        try {
          await api('/revision/pedidos/decidir', { method: 'POST', body: { ids, estado, respuesta: txt.value.trim() } });
          await cargar();
          if (typeof window.NC_actualizarPendientesRevision === 'function') window.NC_actualizarPendientesRevision();
        } catch (e) {
          msg.textContent = e.message;
          box.querySelectorAll('button').forEach(b => { b.disabled = false; });
        }
      };
    });
    return box;
  }

  async function pintarConfig() {
    const cont = root.querySelector('#nc-rev-config');
    if (!cont || cont.dataset.listo) return;
    cont.dataset.listo = '1';
    let cfg;
    try { cfg = await api('/revision/config'); } catch (e) { return; }
    const sel = new Set((cfg.usuarios || []).map(Number));
    cont.innerHTML = `
      <details>
        <summary style="cursor:pointer">Quién recibe copia de cada pedido (además de los docentes de la materia): ${
          (cfg.candidatos || []).filter(u => sel.has(u.id)).map(u => esc(u.nombre)).join(', ') || 'nadie'}</summary>
        <div style="max-height:220px;overflow:auto;margin:8px 0;padding:6px;border:1px solid #e5e7eb;border-radius:6px">
          ${(cfg.candidatos || []).map(u => `<label style="display:block"><input type="checkbox" value="${u.id}" ${sel.has(u.id) ? 'checked' : ''}> ${esc(u.nombre)} <small style="opacity:.7">${esc(u.email)}</small></label>`).join('')}
        </div>
        <button type="button" class="nc-btn" id="nc-rev-cfg-guardar">Guardar</button> <span id="nc-rev-cfg-msg"></span>
      </details>`;
    cont.querySelector('#nc-rev-cfg-guardar').onclick = async () => {
      const ids = [...cont.querySelectorAll('input[type=checkbox]:checked')].map(c => Number(c.value));
      const m = cont.querySelector('#nc-rev-cfg-msg');
      try {
        await api('/revision/config', { method: 'POST', body: { usuarios: ids } });
        m.textContent = 'Guardado.';
      } catch (e) { m.textContent = e.message; }
    };
  }

  window.NC_Revision = { render };
})();
