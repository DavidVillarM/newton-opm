(function () {
  'use strict';

  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const EFECTO = {
    mantiene: 'Cumple',
    llamado: 'Llamado de atención',
    baja: 'Baja de plan',
    baja_124: 'Baja de plan',
    baja_ausencia: 'Pasa a Estándar',
    asciende: 'Sube de plan',
    recupera: 'Recupera el plan',
    sin_datos: 'Sin datos todavía',
    sin_plan: 'Plan Estándar',
  };

  function cfg() {
    return window.NC_FICHA || {};
  }

  function apiRoot() {
    const raw = String(cfg().apiUrl || '/wp-json/conducta/v1');
    if (raw.indexOf('http') === 0) return raw.replace(/\/$/, '');
    return (window.location.origin + raw).replace(/\/$/, '');
  }

  async function api(path, opts) {
    opts = opts || {};
    const method = (opts.method || 'GET').toUpperCase();
    let url = path.indexOf('http') === 0 ? path : apiRoot() + path;
    if (method === 'GET') url += (url.indexOf('?') >= 0 ? '&' : '?') + 'nc_ts=' + Date.now();
    const headers = { 'X-WP-Nonce': cfg().nonce || '' };
    if (opts.body && !(opts.body instanceof FormData)) headers['Content-Type'] = 'application/json';
    const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', method: method, headers: headers, body: opts.body || null });
    const data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error((data && data.message) || 'No se pudo cargar la ficha.');
    return data;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function pct(v) {
    if (v === null || v === undefined || v === '') return '—';
    const n = Number(v);
    if (Number.isNaN(n)) return '—';
    return n.toLocaleString('es-PY', { maximumFractionDigits: 1 }) + '%';
  }

  function fecha(iso) {
    const p = String(iso || '').slice(0, 10).split('-');
    if (p.length < 3 || !p[0]) return '';
    return Number(p[2]) + ' ' + (MESES[Number(p[1]) - 1] || '') + ' ' + p[0];
  }

  function opcionesFecha(rows) {
    const fechas = {};
    (rows || []).forEach(function (r) {
      const f = String(r.fecha || '').slice(0, 10);
      if (f) fechas[f] = true;
    });
    return Object.keys(fechas).sort().reverse().map(function (f) {
      return '<option value="' + esc(f) + '">' + esc(fecha(f)) + '</option>';
    }).join('');
  }

  function mismaFecha(valor, elegida) {
    return !elegida || String(valor || '').slice(0, 10) === elegida;
  }

  function claseBanner(efecto) {
    if (efecto === 'mantiene' || efecto === 'asciende' || efecto === 'recupera') return 'ok';
    if (efecto === 'llamado') return 'warn';
    if (efecto === 'baja' || efecto === 'baja_124' || efecto === 'baja_ausencia') return 'bad';
    return '';
  }

  function meterClass(valor, minimo) {
    if (valor === null || valor === undefined || minimo === null || minimo === undefined) return '';
    return Number(valor) + 0.001 >= Number(minimo) ? 'ok' : 'bad';
  }

  function mount(el, data, opts) {
    opts = opts || {};
    el.innerHTML = '';
    const page = document.createElement('div');
    page.className = 'nf-page' + (opts.embed ? ' nf-embed' : '');
    el.appendChild(page);
    if (!data || data.vinculado === false) {
      page.appendChild(unlinked(data || {}, opts.onReload));
      return;
    }
    page.appendChild(hero(data));
    if (data.movimiento) page.appendChild(banner(data.movimiento.tipo === 'subio' ? 'ok' : 'bad', data.movimiento.tipo === 'subio' ? 'Subió de plan' : 'Bajó de plan', data.movimiento.texto));
    if (data.proximo) {
      page.appendChild(banner('warn', 'Cambio confirmado', 'Desde el ' + fecha(data.proximo.desde) + ' el plan será ' + data.proximo.etiqueta + '.'));
    }
    const proy = data.proyeccion;
    if ((proy && (proy.texto || (Array.isArray(proy.requisitos) && proy.requisitos.length))) || data.informe_pendiente) {
      page.appendChild(cortePanel(data, opts.onReload));
    }
    page.appendChild(cortes(data.cortes || []));
    page.appendChild(academico(data));
    const foot = document.createElement('p');
    foot.className = 'nf-foot';
    foot.textContent = 'La asistencia no cuenta una falta si la observación dice que está justificada. Un examen no rendido no entra como cero en el promedio, pero sí cuenta como inasistencia a exámenes. El plan solo cambia cuando administración confirma el corte.';
    page.appendChild(foot);
    animarFicha(page);
  }

  function unlinked(data, onReload) {
    const box = document.createElement('div');
    box.className = 'nf-gate';
    const sol = data.solicitud;
    let extra = '';
    if (sol && sol.estado === 'pendiente') {
      extra = '<p>Ya enviaste tu cédula' + (sol.alumno ? ' (' + esc(sol.alumno) + ')' : '') + '. Falta que administración apruebe el vínculo. Cuando lo haga, actualizá la página.</p>';
    } else if (sol && sol.estado === 'rechazada') {
      extra = '<p>La solicitud anterior no fue aprobada' + (sol.nota ? ': ' + esc(sol.nota) : '') + '. Podés volver a enviarla.</p>';
    } else {
      extra = '<p>Tu cuenta de Google todavía no está unida a tu ficha del OPM. Escribí tu cédula, la misma con la que estás inscripto.</p>';
    }
    box.innerHTML = '<p class="nf-kicker">Newton</p><h1>Tu ficha</h1>'
      + '<p class="nf-email">' + esc(data.email || cfg().email || '') + '</p>'
      + extra
      + '<form class="nf-field" id="nf-ci-form"><label for="nf-ci">Cédula</label><input id="nf-ci" name="ci" inputmode="numeric" autocomplete="off" required><button class="nf-btn" type="submit">Enviar para vincular</button></form><p class="nf-error" id="nf-ci-err"></p>';
    const form = box.querySelector('#nf-ci-form');
    form.onsubmit = function (ev) {
      ev.preventDefault();
      const btn = form.querySelector('button');
      const err = box.querySelector('#nf-ci-err');
      err.textContent = '';
      btn.disabled = true;
      api('/pdp/ficha/vincular', { method: 'POST', body: JSON.stringify({ ci: form.ci.value }) })
        .then(function () { if (onReload) return onReload(); })
        .catch(function (e) { err.textContent = e.message; btn.disabled = false; });
    };
    return box;
  }

  function selloPlan(codigo, etiqueta) {
    if (codigo === 'pdp_plus' || codigo === 'pdp_a' || codigo === 'pdp_b') {
      return '<span class="nf-sello ' + esc(codigo) + '"><b>' + esc(etiqueta) + '</b></span>';
    }
    return '<span class="nf-badge ' + esc(codigo || 'estandar') + '">' + esc(etiqueta || 'Plan Estándar') + '</span>';
  }

  function hero(data) {
    const a = data.alumno || {};
    const box = document.createElement('section');
    box.className = 'nf-portada';
    const inicial = (a.nombres || '?').charAt(0).toUpperCase();
    const foto = a.foto
      ? '<img class="nf-photo" alt="" src="' + esc(a.foto) + '">'
      : '<div class="nf-photo-fallback">' + esc(inicial) + '</div>';
    const plan = data.plan;
    const badge = plan
      ? selloPlan(plan.codigo, plan.etiqueta)
      : '<span class="nf-badge estandar">Plan Estándar</span>';
    const nuevo = plan && plan.alumno_nuevo ? '<span class="nf-badge sin_datos">Plan condicionado a los ciclos 1 y 2</span>' : '';
    const donde = [a.carrera].concat(a.cursos || [], a.grupos || []).filter(Boolean);
    if (a.subgrupo) donde.push('Subgrupo ' + a.subgrupo);
    const origen = a.foto_origen === 'administracion'
      ? 'Foto cargada por administración.'
      : (a.foto_origen === 'google' ? 'Foto de tu cuenta de Google.' : '');
    const umbral = plan && plan.umbrales
      ? '<p class="nf-photo-note">Tu plan pide ' + plan.umbrales.clases + '% de asistencia, ' + plan.umbrales.examenes + '% de exámenes rendidos, ' + plan.umbrales.promedio + '% de promedio y ' + plan.umbrales.simulacro + '% en simulacros y globales.</p>'
      : '';
    box.innerHTML = '<div class="nf-retrato">' + foto + '<div class="nf-retrato-sello">' + badge + '</div></div>'
      + '<p class="nf-kicker">Tu ficha</p>'
      + '<h1 class="nf-name">' + esc(a.nombres) + ' ' + esc(a.apellidos) + '</h1>'
      + '<p class="nf-meta">' + esc(donde.join(' · ') || 'Sin curso cargado') + '</p>'
      + (a.ci ? '<p class="nf-email">CI ' + esc(a.ci) + '</p>' : '')
      + (data.email ? '<p class="nf-email">' + esc(data.email) + '</p>' : '')
      + (nuevo ? '<div class="nf-badges">' + nuevo + '</div>' : '')
      + (origen ? '<p class="nf-photo-note">' + origen + '</p>' : '')
      + umbral
      + meters(data).outerHTML;
    return box;
  }

  function meters(data) {
    const r = data.resumen || {};
    const um = (data.plan && data.plan.umbrales) || {};
    const wrap = document.createElement('div');
    wrap.className = 'nf-marcador';
    const sim = /simulacro/i.test(r.origen || '');
    wrap.innerHTML = '<svg class="nf-ola" viewBox="0 0 400 28" preserveAspectRatio="none" aria-hidden="true"><path d="M0 16 C 50 0, 90 28, 140 14 S 230 0, 280 16 S 350 28, 400 10 L 400 28 L 0 28 Z"></path></svg>'
      + '<div class="nf-meters">'
      + meter(sim ? 'Asistencia a simulacros' : 'Asistencia a clases', r.clases, um.clases, r.origen)
      + meter(sim ? 'Simulacros rendidos' : 'Exámenes rendidos', r.examenes, um.examenes, r.origen)
      + meter(sim ? 'Promedio de simulacros' : 'Promedio', r.promedio, um.promedio, r.origen)
      + '</div>';
    return wrap;
  }

  function meter(label, valor, minimo, origen) {
    const cls = meterClass(valor, minimo);
    const n = valor === null || valor === undefined || valor === '' ? null : Number(valor);
    const ok = n !== null && !Number.isNaN(n);
    const width = ok ? Math.max(0, Math.min(100, n)) : 0;
    let piso = minimo != null ? 'Mínimo ' + minimo + '%' : '';
    if (origen) piso = piso ? piso + ' · ' + origen : origen;
    return '<article class="nf-meter"><span>' + esc(label) + '</span><b data-count="' + (ok ? n : '') + '">' + (ok ? '0%' : '—') + '</b><div class="nf-bar ' + cls + '"><i data-w="' + width + '"></i></div><small>' + esc(piso) + '</small></article>';
  }

  function animarFicha(page) {
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    page.querySelectorAll('[data-count]').forEach(function (el) {
      if (el.dataset.count === '') return;
      const target = Number(el.dataset.count);
      if (Number.isNaN(target)) return;
      if (reduce) {
        el.textContent = pct(target);
        return;
      }
      const start = performance.now();
      const dur = 1200;
      function tick(now) {
        const t = Math.min(1, (now - start) / dur);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = pct(target * eased);
        if (t < 1) requestAnimationFrame(tick);
        else el.textContent = pct(target);
      }
      requestAnimationFrame(tick);
    });
    requestAnimationFrame(function () {
      page.querySelectorAll('.nf-bar i').forEach(function (bar) {
        bar.style.width = (bar.dataset.w || '0') + '%';
      });
    });
  }

  function banner(kind, title, text) {
    const el = document.createElement('div');
    el.className = 'nf-banner ' + kind;
    el.innerHTML = '<strong>' + esc(title) + '</strong><span>' + esc(text) + '</span>';
    return el;
  }

  function cortePanel(data, onReload) {
    const proy = data.proyeccion || {};
    const inf = data.informe_pendiente;
    const sec = document.createElement('section');
    sec.className = 'nf-section nf-corte';
    const titulo = (proy.corte && proy.corte.nombre) || (inf && inf.corte_nombre) || 'Corte';
    const efecto = (inf && inf.efecto) || proy.efecto || '';
    const estado = inf
      ? (inf.estudiante_obs ? 'Cambio solicitado' : (EFECTO[efecto] || 'Informe emitido'))
      : (EFECTO[efecto] || 'Este ciclo');
    const fallas = (proy.requisitos || []).filter(function (r) { return r.ok === false; }).length;
    const resumen = fallas ? (fallas + (fallas === 1 ? ' requisito a revisar' : ' requisitos a revisar')) : estado;
    let rows = '';
    (proy.requisitos || []).forEach(function (r) {
      const mark = r.ok === false ? 'bad' : (r.ok === true ? 'ok' : '');
      const icon = r.ok === false ? '!' : (r.ok === true ? '✓' : '·');
      const valor = r.valor === null || r.valor === undefined ? '' : pct(r.valor);
      const min = r.minimo != null ? ' / ' + r.minimo + '%' : '';
      rows += '<div class="nf-req"><div class="nf-mark ' + mark + '">' + icon + '</div><div><strong>' + esc(r.etiqueta) + '</strong><p>' + esc(r.nota || '') + '</p></div><b>' + esc(valor + min) + '</b></div>';
    });
    sec.innerHTML = '<button type="button" class="nf-corte-toggle" aria-expanded="false">'
      + '<span><strong>' + esc(titulo) + '</strong><small>' + esc(resumen) + '</small></span>'
      + '<i aria-hidden="true">▾</i></button>'
      + '<div class="nf-corte-body" hidden></div>';
    const body = sec.querySelector('.nf-corte-body');
    if (proy.texto) body.appendChild(banner(claseBanner(efecto), EFECTO[efecto] || 'Este ciclo', proy.texto));
    if (rows) {
      const reqs = document.createElement('div');
      reqs.className = 'nf-reqs';
      reqs.innerHTML = rows;
      body.appendChild(reqs);
    }
    if (data.plan && data.plan.recuperable_etiqueta) {
      const p = document.createElement('p');
      p.className = 'nf-note';
      p.textContent = 'Podés recuperar ' + data.plan.recuperable_etiqueta + ' si cumplís ese plan durante dos ciclos seguidos.';
      body.appendChild(p);
    }
    if (inf) body.appendChild(informe(data, onReload));
    const toggle = sec.querySelector('.nf-corte-toggle');
    toggle.onclick = function () {
      const open = toggle.getAttribute('aria-expanded') === 'true';
      toggle.setAttribute('aria-expanded', open ? 'false' : 'true');
      body.hidden = open;
      sec.classList.toggle('abierto', !open);
    };
    return sec;
  }

  function informe(data, onReload) {
    const inf = data.informe_pendiente;
    const box = document.createElement('div');
    box.className = 'nf-informe';
    const revisionAbierta = inf.revision_abierta !== false;
    const ver = inf.estudiante_obs
      ? (data.propia
        ? 'Enviaste una solicitud de cambio. Administración todavía tiene que confirmar.'
        : 'El estudiante pidió un cambio.')
      : (data.propia
        ? (revisionAbierta
          ? 'Si ves un error en los datos, podés pedir un cambio hasta el día anterior al envío.'
          : 'El periodo de revisión ya cerró.')
        : '');
    box.appendChild(banner(claseBanner(inf.efecto), 'Informe del corte', inf.texto || ''));
    if (ver || inf.estudiante_obs) {
      const note = document.createElement('p');
      note.className = 'nf-note';
      note.textContent = ver + (inf.estudiante_obs ? ' ' + inf.estudiante_obs : '');
      box.appendChild(note);
    }
    if (data.propia && inf.estado !== 'confirmado' && inf.revision_abierta !== false && onReload) {
      const actions = document.createElement('div');
      actions.className = 'nf-actions';
      const no = document.createElement('button');
      no.className = 'nf-btn secondary';
      no.type = 'button';
      no.textContent = 'Solicitar cambios';
      const field = document.createElement('div');
      field.className = 'nf-field';
      field.hidden = true;
      field.innerHTML = '<label>Qué hay que cambiar</label><textarea id="nf-obs" rows="3"></textarea>';
      const err = document.createElement('p');
      err.className = 'nf-error';
      no.onclick = function () {
        if (field.hidden) { field.hidden = false; no.textContent = 'Enviar solicitud'; return; }
        enviar(field.querySelector('textarea').value);
      };
      function enviar(obs) {
        if (!String(obs || '').trim()) {
          err.textContent = 'Escribí qué cambio pedís.';
          return;
        }
        no.disabled = true;
        api('/pdp/reportes/' + inf.id + '/verificar', {
          method: 'POST',
          body: JSON.stringify({ observacion: obs }),
        }).then(function () { return onReload(); }).catch(function (e) {
          err.textContent = e.message;
          no.disabled = false;
        });
      }
      actions.appendChild(no);
      box.appendChild(actions);
      box.appendChild(field);
      box.appendChild(err);
    }
    return box;
  }

  function cortes(lista) {
    const sec = document.createElement('section');
    sec.className = 'nf-section';
    let html = '<h2>Cortes del año</h2><div class="nf-timeline">';
    lista.forEach(function (c) {
      let estado = c.estado ? (EFECTO[c.efecto] || c.estado) : (c.evalua ? 'Sin informe' : 'Sin corte');
      if (c.estado === 'emitido' || c.estado === 'verificado') {
        estado = (c.cambio ? 'Cambio solicitado · ' : 'Informe emitido · ') + estado;
      }
      if (c.estado === 'confirmado') estado = 'Confirmado · ' + estado;
      html += '<div class="nf-cycle' + (c.actual ? ' actual' : '') + (c.prueba ? ' prueba' : '') + '"><strong>' + esc(c.nombre) + '</strong><span>' + fecha(c.desde) + ' – ' + fecha(c.hasta) + '</span><span>' + esc(estado) + '</span></div>';
    });
    html += '</div>';
    sec.innerHTML = html;
    return sec;
  }

  function academico(data) {
    const sec = document.createElement('section');
    sec.className = 'nf-section';
    sec.innerHTML = '<h2>Detalle</h2><div class="nf-tabs"><button type="button" data-tab="puntajes" aria-selected="true">Puntajes</button><button type="button" data-tab="asistencia" aria-selected="false">Asistencia</button></div><div id="nf-acad"></div>';
    const host = sec.querySelector('#nf-acad');
    function show(tab) {
      sec.querySelectorAll('.nf-tabs button').forEach(function (b) {
        b.setAttribute('aria-selected', b.dataset.tab === tab ? 'true' : 'false');
      });
      host.innerHTML = '';
      host.appendChild(tab === 'asistencia' ? asistencia(data.asistencias || []) : puntajes(data));
    }
    sec.querySelector('.nf-tabs').onclick = function (ev) {
      const btn = ev.target.closest('button');
      if (btn) show(btn.dataset.tab);
    };
    show('puntajes');
    return sec;
  }

  function fmtNum(v) {
    const n = Number(v);
    if (Number.isNaN(n)) return '—';
    return n.toLocaleString('es-PY', { maximumFractionDigits: 1 });
  }

  function etiquetaClase(clase) {
    if (clase === 'simulacro') return 'Simulacro';
    if (clase === 'global') return 'Global';
    if (clase === 'sumativo') return 'Examen';
    return clase || 'Puntaje';
  }

  function totalGrupo(g) {
    let pts = 0;
    let max = 0;
    let nPts = 0;
    const pcts = [];
    (g.lineas || []).forEach(function (l) {
      if (l.puntaje !== null && l.puntaje !== undefined && l.puntaje !== '') {
        pts += Number(l.puntaje);
        nPts++;
        if (l.maximo) max += Number(l.maximo);
      }
      if (l.porcentaje !== null && l.porcentaje !== undefined && l.porcentaje !== '') pcts.push(Number(l.porcentaje));
    });
    let porcentaje = null;
    if (max > 0) porcentaje = Math.round((pts / max) * 1000) / 10;
    else if (pcts.length) porcentaje = Math.round((pcts.reduce(function (a, b) { return a + b; }, 0) / pcts.length) * 10) / 10;
    return { pts: nPts ? pts : null, max: max || null, porcentaje: porcentaje };
  }

  // Total del alumno, puesto, puntos de los tres primeros y de los puestos 40 al 45 (solo puntos, sin nombres).
  function filasResumen(g, res) {
    const tot = totalGrupo(g);
    const filas = [];
    if (tot.pts !== null) filas.push({ k: 'total', t: 'Total', v: fmtNum(tot.pts) + (tot.max ? ' / ' + fmtNum(tot.max) : ''), p: tot.porcentaje === null ? '' : pct(tot.porcentaje) });
    if (!res) return filas;
    const lista = function (a) { return a.map(fmtNum).join(' · '); };
    filas.push({ k: 'puesto', t: 'Puesto', v: res.puesto + ' / ' + res.rindieron });
    filas.push({ k: 'top', t: 'Top 3', v: lista(res.top3) });
    const hasta = 39 + res.corte.length;
    filas.push(res.corte.length
      ? { k: 'corte', t: 'Corte', n: hasta > 40 ? 'puestos 40 al ' + hasta : 'puesto 40', v: lista(res.corte) }
      : { k: 'corte', t: 'Corte', n: 'rindieron menos de 40', v: '—' });
    return filas;
  }

  function animarExamenes(rail) {
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    rail.querySelectorAll('[data-exam-count]').forEach(function (el) {
      if (el.dataset.examCount === '') return;
      const target = Number(el.dataset.examCount);
      if (Number.isNaN(target)) return;
      const kind = el.dataset.examKind;
      function paint(n) {
        el.textContent = kind === 'pct' ? pct(n) : fmtNum(n);
      }
      if (reduce) {
        paint(target);
        return;
      }
      const start = performance.now();
      const dur = 900;
      function tick(now) {
        const t = Math.min(1, (now - start) / dur);
        const eased = 1 - Math.pow(1 - t, 3);
        paint(Math.round(target * eased * 10) / 10);
        if (t < 1) requestAnimationFrame(tick);
        else paint(target);
      }
      paint(0);
      requestAnimationFrame(tick);
    });
  }

  function vistaPuntajes() {
    try { return sessionStorage.getItem('nf-vista-puntajes') === 'lista' ? 'lista' : 'tarjetas'; }
    catch (e) { return 'tarjetas'; }
  }

  function puntajes(data) {
    const wrap = document.createElement('div');
    const rows = data.puntajes || [];
    const materias = {};
    rows.forEach(function (r) { materias[r.materia] = true; });
    const opts = Object.keys(materias).sort().map(function (n) {
      return '<option value="' + esc(n) + '">' + esc(n) + '</option>';
    }).join('');
    let chips = '';
    (data.materias || []).forEach(function (m) {
      chips += '<span class="nf-chip">' + esc(m.nombre) + ' ' + pct(m.promedio) + '</span>';
    });
    const vista = vistaPuntajes();
    wrap.innerHTML = (chips ? '<div class="nf-chips">' + chips + '</div>' : '')
      + '<div class="nf-filters"><select id="nf-mat"><option value="">Todas las materias</option>' + opts + '</select>'
      + '<select id="nf-clase"><option value="">Todos los tipos</option><option value="sumativo">Exámenes</option><option value="global">Globales</option><option value="simulacro">Simulacros</option></select>'
      + '<select id="nf-fecha"><option value="">Todas las fechas</option>' + opcionesFecha(rows) + '</select>'
      + '<div class="nf-vista" role="group" aria-label="Vista de puntajes">'
      + '<button type="button" data-vista="tarjetas" aria-pressed="' + (vista === 'tarjetas' ? 'true' : 'false') + '">Tarjetas</button>'
      + '<button type="button" data-vista="lista" aria-pressed="' + (vista === 'lista' ? 'true' : 'false') + '">Lista</button>'
      + '</div></div>'
      + '<div id="nf-exams"></div>'
      + '<div class="nf-cambio" id="nf-cambio" hidden></div>'
      + '<div class="nf-cambio nf-preg" id="nf-preg" hidden></div>';
    const host = wrap.querySelector('#nf-exams');
    const panel = wrap.querySelector('#nf-cambio');
    const panelPreg = wrap.querySelector('#nf-preg');
    const preguntas = data.preguntas || {};
    // Estado de revisión de cada pregunta con pedidos de cambio (igual para todos los alumnos del examen).
    const revisiones = data.revisiones || {};
    const REV_TXT = { en_revision: 'En revisión', revisado: 'Revisado', confirmada: 'Revisada' };
    function revDe(examenId, n) { return (revisiones[examenId] || {})[n] || null; }
    // Clave que se muestra en una pregunta anulada por revisión: las correctas (p. ej. A/C) si eran varias, o Z.
    function claveRev(rev) {
      const r = rev && rev.resultado;
      return r && r.tipo === 'varias' && r.opciones && r.opciones.length ? r.opciones.join('/') : 'Z';
    }
    // Respuesta marcada en cada pregunta, con los colores de "Resultados de mi materia":
    // verde correcta, rojo incorrecta, gris en blanco o anulada.
    function abrirPreguntas(g, soloMateria) {
      const lista = (preguntas[g.examen_id] || []).filter(function (q) { return !soloMateria || q.materia === soloMateria; });
      const orden = [];
      const por = {};
      lista.forEach(function (q) {
        if (!por[q.materia]) { por[q.materia] = []; orden.push(q.materia); }
        por[q.materia].push(q);
      });
      orden.sort(function (a, b) {
        return Math.min.apply(null, por[a].map(function (q) { return q.n; })) - Math.min.apply(null, por[b].map(function (q) { return q.n; }));
      });
      const bloques = orden.map(function (m) {
        const qs = por[m];
        const ok = qs.filter(function (q) { return q.ok; }).length;
        const celdas = qs.map(function (q) {
          const estado = q.anulado ? 'gris' : (q.ok ? 'ok' : (q.marcada === '-' ? 'gris' : 'mal'));
          const rev = revDe(g.examen_id, q.n);
          const titulo = 'Pregunta ' + q.n + ': marcaste ' + (q.marcada === '-' ? 'nada' : (q.marcada === '*' ? 'más de una opción' : q.marcada))
            + (q.anulado ? ' · anulada (cuenta para todos)' : ' · correcta ' + q.clave) + (rev ? ' · ' + rev.texto : '');
          return '<div class="nf-q' + (rev ? ' rev-' + rev.estado : '') + '" title="' + esc(titulo) + '"><span class="nf-q-n">' + q.n + '</span>'
            + '<b class="nf-q-m ' + estado + '">' + (q.marcada === '-' ? '–' : esc(q.marcada)) + '</b>'
            + '<span class="nf-q-c">' + (q.anulado ? (rev ? esc(claveRev(rev)) : '—') : esc(q.clave)) + '</span>'
            + (rev ? '<span class="nf-q-rev ' + rev.estado + '">' + (rev.estado === 'en_revision' ? 'rev.' : (rev.estado === 'revisado' ? 'rvdo' : 'ok')) + '</span>' : '') + '</div>';
        }).join('');
        return '<div class="nf-q-bloque"><div class="nf-q-h"><strong>' + esc(m) + '</strong><span>' + ok + ' / ' + qs.length + ' correctas</span></div>'
          + '<div class="nf-q-grid">' + celdas + '</div></div>';
      }).join('');
      const revs = lista.map(function (q) { return revDe(g.examen_id, q.n); }).filter(Boolean)
        .sort(function (a, b) { return a.n - b.n; });
      const listaRev = revs.length ? '<div class="nf-q-bloque"><div class="nf-q-h"><strong>Revisiones</strong></div><ul class="nf-rev-lista">'
        + revs.map(function (r) {
          return '<li><b>Pregunta ' + r.n + '</b> <span class="nf-q-rev ' + r.estado + '">' + esc(REV_TXT[r.estado] || r.estado) + '</span> '
            + esc(r.texto.replace(/^(En revisión|Revisado|Revisada)[.:]\s*/, '')) + '</li>';
        }).join('') + '</ul></div>' : '';
      panelPreg.hidden = false;
      panelPreg.innerHTML = '<div class="nf-q-top"><div><strong>Respuestas por pregunta</strong>'
        + '<p class="nf-note">' + esc(g.examen) + ' · ' + fecha(g.fecha) + '</p></div>'
        + '<button class="nf-btn secondary" type="button" data-cerrar="1">Cerrar</button></div>'
        + '<p class="nf-q-ley">Arriba el número de pregunta, al medio lo que marcaste y abajo la respuesta correcta. '
        + '<span class="nf-q-m ok">correcta</span> <span class="nf-q-m mal">incorrecta</span> <span class="nf-q-m gris">– en blanco / anulada</span> · * = marcaste más de una</p>'
        + (revs.length ? '<p class="nf-q-ley"><span class="nf-q-rev en_revision">rev.</span> en revisión · <span class="nf-q-rev revisado">rvdo</span> revisado: la clave cambió · <span class="nf-q-rev confirmada">ok</span> revisada: se mantiene la clave · Z = anulada</p>' : '')
        + (bloques || '<p class="nf-note">No hay respuestas cargadas para este examen.</p>') + listaRev;
      panelPreg.querySelector('[data-cerrar]').onclick = function () { panelPreg.hidden = true; panelPreg.innerHTML = ''; };
      panelPreg.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    // Solicitar cambio, pregunta por pregunta: el alumno elige las preguntas (en el orden y con la materia
    // de su propio examen) y para cada una indica qué cambio pide.
    const OPCIONES = ['A', 'B', 'C', 'D'];
    const TIPOS = [
      ['otra', 'La respuesta correcta es otra'],
      ['ninguna', 'Ninguna respuesta es correcta: anular la pregunta'],
      ['varias', 'Hay más de una respuesta correcta: anular la pregunta'],
    ];
    function abrirCambio(g) {
      const lista = preguntas[g.examen_id] || [];
      const porN = {};
      const orden = [];
      const porMat = {};
      lista.forEach(function (q) {
        porN[q.n] = q;
        if (!porMat[q.materia]) { porMat[q.materia] = []; orden.push(q.materia); }
        porMat[q.materia].push(q);
      });
      orden.sort(function (a, b) { return porMat[a][0].n - porMat[b][0].n; });
      const elegidas = [];
      const pedidos = {};
      const bloques = orden.map(function (m) {
        const celdas = porMat[m].map(function (q) {
          const rv = revDe(g.examen_id, q.n);
          const tit = (q.anulado ? 'Pregunta ' + q.n + ': ya está anulada' : 'Pregunta ' + q.n + ': marcaste ' + (q.marcada === '-' ? 'nada' : q.marcada) + ' · correcta ' + q.clave) + (rv ? ' · ' + rv.texto : '');
          return '<button type="button" class="nf-sel-q" data-n="' + q.n + '" aria-pressed="false" title="' + esc(tit) + '"' + (q.anulado ? ' disabled' : '') + '>' + q.n + '</button>';
        }).join('');
        return '<div class="nf-q-bloque"><div class="nf-q-h"><strong>' + esc(m || 'Sin materia') + '</strong></div><div class="nf-q-grid">' + celdas + '</div></div>';
      }).join('');
      panel.hidden = false;
      panel.innerHTML = '<form class="nf-cambio-form">'
        + '<div class="nf-q-top"><div><strong>Solicitar cambio</strong>'
        + '<p class="nf-note">' + esc(g.examen) + ' · ' + fecha(g.fecha) + '</p></div>'
        + '<button class="nf-btn secondary" type="button" data-cerrar="1">Cancelar</button></div>'
        + '<p class="nf-q-ley">Tocá las preguntas en las que creés que la respuesta correcta está mal y, para cada una, elegí qué cambio pedís.</p>'
        + bloques
        + '<div class="nf-pedidos"></div>'
        + '<div class="nf-actions"><button class="nf-btn" type="submit" disabled>Enviar solicitud</button></div>'
        + '<p class="nf-error"></p></form>';
      const form = panel.querySelector('form');
      const host = form.querySelector('.nf-pedidos');
      const enviar = form.querySelector('[type="submit"]');
      const err = form.querySelector('.nf-error');
      function cerrar() { panel.hidden = true; panel.innerHTML = ''; }
      form.querySelector('[data-cerrar]').onclick = cerrar;
      function letras(n, tipo) {
        const q = porN[n];
        const p = pedidos[n];
        const multi = tipo === 'varias';
        return OPCIONES.map(function (o) {
          const off = tipo === 'otra' && o === q.clave;
          const on = p.opciones.indexOf(o) >= 0;
          return '<label class="nf-op' + (off ? ' off' : '') + '"><input type="' + (multi ? 'checkbox' : 'radio') + '" name="op-' + n + '" value="' + o + '"'
            + (on ? ' checked' : '') + (off ? ' disabled' : '') + '><span>' + o + '</span></label>';
        }).join('');
      }
      function pintar() {
        enviar.disabled = !elegidas.length;
        host.innerHTML = elegidas.map(function (n) {
          const q = porN[n];
          const p = pedidos[n];
          const tipos = TIPOS.map(function (t) {
            return '<option value="' + t[0] + '"' + (p.tipo === t[0] ? ' selected' : '') + '>' + esc(t[1]) + '</option>';
          }).join('');
          let ops = '';
          if (p.tipo === 'otra') ops = '<span class="nf-pedido-l">¿Cuál es la correcta?</span><div class="nf-ops">' + letras(n, 'otra') + '</div>';
          if (p.tipo === 'varias') ops = '<span class="nf-pedido-l">Marcá todas las correctas (dos o más)</span><div class="nf-ops">' + letras(n, 'varias') + '</div>';
          return '<div class="nf-pedido" data-n="' + n + '">'
            + '<div class="nf-pedido-h"><strong>Pregunta ' + n + '</strong><span>' + esc(q.materia) + ' · marcaste ' + (q.marcada === '-' ? 'nada' : esc(q.marcada)) + ' · correcta ' + esc(q.clave) + '</span>'
            + '<button type="button" class="nf-pedido-x" data-quitar="' + n + '" aria-label="Quitar pregunta ' + n + '">×</button></div>'
            + '<select data-tipo="' + n + '" aria-label="Qué cambio pedís en la pregunta ' + n + '"><option value="">Elegí qué cambio pedís…</option>' + tipos + '</select>'
            + ops
            + '<label class="nf-pedido-l" for="nf-motivo-' + n + '">Motivo: <span class="nf-opcional">(opcional)</span></label>'
            + '<textarea id="nf-motivo-' + n + '" data-motivo="' + n + '" rows="2" maxlength="500">' + esc(p.motivo) + '</textarea>'
            + '</div>';
        }).join('');
      }
      function alternar(n) {
        const i = elegidas.indexOf(n);
        if (i >= 0) { elegidas.splice(i, 1); delete pedidos[n]; }
        else { elegidas.push(n); elegidas.sort(function (a, b) { return a - b; }); pedidos[n] = { tipo: '', opciones: [], motivo: '' }; }
        const b = form.querySelector('.nf-sel-q[data-n="' + n + '"]');
        if (b) b.setAttribute('aria-pressed', i >= 0 ? 'false' : 'true');
        err.textContent = '';
        pintar();
      }
      form.addEventListener('click', function (ev) {
        const sel = ev.target.closest('.nf-sel-q');
        if (sel) { alternar(Number(sel.dataset.n)); return; }
        const x = ev.target.closest('[data-quitar]');
        if (x) alternar(Number(x.dataset.quitar));
      });
      form.addEventListener('change', function (ev) {
        const t = ev.target;
        err.textContent = '';
        if (t.dataset.tipo) {
          const n = Number(t.dataset.tipo);
          pedidos[n] = { tipo: t.value, opciones: [], motivo: pedidos[n].motivo };
          pintar();
          const sel = host.querySelector('[data-tipo="' + n + '"]');
          if (sel) sel.focus();
          return;
        }
        if (t.name && t.name.indexOf('op-') === 0) {
          const n = Number(t.name.slice(3));
          pedidos[n].opciones = Array.prototype.map.call(form.querySelectorAll('input[name="op-' + n + '"]:checked'), function (c) { return c.value; });
        }
      });
      form.addEventListener('input', function (ev) {
        const t = ev.target;
        if (t.dataset && t.dataset.motivo) pedidos[Number(t.dataset.motivo)].motivo = t.value;
      });
      function problema() {
        for (let i = 0; i < elegidas.length; i++) {
          const n = elegidas[i];
          const p = pedidos[n];
          if (!p.tipo) return 'Pregunta ' + n + ': elegí qué cambio pedís.';
          if (p.tipo === 'otra' && p.opciones.length !== 1) return 'Pregunta ' + n + ': elegí cuál es la respuesta correcta.';
          if (p.tipo === 'varias' && p.opciones.length < 2) return 'Pregunta ' + n + ': marcá al menos dos respuestas correctas.';
        }
        return elegidas.length ? '' : 'Elegí al menos una pregunta.';
      }
      form.onsubmit = function (ev) {
        ev.preventDefault();
        err.textContent = problema();
        if (err.textContent) return;
        enviar.disabled = true;
        api('/pdp/ficha/cambio', {
          method: 'POST',
          body: JSON.stringify({
            examen_id: g.examen_id,
            preguntas: elegidas.map(function (n) {
              return { n: n, tipo: pedidos[n].tipo, opciones: pedidos[n].tipo === 'ninguna' ? [] : pedidos[n].opciones, motivo: pedidos[n].motivo.trim() };
            }),
          }),
        }).then(function (res) {
          panel.innerHTML = '<p class="nf-note">' + esc(res.mensaje || 'Enviamos tu solicitud de cambio.') + '</p>';
        }).catch(function (e) {
          err.textContent = e.message;
          enviar.disabled = false;
        });
      };
      panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    function draw() {
      const mat = wrap.querySelector('#nf-mat').value;
      const clase = wrap.querySelector('#nf-clase').value;
      const dia = wrap.querySelector('#nf-fecha').value;
      const modo = vistaPuntajes();
      const filtered = rows.filter(function (r) {
        return (!mat || r.materia === mat) && (!clase || r.clase === clase) && mismaFecha(r.fecha, dia);
      });
      const groups = [];
      const index = {};
      filtered.forEach(function (r) {
        const k = r.fecha + '|' + r.examen_id;
        if (!index[k]) {
          index[k] = { examen_id: r.examen_id, fecha: r.fecha, examen: r.examen, clase: r.clase, lineas: [] };
          groups.push(index[k]);
        }
        index[k].lineas.push(r);
      });
      // Materias en el orden en que aparecen en el examen que recibió el alumno (primera pregunta de cada una);
      // sin respuestas por pregunta, queda el orden alfabético de siempre.
      groups.forEach(function (g) {
        const primera = {};
        (preguntas[g.examen_id] || []).forEach(function (q) {
          if (!(q.materia in primera) || q.n < primera[q.materia]) primera[q.materia] = q.n;
        });
        if (!Object.keys(primera).length) return;
        g.lineas.sort(function (a, b) {
          const pa = a.materia in primera ? primera[a.materia] : Infinity;
          const pb = b.materia in primera ? primera[b.materia] : Infinity;
          return pa - pb || String(a.materia).localeCompare(String(b.materia), 'es');
        });
      });
      if (!groups.length) {
        host.innerHTML = '<p class="nf-note">No hay puntajes cargados para este filtro.</p>';
        return;
      }
      const resumenes = data.resumen_examenes || {};
      const puedePedir = !!data.propia;
      const cards = groups.map(function (g, i) {
        const tot = totalGrupo(g);
        const grande = tot.pts !== null ? fmtNum(tot.pts) : (tot.porcentaje !== null ? pct(tot.porcentaje) : '—');
        const bajo = tot.max ? 'de ' + fmtNum(tot.max) + ' puntos' : (tot.pts !== null ? 'puntos' : 'promedio');
        const porc = tot.porcentaje !== null && tot.pts !== null ? '<span class="nf-exam-pct">' + pct(tot.porcentaje) + '</span>' : '';
        const verResp = (preguntas[g.examen_id] || []).length ? '<button type="button" class="nf-exam-cambio nf-exam-resp" data-resp="' + i + '">Ver respuestas por pregunta</button>' : '';
        const pedir = verResp + (puedePedir && (preguntas[g.examen_id] || []).length ? '<button type="button" class="nf-exam-cambio" data-i="' + i + '">Solicitar cambio</button>' : '');
        const resumen = mat ? [] : filasResumen(g, resumenes[g.examen_id]);
        if (modo === 'lista') {
          const lineas = g.lineas.map(function (l) {
            const txt = l.porcentaje === null ? (fmtNum(l.puntaje) + (l.maximo ? ' / ' + fmtNum(l.maximo) : '')) : (fmtNum(l.puntaje) + (l.maximo ? ' / ' + fmtNum(l.maximo) : '') + ' · ' + pct(l.porcentaje));
            return '<tr><td>' + esc(l.materia) + '</td><td>' + esc(txt) + '</td></tr>';
          }).join('') + resumen.map(function (f) {
            return '<tr class="nf-res nf-res-' + f.k + '"><td>' + f.t + (f.n ? ' <small>' + f.n + '</small>' : '') + '</td><td>' + esc(f.v) + (f.p ? ' · ' + f.p : '') + '</td></tr>';
          }).join('');
          return '<article class="nf-exam nf-lista"><div class="nf-exam-h"><div><strong>' + esc(g.examen) + '</strong><span class="nf-exam-clase">' + esc(etiquetaClase(g.clase)) + '</span></div><span>' + fecha(g.fecha) + '</span></div><table class="nf-lines">' + lineas + '</table>' + pedir + '</article>';
        }
        const lineas = g.lineas.map(function (l) {
          const pts = l.maximo ? (fmtNum(l.puntaje) + ' / ' + fmtNum(l.maximo)) : fmtNum(l.puntaje);
          const extra = l.porcentaje === null ? '' : '<small>' + pct(l.porcentaje) + '</small>';
          return '<div class="nf-exam-line"><span>' + esc(l.materia) + '</span><b>' + esc(pts) + extra + '</b></div>';
        }).join('') + (resumen.length ? '<div class="nf-exam-res">' + resumen.map(function (f) {
          return '<div class="nf-exam-line nf-res-' + f.k + '"><span>' + f.t + (f.n ? '<small>' + f.n + '</small>' : '') + '</span><b>' + esc(f.v) + (f.p ? '<small>' + f.p + '</small>' : '') + '</b></div>';
        }).join('') + '</div>' : '');
        return '<article class="nf-exam" tabindex="0" role="button" aria-pressed="false" aria-label="' + esc(g.examen) + '. Tocá para ver el detalle.">'
          + '<div class="nf-flip">'
          + '<div class="nf-flip-face nf-flip-front">'
          + '<div class="nf-exam-top"><span class="nf-exam-kicker">' + esc(etiquetaClase(g.clase)) + '</span><span class="nf-exam-date">' + fecha(g.fecha) + '</span></div>'
          + '<div class="nf-exam-core">'
          + '<b class="nf-exam-total" data-exam-count="' + (tot.pts !== null ? tot.pts : (tot.porcentaje !== null ? tot.porcentaje : '')) + '" data-exam-kind="' + (tot.pts !== null ? 'pts' : 'pct') + '">' + esc(grande) + '</b>'
          + '<span class="nf-exam-max">' + esc(bajo) + '</span>'
          + porc
          + '</div>'
          + '<strong class="nf-exam-name">' + esc(g.examen) + '</strong>'
          + '<span class="nf-exam-tap">Tocá para ver el detalle</span>'
          + '</div>'
          + '<div class="nf-flip-face nf-flip-back">'
          + '<div class="nf-exam-back-h"><strong>' + esc(g.examen) + '</strong><span>' + esc(grande) + (tot.max ? ' / ' + fmtNum(tot.max) : '') + '</span></div>'
          + '<div class="nf-exam-lines">' + lineas + '</div>'
          + pedir
          + '<span class="nf-exam-tap">Tocá para volver</span>'
          + '</div></div></article>';
      }).join('');
      const varios = groups.length > 1;
      host.innerHTML = (varios
        ? '<div class="nf-exam-nav"><button type="button" data-dir="-1" aria-label="Examen anterior">‹</button><span id="nf-exam-pos">1 de ' + groups.length + '</span><button type="button" data-dir="1" aria-label="Examen siguiente">›</button></div>'
        : '')
        + '<div class="nf-exam-rail' + (modo === 'lista' ? ' nf-rail-lista' : '') + '" id="nf-rail">' + cards + '</div>'
        + '<p class="nf-exam-hint">' + (varios ? 'Deslizá para otro examen. ' : '') + (modo === 'lista' ? '' : 'Tocá la tarjeta para ver las materias.') + '</p>';
      const rail = host.querySelector('#nf-rail');
      if (!rail) return;
      if (modo !== 'lista') animarExamenes(rail);
      rail.addEventListener('click', function (ev) {
        const pedir = ev.target.closest('.nf-exam-cambio');
        if (pedir) {
          ev.preventDefault();
          ev.stopPropagation();
          if (pedir.dataset.resp !== undefined) abrirPreguntas(groups[Number(pedir.dataset.resp)], mat);
          else abrirCambio(groups[Number(pedir.dataset.i)]);
        }
      });
      if (modo === 'lista') {
        bindRail(host, rail);
        return;
      }
      let startX = 0;
      let startY = 0;
      let moved = false;
      rail.addEventListener('pointerdown', function (ev) {
        startX = ev.clientX;
        startY = ev.clientY;
        moved = false;
      });
      rail.addEventListener('pointermove', function (ev) {
        if (Math.abs(ev.clientX - startX) > 10 || Math.abs(ev.clientY - startY) > 10) moved = true;
      });
      function girar(card) {
        if (!card) return;
        const on = card.classList.toggle('girada');
        card.setAttribute('aria-pressed', on ? 'true' : 'false');
        card.classList.add('girando');
        window.clearTimeout(card._giro);
        card._giro = window.setTimeout(function () { card.classList.remove('girando'); }, 680);
      }
      rail.addEventListener('click', function (ev) {
        if (moved || ev.target.closest('.nf-exam-cambio')) return;
        girar(ev.target.closest('.nf-exam'));
      });
      rail.addEventListener('keydown', function (ev) {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        if (ev.target.closest('.nf-exam-cambio')) return;
        const card = ev.target.closest('.nf-exam');
        if (!card) return;
        ev.preventDefault();
        girar(card);
      });
      bindRail(host, rail);
    }
    function bindRail(hostEl, rail) {
      const pos = hostEl.querySelector('#nf-exam-pos');
      const nav = hostEl.querySelector('.nf-exam-nav');
      if (!pos || !nav) return;
      function indice() {
        const items = rail.querySelectorAll('.nf-exam');
        const medio = rail.scrollLeft + rail.clientWidth / 2;
        let mejor = 0;
        let dist = Infinity;
        items.forEach(function (item, i) {
          const centro = item.offsetLeft + item.offsetWidth / 2;
          const d = Math.abs(centro - medio);
          if (d < dist) { dist = d; mejor = i; }
        });
        return mejor;
      }
      function ir(i) {
        const items = rail.querySelectorAll('.nf-exam');
        const n = items.length;
        const destino = Math.max(0, Math.min(n - 1, i));
        const item = items[destino];
        const left = item.offsetLeft - (rail.clientWidth - item.offsetWidth) / 2;
        rail.scrollTo({ left: left, behavior: 'smooth' });
      }
      function sync() {
        pos.textContent = (indice() + 1) + ' de ' + rail.querySelectorAll('.nf-exam').length;
      }
      rail.addEventListener('scroll', sync, { passive: true });
      nav.onclick = function (ev) {
        const btn = ev.target.closest('button');
        if (!btn) return;
        ir(indice() + Number(btn.dataset.dir));
      };
    }
    wrap.querySelector('#nf-mat').onchange = draw;
    wrap.querySelector('#nf-clase').onchange = draw;
    wrap.querySelector('#nf-fecha').onchange = draw;
    wrap.querySelector('.nf-vista').onclick = function (ev) {
      const btn = ev.target.closest('button');
      if (!btn) return;
      try { sessionStorage.setItem('nf-vista-puntajes', btn.dataset.vista); } catch (e) {}
      wrap.querySelectorAll('.nf-vista button').forEach(function (b) {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
      });
      draw();
    };
    draw();
    return wrap;
  }

  function asistencia(rows) {
    const wrap = document.createElement('div');
    const materias = {};
    rows.forEach(function (r) { materias[r.materia] = true; });
    const opts = Object.keys(materias).sort().map(function (n) {
      return '<option value="' + esc(n) + '">' + esc(n) + '</option>';
    }).join('');
    wrap.innerHTML = '<div class="nf-filters"><select id="nf-amat"><option value="">Todas las materias</option>' + opts + '</select>'
      + '<select id="nf-atipo"><option value="">Clases y simulacros</option><option value="clase">Solo clases</option><option value="simulacro">Solo simulacros</option></select>'
      + '<select id="nf-aest"><option value="">Todas</option><option value="1">Presentes</option><option value="0">Ausentes</option></select>'
      + '<select id="nf-afecha"><option value="">Todas las fechas</option>' + opcionesFecha(rows) + '</select></div><div id="nf-alist"></div>';
    const host = wrap.querySelector('#nf-alist');
    function draw() {
      const mat = wrap.querySelector('#nf-amat').value;
      const tipo = wrap.querySelector('#nf-atipo').value;
      const est = wrap.querySelector('#nf-aest').value;
      const dia = wrap.querySelector('#nf-afecha').value;
      const filtered = rows.filter(function (r) {
        if (tipo === 'clase' && r.es_simulacro) return false;
        if (tipo === 'simulacro' && !r.es_simulacro) return false;
        if (mat && r.materia !== mat) return false;
        if (est !== '' && String(r.asistio) !== est) return false;
        if (!mismaFecha(r.fecha, dia)) return false;
        return true;
      });
      if (!filtered.length) {
        host.innerHTML = '<p class="nf-note">No hay asistencias para este filtro.</p>';
        return;
      }
      host.innerHTML = filtered.map(function (r) {
        const estado = r.asistio ? '<span class="nf-presente">Presente</span>' : '<span class="nf-ausente">Ausente</span>';
        const extra = [r.es_simulacro ? 'Simulacro' : '', r.hora, r.observacion].filter(Boolean).join(' · ');
        return '<div class="nf-row"><div><strong>' + esc(r.materia) + '</strong><div class="nf-note">' + fecha(r.fecha) + (extra ? ' · ' + esc(extra) : '') + '</div></div>' + estado + '</div>';
      }).join('');
    }
    wrap.querySelector('#nf-amat').onchange = draw;
    wrap.querySelector('#nf-atipo').onchange = draw;
    wrap.querySelector('#nf-aest').onchange = draw;
    wrap.querySelector('#nf-afecha').onchange = draw;
    draw();
    return wrap;
  }

  async function boot() {
    const root = document.getElementById('nf-root');
    if (!root) return;
    root.innerHTML = '<div class="nf-page"><p class="nf-note">Cargando tu ficha…</p></div>';
    try {
      const data = await api('/pdp/ficha');
      mount(root, data, { onReload: boot });
    } catch (e) {
      root.innerHTML = '<div class="nf-page"><div class="nf-gate"><h1>No se pudo abrir la ficha</h1><p>' + esc(e.message) + '</p></div></div>';
    }
  }

  window.NC_Ficha = { mount: mount };
  if (document.getElementById('nf-root')) boot();
})();
