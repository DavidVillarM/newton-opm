(function () {
  'use strict';

  // "Resultados de mi materia" (docentes): exámenes publicados desde nw-sys.
  // Datos: GET /docente/examenes y /docente/examenes/{id}?materia_id=N (ver class-nc-rest-docente.php).

  const API = (String(window.NC_APP && window.NC_APP.apiUrl || '').startsWith('http'))
    ? String(window.NC_APP.apiUrl || '').replace(/\/$/, '')
    : (window.location.origin + String(window.NC_APP && window.NC_APP.apiUrl || '')).replace(/\/$/, '');
  const nonce = (window.NC_APP && window.NC_APP.nonce) || '';

  async function api(path) {
    const url = API + path + (path.includes('?') ? '&' : '?') + 'nc_ts=' + Date.now();
    const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { 'X-WP-Nonce': nonce } });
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

  const fmt = v => (v == null ? '—' : (Math.round(Number(v) * 100) / 100).toString().replace('.', ','));
  const pct = v => (v == null ? '—' : Math.round(Number(v) * 100) + '%');
  const TH = 'padding:6px 8px;text-align:left;border:1px solid #ddd;cursor:pointer;white-space:nowrap';
  const TD = 'padding:6px 8px;border:1px solid #ddd';
  const ALERTAS = {
    clave_dudosa: 'Una opción incorrecta fue más elegida que la correcta: revisar la clave.',
    discrimina_mal: 'Los mejores alumnos no la aciertan más que el resto: revisar la redacción.',
    muy_dificil: 'Menos del 20% la acertó.',
  };

  let estado = { examenes: [], datos: null, orden: { col: 'puesto', asc: true }, aula: '' };

  async function render(container) {
    if (!container) return;
    if (window.NC_AppState) window.NC_AppState.persistRoute({ mainTab: 'resultados-main' });
    container.innerHTML = '<div class="nc-card"><p>Cargando…</p></div>';
    try {
      const r = await api('/docente/examenes');
      estado.examenes = r.items || [];
    } catch (e) {
      container.innerHTML = '<div class="nc-card"><p style="color:#b00">' + esc(e.message) + '</p></div>';
      return;
    }
    if (!estado.examenes.length) {
      container.innerHTML = '<div class="nc-card"><h3 style="margin-top:0">Resultados de mi materia</h3>'
        + '<p>Todavía no hay exámenes publicados en sus materias.</p></div>';
      return;
    }
    container.innerHTML = `
      <div class="nc-card">
        <h3 style="margin:0 0 12px">Resultados de mi materia</h3>
        <div class="nc-row nc-row-wrap" style="gap:12px;align-items:flex-end;margin-bottom:12px">
          <div class="nc-field"><label>Examen</label>
            <select id="nc-res-ex" style="padding:8px;min-width:260px;border:1px solid #ddd;border-radius:4px">
              ${estado.examenes.map(e => `<option value="${e.id}">${esc(e.nombre)} (${esc(e.fecha)})</option>`).join('')}
            </select></div>
          <div class="nc-field"><label>Materia</label>
            <select id="nc-res-mat" style="padding:8px;min-width:200px;border:1px solid #ddd;border-radius:4px"></select></div>
        </div>
        <div id="nc-res-body"></div>
      </div>`;
    const selEx = container.querySelector('#nc-res-ex');
    const selMat = container.querySelector('#nc-res-mat');
    const body = container.querySelector('#nc-res-body');
    function llenarMaterias() {
      const ex = estado.examenes.find(e => String(e.id) === selEx.value);
      selMat.innerHTML = (ex ? ex.materias : []).map(m => `<option value="${m.materia_id}">${esc(m.nombre)}</option>`).join('');
    }
    async function cargar() {
      body.innerHTML = '<p>Cargando…</p>';
      try {
        estado.datos = await api('/docente/examenes/' + selEx.value + '?materia_id=' + selMat.value);
        estado.aula = '';
        dibujar(body);
      } catch (e) {
        body.innerHTML = '<p style="color:#b00">' + esc(e.message) + '</p>';
      }
    }
    selEx.onchange = () => { llenarMaterias(); cargar(); };
    selMat.onchange = cargar;
    llenarMaterias();
    await cargar();
  }

  function alumnosVisibles() {
    const d = estado.datos;
    let a = d.alumnos.filter(x => !estado.aula || (x.aula || 'Sin aula') === estado.aula);
    const { col, asc } = estado.orden;
    a = a.slice().sort((x, y) => {
      const vx = x[col], vy = y[col];
      const c = (typeof vx === 'number' && typeof vy === 'number') ? vx - vy : String(vx || '').localeCompare(String(vy || ''), 'es');
      return asc ? c : -c;
    });
    return a;
  }

  function csv() {
    const d = estado.datos;
    const filas = [['Puesto', 'Apellidos', 'Nombres', 'CI', 'Aula', 'Puntaje', 'Máximo']];
    alumnosVisibles().forEach(a => filas.push([a.puesto, a.apellidos, a.nombres, a.ci, a.aula || '', a.puntaje, d.resumen.puntos_maximos]));
    const txt = filas.map(f => f.map(v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"').join(';')).join('\r\n');
    const blob = new Blob(['﻿' + txt], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = ('resultados ' + d.materia.nombre + ' ' + d.examen.fecha + '.csv').replace(/[\\/:*?"<>|]/g, '');
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function dibujar(body) {
    const d = estado.datos;
    const r = d.resumen;
    const aulas = d.aulas.map(a => a.aula);
    const lista = alumnosVisibles();
    const cols = [['puesto', 'Puesto'], ['apellidos', 'Apellidos'], ['nombres', 'Nombres'], ['ci', 'CI'], ['aula', 'Aula'], ['puntaje', 'Puntaje']];
    const flecha = c => (estado.orden.col === c ? (estado.orden.asc ? ' ▲' : ' ▼') : '');
    const alertas = d.items.filter(i => i.alerta);
    body.innerHTML = `
      <p style="margin:4px 0 12px"><b>${esc(d.materia.nombre)}</b> · ${esc(d.examen.nombre)}:
        ${r.n} alumnos · promedio <b>${fmt(r.media)}</b> de ${fmt(r.puntos_maximos)} · máximo ${fmt(r.max)} · mínimo ${fmt(r.min)}</p>
      <table class="nc-table" style="border-collapse:collapse;font-size:13px;margin-bottom:16px">
        <thead><tr><th style="${TD}">Aula</th><th style="${TD}">Alumnos</th><th style="${TD}">Promedio</th></tr></thead>
        <tbody>${d.aulas.map(a => `<tr><td style="${TD}">${esc(a.aula)}</td><td style="${TD};text-align:right">${a.n}</td><td style="${TD};text-align:right">${fmt(a.media)}</td></tr>`).join('')}</tbody>
      </table>
      ${d.temas.length ? `<h4 style="margin:12px 0 6px">Temas con menos aciertos</h4>
      <table class="nc-table" style="border-collapse:collapse;font-size:13px;margin-bottom:16px">
        <thead><tr><th style="${TD}">Tema</th><th style="${TD}">Preguntas</th><th style="${TD}">Aciertos</th></tr></thead>
        <tbody>${d.temas.map(t => `<tr><td style="${TD}">${esc(t.tema)}</td><td style="${TD};text-align:right">${t.preguntas}</td><td style="${TD};text-align:right">${pct(t.aciertos)}</td></tr>`).join('')}</tbody>
      </table>` : ''}
      <h4 style="margin:12px 0 6px">Alumnos</h4>
      <div class="nc-row nc-row-wrap" style="gap:10px;align-items:center;margin-bottom:8px">
        <select id="nc-res-aula" style="padding:6px;border:1px solid #ddd;border-radius:4px">
          <option value="">Todas las aulas</option>${aulas.map(a => `<option ${a === estado.aula ? 'selected' : ''}>${esc(a)}</option>`).join('')}
        </select>
        <button type="button" class="nc-btn" id="nc-res-csv">Descargar (Excel/CSV)</button>
      </div>
      <div style="overflow:auto"><table class="nc-table" style="width:100%;border-collapse:collapse;font-size:13px">
        <thead><tr>${cols.map(([c, t]) => `<th style="${TH}" data-col="${c}">${t}${flecha(c)}</th>`).join('')}</tr></thead>
        <tbody>${lista.map(a => `<tr><td style="${TD};text-align:right">${a.puesto}</td><td style="${TD}">${esc(a.apellidos)}</td>
          <td style="${TD}">${esc(a.nombres)}</td><td style="${TD}">${esc(a.ci)}</td><td style="${TD}">${esc(a.aula || '')}</td>
          <td style="${TD};text-align:right"><b>${fmt(a.puntaje)}</b></td></tr>`).join('')}</tbody>
      </table></div>
      <h4 style="margin:16px 0 6px">Análisis de preguntas${alertas.length ? ` <span style="color:#c2410c;font-weight:400">(${alertas.length} para revisar)</span>` : ''}</h4>
      <div style="overflow:auto"><table class="nc-table" style="width:100%;border-collapse:collapse;font-size:12px">
        <thead><tr><th style="${TD}">N°</th><th style="${TD}">Tema</th><th style="${TD}">Clave</th><th style="${TD}">Aciertos</th>
          <th style="${TD}">A</th><th style="${TD}">B</th><th style="${TD}">C</th><th style="${TD}">D</th><th style="${TD}">En blanco</th><th style="${TD}">Observación</th></tr></thead>
        <tbody>${d.items.map(i => {
          const op = k => { const v = i.opciones[k]; const ok = k === i.clave; return `<td style="${TD};text-align:right${ok ? ';font-weight:700;color:#15803d' : ''}">${pct(v || 0)}</td>`; };
          const obs = i.anulado ? 'Anulada (punto para todos)' : (ALERTAS[i.alerta] || '');
          return `<tr style="${i.alerta ? 'background:#fff7ed' : ''}"><td style="${TD};text-align:right">${i.n}</td><td style="${TD}">${esc(i.tema || '')}</td>
            <td style="${TD};text-align:center">${i.anulado ? '—' : esc(i.clave)}</td><td style="${TD};text-align:right">${pct(i.aciertos)}</td>
            ${op('A')}${op('B')}${op('C')}${op('D')}<td style="${TD};text-align:right">${pct(i.opciones['-'] || 0)}</td><td style="${TD}">${esc(obs)}</td></tr>`;
        }).join('')}</tbody>
      </table></div>`;
    body.querySelector('#nc-res-aula').onchange = e => { estado.aula = e.target.value; dibujar(body); };
    body.querySelector('#nc-res-csv').onclick = csv;
    body.querySelectorAll('th[data-col]').forEach(th => {
      th.onclick = () => {
        const c = th.dataset.col;
        estado.orden = { col: c, asc: estado.orden.col === c ? !estado.orden.asc : (c !== 'puntaje') };
        dibujar(body);
      };
    });
  }

  window.NC_Resultados = { render };
})();
