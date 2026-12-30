(function () {
  'use strict';

  const API = (String(window.NC_APP && window.NC_APP.apiUrl || '').indexOf('http') === 0)
    ? String(window.NC_APP.apiUrl || '').replace(/\/$/, '')
    : (window.location.origin + String(window.NC_APP && window.NC_APP.apiUrl || '/wp-json/conducta/v1')).replace(/\/$/, '');
  const nonce = (window.NC_APP && window.NC_APP.nonce) || '';
  const state = { sub: 'alertas', corteId: 0, alumno: null, cursoId: 0, filtroQ: '', filtroPlan: '', filtroNuevo: '', desde: '2027-01-06', segQ: '', segZona: '', segAlumno: 0 };

  const EFECTO = {
    llamado: 'Llamado',
    baja: 'Baja',
    baja_124: 'Baja (ciclos 1-2)',
    baja_ausencia: 'Pasa a Estándar',
    asciende: 'Sube',
    recupera: 'Recupera',
    mantiene: 'Mantiene',
    sin_datos: 'Sin datos',
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function pct(v) {
    if (v === null || v === undefined || v === '') return '—';
    const n = Number(v);
    return Number.isNaN(n) ? '—' : n.toLocaleString('es-PY', { maximumFractionDigits: 1 }) + '%';
  }

  async function api(path, opts) {
    opts = opts || {};
    const method = (opts.method || 'GET').toUpperCase();
    let url = API + path;
    if (method === 'GET') url += (url.indexOf('?') >= 0 ? '&' : '?') + 'nc_ts=' + Date.now();
    const headers = { 'X-WP-Nonce': nonce };
    let body = opts.body || null;
    if (body && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      if (typeof body !== 'string') body = JSON.stringify(body);
    }
    const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', method: method, headers: headers, body: body });
    const data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error((data && data.message) || 'Error del servidor');
    return data;
  }

  function card(html) {
    return '<div class="nc-card" style="margin-bottom:14px">' + html + '</div>';
  }

  async function render(view, opts) {
    view.innerHTML = '<div id="nc-pdp-content"></div>';
    state.sub = (opts && opts.initialSub) || state.sub || 'alertas';
    await switchSub(state.sub);
  }

  async function switchSub(sub) {
    state.sub = sub;
    if (sub !== 'seguimiento') cerrarFichaSeguimiento();
    const host = document.getElementById('nc-pdp-content');
    if (!host) return;
    host.innerHTML = card('<p>Cargando…</p>');
    try {
      if (sub === 'seguimiento') await renderSeguimiento(host);
      else if (sub === 'cortes') await renderCortes(host);
      else if (sub === 'planes') await renderPlanes(host);
      else if (sub === 'cuentas') await renderCuentas(host);
      else await renderAlertas(host);
    } catch (e) {
      host.innerHTML = card('<p>' + esc(e.message) + '</p>');
    }
  }

  const ZONA = {
    segura: 'Cumple',
    llamado: 'Llamado',
    descenso: 'Desciende',
    neutra: 'Plan Estándar',
  };

  function iniciales(apellidos, nombres) {
    const a = String(apellidos || '').trim().charAt(0);
    const n = String(nombres || '').trim().charAt(0);
    return ((a + n) || '?').toUpperCase();
  }

  function marcaPct(valor, minimo) {
    if (valor === null || valor === undefined || valor === '') return '';
    if (minimo === null || minimo === undefined) return '';
    return Number(valor) + 0.001 >= Number(minimo) ? 'ok' : 'bajo';
  }

  function puntosUltimos(sims, minimo) {
    const items = (sims || []).slice(-5);
    if (!items.length) return '<span class="np-forma-vacia">—</span>';
    return '<span class="np-forma">' + items.map(function (s) {
      let cls = 'na';
      let title = (s.nombre || 'Simulacro') + (s.fecha ? ' · ' + s.fecha : '');
      if (!s.rindio) {
        cls = 'no';
        title += ' · no rindió';
      } else if (s.porcentaje === null || s.porcentaje === undefined) {
        cls = 'na';
        title += ' · rendido';
      } else if (minimo != null && Number(s.porcentaje) + 0.001 < Number(minimo)) {
        cls = 'bajo';
        title += ' · ' + pct(s.porcentaje);
      } else {
        cls = 'ok';
        title += ' · ' + pct(s.porcentaje);
      }
      return '<i class="' + cls + '" title="' + esc(title) + '"></i>';
    }).join('') + '</span>';
  }

  function umbralPlan(plan) {
    if (plan === 'pdp_plus') return { clases: 70, examenes: 70, promedio: 70, simulacro: 70 };
    if (plan === 'pdp_a') return { clases: 70, examenes: 70, promedio: 65, simulacro: 65 };
    if (plan === 'pdp_b') return { clases: 70, examenes: 70, promedio: 60, simulacro: 60 };
    return null;
  }

  async function renderSeguimiento(host) {
    const data = await api('/pdp/seguimiento');
    const filas = data.filas || [];
    const conteo = data.conteo || {};
    host.innerHTML = '<div class="np-seg">'
      + '<div class="np-seg-head">'
      + '<div><p class="np-seg-kicker">Becas PDP</p><h3>Seguimiento</h3>'
      + '<p class="np-seg-note">' + esc(data.nota || '') + '</p></div>'
      + '<div class="np-seg-periodo"><span>' + esc(data.origen || 'Periodo') + '</span>'
      + (data.periodo ? '<small>' + esc(data.periodo.desde) + ' → ' + esc(data.hoy || data.periodo.hasta) + '</small>' : '')
      + '</div></div>'
      + '<div class="np-seg-resumen">'
      + '<article><b>' + (conteo.todos || 0) + '</b><span>Estudiantes</span></article>'
      + '<article class="segura"><b>' + (conteo.segura || 0) + '</b><span>Cumplen</span></article>'
      + '<article class="llamado"><b>' + (conteo.llamado || 0) + '</b><span>Llamado</span></article>'
      + '<article class="descenso"><b>' + (conteo.descenso || 0) + '</b><span>Descienden</span></article>'
      + '</div>'
      + '<div class="np-seg-tools">'
      + '<input id="np-seg-q" type="search" placeholder="Buscar por nombre o cédula" value="' + esc(state.segQ) + '">'
      + '<div class="np-chips" id="np-seg-zonas"></div>'
      + '</div>'
      + '<div class="np-seg-board" id="np-seg-board"></div>'
      + '<p class="np-seg-leyenda"><i class="segura"></i> Cumple <i class="llamado"></i> Llamado <i class="descenso"></i> Desciende <i class="neutra"></i> Plan Estándar</p>'
      + '</div>';

    const zonas = [
      ['', 'Todos', conteo.todos || 0],
      ['segura', 'Cumplen', conteo.segura || 0],
      ['llamado', 'Llamado', conteo.llamado || 0],
      ['descenso', 'Descienden', conteo.descenso || 0],
      ['neutra', 'Plan Estándar', conteo.neutra || 0],
    ];
    host.querySelector('#np-seg-zonas').innerHTML = zonas.map(function (z) {
      return '<button type="button" data-zona="' + z[0] + '" aria-pressed="' + (state.segZona === z[0] ? 'true' : 'false') + '">' + esc(z[1]) + ' <b>' + z[2] + '</b></button>';
    }).join('');

    function visibles() {
      const q = normalizarBusqueda(state.segQ);
      const qCi = String(state.segQ || '').replace(/[^0-9a-zA-Z]/g, '').toUpperCase();
      return filas.filter(function (f) {
        if (state.segZona && f.zona !== state.segZona) return false;
        if (!q && !qCi) return true;
        const nombre = normalizarBusqueda((f.apellidos || '') + ' ' + (f.nombres || ''));
        const ci = String(f.ci || '').replace(/[^0-9a-zA-Z]/g, '').toUpperCase();
        return (q && nombre.indexOf(q) >= 0) || (qCi && ci.indexOf(qCi) >= 0);
      });
    }

    function pintar() {
      const list = visibles();
      const board = host.querySelector('#np-seg-board');
      if (!list.length) {
        board.innerHTML = '<p class="np-seg-vacio">Ningún estudiante coincide con estos filtros.</p>';
        return;
      }
      board.innerHTML = '<div class="np-tabla-wrap"><table class="np-tabla"><thead><tr>'
        + '<th class="pos">#</th><th>Estudiante</th><th>Plan</th><th>Asis</th><th>Rindió</th><th>Prom</th><th>Estado</th><th>Últimos</th>'
        + '</tr></thead><tbody>'
        + list.map(function (f) {
          const um = umbralPlan(f.plan);
          const nom = ((f.apellidos || '') + ', ' + (f.nombres || '')).replace(/^, |, $/g, '') || 'Sin nombre';
          return '<tr class="np-fila ' + esc(f.zona || 'neutra') + '" data-id="' + f.alumno_id + '" role="button" tabindex="0" aria-label="Ver ficha de ' + esc(nom) + '">'
            + '<td class="pos"><span class="np-riel"></span>' + esc(f.puesto) + '</td>'
            + '<td><div class="alu"><span class="np-ini">' + esc(iniciales(f.apellidos, f.nombres)) + '</span>'
            + '<span><b>' + esc(nom) + '</b><small>' + esc(f.ci ? 'CI ' + f.ci : '') + (f.curso ? (f.ci ? ' · ' : '') + f.curso : '') + '</small></span></div></td>'
            + '<td><span class="nf-badge ' + esc(f.plan || 'estandar') + '">' + esc(f.plan_etiqueta || 'Plan Estándar') + '</span></td>'
            + '<td class="num ' + marcaPct(f.asistencia_clases, um && um.clases) + '">' + pct(f.asistencia_clases) + '</td>'
            + '<td class="num ' + marcaPct(f.asistencia_examenes, um && um.examenes) + '">' + pct(f.asistencia_examenes) + '</td>'
            + '<td class="num ' + marcaPct(f.promedio, um && um.promedio) + '"><b>' + pct(f.promedio) + '</b></td>'
            + '<td><span class="nf-badge ' + esc(f.zona === 'descenso' ? 'baja' : (f.zona === 'llamado' ? 'llamado' : (f.zona === 'segura' ? 'mantiene' : 'sin_plan'))) + '">' + esc(ZONA[f.zona] || f.zona) + '</span></td>'
            + '<td>' + puntosUltimos(f.simulacros, um && um.simulacro) + '</td>'
            + '</tr>';
        }).join('')
        + '</tbody></table></div>'
        + '<p class="np-seg-pie">Se ven ' + list.length + ' de ' + filas.length + '. Tocá un estudiante para abrir su ficha.</p>';
    }

    pintar();
    host.querySelector('#np-seg-q').oninput = function (ev) {
      state.segQ = ev.target.value;
      pintar();
    };
    host.querySelector('#np-seg-zonas').onclick = function (ev) {
      const btn = ev.target.closest('button');
      if (!btn) return;
      state.segZona = btn.dataset.zona || '';
      host.querySelectorAll('#np-seg-zonas button').forEach(function (b) {
        b.setAttribute('aria-pressed', b.dataset.zona === state.segZona ? 'true' : 'false');
      });
      pintar();
    };
    host.querySelector('#np-seg-board').onclick = function (ev) {
      const row = ev.target.closest('[data-id]');
      if (!row) return;
      abrirFichaSeguimiento(host, Number(row.dataset.id));
    };
    host.querySelector('#np-seg-board').onkeydown = function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const row = ev.target.closest('[data-id]');
      if (!row) return;
      ev.preventDefault();
      abrirFichaSeguimiento(host, Number(row.dataset.id));
    };
    if (state.segAlumno) abrirFichaSeguimiento(host, state.segAlumno);
  }

  let fichaPedido = 0;

  function onFichaModalKey(ev) {
    if (ev.key === 'Escape') cerrarFichaSeguimiento();
  }

  function cerrarFichaSeguimiento() {
    fichaPedido += 1;
    state.segAlumno = 0;
    const back = document.getElementById('np-ficha-modal');
    if (back) back.remove();
    document.body.classList.remove('np-modal-abierto');
    document.removeEventListener('keydown', onFichaModalKey);
  }

  function armarModalFicha(titulo) {
    const prev = document.getElementById('np-ficha-modal');
    if (prev) prev.remove();
    const back = document.createElement('div');
    back.id = 'np-ficha-modal';
    back.className = 'nc-modal-backdrop np-ficha-modal';
    back.setAttribute('role', 'dialog');
    back.setAttribute('aria-modal', 'true');
    back.setAttribute('aria-labelledby', 'np-ficha-modal-titulo');
    back.innerHTML = '<div class="nc-modal"><div class="nc-modal-h"><strong id="np-ficha-modal-titulo">' + esc(titulo) + '</strong><button type="button" class="nc-modal-x" aria-label="Cerrar">×</button></div><div class="nc-modal-b"><p>Cargando ficha…</p></div></div>';
    document.body.appendChild(back);
    document.body.classList.add('np-modal-abierto');
    document.addEventListener('keydown', onFichaModalKey);
    back.querySelector('.nc-modal-x').onclick = cerrarFichaSeguimiento;
    back.addEventListener('click', function (ev) {
      if (ev.target === back) cerrarFichaSeguimiento();
    });
    const closeBtn = back.querySelector('.nc-modal-x');
    if (closeBtn) closeBtn.focus();
    return back;
  }

  async function abrirFichaSeguimiento(host, id) {
    state.segAlumno = id;
    const pedido = ++fichaPedido;
    const back = armarModalFicha('Ficha del estudiante');
    const body = back.querySelector('.nc-modal-b');
    try {
      const data = await api('/pdp/alumnos/' + id + '/ficha');
      if (pedido !== fichaPedido || !document.getElementById('np-ficha-modal')) return;
      const a = data.alumno || {};
      const titulo = [a.apellidos, a.nombres].filter(Boolean).join(', ') || 'Ficha del estudiante';
      const titleEl = back.querySelector('#np-ficha-modal-titulo');
      if (titleEl) titleEl.textContent = titulo;
      body.innerHTML = '<div id="np-seg-preview"></div>';
      const preview = body.querySelector('#np-seg-preview');
      if (window.NC_Ficha && preview) window.NC_Ficha.mount(preview, data, { embed: true });
    } catch (e) {
      if (pedido !== fichaPedido || !body) return;
      body.innerHTML = '<p class="nf-error">' + esc(e.message) + '</p>';
    }
  }

  /** Abre la ficha desde otra pantalla, por encima de la ventana que ya esté abierta. */
  function abrirFicha(id) {
    const abierta = abrirFichaSeguimiento(null, id);
    state.segAlumno = 0; // que Seguimiento no la vuelva a abrir después
    document.getElementById('np-ficha-modal').style.zIndex = '100000';
    return abierta;
  }

  async function renderAlertas(host) {
    const alertas = await api('/pdp/alertas');
    host.innerHTML = card(
      '<h3 style="margin:0 0 6px">Quién bajaría o subiría de plan</h3>'
      + '<p style="margin:0 0 12px;color:#64748b">Esto mira el ciclo que está abierto, con la asistencia, los puntajes y la conducta ya cargados. No cambia el plan: el cambio sale en el corte y acá se confirma. El estudiante queda de acuerdo y puede pedir un cambio.</p>'
      + '<button class="nc-btn" type="button" id="np-riesgo">Calcular proyección de hoy</button>'
      + '<div id="np-riesgo-out"></div>'
    ) + card(
      '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><h3 style="margin:0">Avisos y solicitudes de cambio</h3><button class="nc-btn secondary small" type="button" id="np-leer">Marcar leídos</button></div>'
      + '<div class="np-table-wrap"><table class="np-table"><thead><tr><th>Estudiante</th><th>Aviso</th></tr></thead><tbody>'
      + (alertas.length ? alertas.map(function (a) {
        return '<tr><td>' + esc(a.apellidos) + ', ' + esc(a.nombres) + '</td><td>' + esc(a.mensaje) + (Number(a.leida) ? '' : ' · nuevo') + '</td></tr>';
      }).join('') : '<tr><td colspan="2">Todavía no hay avisos. Aparecen cuando se emite un corte.</td></tr>')
      + '</tbody></table></div>'
    );
    host.querySelector('#np-leer').onclick = async function () {
      await api('/pdp/alertas/leer', { method: 'POST', body: { todas: true } });
      bootNotifications();
      await switchSub('alertas');
    };
    host.querySelector('#np-riesgo').onclick = async function (ev) {
      const btn = ev.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Calculando…';
      const out = host.querySelector('#np-riesgo-out');
      try {
        const data = await api('/pdp/riesgo');
        const filas = data.filas || [];
        out.innerHTML = '<p style="margin:12px 0 6px;color:#64748b">' + (data.corte ? esc(data.corte.nombre) + ' · si el corte cerrara hoy' : 'No hay un ciclo abierto.') + '</p>'
          + '<div class="np-table-wrap"><table class="np-table"><thead><tr><th>Estudiante</th><th>Plan</th><th>Clases</th><th>Exámenes</th><th>Promedio</th><th>Resultado</th></tr></thead><tbody>'
          + (filas.length ? filas.map(function (f) {
            return '<tr><td>' + esc(f.apellidos) + ', ' + esc(f.nombres) + '<div style="color:#64748b">' + esc(f.curso || '') + '</div></td><td>' + esc(f.plan_etiqueta) + '</td><td>' + pct(f.asistencia_clases) + '</td><td>' + pct(f.asistencia_examenes) + '</td><td>' + pct(f.promedio_sumativo) + '</td><td><span class="nf-badge ' + esc(f.efecto) + '">' + esc(EFECTO[f.efecto] || f.efecto) + '</span><div style="margin-top:4px">' + esc(f.texto) + '</div></td></tr>';
          }).join('') : '<tr><td colspan="6">Nadie está para bajar, subir o recibir un llamado con los datos de hoy.</td></tr>')
          + '</tbody></table></div>';
      } catch (e) {
        out.innerHTML = '<p class="nf-error">' + esc(e.message) + '</p>';
      }
      btn.disabled = false;
      btn.textContent = 'Calcular proyección de hoy';
    };
  }

  async function renderCortes(host) {
    const data = await api('/pdp/cortes');
    const cortes = (data.cortes || []).filter(function (c) { return c.evalua; });
    host.innerHTML = card(
      '<h3 style="margin:0 0 6px">Cortes</h3>'
      + '<p style="margin:0 0 12px;color:#64748b">Todos están en Plan Estándar. ' + data.con_plan + (data.con_plan === 1 ? ' tiene' : ' tienen') + ' una beca asignada. Después del corte vienen tres días: reporte, revisión y envío. El día de envío se cierra la revisión y se confirma el corte. El corte de prueba usa los simulacros de 2026 y no cambia el plan.</p>'
      + '<div class="np-list" id="np-cortes"></div>'
    ) + '<div id="np-corte-detalle"></div>';
    host.querySelector('#np-cortes').innerHTML = cortes.map(function (c) {
      const inf = c.informes || {};
      const fase = c.fase === 'envio' ? 'Envío' : (c.fase === 'revision' ? 'Revisión' : 'Ciclo');
      return '<button type="button" data-id="' + c.id + '" aria-current="' + (state.corteId === c.id ? 'true' : 'false') + '"><strong>' + esc(c.nombre) + '</strong><div style="color:#64748b">' + esc(c.desde) + ' → ' + esc(c.hasta) + ' · ' + esc(fase) + ' · emitidos ' + (inf.emitido + inf.verificado) + ' · confirmados ' + inf.confirmado + '</div></button>';
    }).join('');
    host.querySelector('#np-cortes').onclick = function (ev) {
      const btn = ev.target.closest('button');
      if (!btn) return;
      state.corteId = Number(btn.dataset.id);
      renderCortes(host);
    };
    if (state.corteId) await renderCorteDetalle(host.querySelector('#np-corte-detalle'), state.corteId);
  }

  async function renderCorteDetalle(host, corteId) {
    host.innerHTML = card('<p>Cargando informes…</p>');
    const rows = await api('/pdp/cortes/' + corteId + '/reportes');
    const cortes = await api('/pdp/cortes');
    const corte = ((cortes && cortes.cortes) || []).filter(function (c) { return Number(c.id) === Number(corteId); })[0] || {};
    const faseTxt = corte.fase === 'envio'
      ? 'Día de envío: la revisión ya cerró y los informes sin pedido de cambio se confirman solos.'
      : (corte.fase === 'revision'
        ? 'Revisión abierta. El estudiante puede pedir un cambio hasta el ' + esc(corte.revision || '') + '. El envío es el ' + esc(corte.envio || '') + '.'
        : 'El informe se emite el ' + esc(corte.reporte || '') + '. Después vienen revisión y envío.');
    host.innerHTML = card(
      '<div class="np-toolbar"><button class="nc-btn" type="button" id="np-emitir">Actualizar informe de este corte</button>'
      + '<select id="np-filtro"><option value="">Todos los efectos</option><option value="baja">Bajan</option><option value="llamado">Llamados</option><option value="asciende">Suben o recuperan</option><option value="mantiene">Mantienen</option></select>'
      + '<select id="np-filtro-estado"><option value="">Todos los estados</option><option value="cambio">Solicitaron cambios</option><option value="sin">Sin solicitud</option></select></div>'
      + '<p class="nf-note">' + faseTxt + '</p>'
      + '<p id="np-emitir-msg" class="nf-note"></p>'
      + '<div class="np-table-wrap"><table class="np-table" id="np-reps"><thead><tr><th>Estudiante</th><th>Plan</th><th>Clases</th><th>Exámenes</th><th>Promedio</th><th>Informe</th><th>Estado</th><th></th></tr></thead><tbody></tbody></table></div>'
    );
    const body = host.querySelector('tbody');
    function draw() {
      const filtro = host.querySelector('#np-filtro').value;
      const estado = host.querySelector('#np-filtro-estado').value;
      const list = rows.filter(function (r) {
        if (estado === 'cambio' && !r.estudiante_obs) return false;
        if (estado === 'sin' && r.estudiante_obs) return false;
        if (!filtro) return true;
        if (filtro === 'baja') return r.efecto === 'baja' || r.efecto === 'baja_124' || r.efecto === 'baja_ausencia';
        if (filtro === 'asciende') return r.efecto === 'asciende' || r.efecto === 'recupera';
        return r.efecto === filtro;
      });
      body.innerHTML = list.map(function (r) {
        const ver = r.estudiante_obs ? 'Solicitó cambios' : '—';
        let acciones = '';
        if (r.estado === 'confirmado') acciones = r.aplicado ? 'Confirmado' : 'Desestimado';
        else if (r.estudiante_obs) {
          acciones = '<button class="nc-btn small" type="button" data-go="1" data-id="' + r.id + '">Confirmar</button> <button class="nc-btn secondary small" type="button" data-go="0" data-id="' + r.id + '">Desestimar</button>';
        } else if (corte.fase === 'envio') {
          acciones = 'Cierre automático';
        } else {
          acciones = 'Se confirma el día de envío';
        }
        return '<tr><td>' + esc(r.apellidos) + ', ' + esc(r.nombres) + '</td><td>' + esc(r.plan_etiqueta) + (r.plan_propuesto !== r.plan_vigente ? ' → ' + esc(r.plan_propuesto_etiqueta) : '') + '</td><td>' + pct(r.asistencia_clases) + '</td><td>' + pct(r.asistencia_examenes) + '</td><td>' + pct(r.promedio_sumativo) + '</td><td><span class="nf-badge ' + esc(r.efecto) + '">' + esc(EFECTO[r.efecto] || r.efecto) + '</span><div>' + esc(r.texto) + '</div></td><td>' + esc(ver) + (r.estudiante_obs ? '<div>' + esc(r.estudiante_obs) + '</div>' : '') + '</td><td>' + acciones + '</td></tr>';
      }).join('') || '<tr><td colspan="8">Todavía no hay informes para este filtro.</td></tr>';
    }
    host.querySelector('#np-filtro').onchange = draw;
    host.querySelector('#np-filtro-estado').onchange = draw;
    draw();
    host.querySelector('#np-emitir').onclick = async function (ev) {
      if (!window.confirm('Se calcula el informe de todos los estudiantes. Quienes no tienen beca figuran en Plan Estándar. Los informes ya confirmados no se modifican. Si volvés a emitir, se actualiza el informe y el estudiante puede pedir un cambio de nuevo mientras la revisión siga abierta.')) return;
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        const res = await api('/pdp/cortes/' + corteId + '/emitir', { method: 'POST', body: {} });
        host.querySelector('#np-emitir-msg').textContent = res.mensaje + ' Nuevos: ' + res.creados + '. Actualizados: ' + res.actualizados + '. Ya confirmados: ' + res.omitidos + '.';
        bootNotifications();
        await renderCorteDetalle(host, corteId);
      } catch (e) {
        host.querySelector('#np-emitir-msg').textContent = e.message;
        btn.disabled = false;
      }
    };
    body.onclick = async function (ev) {
      const btn = ev.target.closest('button');
      if (!btn) return;
      const aplicar = btn.dataset.go === '1';
      btn.disabled = true;
      try {
        await api('/pdp/reportes/' + btn.dataset.id + '/confirmar', { method: 'POST', body: { aplicar: aplicar } });
        await renderCortes(document.getElementById('nc-pdp-content'));
      } catch (e) {
        window.alert(e.message);
        btn.disabled = false;
      }
    };
  }

  async function renderPlanes(host) {
    let cursos = [];
    try { cursos = await api('/cursos'); } catch (e) { cursos = []; }
    const opts = (cursos || []).map(function (c) {
      return '<option value="' + c.id + '">' + esc(c.nombre) + '</option>';
    }).join('');
    host.innerHTML = card(
      '<h3 style="margin:0 0 8px">Becas de un curso</h3>'
      + '<p style="margin:0 0 10px;color:#64748b">Elegí el curso. Después filtrá la lista y asigná la beca a una persona o a las que marques.</p>'
      + '<div class="np-planes-top">'
      + '<div class="np-field"><label>Curso</label><select id="np-curso"><option value="">Elegí un curso</option>' + opts + '</select></div>'
      + '<div class="np-field"><label>Buscar en cualquier curso</label><input id="np-q" placeholder="Nombre o cédula"></div>'
      + '</div>'
      + '<div class="np-list" id="np-alumnos"></div>'
      + '<div id="np-curso-lista"></div>'
    ) + '<div id="np-alumno"></div>';
    if (state.cursoId) host.querySelector('#np-curso').value = String(state.cursoId);

    let timer = 0;
    host.querySelector('#np-q').oninput = function (ev) {
      clearTimeout(timer);
      const q = ev.target.value.trim();
      timer = setTimeout(async function () {
        const box = host.querySelector('#np-alumnos');
        if (q.length < 2) { box.innerHTML = ''; return; }
        const rows = await api('/pdp/alumnos?q=' + encodeURIComponent(q));
        box.innerHTML = rows.map(filaBusqueda).join('') || '<p class="nf-note">Sin resultados.</p>';
      }, 250);
    };
    host.querySelector('#np-alumnos').onclick = function (ev) {
      const btn = ev.target.closest('button');
      if (!btn) return;
      abrirAlumno(host.querySelector('#np-alumno'), Number(btn.dataset.id));
    };
    host.querySelector('#np-curso').onchange = function (ev) {
      const ficha = host.querySelector('#np-alumno');
      if (ficha) ficha.innerHTML = '';
      state.filtroQ = '';
      state.filtroPlan = '';
      state.filtroNuevo = '';
      cargarCurso(host, Number(ev.target.value || 0));
    };
    if (state.cursoId) cargarCurso(host, state.cursoId);
  }

  function selloPlan(codigo, etiqueta) {
    if (codigo === 'pdp_plus' || codigo === 'pdp_a' || codigo === 'pdp_b') {
      return '<span class="nf-sello ' + esc(codigo) + '"><b>' + esc(etiqueta) + '</b></span>';
    }
    return '<span class="nf-badge ' + esc(codigo || 'estandar') + '">' + esc(etiqueta || 'Plan Estándar') + '</span>';
  }

  function filaBusqueda(a) {
    const nombre = [a.apellidos, a.nombres].filter(Boolean).join(', ') || 'Sin nombre cargado';
    const donde = [a.carrera].concat(a.cursos || [], a.grupos || []).filter(Boolean);
    if (a.subgrupo) donde.push('Subgrupo ' + a.subgrupo);
    return '<button type="button" class="np-hit" data-id="' + a.id + '">'
      + '<span class="np-hit-name">' + esc(nombre) + '</span>'
      + '<span class="np-hit-meta">CI ' + esc(a.ci || '—') + (donde.length ? ' · ' + esc(donde.join(' · ')) : '') + '</span>'
      + '<span class="np-hit-side">' + selloPlan(a.plan, a.plan_etiqueta)
      + (a.email ? '<span class="np-hit-mail">' + esc(a.email) + '</span>' : '')
      + '</span></button>';
  }

  function opcionesPlan(actual) {
    const planes = [
      ['pdp_plus', 'PDP +'],
      ['pdp_a', 'PDP-A'],
      ['pdp_b', 'PDP-B'],
      ['estandar', 'Plan Estándar'],
    ];
    return '<option value="">Elegí la beca</option>' + planes.map(function (p) {
      return '<option value="' + p[0] + '"' + (p[0] === actual ? ' selected' : '') + '>' + p[1] + '</option>';
    }).join('');
  }

  function normalizarBusqueda(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function filasVisibles(rows) {
    const q = normalizarBusqueda(state.filtroQ);
    const qCi = String(state.filtroQ || '').replace(/[^0-9a-zA-Z]/g, '').toUpperCase();
    return rows.filter(function (a) {
      if (state.filtroPlan && a.plan !== state.filtroPlan) return false;
      if (state.filtroNuevo === 'nuevo' && !a.alumno_nuevo) return false;
      if (state.filtroNuevo === 'viejo' && a.alumno_nuevo) return false;
      if (!q && !qCi) return true;
      const nombre = normalizarBusqueda((a.apellidos || '') + ' ' + (a.nombres || ''));
      const ci = String(a.ci || '').replace(/[^0-9a-zA-Z]/g, '').toUpperCase();
      return (q && nombre.indexOf(q) >= 0) || (qCi && ci.indexOf(qCi) >= 0);
    });
  }

  function contarPlanes(rows) {
    const n = { todos: rows.length, pdp_plus: 0, pdp_a: 0, pdp_b: 0, estandar: 0 };
    rows.forEach(function (a) {
      const plan = a.plan || 'estandar';
      if (n[plan] != null) n[plan] += 1;
    });
    return n;
  }

  function pintarLista(host, cursoId, rows, aviso) {
    const box = host.querySelector('#np-curso-lista');
    const bulkPrev = box.querySelector('#np-bulk-plan');
    const bulkVal = bulkPrev ? bulkPrev.value : '';
    const marcados = {};
    box.querySelectorAll('.np-marca:checked').forEach(function (c) { marcados[c.dataset.id] = true; });
    const visibles = filasVisibles(rows);
    const cuentas = contarPlanes(rows);
    const chips = [
      ['', 'Todos', cuentas.todos],
      ['pdp_plus', 'PDP +', cuentas.pdp_plus],
      ['pdp_a', 'PDP-A', cuentas.pdp_a],
      ['pdp_b', 'PDP-B', cuentas.pdp_b],
      ['estandar', 'Estándar', cuentas.estandar],
    ];
    box.innerHTML = '<div class="np-filtros">'
      + '<div class="np-field"><label>Buscar en este curso</label><input id="np-curso-q" value="' + esc(state.filtroQ) + '" placeholder="Nombre o cédula"></div>'
      + '<div class="np-field"><label>Ingreso</label><select id="np-filtro-nuevo">'
      + '<option value="">Todos</option>'
      + '<option value="nuevo"' + (state.filtroNuevo === 'nuevo' ? ' selected' : '') + '>No fueron alumnos en 2026</option>'
      + '<option value="viejo"' + (state.filtroNuevo === 'viejo' ? ' selected' : '') + '>Ya eran alumnos</option>'
      + '</select></div>'
      + '<div class="np-field"><label>Desde</label><input id="np-curso-desde" type="date" value="' + esc(state.desde) + '"></div>'
      + '</div>'
      + '<div class="np-chips" id="np-chips">' + chips.map(function (c) {
        return '<button type="button" data-plan="' + c[0] + '" aria-pressed="' + (state.filtroPlan === c[0] ? 'true' : 'false') + '">' + esc(c[1]) + ' <b>' + c[2] + '</b></button>';
      }).join('') + '</div>'
      + '<div class="np-toolbar np-bulk">'
      + '<label class="np-check np-todos"><input type="checkbox" id="np-todos"> Marcar los que se ven</label>'
      + '<div class="np-field"><label>Beca para los marcados</label><select id="np-bulk-plan">' + opcionesPlan('') + '</select></div>'
      + '<button class="nc-btn" type="button" id="np-bulk">Asignar a los marcados</button>'
      + '</div>'
      + '<p id="np-curso-msg" class="nf-note">' + esc(aviso || '') + '</p>'
      + '<div class="np-roster" id="np-roster">'
      + (visibles.length ? visibles.map(function (a) {
        return '<article class="np-alu" data-id="' + a.id + '">'
          + '<label class="np-alu-check"><input type="checkbox" class="np-marca" data-id="' + a.id + '"' + (marcados[a.id] ? ' checked' : '') + ' aria-label="Marcar a ' + esc(a.apellidos) + '"></label>'
          + '<div class="np-alu-id">'
          + '<button type="button" class="np-name" data-ver="' + a.id + '">' + esc(a.apellidos) + ', ' + esc(a.nombres) + '</button>'
          + '<div class="np-alu-meta">' + esc(a.ci) + (a.alumno_nuevo ? ' · No fue alumno en 2026' : '') + '</div>'
          + '</div>'
          + selloPlan(a.plan, a.plan_etiqueta)
          + '<div class="np-alu-asig">'
          + '<select class="np-inline-select" data-plan="' + a.id + '">' + opcionesPlan(a.plan) + '</select>'
          + '<label class="np-check"><input type="checkbox" data-nuevo="' + a.id + '"' + (a.alumno_nuevo ? ' checked' : '') + '> No fue alumno en 2026</label>'
          + '<button class="nc-btn small" type="button" data-save="' + a.id + '">Asignar</button>'
          + '</div></article>';
      }).join('') : '<p class="nf-note">Ningún estudiante coincide con estos filtros.</p>')
      + '</div>'
      + '<p class="nf-note">Se ven ' + visibles.length + ' de ' + rows.length + ' estudiantes.</p>';
    if (bulkVal) box.querySelector('#np-bulk-plan').value = bulkVal;

    const qInput = box.querySelector('#np-curso-q');
    qInput.oninput = function () {
      state.filtroQ = qInput.value;
      const keep = qInput.selectionStart;
      pintarLista(host, cursoId, rows, box.querySelector('#np-curso-msg').textContent);
      const again = host.querySelector('#np-curso-q');
      if (again) {
        again.focus();
        try { again.setSelectionRange(keep, keep); } catch (e) { /* el campo de fecha no usa cursor */ }
      }
    };
    box.querySelector('#np-filtro-nuevo').onchange = function (ev) {
      state.filtroNuevo = ev.target.value;
      pintarLista(host, cursoId, rows, box.querySelector('#np-curso-msg').textContent);
    };
    box.querySelector('#np-curso-desde').onchange = function (ev) {
      state.desde = ev.target.value || '2027-01-06';
    };
    box.querySelector('#np-chips').onclick = function (ev) {
      const btn = ev.target.closest('button');
      if (!btn) return;
      state.filtroPlan = btn.dataset.plan || '';
      pintarLista(host, cursoId, rows, box.querySelector('#np-curso-msg').textContent);
    };
    box.querySelector('#np-todos').onchange = function (ev) {
      box.querySelectorAll('.np-marca').forEach(function (c) { c.checked = ev.target.checked; });
    };
    box.querySelector('#np-bulk').onclick = async function () {
      const ids = [];
      box.querySelectorAll('.np-marca:checked').forEach(function (c) { ids.push(Number(c.dataset.id)); });
      const plan = box.querySelector('#np-bulk-plan').value;
      const msg = box.querySelector('#np-curso-msg');
      if (!plan) { msg.textContent = 'Elegí la beca para los marcados.'; return; }
      if (!ids.length) { msg.textContent = 'Marcá al menos un estudiante.'; return; }
      msg.textContent = 'Asignando…';
      try {
        const res = await api('/pdp/planes/varios', {
          method: 'POST',
          body: { alumno_ids: ids, plan: plan, desde: box.querySelector('#np-curso-desde').value },
        });
        await cargarCurso(host, cursoId, res.mensaje);
      } catch (e) { msg.textContent = e.message; }
    };
    box.querySelector('#np-roster').onclick = async function (ev) {
      const ver = ev.target.closest('[data-ver]');
      if (ver) {
        abrirAlumno(host.querySelector('#np-alumno'), Number(ver.dataset.ver));
        return;
      }
      const save = ev.target.closest('[data-save]');
      if (!save) return;
      const id = Number(save.dataset.save);
      const plan = box.querySelector('[data-plan="' + id + '"]').value;
      const msg = box.querySelector('#np-curso-msg');
      if (!plan) { msg.textContent = 'Elegí la beca de ese estudiante.'; return; }
      save.disabled = true;
      try {
        const res = await api('/pdp/planes', {
          method: 'POST',
          body: {
            alumno_id: id,
            plan: plan,
            desde: box.querySelector('#np-curso-desde').value,
            alumno_nuevo: box.querySelector('[data-nuevo="' + id + '"]').checked,
          },
        });
        await cargarCurso(host, cursoId, res.mensaje);
      } catch (e) {
        msg.textContent = e.message;
        save.disabled = false;
      }
    };
  }

  async function cargarCurso(host, cursoId, aviso) {
    const box = host.querySelector('#np-curso-lista');
    state.cursoId = cursoId || 0;
    if (!cursoId) {
      box.innerHTML = '';
      return;
    }
    box.innerHTML = '<p class="nf-note">Cargando estudiantes…</p>';
    let rows = [];
    try {
      rows = await api('/pdp/cursos/' + cursoId + '/alumnos');
    } catch (e) {
      box.innerHTML = '<p class="nf-error">' + esc(e.message) + '</p>';
      return;
    }
    if (!rows.length) {
      box.innerHTML = '<p class="nf-note">Este curso no tiene estudiantes activos.</p>';
      return;
    }
    pintarLista(host, cursoId, rows, aviso || '');
  }

  async function abrirAlumno(host, id) {
    host.innerHTML = card('<p>Cargando ficha…</p>');
    const data = await api('/pdp/alumnos/' + id + '/ficha');
    const plan = (data.plan && data.plan.codigo) || 'pdp_b';
    host.innerHTML = card(
      '<h3 style="margin:0 0 8px">Plan y cuenta</h3>'
      + '<div class="np-toolbar">'
      + '<div class="np-field"><label>Plan</label><select id="np-plan"><option value="pdp_plus">PDP +</option><option value="pdp_a">PDP-A</option><option value="pdp_b">PDP-B</option><option value="estandar">Plan Estándar</option></select></div>'
      + '<div class="np-field"><label>Desde</label><input id="np-desde" type="date" value="' + (data.plan && data.plan.desde ? data.plan.desde : '2027-01-06') + '"></div>'
      + '</div>'
      + '<label style="display:flex;gap:8px;margin:8px 0"><input id="np-nuevo" type="checkbox"' + (data.plan && data.plan.alumno_nuevo ? ' checked' : '') + '> No fue alumno en 2026 (art. 12.4)</label>'
      + '<button class="nc-btn" type="button" id="np-guardar">Guardar plan</button>'
      + '<div class="np-toolbar" style="margin-top:14px"><div class="np-field"><label>Correo de Google</label><input id="np-email" type="email" value="' + esc(data.email || '') + '" placeholder="estudiante@gmail.com"></div><button class="nc-btn secondary" type="button" id="np-vincular">Vincular</button>' + (data.email ? '<button class="nc-btn danger" type="button" id="np-des">Quitar vínculo</button>' : '') + '</div>'
      + '<div class="np-field"><label>Foto profesional</label><input id="np-foto" type="file" accept="image/jpeg,image/png,image/webp"></div>'
      + '<p class="nf-note">Si no subís una foto, en la ficha se ve la de Google.</p><p id="np-msg" class="nf-note"></p>'
    ) + '<div id="np-preview"></div>';
    host.querySelector('#np-plan').value = plan;
    const msg = host.querySelector('#np-msg');
    host.querySelector('#np-guardar').onclick = async function () {
      try {
        const res = await api('/pdp/planes', {
          method: 'POST',
          body: {
            alumno_id: id,
            plan: host.querySelector('#np-plan').value,
            desde: host.querySelector('#np-desde').value,
            alumno_nuevo: host.querySelector('#np-nuevo').checked,
          },
        });
        msg.textContent = res.mensaje;
        abrirAlumno(host, id);
      } catch (e) { msg.textContent = e.message; }
    };
    host.querySelector('#np-vincular').onclick = async function () {
      try {
        const res = await api('/pdp/cuentas', { method: 'POST', body: { alumno_id: id, email: host.querySelector('#np-email').value } });
        msg.textContent = res.mensaje;
        abrirAlumno(host, id);
      } catch (e) { msg.textContent = e.message; }
    };
    const des = host.querySelector('#np-des');
    if (des) des.onclick = async function () {
      if (!window.confirm('Se quita el vínculo con la cuenta de Google. El estudiante deja de ver esta ficha hasta que se vuelva a vincular.')) return;
      try {
        const res = await api('/pdp/cuentas/' + id, { method: 'DELETE' });
        msg.textContent = res.mensaje || 'Vínculo quitado.';
        abrirAlumno(host, id);
      } catch (e) { msg.textContent = e.message; }
    };
    host.querySelector('#np-foto').onchange = async function (ev) {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const fd = new FormData();
      fd.append('foto', file);
      try {
        await api('/alumnos/' + id + '/foto', { method: 'POST', body: fd });
        msg.textContent = 'Foto actualizada.';
        abrirAlumno(host, id);
      } catch (e) { msg.textContent = e.message; }
    };
    const preview = host.querySelector('#np-preview');
    if (window.NC_Ficha && preview) window.NC_Ficha.mount(preview, data, { embed: true });
  }

  async function quitarVinculo(alumnoId, etiqueta) {
    const quien = etiqueta ? ' de ' + etiqueta : '';
    if (!window.confirm('Se quita el vínculo' + quien + '. Esa cuenta de Google deja de ver la ficha hasta que se vuelva a vincular.')) return false;
    await api('/pdp/cuentas/' + alumnoId, { method: 'DELETE' });
    return true;
  }

  async function renderCuentas(host) {
    const sols = await api('/pdp/solicitudes?estado=pendiente');
    const cuentas = await api('/pdp/cuentas');
    host.innerHTML = card(
      '<h3 style="margin:0 0 8px">Solicitudes de vínculo</h3>'
      + '<p style="margin:0 0 10px;color:#64748b">El estudiante entra con Google, escribe su cédula y acá se aprueba.</p>'
      + '<div class="np-table-wrap"><table class="np-table"><thead><tr><th>Cuenta</th><th>Cédula</th><th>Estudiante</th><th></th></tr></thead><tbody id="np-sols">'
      + (sols.length ? sols.map(function (s) {
        return '<tr><td>' + esc(s.email) + '</td><td>' + esc(s.ci) + '</td><td>' + esc(s.alumno || '—') + '</td><td><button class="nc-btn small" data-acc="aprobar" data-id="' + s.id + '" type="button">Aprobar</button> <button class="nc-btn secondary small" data-acc="rechazar" data-id="' + s.id + '" type="button">Rechazar</button></td></tr>';
      }).join('') : '<tr><td colspan="4">No hay solicitudes pendientes.</td></tr>')
      + '</tbody></table></div>'
    ) + card(
      '<h3 style="margin:0 0 8px">Cuentas vinculadas</h3>'
      + '<p style="margin:0 0 10px;color:#64748b">Si una cuenta quedó unida al estudiante equivocado, o hay que cambiar el correo, desvinculala acá.</p>'
      + '<div class="np-field"><input id="np-cuenta-q" placeholder="Filtrar por correo, nombre o cédula"></div>'
      + '<p id="np-cuenta-msg" class="nf-note"></p>'
      + '<div id="np-cuentas" style="margin-top:10px"></div>'
    ) + card(
      '<h3 style="margin:0 0 8px">Buscar una cuenta de Google</h3>'
      + '<div class="np-field"><input id="np-user-q" placeholder="Correo o nombre"></div><div id="np-users" style="margin-top:10px"></div>'
    );
    host.querySelector('#np-sols').onclick = async function (ev) {
      const btn = ev.target.closest('button');
      if (!btn) return;
      try {
        await api('/pdp/solicitudes/' + btn.dataset.id, { method: 'POST', body: { accion: btn.dataset.acc } });
        await switchSub('cuentas');
      } catch (e) { window.alert(e.message); }
    };
    const lista = Array.isArray(cuentas) ? cuentas : [];
    const body = host.querySelector('#np-cuentas');
    const msg = host.querySelector('#np-cuenta-msg');
    function pintarCuentas() {
      const q = String(host.querySelector('#np-cuenta-q').value || '').trim().toLowerCase();
      const qCi = q.replace(/[^0-9a-z]/g, '');
      const rows = lista.filter(function (c) {
        if (!q) return true;
        const texto = [c.email, c.nombres, c.apellidos, c.ci].join(' ').toLowerCase();
        const ci = String(c.ci || '').replace(/[^0-9a-zA-Z]/g, '').toLowerCase();
        return texto.indexOf(q) >= 0 || (qCi && ci.indexOf(qCi) >= 0);
      });
      body.innerHTML = rows.length ? rows.map(function (c) {
        const nom = ((c.apellidos || '') + ', ' + (c.nombres || '')).replace(/^, |, $/g, '') || 'Estudiante';
        const detalle = [c.ci ? 'CI ' + c.ci : '', c.email].filter(Boolean).join(' · ');
        return '<div class="nf-row"><div><strong>' + esc(nom) + '</strong><div class="nf-note">' + esc(detalle) + '</div></div><button class="nc-btn danger small" type="button" data-des="' + c.alumno_id + '" data-nom="' + esc(nom) + '">Desvincular</button></div>';
      }).join('') : '<p class="nf-note">' + (lista.length ? 'Ninguna cuenta coincide con ese filtro.' : 'Todavía no hay cuentas vinculadas.') + '</p>';
    }
    pintarCuentas();
    host.querySelector('#np-cuenta-q').oninput = pintarCuentas;
    body.onclick = async function (ev) {
      const btn = ev.target.closest('button[data-des]');
      if (!btn) return;
      btn.disabled = true;
      try {
        const ok = await quitarVinculo(btn.dataset.des, btn.dataset.nom);
        if (!ok) { btn.disabled = false; return; }
        await switchSub('cuentas');
      } catch (e) {
        msg.textContent = e.message;
        btn.disabled = false;
      }
    };
    let timer = 0;
    host.querySelector('#np-user-q').oninput = function (ev) {
      clearTimeout(timer);
      const q = ev.target.value.trim();
      timer = setTimeout(async function () {
        if (q.length < 2) return;
        const rows = await api('/pdp/usuarios?q=' + encodeURIComponent(q));
        host.querySelector('#np-users').innerHTML = rows.map(function (u) {
          const vinculo = u.alumno_id
            ? ' · vinculada a ' + (u.alumno || 'un estudiante') + (u.ci ? ' (CI ' + u.ci + ')' : '')
            : '';
          const accion = u.alumno_id
            ? '<button class="nc-btn danger small" type="button" data-des="' + u.alumno_id + '" data-nom="' + esc(u.alumno || u.email) + '">Desvincular</button>'
            : '';
          return '<div class="nf-row"><div><strong>' + esc(u.nombre || u.email) + '</strong><div class="nf-note">' + esc(u.email) + esc(vinculo) + '</div></div>' + accion + '</div>';
        }).join('') || '<p class="nf-note">Sin cuentas.</p>';
      }, 250);
    };
    host.querySelector('#np-users').onclick = async function (ev) {
      const btn = ev.target.closest('button[data-des]');
      if (!btn) return;
      btn.disabled = true;
      try {
        const ok = await quitarVinculo(btn.dataset.des, btn.dataset.nom);
        if (!ok) { btn.disabled = false; return; }
        await switchSub('cuentas');
      } catch (e) {
        window.alert(e.message);
        btn.disabled = false;
      }
    };
  }

  async function bootNotifications() {
    if (!window.NC_APP || !window.NC_APP.isAdmin) return;
    const panel = document.querySelector('.opm-notif-panel');
    const btn = document.getElementById('opm-notif-btn');
    if (!panel || !btn) return;
    try {
      const data = await api('/pdp/alertas/resumen');
      const n = Number(data.pendientes || 0);
      let badge = btn.querySelector('.opm-notif-count');
      if (n > 0) {
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'opm-notif-count';
          btn.appendChild(badge);
        }
        badge.textContent = n > 9 ? '9+' : String(n);
      } else if (badge) {
        badge.remove();
      }
      const items = data.items || [];
      panel.innerHTML = items.length
        ? items.map(function (a) {
          return '<span class="np-alert"><strong>' + esc(a.apellidos) + ', ' + esc(a.nombres) + '</strong><br>' + esc(a.mensaje) + '</span>';
        }).join('') + '<button type="button" class="nc-btn small" id="np-ir-alertas" style="margin-top:8px">Ver becas PDP</button>'
        : 'No hay avisos de becas.';
      const go = panel.querySelector('#np-ir-alertas');
      if (go) go.onclick = function () {
        const tab = document.querySelector('.opm-nav-subitem[data-pdp-sub="alertas"]');
        if (tab) tab.click();
      };
    } catch (e) { /* un docente no administra becas */ }
  }

  window.NC_Pdp = { render: render, abrirFicha: abrirFicha, switchSub: switchSub, bootNotifications: bootNotifications };
  if (document.getElementById('opm-notif-btn')) bootNotifications();
})();
