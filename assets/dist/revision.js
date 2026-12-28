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
    if (p.tipo === 'ninguna') return 'Z: ninguna es correcta';
    if (p.tipo === 'varias') return 'Z: son correctas ' + p.opciones.join(', ');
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
          Cada pregunta con pedidos aparece como "En revisión" para alumnos y docentes hasta que se decide.
          Al guardar un cambio de clave (otra letra o Z), la pregunta pasa a "Revisado" y los puntajes, totales y puestos se recalculan enseguida.
          Si después se vuelve a publicar desde nw-sys, la decisión se vuelve a aplicar sin sumar dos veces.</p>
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

  const REV_TXT = { en_revision: 'En revisión', revisado: 'Revisado', confirmada: 'Revisada' };
  const REV_COLOR = { en_revision: 'background:#fef3c7;color:#92400e', revisado: 'background:#dbeafe;color:#1e40af', confirmada: 'background:#f3f4f6;color:#374151' };

  function bloquePregunta(ps) {
    const p0 = ps[0];
    const ep = (st.datos.preguntas || {})[p0.examen_id + ':' + p0.n] || null;
    const claveActual = ep && ep.clave_actual ? ep.clave_actual : (p0.clave || '—');
    const box = document.createElement('div');
    box.style.cssText = 'border:1px solid #e5e7eb;border-radius:8px;padding:10px;margin-bottom:10px';
    const filas = ps.map(p => `
      <tr>
        <td style="${TD}">${esc(p.alumno)}${p.ci ? '<br><small style="opacity:.7">CI ' + esc(p.ci) + '</small>' : ''}</td>
        <td style="${TD};text-align:center">${esc(p.marcada || '-')}</td>
        <td style="${TD}">${esc(pide(p))}</td>
        <td style="${TD}">${esc(p.motivo || '')}</td>
        <td style="${TD};color:${ESTADO_COLOR[p.estado] || '#333'};font-weight:600">${esc(ESTADO_TXT[p.estado] || p.estado)}
          ${p.revisor ? '<br><small style="opacity:.7;font-weight:400">' + esc(p.revisor) + (p.revisado_at ? ' · ' + fecha(p.revisado_at) : '') + '</small>' : ''}</td>
      </tr>`).join('');
    const res = ep && ep.resultado;
    const sel = res ? res.tipo : '';
    const opsRes = res ? res.opciones : [];
    const letras = (name, tipo) => ['A', 'B', 'C', 'D'].map(o =>
      `<label style="margin-right:8px"><input type="${tipo}" name="${name}" value="${o}" ${opsRes.includes(o) && sel === name.split('-')[0] ? 'checked' : ''}> ${o}</label>`).join('');
    const uid = 'q' + p0.examen_id + '_' + p0.n;
    box.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:8px 16px;align-items:baseline;margin-bottom:6px">
        <b>Pregunta ${p0.n}</b>
        <span>${esc(p0.materia || 'Sin materia')}</span>
        <span>Clave publicada: <b>${esc(claveActual)}</b></span>
        ${ep ? `<span style="${REV_COLOR[ep.estado] || ''};font-size:12px;font-weight:700;padding:1px 6px;border-radius:4px">${esc(REV_TXT[ep.estado] || ep.estado)}</span>` : ''}
      </div>
      ${ep ? `<p style="margin:0 0 8px;font-size:13px;opacity:.85">${esc(ep.texto)} <small>(esto ven alumnos y docentes)</small></p>` : ''}
      <div style="overflow-x:auto">
        <table style="border-collapse:collapse;width:100%;font-size:14px">
          <thead><tr>
            <th style="${TH}">Alumno</th><th style="${TH}">Marcó</th><th style="${TH}">Pide</th>
            <th style="${TH}">Motivo</th><th style="${TH}">Estado</th>
          </tr></thead>
          <tbody>${filas}</tbody>
        </table>
      </div>
      <fieldset style="margin-top:8px;border:1px solid #e5e7eb;border-radius:6px;padding:8px">
        <legend style="font-weight:600;padding:0 4px">Decisión sobre la pregunta</legend>
        <label style="display:block"><input type="radio" name="${uid}" value="mantener" ${sel === 'mantener' ? 'checked' : ''}> Mantener la clave ${esc(claveActual)}</label>
        <div><label><input type="radio" name="${uid}" value="otra" ${sel === 'otra' ? 'checked' : ''}> La correcta es otra:</label> <span data-ops="otra">${letras('otra-' + uid, 'radio')}</span></div>
        <label style="display:block"><input type="radio" name="${uid}" value="ninguna" ${sel === 'ninguna' ? 'checked' : ''}> Z: ninguna opción es correcta (anular)</label>
        <div><label><input type="radio" name="${uid}" value="varias" ${sel === 'varias' ? 'checked' : ''}> Z: hay más de una correcta (anular):</label> <span data-ops="varias">${letras('varias-' + uid, 'checkbox')}</span></div>
        <textarea rows="2" style="width:100%;box-sizing:border-box;margin-top:6px" placeholder="Respuesta para los alumnos (obligatoria si se mantiene la clave)">${esc(ep && ep.respuesta || '')}</textarea>
        <div class="nc-row nc-row-wrap" style="gap:8px;margin-top:6px">
          <button type="button" class="nc-btn" data-accion="guardar" style="background:#1d4ed8;color:#fff">Guardar decisión</button>
          ${res ? '<button type="button" class="nc-btn" data-accion="reabrir">Reabrir</button>' : ''}
          <span data-msg style="align-self:center"></span>
        </div>
        <p style="margin:6px 0 0;font-size:12px;opacity:.75">Los pedidos que piden exactamente lo decidido quedan aceptados y los demás rechazados; cada alumno recibe el aviso.
          Otra clave o Z recalcula enseguida los puntajes de todos los alumnos del examen; Reabrir los vuelve a la clave anterior.</p>
      </fieldset>`;
    const msg = box.querySelector('[data-msg]');
    const txt = box.querySelector('textarea');
    const enviar = async (body) => {
      box.querySelectorAll('button').forEach(b => { b.disabled = true; });
      msg.textContent = 'Guardando…';
      try {
        await api('/revision/preguntas/decidir', { method: 'POST', body });
        await cargar();
        if (typeof window.NC_actualizarPendientesRevision === 'function') window.NC_actualizarPendientesRevision();
      } catch (e) {
        msg.textContent = e.message;
        box.querySelectorAll('button').forEach(b => { b.disabled = false; });
      }
    };
    box.querySelector('[data-accion="guardar"]').onclick = () => {
      const r = box.querySelector(`input[name="${uid}"]:checked`);
      if (!r) { msg.textContent = 'Elegí una decisión.'; return; }
      const resultado = r.value;
      let opciones = [];
      if (resultado === 'otra') opciones = [...box.querySelectorAll(`input[name="otra-${uid}"]:checked`)].map(x => x.value);
      if (resultado === 'varias') opciones = [...box.querySelectorAll(`input[name="varias-${uid}"]:checked`)].map(x => x.value);
      if (resultado === 'otra' && opciones.length !== 1) { msg.textContent = 'Elegí cuál es la correcta.'; return; }
      if (resultado === 'varias' && opciones.length < 2) { msg.textContent = 'Marcá al menos dos correctas.'; return; }
      if (resultado === 'mantener' && !txt.value.trim()) { msg.textContent = 'Escribí por qué se mantiene la clave: los alumnos lo van a ver.'; txt.focus(); return; }
      enviar({ examen_id: p0.examen_id, n: p0.n, resultado, opciones, respuesta: txt.value.trim() });
    };
    const reabrir = box.querySelector('[data-accion="reabrir"]');
    if (reabrir) reabrir.onclick = () => enviar({ examen_id: p0.examen_id, n: p0.n, resultado: 'reabrir' });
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
