(function () {
  'use strict';

  // "Resultados de mi materia" (docentes): exámenes publicados desde nw-sys.
  // Datos: GET /docente/examenes y /docente/examenes/{id}?materia_id=N (ver class-nc-rest-docente.php).
  // Administradores: materia_id=todas da el resultado general del examen ("Todas las materias").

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

  // Revisión de preguntas (pedidos de cambio): En revisión / Revisado / Revisada, igual que en Mi ficha.
  const REV_TXT = { en_revision: 'En revisión', revisado: 'Revisado', confirmada: 'Revisada' };
  const REV_COLOR = { en_revision: 'background:#fef3c7;color:#92400e', revisado: 'background:#dbeafe;color:#1e40af', confirmada: 'background:#f3f4f6;color:#374151' };
  const REV_BORDE = { en_revision: 'border-bottom:3px solid #f59e0b', revisado: 'border-bottom:3px solid #2563eb', confirmada: '' };
  function rev(n) { const d = estado.datos; return (d && d.revisiones && d.revisiones[n]) || null; }
  function revTag(r) { return `<span style="${REV_COLOR[r.estado] || ''};font-size:10px;font-weight:700;padding:0 4px;border-radius:4px">${esc(REV_TXT[r.estado] || r.estado)}</span>`; }
  function revLista() {
    const d = estado.datos;
    const rs = d ? d.items.map(i => rev(i.n)).filter(Boolean) : [];
    if (!rs.length) return '';
    return `<h4 style="margin:16px 0 6px">Revisiones</h4><ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.7">${
      rs.map(r => `<li><b>Pregunta ${r.n}</b> ${revTag(r)} ${esc(r.texto.replace(/^(En revisión|Revisado|Revisada)[.:]\s*/, ''))}</li>`).join('')}</ul>`;
  }

  let estado = { examenes: [], verTodas: false, datos: null, orden: { col: 'puesto', asc: true }, aula: '' };

  async function render(container) {
    if (!container) return;
    if (window.NC_AppState) window.NC_AppState.persistRoute({ mainTab: 'resultados-main' });
    container.innerHTML = '<div class="nc-card"><p>Cargando…</p></div>';
    try {
      const r = await api('/docente/examenes');
      estado.examenes = r.items || [];
      estado.verTodas = !!r.puede_ver_todas;
    } catch (e) {
      container.innerHTML = '<div class="nc-card"><p style="color:#b00">' + esc(e.message) + '</p></div>';
      return;
    }
    if (!estado.examenes.length) {
      container.innerHTML = '<div class="nc-card"><h3 style="margin-top:0">Resultados de mi materia</h3>'
        + '<p>Todavía no hay exámenes publicados en sus materias.</p></div>';
      return;
    }
    // Ciclos evaluativos que tienen exámenes, en orden. El ciclo lo pone el servidor según la fecha del examen.
    const ciclos = [...new Map(estado.examenes.filter(e => e.ciclo).map(e => [e.ciclo_numero, e.ciclo]))].sort((a, b) => a[0] - b[0]);
    container.innerHTML = `
      <div class="nc-card">
        <h3 style="margin:0 0 12px">Resultados de mi materia</h3>
        <div class="nc-row nc-row-wrap" style="gap:12px;align-items:flex-end;margin-bottom:12px">
          ${ciclos.length ? `<div class="nc-field"><label>Ciclo</label>
            <select id="nc-res-ciclo" style="padding:8px;min-width:140px;border:1px solid #ddd;border-radius:4px">
              <option value="">Todos</option>
              ${ciclos.map(([n, nombre]) => `<option value="${n}">${esc(nombre)}</option>`).join('')}
            </select></div>` : ''}
          <div class="nc-field"><label>Examen</label>
            <select id="nc-res-ex" style="padding:8px;min-width:260px;border:1px solid #ddd;border-radius:4px"></select></div>
          <div class="nc-field"><label>Materia</label>
            <select id="nc-res-mat" style="padding:8px;min-width:200px;border:1px solid #ddd;border-radius:4px"></select></div>
        </div>
        <div id="nc-res-body"></div>
      </div>`;
    const selEx = container.querySelector('#nc-res-ex');
    const selMat = container.querySelector('#nc-res-mat');
    const selCiclo = container.querySelector('#nc-res-ciclo');
    const body = container.querySelector('#nc-res-body');
    function llenarExamenes() {
      const n = selCiclo ? selCiclo.value : '';
      selEx.innerHTML = estado.examenes.filter(e => n === '' || String(e.ciclo_numero) === n)
        .map(e => `<option value="${e.id}">${esc(e.nombre)} (${esc(e.fecha)}${e.ciclo ? ' · ' + esc(e.ciclo) : ''})</option>`).join('');
    }
    function llenarMaterias() {
      const ex = estado.examenes.find(e => String(e.id) === selEx.value);
      selMat.innerHTML = (ex ? ex.materias : []).map(m => `<option value="${m.materia_id}">${esc(m.nombre)}</option>`).join('')
        + (ex && estado.verTodas ? '<option value="todas">Todas las materias</option>' : '');
    }
    async function cargar() {
      body.innerHTML = '<p>Cargando…</p>';
      try {
        estado.datos = await api('/docente/examenes/' + selEx.value + '?materia_id=' + selMat.value);
        estado.aula = '';
        if (/^m\d+$/.test(estado.orden.col)) estado.orden = { col: 'puesto', asc: true };
        dibujar(body);
      } catch (e) {
        body.innerHTML = '<p style="color:#b00">' + esc(e.message) + '</p>';
      }
    }
    selEx.onchange = () => {
      const todas = selMat.value === 'todas';
      llenarMaterias();
      if (todas && estado.verTodas) selMat.value = 'todas';
      cargar();
    };
    selMat.onchange = cargar;
    if (selCiclo) selCiclo.onchange = () => { llenarExamenes(); llenarMaterias(); cargar(); };
    llenarExamenes();
    llenarMaterias();
    await cargar();
  }

  // "Todas las materias": una columna por materia (m<ID>) con el puntaje del alumno en ella.
  const materiasDe = d => d.materias || [];
  const valor = (a, col) => (/^m\d+$/.test(col) ? (a.por_materia || {})[col.slice(1)] : a[col]);
  const nombreMateria = (d, id) => (materiasDe(d).find(m => m.id === id) || {}).nombre || '';

  function alumnosVisibles() {
    const d = estado.datos;
    let a = d.alumnos.filter(x => !estado.aula || (x.aula || 'Sin aula') === estado.aula);
    const { col, asc } = estado.orden;
    a = a.slice().sort((x, y) => {
      const vx = valor(x, col), vy = valor(y, col);
      const c = (typeof vx === 'number' && typeof vy === 'number') ? vx - vy : String(vx || '').localeCompare(String(vy || ''), 'es');
      return asc ? c : -c;
    });
    return a;
  }

  // ---- Excel (.xlsx) sin librerías: un ZIP sin compresión con una hoja ----
  const CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(files) {
    const enc = new TextEncoder(), partes = [], central = [];
    let off = 0;
    files.forEach(([nombre, texto]) => {
      const n = enc.encode(nombre), d = enc.encode(texto), crc = crc32(d);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
      h.setUint32(14, crc, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, n.length, true);
      partes.push(h, n, d);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, n.length, true);
      c.setUint32(42, off, true);
      central.push(c, n);
      off += 30 + n.length + d.length;
    });
    const tam = central.reduce((s, x) => s + x.byteLength, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, tam, true); e.setUint32(16, off, true);
    return new Blob([...partes, ...central, e], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const xesc = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function colNombre(i) { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  // filas: arrays de {v, s} o valores sueltos; s = estilo (1 encabezado, 2 correcta, 3 incorrecta, 4 en blanco/anulada)
  function xlsx(filas, anchos, congelarCols) {
    const sheetRows = filas.map((f, r) => '<row r="' + (r + 1) + '">' + f.map((cel, c) => {
      const o = (cel && typeof cel === 'object') ? cel : { v: cel };
      const ref = colNombre(c) + (r + 1), st = o.s ? ' s="' + o.s + '"' : '';
      if (o.v == null || o.v === '') return '<c r="' + ref + '"' + st + '/>';
      if (typeof o.v === 'number') return '<c r="' + ref + '"' + st + '><v>' + o.v + '</v></c>';
      return '<c r="' + ref + '"' + st + ' t="inlineStr"><is><t>' + xesc(o.v) + '</t></is></c>';
    }).join('') + '</row>').join('');
    const ultima = colNombre(filas[0].length - 1) + filas.length;
    const sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + '<sheetViews><sheetView workbookViewId="0"><pane xSplit="' + congelarCols + '" ySplit="1" topLeftCell="' + colNombre(congelarCols) + '2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>'
      + '<cols>' + anchos.map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join('') + '</cols>'
      + '<sheetData>' + sheetRows + '</sheetData><autoFilter ref="A1:' + ultima + '"/></worksheet>';
    const fill = rgb => '<fill><patternFill patternType="solid"><fgColor rgb="FF' + rgb + '"/></patternFill></fill>';
    const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
      + '<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
      + fill('E5E7EB') + fill('DCFCE7') + fill('FEE2E2') + fill('F3F4F6') + '</fills>'
      + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + '<cellXfs count="5">' + [[0, 0], [1, 2], [0, 3], [0, 4], [0, 5]].map(([f, fi], i) =>
        '<xf numFmtId="0" fontId="' + f + '" fillId="' + fi + '" borderId="0" xfId="0"' + (i ? ' applyFont="1" applyFill="1"' : '')
        + (i > 1 ? ' applyAlignment="1"><alignment horizontal="center"/></xf>' : '/>')).join('') + '</cellXfs>'
      + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    return zip([
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
        + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        + '<sheets><sheet name="Resultados" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Resultados!$A$1:$'
        + ultima.replace(/(\d+)$/, '$$$1') + '</definedName></definedNames></workbook>'],
      ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ['xl/worksheets/sheet1.xml', sheet],
      ['xl/styles.xml', styles],
    ]);
  }

  // Celda de una pregunta: letra marcada; '-' en blanco; '*' más de una marca.
  function marca(a, k, item) {
    const c = (a.respuestas || '')[k] || '-';
    const ok = (a.correctas || '')[k] === '1';
    const estilo = item.anulado ? 4 : (ok ? 2 : (c === '-' ? 4 : 3));
    return { c, ok, estilo };
  }

  function descargarExcel() {
    const d = estado.datos;
    const fijas = ['Puesto', 'Apellidos', 'Nombres', 'CI', 'Aula', 'Puntaje', 'Máximo', 'Aciertos', 'Errores', 'En blanco'];
    const mats = materiasDe(d);
    const enc = fijas.concat(mats.map(m => m.nombre + ' (de ' + fmt(m.puntos_maximos) + ')'), d.items.map(i => 'P' + i.n + (i.anulado ? ' (anulada)' : ' (' + i.clave + ')'))).map(v => ({ v, s: 1 }));
    const filas = [enc];
    alumnosVisibles().forEach(a => filas.push([a.puesto, a.apellidos, a.nombres, a.ci, a.aula || '', a.puntaje, d.resumen.puntos_maximos,
      a.aciertos, a.errores, a.blancos].concat(mats.map(m => valor(a, 'm' + m.id)), d.items.map((it, k) => { const m = marca(a, k, it); return { v: m.c, s: m.estilo }; }))));
    const anchos = [7, 22, 22, 11, 16, 9, 9, 9, 9, 10].concat(mats.map(() => 16), d.items.map(() => 9));
    const blob = xlsx(filas, anchos, 3);
    const el = document.createElement('a');
    el.href = URL.createObjectURL(blob);
    el.download = ('resultados ' + d.materia.nombre + ' ' + d.examen.fecha + '.xlsx').replace(/[\\/:*?"<>|]/g, '');
    document.body.appendChild(el); el.click(); el.remove();
    setTimeout(() => URL.revokeObjectURL(el.href), 2000);
  }

  function dibujar(body) {
    const d = estado.datos;
    const r = d.resumen;
    const aulas = d.aulas.map(a => a.aula);
    const lista = alumnosVisibles();
    const mats = materiasDe(d);
    const todas = d.materia.id === 'todas';
    const cols = [['puesto', 'Puesto'], ['apellidos', 'Apellidos'], ['nombres', 'Nombres'], ['ci', 'CI'], ['aula', 'Aula'], ['puntaje', 'Puntaje'], ['aciertos', 'Aciertos']]
      .concat(mats.map(m => ['m' + m.id, m.nombre]));
    // Tramos de preguntas seguidas de la misma materia, para el encabezado de "Todas las materias".
    const tramos = [];
    if (todas) d.items.forEach(i => {
      const u = tramos[tramos.length - 1];
      if (u && u.id === i.materia_id) u.n++; else tramos.push({ id: i.materia_id, n: 1 });
    });
    const COLOR = { 2: 'background:#dcfce7;color:#166534', 3: 'background:#fee2e2;color:#991b1b', 4: 'background:#f3f4f6;color:#6b7280' };
    const flecha = c => (estado.orden.col === c ? (estado.orden.asc ? ' ▲' : ' ▼') : '');
    const alertas = d.items.filter(i => i.alerta);
    body.innerHTML = `
      <p style="margin:4px 0 12px"><b>${esc(d.materia.nombre)}</b> · ${esc(d.examen.nombre)}:
        ${r.n} alumnos · promedio <b>${fmt(r.media)}</b> de ${fmt(r.puntos_maximos)} · máximo ${fmt(r.max)} · mínimo ${fmt(r.min)}</p>
      <table class="nc-table" style="border-collapse:collapse;font-size:13px;margin-bottom:16px">
        <thead><tr><th style="${TD}">Aula</th><th style="${TD}">Alumnos</th><th style="${TD}">Promedio</th></tr></thead>
        <tbody>${d.aulas.map(a => `<tr><td style="${TD}">${esc(a.aula)}</td><td style="${TD};text-align:right">${a.n}</td><td style="${TD};text-align:right">${fmt(a.media)}</td></tr>`).join('')}</tbody>
      </table>
      ${mats.length ? `<h4 style="margin:12px 0 6px">Por materia</h4>
      <table class="nc-table" style="border-collapse:collapse;font-size:13px;margin-bottom:16px">
        <thead><tr><th style="${TD}">Materia</th><th style="${TD}">Preguntas</th><th style="${TD}">Promedio</th><th style="${TD}">De</th><th style="${TD}">%</th><th style="${TD}">Máximo</th><th style="${TD}">Mínimo</th></tr></thead>
        <tbody>${mats.map(m => `<tr><td style="${TD}">${esc(m.nombre)}</td>${[m.preguntas, fmt(m.media), fmt(m.puntos_maximos),
          pct(m.media == null || !m.puntos_maximos ? null : m.media / m.puntos_maximos), fmt(m.max), fmt(m.min)].map(v => `<td style="${TD};text-align:right">${v}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>` : ''}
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
        <button type="button" class="nc-btn" id="nc-res-csv">Descargar Excel</button>
        <span style="font-size:12px;color:#555">Cada pregunta muestra la opción que marcó el alumno:
          <span style="${COLOR[2]};padding:1px 6px">correcta</span> <span style="${COLOR[3]};padding:1px 6px">incorrecta</span>
          <span style="${COLOR[4]};padding:1px 6px">– en blanco / anulada</span> · * = marcó más de una</span>
      </div>
      <div style="overflow:auto"><table class="nc-table" style="width:100%;border-collapse:collapse;font-size:13px">
        <thead>${todas ? `<tr><th style="${TD}" colspan="${cols.length}"></th>${tramos.map(t => `<th style="${TD};text-align:center" colspan="${t.n}">${esc(nombreMateria(d, t.id))}</th>`).join('')}</tr>` : ''}
          <tr>${cols.map(([c, t]) => `<th style="${TH}" data-col="${c}">${t}${flecha(c)}</th>`).join('')}
          ${d.items.map(i => { const r = rev(i.n); return `<th style="${TD};text-align:center;white-space:nowrap${r ? ';' + REV_BORDE[r.estado] : ''}" title="${i.anulado ? 'Anulada' : 'Clave ' + esc(i.clave)}${i.tema ? ' · ' + esc(i.tema) : ''}${r ? ' · ' + esc(r.texto) : ''}">${i.n}<br><span style="font-weight:400;color:#15803d">${i.anulado ? (r ? (r.resultado && r.resultado.tipo === 'varias' ? esc(r.resultado.opciones.join('/')) : 'Z') : '—') : esc(i.clave)}</span>${r ? '<br>' + revTag(r) : ''}</th>`; }).join('')}</tr></thead>
        <tbody>${lista.map(a => `<tr><td style="${TD};text-align:right">${a.puesto}</td><td style="${TD}">${esc(a.apellidos)}</td>
          <td style="${TD}">${esc(a.nombres)}</td><td style="${TD}">${esc(a.ci)}</td><td style="${TD}">${esc(a.aula || '')}</td>
          <td style="${TD};text-align:right"><b>${fmt(a.puntaje)}</b></td><td style="${TD};text-align:right">${a.aciertos == null ? '' : a.aciertos + '/' + d.items.length}</td>
          ${mats.map(m => `<td style="${TD};text-align:right">${fmt(valor(a, 'm' + m.id))}</td>`).join('')}
          ${d.items.map((it, k) => { const m = marca(a, k, it); return `<td style="${TD};text-align:center;${COLOR[m.estilo]}">${m.c === '-' ? '–' : esc(m.c)}</td>`; }).join('')}</tr>`).join('')}</tbody>
      </table></div>
      ${revLista()}
      <h4 style="margin:16px 0 6px">Análisis de preguntas${alertas.length ? ` <span style="color:#c2410c;font-weight:400">(${alertas.length} para revisar)</span>` : ''}</h4>
      <div style="overflow:auto"><table class="nc-table" style="width:100%;border-collapse:collapse;font-size:12px">
        <thead><tr><th style="${TD}">N°</th>${todas ? `<th style="${TD}">Materia</th>` : ''}<th style="${TD}">Tema</th><th style="${TD}">Clave</th><th style="${TD}">Aciertos</th>
          <th style="${TD}">A</th><th style="${TD}">B</th><th style="${TD}">C</th><th style="${TD}">D</th><th style="${TD}">En blanco</th><th style="${TD}">Observación</th></tr></thead>
        <tbody>${d.items.map(i => {
          const op = k => { const v = i.opciones[k]; const ok = k === i.clave; return `<td style="${TD};text-align:right${ok ? ';font-weight:700;color:#15803d' : ''}">${pct(v || 0)}</td>`; };
          const r = rev(i.n);
          const obs = (r ? r.texto + ' ' : '') + (i.anulado ? 'Anulada (punto para todos)' : (ALERTAS[i.alerta] || ''));
          return `<tr style="${i.alerta ? 'background:#fff7ed' : ''}"><td style="${TD};text-align:right">${i.n}</td>${todas ? `<td style="${TD}">${esc(nombreMateria(d, i.materia_id))}</td>` : ''}<td style="${TD}">${esc(i.tema || '')}</td>
            <td style="${TD};text-align:center">${i.anulado ? '—' : esc(i.clave)}</td><td style="${TD};text-align:right">${pct(i.aciertos)}</td>
            ${op('A')}${op('B')}${op('C')}${op('D')}<td style="${TD};text-align:right">${pct(i.opciones['-'] || 0)}</td><td style="${TD}">${esc(obs)}</td></tr>`;
        }).join('')}</tbody>
      </table></div>`;
    body.querySelector('#nc-res-aula').onchange = e => { estado.aula = e.target.value; dibujar(body); };
    body.querySelector('#nc-res-csv').onclick = descargarExcel;
    body.querySelectorAll('th[data-col]').forEach(th => {
      th.onclick = () => {
        const c = th.dataset.col;
        estado.orden = { col: c, asc: estado.orden.col === c ? !estado.orden.asc : (c !== 'puntaje' && c !== 'aciertos' && !/^m\d+$/.test(c)) };
        dibujar(body);
      };
    });
  }

  window.NC_Resultados = { render };
})();
