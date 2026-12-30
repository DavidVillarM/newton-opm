(function () {
  'use strict';

  // Fojas de una cursada, dentro de Administrador > Año de cursada: crear el borrador y revisar los casos dudosos.
  // Datos: /fojas/{año} (ver class-nc-fojas.php).

  const API = (String(window.NC_APP && window.NC_APP.apiUrl || '').startsWith('http'))
    ? String(window.NC_APP.apiUrl || '').replace(/\/$/, '')
    : (window.location.origin + String(window.NC_APP && window.NC_APP.apiUrl || '')).replace(/\/$/, '');
  const nonce = (window.NC_APP && window.NC_APP.nonce) || '';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  const fecha = ymd => String(ymd || '').split('-').reverse().join('/');
  const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);

  async function api(path, body) {
    const r = await fetch(API + path, {
      method: body ? 'POST' : 'GET', credentials: 'same-origin',
      headers: { 'X-WP-Nonce': nonce, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error((j && j.message) || 'Error ' + r.status);
    return j;
  }

  const VISTAS = [
    ['pendientes', 'Por revisar'], ['pocas_listas', 'Pocas listas'], ['sin_grupo', 'Sin grupo'],
    ['sin_asistencia', 'Sin asistencia'], ['excluidas', 'Excluidas'], ['todas', 'Todas'],
  ];

  function montar(cont, anio) {
    const est = { ver: 'pendientes', buscar: '', pagina: 1 };
    let datos = null;
    let grupos = [];
    cont.innerHTML = `<h4 style="margin:0 0 8px">Fojas ${anio}</h4><div data-c><p style="color:#666">Cargando…</p></div>`;
    const c = cont.querySelector('[data-c]');

    const consulta = () => `?ver=${est.ver}&pagina=${est.pagina}&buscar=${encodeURIComponent(est.buscar)}`;

    async function hacer(fn) {
      c.querySelectorAll('button,select').forEach(b => { b.disabled = true; });
      try {
        datos = await fn();
        est.pagina = datos.pagina || 1;
        pintar();
      } catch (e) {
        if (datos) pintar();
        const p = document.createElement('p');
        p.style.color = '#b00020';
        p.textContent = 'Error: ' + e.message;
        c.prepend(p);
      }
    }
    const cargar = () => hacer(() => api(`/fojas/${anio}${consulta()}`));
    const enviar = (path, body) => hacer(() => api(`/fojas/${anio}${path}${consulta()}`, body));

    function avisoFechas() {
      if (!datos.sin_cursada.length) return '';
      return `<div style="background:#fff7ed;border:1px solid #fdba74;border-radius:8px;padding:10px 12px;margin-bottom:12px">
        <strong>Hay listas de asistencia fuera de toda cursada.</strong> No entran en ninguna foja hasta corregir las fechas de su curso:
        <ul style="margin:6px 0 0 18px">${datos.sin_cursada.map(s => `<li>${esc(s.curso)}: ${plural(s.listas, 'lista', 'listas')}, del ${fecha(s.desde)} al ${fecha(s.hasta)}</li>`).join('')}</ul></div>`;
    }

    function btn(txt, attrs, activo) {
      return `<button type="button" class="nc-btn small${activo ? '' : ' secondary'}" ${attrs}>${esc(txt)}</button>`;
    }

    function filaGrupo(f, g) {
      const cuando = g.listas ? `${fecha(g.desde)} al ${fecha(g.hasta)}, ${plural(g.listas, 'lista', 'listas')}` : 'sin listas';
      const quien = `<strong style="${g.decision === 'no' ? 'text-decoration:line-through' : ''}">${esc(g.grupo)}</strong>${g.curso ? ' · ' + esc(g.curso) : ''}
        <span style="color:#666">(${cuando}${g.manual ? ', agregado a mano' : ''})</span>`;
      const acc = g.dudoso
        ? btn('Pertenece', `data-g="${g.grupo_id}" data-d="si"`, g.decision === 'si') + ' ' + btn('Fue invitado', `data-g="${g.grupo_id}" data-d="no"`, g.decision === 'no')
        : (g.manual ? btn('Quitar', `data-quitar="${g.grupo_id}"`) : '');
      return `<div style="margin-bottom:6px">${quien}${acc ? '<div style="margin-top:4px">' + acc + '</div>' : ''}</div>`;
    }

    function fila(f) {
      const pct = f.clases ? Math.round(1000 * f.presentes / f.clases) / 10 + '%' : '-';
      const dudosa = f.sin_grupo || f.sin_asistencia || f.decision;
      const motivos = [f.sin_grupo ? 'Sin grupo' : '', f.sin_asistencia ? 'Sin asistencia' : ''].filter(Boolean).join(' · ');
      return `<tr data-id="${f.id}">
        <td>${esc(f.apellidos)}, ${esc(f.nombres)}${f.activo ? '' : ' <span style="color:#b45309">(inactivo)</span>'}<br><span style="color:#666">${esc(f.ci)}</span></td>
        <td>${esc(f.curso || '-')}<br><span style="color:#666">${esc([f.carrera, f.subgrupo].filter(Boolean).join(' · '))}</span></td>
        <td>${f.grupos.map(g => filaGrupo(f, g)).join('')}
          <select data-agregar aria-label="Agregar grupo a ${esc(f.apellidos)}"><option value="">+ Agregar grupo</option>${grupos.map(g => `<option value="${g.id}">${esc(g.nombre)}</option>`).join('')}</select></td>
        <td>${f.presentes}/${f.clases}<br><span style="color:#666">${pct}</span></td>
        <td>${motivos ? `<div style="margin-bottom:4px">${motivos}</div>` : ''}${dudosa
          ? btn('Incluir', 'data-f="incluida"', f.decision === 'incluida') + ' ' + btn('Excluir', 'data-f="excluida"', f.decision === 'excluida') : ''}</td>
      </tr>`;
    }

    function pintar() {
      if (!datos.creadas) {
        c.innerHTML = avisoFechas() + `<p style="margin:0 0 10px">Todavía no hay fojas ${anio}. Se crean en borrador, con el curso, la carrera y los grupos de cada alumno según sus datos y su asistencia. No cambia nada en los alumnos ni en la asistencia.</p>
          <button type="button" class="nc-btn" data-crear>Crear fojas ${anio} en borrador</button>`;
      } else {
        const r = datos.resumen;
        const opciones = { pocas_listas: [['si', 'Todos pertenecen'], ['no', 'Todos fueron invitados']] }[est.ver]
          || (['sin_grupo', 'sin_asistencia'].includes(est.ver) ? [['incluida', 'Incluir todos'], ['excluida', 'Excluir todos']] : []);
        c.innerHTML = avisoFechas() + `
          <p style="margin:0 0 10px"><strong>${plural(r.todas, 'foja', 'fojas')} en borrador</strong>, ${r.pendientes ? r.pendientes + ' por revisar' : 'nada por revisar'}. Calculadas el ${fecha(datos.calculada.slice(0, 10))} a las ${datos.calculada.slice(11, 16)}.
            <button type="button" class="nc-btn secondary small" data-crear>Volver a calcular</button><br>
            <span style="color:#666">Volver a calcular conserva lo que ya revisaste. «Pocas listas» son los alumnos con menos de ${datos.min_listas} listas en un grupo que no es el suyo.</span></p>
          <div class="nc-row" style="gap:8px;margin-bottom:10px">${VISTAS.map(([k, t]) => `<button type="button" class="nc-tab" data-ver="${k}" data-active="${k === est.ver ? 1 : 0}">${t} (${r[k]})</button>`).join('')}</div>
          <div class="nc-row" style="gap:8px;margin-bottom:10px;align-items:center">
            <input type="search" data-buscar placeholder="CI, nombre o apellido" value="${esc(est.buscar)}" aria-label="Buscar en las fojas" />
            ${btn('Buscar', 'data-ir')}
            ${datos.total ? opciones.map(([d, t]) => btn(`${t} (${datos.total})`, `data-todos="${d}"`)).join(' ') : ''}</div>
          ${datos.items.length ? `<div style="overflow:auto"><table><thead><tr><th>Alumno</th><th>Curso y carrera</th><th>Grupos</th><th>Asistencia</th><th>Foja</th></tr></thead>
            <tbody>${datos.items.map(fila).join('')}</tbody></table></div>` : '<p style="color:#666">No hay fojas en esta vista.</p>'}
          ${datos.paginas > 1 ? `<div class="nc-row" style="gap:8px;margin-top:10px;align-items:center">${btn('Anterior', 'data-pag="-1"' + (datos.pagina <= 1 ? ' disabled' : ''))}
            <span>Página ${datos.pagina} de ${datos.paginas}</span>${btn('Siguiente', 'data-pag="1"' + (datos.pagina >= datos.paginas ? ' disabled' : ''))}</div>` : ''}`;
      }
      const on = (sel, ev, fn) => c.querySelectorAll(sel).forEach(x => { x[ev] = () => fn(x); });
      const foja = x => '/alumno/' + x.closest('tr').dataset.id;
      const buscar = () => { est.buscar = c.querySelector('[data-buscar]').value.trim(); est.pagina = 1; cargar(); };
      on('[data-crear]', 'onclick', () => enviar('/crear', {}));
      on('[data-ver]', 'onclick', x => { est.ver = x.dataset.ver; est.pagina = 1; cargar(); });
      on('[data-ir]', 'onclick', buscar);
      const inp = c.querySelector('[data-buscar]');
      if (inp) inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); buscar(); } };
      on('[data-pag]', 'onclick', x => { est.pagina += Number(x.dataset.pag); cargar(); });
      // Volver a tocar el botón elegido lo deja sin resolver.
      on('[data-g]', 'onclick', x => {
        const g = datos.items.find(f => String(f.id) === x.closest('tr').dataset.id).grupos.find(y => String(y.grupo_id) === x.dataset.g);
        enviar(foja(x), { grupo_id: g.grupo_id, decision: g.decision === x.dataset.d ? null : x.dataset.d });
      });
      on('[data-f]', 'onclick', x => {
        const f = datos.items.find(y => String(y.id) === x.closest('tr').dataset.id);
        enviar(foja(x), { decision: f.decision === x.dataset.f ? null : x.dataset.f });
      });
      on('[data-agregar]', 'onchange', x => { if (x.value) enviar(foja(x), { agregar_grupo_id: Number(x.value) }); });
      on('[data-quitar]', 'onclick', x => enviar(foja(x), { quitar_grupo_id: Number(x.dataset.quitar) }));
      on('[data-todos]', 'onclick', x => {
        if (window.confirm(`${x.textContent.trim()}: se aplica a todos los alumnos de esta vista, no solo a esta página. ¿Seguir?`)) {
          enviar('/revisar', { motivo: est.ver, buscar: est.buscar, decision: x.dataset.todos });
        }
      });
    }

    api('/aulas').then(r => { grupos = Array.isArray(r) ? r : (r.items || []); }).catch(() => {}).then(cargar);
  }

  window.NC_Fojas = { montar };
})();
