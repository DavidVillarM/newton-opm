(function () {
  'use strict';

  const API = (String(window.NC_APP && window.NC_APP.apiUrl || '').startsWith('http'))
    ? String(window.NC_APP.apiUrl || '').replace(/\/$/, '')
    : (window.location.origin + String(window.NC_APP && window.NC_APP.apiUrl || '')).replace(/\/$/, '');
  const nonce = (window.NC_APP && window.NC_APP.nonce) || '';

  async function api(path, opts = {}) {
    const method = (opts.method || 'GET').toUpperCase();
    let url = path.startsWith('http') ? path : API + path;
    if (method === 'GET') url += (url.includes('?') ? '&' : '?') + 'nc_ts=' + Date.now();
    const headers = { 'X-WP-Nonce': nonce, ...(opts.headers || {}) };
    if (!('Content-Type' in headers) && opts.body && !(opts.body instanceof FormData))
      headers['Content-Type'] = 'application/json';
    const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...opts, headers });
    const ct = res.headers.get('content-type') || '';
    let data;
    if (ct.includes('application/json')) {
      try {
        data = await res.json();
      } catch (e) {
        const text = await res.text().catch(() => '');
        throw new Error(`Error al parsear respuesta JSON: ${text.substring(0, 200)}`);
      }
    } else {
      data = await res.text();
    }
    if (!res.ok) {
      // Si recibimos HTML en lugar de JSON, es un error crítico de WordPress
      if (typeof data === 'string' && data.includes('<!DOCTYPE') && data.includes('error crítico')) {
        throw new Error('Error crítico en el servidor. Por favor, revisa los logs de WordPress.');
      }
      throw new Error((data && data.message) || (typeof data === 'string' ? data.substring(0, 200) : res.statusText));
    }
    return data;
  }

  /**
   * Evita doble envío: deshabilita el botón mientras se ejecuta la acción asíncrona.
   * @param {HTMLButtonElement} button - Botón a bloquear
   * @param {() => Promise<void>} asyncFn - Función async a ejecutar
   * @param {{ loadingText?: string }} options - loadingText: texto mientras carga (ej. "Guardando...")
   */
  function withButtonLock(button, asyncFn, options = {}) {
    const loadingText = options.loadingText != null ? options.loadingText : null;
    return async function lockedHandler(e) {
      if (button.disabled || button.getAttribute('aria-busy') === 'true') return;
      const originalText = button.textContent;
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      if (loadingText != null) button.textContent = loadingText;
      button.classList.add('nc-loading');
      try {
        await Promise.resolve(asyncFn(e));
      } finally {
        button.disabled = false;
        button.removeAttribute('aria-busy');
        if (loadingText != null) button.textContent = originalText;
        button.classList.remove('nc-loading');
      }
    };
  }

  /** Exportar archivo vía fetch (misma sesión/nonce) para evitar 401 al abrir en nueva pestaña */
  async function exportAlumnoFile(alumnoId, format) {
    const url = API + '/alumnos/' + alumnoId + '/export/' + format + '?nc_ts=' + Date.now();
    const headers = { 'X-WP-Nonce': nonce };
    const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers });
    if (!res.ok) {
      const err = await res.text().catch(() => '');
      let msg = 'No tienes permisos para exportar.';
      try {
        const j = JSON.parse(err);
        if (j && j.message) msg = j.message;
      } catch (_) {}
      throw new Error(msg);
    }
    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="?([^";\n]+)"?/);
    const defaultName = format === 'csv' ? 'rendimiento_' + alumnoId + '.csv' : 'rendimiento_' + alumnoId + '.pdf';
    const fileName = (match && match[1]) ? match[1].trim() : defaultName;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  /** Exportar historial de ASISTENCIA del alumno (CSV/PDF) desde el modal Editar/Ver Alumno */
  async function exportAlumnoAsistenciaFile(alumnoId, format, fechaDesde, fechaHasta) {
    const baseUrl = API || ((window.NC_APP && window.NC_APP.apiUrl)
      ? (String(window.NC_APP.apiUrl).startsWith('http')
          ? String(window.NC_APP.apiUrl)
          : (window.location.origin + String(window.NC_APP.apiUrl)))
          .replace(/\/$/, '')
      : window.location.origin + '/wp-json/conducta/v1');
    let url = baseUrl + '/asistencia/alumno/' + alumnoId + '/export/' + format + '?nc_ts=' + Date.now();
    if (fechaDesde) url += '&fecha_desde=' + encodeURIComponent(fechaDesde);
    if (fechaHasta) url += '&fecha_hasta=' + encodeURIComponent(fechaHasta);
    try {
      const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { 'X-WP-Nonce': nonce } });
      if (!res.ok) {
        const err = await res.text().catch(() => '');
        let msg = 'Error al exportar.';
        try {
          const j = JSON.parse(err);
          if (j && j.message) msg = j.message;
        } catch (_) {}
        // Si hay problema con fetch (por permisos o cabeceras), abrimos en nueva pestaña como fallback
        window.open(url, '_blank');
        throw new Error(msg);
      }
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="?([^";\n]+)"?/);
      const defaultName = format === 'csv' ? 'asistencia-alumno-' + alumnoId + '.csv' : 'asistencia-alumno-' + alumnoId + '.pdf';
      const fileName = (match && match[1]) ? match[1].trim() : defaultName;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) {
      // Si el error viene de red / CORS / etc., intentamos igualmente abrir en nueva pestaña
      try { window.open(url, '_blank'); } catch (_) {}
      if (e && e.message) throw e;
      throw new Error('Error al exportar.');
    }
  }

  function el(tag, attrs, html) {
    const e = document.createElement(tag);
    if (attrs) for (const k in attrs) e.setAttribute(k, String(attrs[k]));
    if (html !== undefined) e.innerHTML = html;
    return e;
  }
  function escapeHtml(s) {
    if (s == null) return '';
    const d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
  }

  /** Fecha YYYY-MM-DD en zona horaria local (evita desfase de toISOString/UTC). */
  function localDateYMD(d) {
    const x = d instanceof Date ? d : new Date();
    const yyyy = x.getFullYear();
    const mm = String(x.getMonth() + 1).padStart(2, '0');
    const dd = String(x.getDate()).padStart(2, '0');
    return yyyy + '-' + mm + '-' + dd;
  }

  function defaultAsisDateRange(monthsBack) {
    const to = new Date();
    const from = new Date();
    from.setMonth(from.getMonth() - (monthsBack || 24));
    return { from: localDateYMD(from), to: localDateYMD(to) };
  }

  function parseSesionesItems(res) {
    if (Array.isArray(res)) return res;
    if (res && Array.isArray(res.items)) return res.items;
    if (res && res.data && Array.isArray(res.data.items)) return res.data.items;
    return [];
  }

  function buildSesionesQuery(opts) {
    const parts = [];
    if (opts.fecha_desde) parts.push('fecha_desde=' + encodeURIComponent(opts.fecha_desde));
    if (opts.fecha_hasta) parts.push('fecha_hasta=' + encodeURIComponent(opts.fecha_hasta));
    if (opts.materia_id) parts.push('materia_id=' + encodeURIComponent(opts.materia_id));
    if (opts.materia_ids && opts.materia_ids.length) parts.push('materia_ids=' + encodeURIComponent(opts.materia_ids.join(',')));
    if (opts.grupo_ids && opts.grupo_ids.length) parts.push('grupo_ids=' + encodeURIComponent(opts.grupo_ids.join(',')));
    const grupoId = opts.grupo_id || opts.aula_id;
    if (grupoId) {
      parts.push('grupo_id=' + encodeURIComponent(grupoId));
      parts.push('aula_id=' + encodeURIComponent(grupoId));
    }
    if (opts.solo_mias) parts.push('solo_mias=1');
    parts.push('nc_ts=' + Date.now());
    return parts.join('&');
  }

  function canUserEditSesion(s, perms) {
    if (perms && perms.can_manage_attendance) return true;
    const uid = (window.NC_APP && window.NC_APP.currentUserId != null) ? Number(window.NC_APP.currentUserId) : 0;
    return uid > 0 && Number(s.creado_por) === uid;
  }

  function sesionEsSimulacro(s) {
    if (!s) return false;
    const sub = String(s.subgrupo || '').trim().toLowerCase();
    const grupo = String(s.grupo_nombre || '').trim().toLowerCase();
    return Number(s.es_simulacro) === 1 || Number(s.simulacro_id) > 0 || sub === 'simulacro' || grupo === 'simulacro';
  }

  /** Refuerzo en cliente por si el servidor no aplicó filtros. */
  function filterSesionesItems(items, opts) {
    if (!Array.isArray(items)) return [];
    let out = items;
    const o = opts || {};
    if (o.fecha_desde) out = out.filter(s => String(s.fecha || '') >= o.fecha_desde);
    if (o.fecha_hasta) out = out.filter(s => String(s.fecha || '') <= o.fecha_hasta);
    if (o.materia_id) {
      const mid = Number(o.materia_id);
      out = out.filter(s => Number(s.materia_id) === mid);
    }
    if (o.materia_ids && o.materia_ids.length) out = out.filter(s => o.materia_ids.includes(Number(s.materia_id)));
    if (o.grupo_ids && o.grupo_ids.length) {
      out = out.filter(s => o.grupo_ids.includes(Number(s.grupo_id)) || o.grupo_ids.includes(Number(s.aula_id)));
    }
    const gid = o.grupo_id || o.aula_id;
    if (gid) {
      const g = Number(gid);
      out = out.filter(s => Number(s.grupo_id) === g || Number(s.aula_id) === g);
    }
    if (o.search) {
      const q = String(o.search).toLowerCase().trim();
      if (q) {
        out = out.filter(s => {
          const txt = [
            s.fecha, s.curso_nombre, s.materia_nombre, s.docente_encargado_nombre,
            s.grupo_nombre, s.aula_fisica_nombre, s.creado_por_nombre, s.presentes_total
          ].join(' ').toLowerCase();
          return txt.indexOf(q) >= 0;
        });
      }
    }
    return out;
  }

  function listPanelReady(selector) {
    return !!(contentEl && contentEl.querySelector(selector));
  }

  /** Aulas/grupos para filtros: excluye aulas físicas puras (K, L…) sin alumnos de grupo. */
  function filterAulasGrupoDropdown(aulas) {
    const fisicas = new Set(['K', 'L', 'M', 'N', 'X', 'P', 'Z', 'S']);
    return (aulas || []).filter(a => {
      const raw = String(a.nombre || '').trim();
      const hasArrow = raw.indexOf('->') !== -1;
      const code = raw.split('->')[0].trim().toUpperCase();
      return !(fisicas.has(code) && !hasArrow);
    });
  }

  function aulaGrupoOptionLabel(a) {
    const raw = String(a.nombre || '').trim();
    return raw.indexOf('->') !== -1 ? raw.split('->')[1].trim() : raw;
  }

  function normalizeGrupoKey(s) {
    let t = String(s || '').toLowerCase().trim();
    try { t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (_) { /* ignore */ }
    return t.replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function isCnaCursoNombre(nombre) {
    return normalizeGrupoKey(nombre) === 'cna';
  }

  function isCnaGrupoNombre(nombre) {
    const tokens = normalizeGrupoKey(aulaGrupoOptionLabel({ nombre: nombre })).split(' ').filter(Boolean);
    if (tokens.indexOf('cna') === -1) return false;
    return tokens.indexOf('presencial') !== -1 || tokens.indexOf('virtual') !== -1;
  }

  // ✨ NUEVAS FUNCIONES: Actualizar dinámicamente presentes
  /**
   * Obtiene el total actualizado de presentes para una sesión
   * @param {number} asistenciaId - ID de la sesión de asistencia
   * @returns {Promise<Object>} { presentes, total, porcentaje, formato }
   */
  async function getTotalPresentes(asistenciaId) {
    try {
      const res = await api(`/asistencia/sesiones/${asistenciaId}/total-presentes`);
      return res;
    } catch (e) {
      console.error('Error al obtener totales:', e);
      return null;
    }
  }

  /**
   * Actualiza el contador visual de presentes en la tabla de reportes
   * @param {number} asistenciaId - ID de la sesión
   * @param {string} presentes - Formato "X/Y" ej: "19/84"
   */
  function actualizarContadorPresentes(asistenciaId, presentes) {
    const filas = document.querySelectorAll('[data-asistencia-id="' + asistenciaId + '"]');
    filas.forEach(fila => {
      const celdaPresentes = fila.querySelector('.nc-presentes-cell');
      if (celdaPresentes) {
        celdaPresentes.textContent = presentes;
        // Animación visual
        celdaPresentes.style.backgroundColor = '#c8e6c9';
        setTimeout(() => {
          celdaPresentes.style.backgroundColor = '';
        }, 500);
      }
    });
  }

  let permissionsCache = null;
  async function getPermissions() {
    if (permissionsCache) return permissionsCache;
    try {
      permissionsCache = await api('/user/permissions');
      return permissionsCache;
    } catch (_) {
      return {};
    }
  }
  function canManageStudents() {
    return !!(permissionsCache && permissionsCache.can_manage_students);
  }
  /** Admin / dirección: pueden crear e importar listas de simulacro. */
  function canManageSimulacroListas() {
    if (!permissionsCache) return false;
    if (permissionsCache.is_admin || permissionsCache.can_manage_attendance) return true;
    // Docentes y funcionarios de oficina: solo tomar lista.
    if (permissionsCache.is_docente_or_oficina) return false;
    return false;
  }

  let viewEl = null;
  let contentEl = null;
  let subTabBtns = [];
  /** Subpestaña activa; evita que renders async obsoletos pisen otra vista. */
  let activeSubId = null;
  function isActiveSub(id) {
    return activeSubId === id && contentEl && contentEl.isConnected;
  }

  const SUB_TABS = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'marcar', label: 'Marcar asistencia' },
    { id: 'simulacro', label: 'Simulacro' },
    { id: 'mis-asistencias', label: 'Mis asistencias registradas' },
    { id: 'reportes', label: 'Reportes' },
    { id: 'reporte-periodo', label: 'Reporte de periodo' },
    { id: 'lista-alumnos', label: 'Lista de alumnos' },
  ];

  function setActiveSub(id) {
    activeSubId = id;
    persistActiveSub(id);
    const highlight = String(id || '').indexOf('simulacro') === 0 ? 'simulacro' : id;
    subTabBtns.forEach(b => b.dataset.active = (b.dataset.sub === highlight ? '1' : '0'));
  }

  function isSimulacroSub(id) {
    return String(id || '').indexOf('simulacro') === 0;
  }

  function getPersistedActiveSub(validIds) {
    if (window.NC_AppState) {
      const sub = window.NC_AppState.load().asistenciaSub;
      if (sub && validIds.includes(sub)) return sub;
      if (sub && isSimulacroSub(sub) && validIds.includes('simulacro')) return sub;
    }
    try {
      const saved = sessionStorage.getItem('nc_asistencia_active_sub');
      if (saved && validIds.includes(saved)) return saved;
      if (saved && isSimulacroSub(saved) && validIds.includes('simulacro')) return saved;
    } catch (_) { /* ignore */ }
    return 'dashboard';
  }
  function persistActiveSub(id) {
    if (window.NC_AppState) window.NC_AppState.persistRoute({ mainTab: 'asistencia-main', asistenciaSub: id });
    try { sessionStorage.setItem('nc_asistencia_active_sub', id); } catch (_) { /* ignore */ }
  }

  /** Estilos del módulo (también los usa Administrador > Materias). */
  function ensureStyles() {
    if (!document.getElementById('nc-asistencia-styles')) {
      const style = el('style', { id: 'nc-asistencia-styles' }, `
        .nc-asistencia-wrap { padding: 0 8px; box-sizing: border-box; }
        .nc-asistencia-subtabs { margin-bottom: 12px; }
        .nc-asistencia-subtabs .nc-tab { padding: 8px 14px; font-size: 13px; }
        .nc-asis-acciones { white-space: nowrap; }
        .nc-asis-btn-asistio { width: 36px; height: 36px; border-radius: 8px; border: 1px solid #ccc; background: #fff; cursor: pointer; font-size: 16px; margin-right: 4px; }
        .nc-asis-btn-asistio.activo { background: #2e7d32; color: #fff; border-color: #2e7d32; }
        .nc-toggle-switch { position: relative; display: inline-block; width: 50px; height: 24px; flex-shrink: 0; vertical-align: middle; }
        .nc-toggle-switch input { opacity: 0; width: 0; height: 0; }
        .nc-toggle-slider { position: absolute; cursor: pointer; top: 0; left: 0; right: 0; bottom: 0; background-color: #ccc; transition: .4s; border-radius: 24px; }
        .nc-toggle-slider:before { position: absolute; content: ""; height: 18px; width: 18px; left: 3px; bottom: 3px; background-color: white; transition: .4s; border-radius: 50%; }
        .nc-toggle-switch input:checked + .nc-toggle-slider { background-color: #2e7d32; }
        .nc-toggle-switch input:checked + .nc-toggle-slider:before { transform: translateX(26px); }
        .nc-toggle-switch input:focus + .nc-toggle-slider { box-shadow: 0 0 1px #2e7d32; }
        .nc-asistencia-content .nc-table { font-size: 14px; }
        .nc-asistencia-content .nc-row-wrap { flex-wrap: wrap; }
        .nc-asistencia-content .nc-row { min-width: 0; }
        .nc-asistencia-content .nc-field { min-width: 0; max-width: 100%; }
        .nc-asistencia-content .nc-card { max-width: 100%; overflow-x: auto; box-sizing: border-box; }
        /* Campos de fecha y formularios: alineación y espaciado consistente */
        .nc-asistencia-wrap .nc-field label,
        .nc-asistencia-content .nc-field label { display: block; margin-bottom: 6px; font-weight: 600; font-size: 13px; color: #333; }
        .nc-asistencia-wrap .nc-field input,
        .nc-asistencia-wrap .nc-field select,
        .nc-asistencia-content .nc-field input,
        .nc-asistencia-content .nc-field select { width: 100%; min-width: 0; padding: 8px 10px; border: 1px solid #ddd; border-radius: 6px; font-size: 14px; box-sizing: border-box; text-align: left; background: #fff; }
        .nc-asistencia-wrap input[type="date"],
        .nc-asistencia-content input[type="date"],
        .nc-modal-overlay input[type="date"] { text-align: left !important; padding: 8px 10px !important; border: 1px solid #ddd !important; border-radius: 6px !important; font-size: 14px !important; box-sizing: border-box !important; min-width: 0; width: 100%; background: #fff; }
        .nc-asis-table-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; max-width: 100%; }
        .nc-asis-table-scroll .nc-table { min-width: 560px; }
        /* Lista marcar: columnas de nombre/apellido más angostas para que el toggle no quede cortado */
        .nc-asis-marcar-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; max-width: 100%; }
        #nc-asis-marcar-table { width: 100%; table-layout: fixed; border-collapse: collapse; min-width: 0; }
        #nc-asis-marcar-table th, #nc-asis-marcar-table td { padding: 8px 6px; vertical-align: middle; overflow-wrap: anywhere; word-break: break-word; }
        .nc-asistencia-content .nc-field input[type="checkbox"],
        .nc-asistencia-content .nc-asis-chk-label input[type="checkbox"] {
          width: auto !important; min-width: 16px; height: 16px; padding: 0 !important; flex-shrink: 0;
        }
        .nc-asistencia-content .nc-asis-chk-label,
        .nc-asistencia-content .nc-field .nc-asis-chk-label {
          display: flex; align-items: center; gap: 8px; user-select: none; cursor: pointer;
          font-size: 13px; font-weight: 500; margin: 0; color: #333;
        }
        #nc-asis-marcar-table .nc-asis-col-num { width: 2.25em; text-align: center; padding-left: 2px; padding-right: 2px; }
        #nc-asis-marcar-table.nc-asis-hide-num .nc-asis-col-num { display: none; }
        #nc-asis-marcar-table.nc-asis-hide-num .nc-asis-col-nombre,
        #nc-asis-marcar-table.nc-asis-hide-num .nc-asis-col-apellido { width: 38%; }
        #nc-asis-marcar-table .nc-asis-col-nombre,
        #nc-asis-marcar-table .nc-asis-col-apellido { width: 22%; }
        #nc-asis-marcar-table .nc-asis-col-asistio { width: 58px; text-align: center; white-space: nowrap; padding-right: 10px; }
        #nc-asis-marcar-table .nc-asis-col-obs { width: auto; }
        #nc-asis-marcar-table .nc-asis-obs { width: 100% !important; max-width: 100% !important; box-sizing: border-box; }
        @media (max-width: 768px) {
          .nc-asistencia-wrap .nc-tabs { flex-direction: column; }
          .nc-asistencia-stats { grid-template-columns: 1fr !important; }
          #nc-asis-marcar-table { font-size: 12.5px; }
          #nc-asis-marcar-table th, #nc-asis-marcar-table td { padding: 7px 4px; }
          #nc-asis-marcar-table .nc-asis-col-nombre,
          #nc-asis-marcar-table .nc-asis-col-apellido { width: 30%; }
          #nc-asis-marcar-table .nc-asis-col-asistio { width: 52px; padding-right: 14px; }
          #nc-asis-marcar-table.nc-asis-hide-num .nc-asis-col-asistio { width: 58px; padding-right: 16px; }
          #nc-asis-marcar-table .nc-asis-col-obs { width: 18%; }
          #nc-asis-marcar-table .nc-asis-obs { font-size: 12px; padding: 4px 6px !important; }
          .nc-asistencia-content .nc-toggle-switch { width: 42px; height: 22px; }
          .nc-asistencia-content .nc-toggle-slider:before { height: 16px; width: 16px; }
          .nc-asistencia-content .nc-toggle-switch input:checked + .nc-toggle-slider:before { transform: translateX(20px); }
        }
        .nc-rep-periodo-meta { display:flex; flex-wrap:wrap; gap:12px 28px; margin-bottom:18px; padding:14px 16px; background:#f5f7ff; border:1px solid #e0e7ff; border-radius:8px; }
        .nc-rep-periodo-meta-item .lbl { font-size:11px; text-transform:uppercase; letter-spacing:.04em; color:#6b6f80; margin-bottom:2px; }
        .nc-rep-periodo-meta-item .val { font-size:15px; font-weight:600; color:#222; }
        .nc-rep-periodo-legend { display:flex; gap:16px; align-items:center; font-size:13px; color:#444; margin:0 0 12px; }
        .nc-rep-periodo-swatch { width:12px; height:12px; border-radius:3px; display:inline-block; margin-right:6px; vertical-align:middle; }
        .nc-rep-periodo-pies { display:flex; flex-wrap:wrap; gap:18px 22px; justify-content:flex-start; margin: 4px 0 22px; }
        .nc-rep-periodo-pie { text-align:center; width:136px; }
        .nc-rep-periodo-pie svg { display:block; margin:0 auto 8px; }
        .nc-rep-periodo-pie .pie-ratio { font-size:13px; font-weight:600; color:#222; }
        .nc-rep-periodo-pie .pie-day { font-size:12px; color:#555; margin-top:2px; }
        .nc-rep-periodo-pie .pie-sub { font-size:11px; color:#888; }
        .nc-rep-dia-th { writing-mode: vertical-rl; transform: rotate(180deg); font-size:11px; font-weight:600; height:70px; min-width:28px; max-width:36px; text-align:left; padding:6px 4px !important; }
        .nc-rep-dia-box { width:18px; height:18px; display:inline-block; vertical-align:middle; }
        #nc-asis-rep-periodo-table .nc-rep-dia-cell { text-align:center; padding:4px 3px; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
        #nc-asis-rep-periodo-table th, #nc-asis-rep-periodo-table td { white-space:nowrap; }
        #nc-asis-rep-periodo-table .nc-rep-alum-name { white-space:normal; min-width:140px; }
        @media print {
          .nc-asistencia-subtabs, .nc-rep-periodo-toolbar { display:none !important; }
          .nc-rep-periodo-print { box-shadow:none !important; border:none !important; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
        .nc-modal-overlay { position: fixed !important; inset: 0 !important; background: rgba(0,0,0,0.5) !important; display: flex !important; align-items: center !important; justify-content: center !important; z-index: 99999 !important; padding: 16px !important; overflow-y: auto !important; }
        .nc-modal-overlay .nc-modal { position: relative !important; margin: auto !important; flex-shrink: 0 !important; }
      `);
      document.head.appendChild(style);
    }
  }

  async function render(view, opts) {
    opts = opts || {};
    viewEl = view;
    viewEl.innerHTML = '';
    if (window.NC_AppState) window.NC_AppState.persistRoute({ mainTab: 'asistencia-main' });
    await getPermissions();

    ensureStyles();

    subTabBtns = [];
    const wrap = el('div', { class: 'nc-asistencia-wrap' });
    const subTabs = el('div', { class: 'nc-tabs nc-asistencia-subtabs' });
    const canViewReportesAsistencia = !!(permissionsCache && permissionsCache.can_view_reportes_asistencia);
    const tabsToShow = SUB_TABS.filter(t => (t.id !== 'reportes' && t.id !== 'reporte-periodo') || canViewReportesAsistencia);
    tabsToShow.forEach(t => {
      const b = el('button', { class: 'nc-tab', 'data-sub': t.id }, t.label);
      b.onclick = () => { setActiveSub(t.id); renderSub(t.id); };
      subTabs.appendChild(b);
      subTabBtns.push(b);
    });
    wrap.appendChild(subTabs);
    contentEl = el('div', { id: 'nc-asistencia-content', class: 'nc-asistencia-content' });
    wrap.appendChild(contentEl);
    viewEl.appendChild(wrap);

    const validSubIds = tabsToShow.map(t => t.id);
    const requested = opts.initialSub || null;
    const initialSub = (requested && (validSubIds.includes(requested) || isSimulacroSub(requested)))
      ? requested
      : getPersistedActiveSub(validSubIds);
    renderSub(initialSub);
  }

  function switchSub(id) {
    if (!contentEl || !viewEl || !viewEl.contains(contentEl)) return false;
    renderSub(id || 'dashboard');
    return true;
  }

  async function renderSub(id) {
    if (!contentEl) return;
    setActiveSub(id);
    if (id === 'dashboard') return renderDashboard();
    if (id === 'marcar') return renderMarcar();
    if (id === 'simulacro') return renderSimulacroHub();
    if (id === 'simulacro-crear') {
      if (!canManageSimulacroListas()) return renderSimulacroLista();
      return renderSimulacroCrear();
    }
    if (id === 'simulacro-importar') {
      if (!canManageSimulacroListas()) return renderSimulacroLista();
      return renderSimulacroImportar();
    }
    if (id === 'simulacro-puntajes-importar') {
      if (!canManageSimulacroListas()) return renderSimulacroPuntajes();
      return renderSimulacroPuntajesImportar();
    }
    if (id === 'simulacro-puntajes') return renderSimulacroPuntajes();
    if (id === 'simulacro-lista') return renderSimulacroLista();
    if (id === 'mis-asistencias') return renderMisAsistencias();
    if (id === 'reportes') return renderReportes();
    if (id === 'reporte-periodo') return renderReportePeriodo();
    if (id === 'lista-alumnos') return renderListaAlumnos();
  }

  // ---------- Dashboard ----------
  async function renderDashboard() {
    if (!isActiveSub('dashboard')) return;
    contentEl.innerHTML = '<div class="nc-card"><p>Cargando...</p></div>';
    
    // Generar lista de meses disponibles (últimos 12 meses)
    const meses = [];
    const hoy = new Date();
    for (let i = 0; i < 12; i++) {
      const fecha = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
      const mesStr = fecha.getFullYear() + '-' + String(fecha.getMonth() + 1).padStart(2, '0');
      meses.push(mesStr);
    }
    const mesActual = meses[0];
    
    async function loadDashboard(mes) {
      if (!isActiveSub('dashboard')) return;
      let chartAgrupacion = window._ncChartAgrupacion || 'mes';
      try {
        if (!document.getElementById('nc-asistencia-dashboard-styles')) {
          const st = document.createElement('style');
          st.id = 'nc-asistencia-dashboard-styles';
          st.textContent = `
            .nc-dashboard-wrap {
              max-width: 1200px;
              margin: 0 auto;
            }
            @media (max-width: 900px) {
              .nc-dashboard-wrap {
                padding: 8px 4px;
                border-radius: 14px;
              }
              .nc-asistencia-main-grid {
                grid-template-columns: 1fr !important;
              }
            }
            @media (max-width: 600px) {
              .nc-asistencia-stats {
                grid-template-columns: 1fr !important;
              }
              .nc-dashboard-wrap select {
                width: 100%;
              }
            }
          `;
          document.head.appendChild(st);
        }
        const [data, historial] = await Promise.all([
          api('/asistencia/dashboard?mes=' + encodeURIComponent(mes)),
          api('/asistencia/dashboard/historial?agrupacion=' + encodeURIComponent(chartAgrupacion))
        ]);
        if (!isActiveSub('dashboard')) return;
        
        const pctActual = Number(data.promedio_actual ?? 0);
        const pctAnt = Number(data.promedio_anterior ?? 0);
        const diff = Math.round((pctActual - pctAnt) * 100) / 100;
        const fmt = (n) => Number(n).toFixed(2);
        const mesAnterior = data.mes_anterior || '';
        
        contentEl.innerHTML = `
          <div class="nc-dashboard-wrap" style="padding:4px;background:#f5f7ff;border-radius:18px;border:1px solid #e0e5ff">
            <div class="nc-card" style="border:none;background:transparent;box-shadow:none;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;gap:16px">
                <div>
                  <div style="font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#6b6f80;margin-bottom:4px">Dashboard de asistencia</div>
                  <h3 style="margin:0;font-size:20px;color:#141522">Resumen general</h3>
                </div>
                <div>
                  <label style="display:block;margin-bottom:4px;font-size:12px;color:#6b6f80">Mes</label>
                  <select id="nc-asis-dash-mes" style="padding:8px 12px;min-width:150px;border:1px solid #c7ceff;border-radius:999px;background:#fff;color:#141522">
                    ${meses.map(m => `<option value="${m}" ${m === mes ? 'selected' : ''}>${m}</option>`).join('')}
                  </select>
                </div>
              </div>

              <div class="nc-asistencia-stats" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:20px">
                <div class="nc-card" style="padding:14px 16px;border-radius:14px;background:linear-gradient(135deg,#4c6fff,#7b9dff);color:#fff;box-shadow:0 10px 25px rgba(76,111,255,0.25)">
                  <div style="font-size:12px;opacity:.9">Promedio mes (${escapeHtml(mes || '')})</div>
                  <div style="font-size:24px;font-weight:700;margin-top:4px">${fmt(pctActual)}%</div>
                  <div style="font-size:11px;margin-top:6px;opacity:.9">Asistencia global del mes seleccionado</div>
                </div>
                <div class="nc-card" style="padding:14px 16px;border-radius:14px;background:#ffffff;box-shadow:0 4px 14px rgba(15,23,42,0.08);border:1px solid #e4e7ff">
                  <div style="font-size:12px;color:#6b6f80">Promedio mes anterior (${escapeHtml(mesAnterior)})</div>
                  <div style="font-size:20px;font-weight:700;color:#141522;margin-top:4px">${fmt(pctAnt)}%</div>
                  <div style="font-size:11px;margin-top:6px;color:${diff >= 0 ? '#15803d' : '#b91c1c'}">
                    ${diff >= 0 ? '▲ Mejora de ' : '▼ Disminución de '}${fmt(Math.abs(diff))} puntos
                  </div>
                </div>
                <div class="nc-card" style="padding:14px 16px;border-radius:14px;background:#ffffff;box-shadow:0 4px 14px rgba(15,23,42,0.08);border:1px solid #e4e7ff">
                  <div style="font-size:12px;color:#6b6f80">Sesiones del mes</div>
                  <div style="font-size:20px;font-weight:700;color:#141522;margin-top:4px">${data.sesiones_mes_actual ?? 0}</div>
                  <div style="font-size:11px;margin-top:6px;color:#6b6f80">Total de clases con asistencia registrada</div>
                </div>
                <div class="nc-card" style="padding:14px 16px;border-radius:14px;background:#ffffff;box-shadow:0 4px 14px rgba(15,23,42,0.08);border:1px solid #e4e7ff">
                  <div style="font-size:12px;color:#6b6f80">Sesiones mes anterior</div>
                  <div style="font-size:20px;font-weight:700;color:#141522;margin-top:4px">${data.sesiones_mes_anterior ?? 0}</div>
                  <div style="font-size:11px;margin-top:6px;color:#6b6f80">Para comparar la evolución en el tiempo</div>
                </div>
              </div>

              <div class="nc-asistencia-main-grid" style="display:grid;grid-template-columns:minmax(0,2.2fr) minmax(0,1.3fr);gap:16px;align-items:flex-start">
                <div class="nc-card" style="padding:16px 18px;border-radius:16px;background:#ffffff;box-shadow:0 10px 25px rgba(15,23,42,0.08);border:1px solid #e4e7ff">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
                    <div>
                      <div style="font-size:12px;color:#6b6f80;text-transform:uppercase;letter-spacing:.08em">Tendencia de asistencia</div>
                      <div style="font-size:13px;color:#6b6f80">Porcentaje de asistencia histórica</div>
                    </div>
                    <div style="display:flex;gap:8px;align-items:center">
                      <span style="font-weight:600;font-size:12px;color:#6b6f80">Ver por:</span>
                      <button type="button" class="nc-btn nc-chart-agrupacion ${'mes' === (window._ncChartAgrupacion || 'mes') ? 'primary' : 'secondary'}" data-agrupacion="mes">Mes</button>
                      <button type="button" class="nc-btn nc-chart-agrupacion ${'semanas' === (window._ncChartAgrupacion || 'mes') ? 'primary' : 'secondary'}" data-agrupacion="semanas">Semanas</button>
                      <button type="button" class="nc-btn nc-chart-agrupacion ${'dias' === (window._ncChartAgrupacion || 'mes') ? 'primary' : 'secondary'}" data-agrupacion="dias">Días</button>
                    </div>
                  </div>
                  <div style="max-width:100%;overflow-x:auto;"><div id="nc-asis-dash-chart" style="height:280px;min-width:0"></div></div>
                </div>

                <div class="nc-card" style="padding:16px 18px;border-radius:16px;background:#ffffff;box-shadow:0 10px 25px rgba(15,23,42,0.08);border:1px solid #e4e7ff">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:10px">
                    <div>
                      <div style="font-size:12px;color:#6b6f80;text-transform:uppercase;letter-spacing:.08em">Promedio por grupo aula</div>
                      <div style="font-size:13px;color:#6b6f80">Distribución por grupos en el mes</div>
                    </div>
                    <div>
                      <label style="display:block;margin-bottom:4px;font-size:11px;color:#6b6f80">Mes</label>
                      <select id="nc-asis-dash-mes-aula" style="padding:6px 10px;min-width:130px;border:1px solid #c7ceff;border-radius:999px;background:#f8f9ff;color:#141522;font-size:12px">
                        ${meses.map(m => `<option value="${m}" ${m === mes ? 'selected' : ''}>${m}</option>`).join('')}
                      </select>
                    </div>
                  </div>
                  <div id="nc-asis-dash-aulas" style="overflow:auto;max-height:260px"></div>
                </div>
              </div>
            </div>
          </div>
        `;
        
        function getChartTitle() {
          if (chartAgrupacion === 'dias') return 'Gráfico de progreso por día (últimos 30 días)';
          if (chartAgrupacion === 'semanas') return 'Gráfico de progreso por semana (últimas 12 semanas)';
          return 'Gráfico de progreso por mes (últimos 12 meses)';
        }
        function setChartAgrupacion(agr) {
          chartAgrupacion = agr;
          window._ncChartAgrupacion = agr;
        }
        
        // Cargar datos por aula para el mes seleccionado
        async function loadAulas(mesAula) {
          if (!isActiveSub('dashboard')) return;
          const [dataAula, perms] = await Promise.all([
            api('/asistencia/dashboard?mes=' + encodeURIComponent(mesAula)),
            getPermissions()
          ]);
          if (!isActiveSub('dashboard')) return;
          const showPresentesCol = !!(perms && perms.is_admin);
          const aulasDiv = contentEl.querySelector('#nc-asis-dash-aulas');
          if (!aulasDiv) return;
          const porAula = dataAula.por_aula || [];
          if (!porAula.length) {
            aulasDiv.innerHTML = '<p style="opacity:.7">No hay datos por grupo para este mes.</p>';
          } else {
            aulasDiv.innerHTML = `
              <table class="nc-table" style="width:100%">
                <thead><tr><th>Grupo</th><th>Sesiones</th>${showPresentesCol ? '<th>Presentes / Total</th>' : ''}<th>Porcentaje</th></tr></thead>
                <tbody>
                  ${porAula.map(a => `
                    <tr>
                      <td>${escapeHtml(a.aula_nombre || '')}</td>
                      <td>${a.sesiones ?? 0}</td>
                      ${showPresentesCol ? `<td>${a.total_presentes ?? 0} / ${a.total_registros ?? 0}</td>` : ''}
                      <td>${a.porcentaje ?? 0}%</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            `;
          }
        }
        
        // Renderizar gráfico (mesesData = array de { mes, porcentaje, sesiones })
        function renderChart(mesesData) {
          const chartDiv = contentEl.querySelector('#nc-asis-dash-chart');
          if (!chartDiv) return;
          mesesData = mesesData || historial.meses || [];
          
          if (mesesData.length === 0) {
            chartDiv.innerHTML = '<p style="opacity:.7">No hay datos suficientes para mostrar el gráfico.</p>';
            return;
          }
          
          // Crear gráfico simple con SVG
          const width = chartDiv.clientWidth || chartDiv.offsetWidth || 400;
          const height = 300;
          const padding = { top: 20, right: 40, bottom: 40, left: 60 };
          const chartWidth = width - padding.left - padding.right;
          const chartHeight = height - padding.top - padding.bottom;
          
          const maxPct = Math.max(100, ...mesesData.map(m => m.porcentaje || 0));
          const stepX = chartWidth / Math.max(1, mesesData.length - 1);
          
          let svg = `<svg width="${width}" height="${height}" style="border:1px solid #ddd;border-radius:4px;background:#fff">
            <defs>
              <linearGradient id="grad1" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" style="stop-color:#2e7d32;stop-opacity:0.3" />
                <stop offset="100%" style="stop-color:#2e7d32;stop-opacity:0.05" />
              </linearGradient>
            </defs>
            <g transform="translate(${padding.left},${padding.top})">`;
          
          // Ejes
          svg += `<line x1="0" y1="${chartHeight}" x2="${chartWidth}" y2="${chartHeight}" stroke="#333" stroke-width="2"/>`;
          svg += `<line x1="0" y1="0" x2="0" y2="${chartHeight}" stroke="#333" stroke-width="2"/>`;
          
          // Líneas de referencia
          for (let i = 0; i <= 5; i++) {
            const y = (chartHeight / 5) * i;
            const val = maxPct - (maxPct / 5) * i;
            svg += `<line x1="0" y1="${y}" x2="${chartWidth}" y2="${y}" stroke="#ddd" stroke-width="1" stroke-dasharray="2,2"/>`;
            svg += `<text x="-10" y="${y + 4}" text-anchor="end" font-size="11" fill="#666">${Math.round(val)}%</text>`;
          }
          
          // Línea de datos
          let pathData = '';
          mesesData.forEach((m, idx) => {
            const x = idx * stepX;
            const y = chartHeight - ((m.porcentaje || 0) / maxPct) * chartHeight;
            pathData += (idx === 0 ? 'M' : 'L') + ` ${x} ${y}`;
          });
          
          // Área bajo la curva
          const areaPath = pathData + ` L ${chartWidth} ${chartHeight} L 0 ${chartHeight} Z`;
          svg += `<path d="${areaPath}" fill="url(#grad1)"/>`;
          
          // Línea
          svg += `<path d="${pathData}" fill="none" stroke="#2e7d32" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;
          
          // Etiqueta del eje X: abreviar según agrupación
          function formatEjeLabel(mesStr) {
            if (!mesStr) return '';
            if (chartAgrupacion === 'dias' && /^\d{4}-\d{2}-(\d{2})$/.test(mesStr)) return mesStr.slice(8);
            if (chartAgrupacion === 'semanas' && /^\d{4}-S(\d{2})$/.test(mesStr)) return 'S' + mesStr.slice(-2);
            return mesStr;
          }
          // Puntos y etiquetas
          mesesData.forEach((m, idx) => {
            const x = idx * stepX;
            const y = chartHeight - ((m.porcentaje || 0) / maxPct) * chartHeight;
            svg += `<circle cx="${x}" cy="${y}" r="5" fill="#2e7d32"/>`;
            svg += `<text x="${x}" y="${chartHeight + 15}" text-anchor="middle" font-size="10" fill="#666">${escapeHtml(formatEjeLabel(m.mes))}</text>`;
            svg += `<title>${escapeHtml(m.mes)}: ${m.porcentaje}%</title>`;
          });
          
          svg += '</g></svg>';
          chartDiv.innerHTML = svg;
        }
        
        async function loadChartByAgrupacion() {
          try {
            const h = await api('/asistencia/dashboard/historial?agrupacion=' + encodeURIComponent(chartAgrupacion));
            if (!isActiveSub('dashboard')) return;
            renderChart(h.meses || []);
          } catch (_) {
            if (!isActiveSub('dashboard')) return;
            const chartDiv = contentEl.querySelector('#nc-asis-dash-chart');
            if (chartDiv) chartDiv.innerHTML = '<p style="opacity:.7">Error al cargar el gráfico.</p>';
          }
        }
        
        function updateChartButtonsHighlight() {
          contentEl.querySelectorAll('.nc-chart-agrupacion').forEach(btn => {
            const isActive = (btn.dataset.agrupacion || '') === chartAgrupacion;
            btn.className = 'nc-btn nc-chart-agrupacion ' + (isActive ? 'primary' : 'secondary');
          });
        }
        
        if (!isActiveSub('dashboard')) return;
        await loadAulas(mes);
        if (!isActiveSub('dashboard')) return;
        renderChart(historial.meses);
        
        contentEl.querySelectorAll('.nc-chart-agrupacion').forEach(btn => {
          btn.onclick = () => {
            setChartAgrupacion(btn.dataset.agrupacion || 'mes');
            updateChartButtonsHighlight();
            loadChartByAgrupacion();
          };
        });
        
        const mesSel = contentEl.querySelector('#nc-asis-dash-mes');
        const mesAulaSel = contentEl.querySelector('#nc-asis-dash-mes-aula');
        if (mesSel) mesSel.onchange = (e) => loadDashboard(e.target.value);
        if (mesAulaSel) mesAulaSel.onchange = (e) => loadAulas(e.target.value);
      } catch (e) {
        if (isActiveSub('dashboard')) contentEl.innerHTML = '<div class="nc-card"><p style="color:#b00">Error: ' + escapeHtml(e.message) + '</p></div>';
      }
    }
    
    await loadDashboard(mesActual);
  }

  // ---------- Marcar asistencia ----------
  let marcarState = { fecha: '', materia_id: '', grupo_id: '', aula_id: '', alumnos: [], items: {} };
  let marcarDraftDirty = false;
  let marcarDraftSaveTimer = null;
  const STORAGE_KEY_MARCAR_DRAFT = 'nc_asistencia_marcar_draft';
  const STORAGE_KEY_MOSTRAR_NUM = 'nc_asistencia_mostrar_num';
  const MARCAR_DRAFT_MAX_AGE_MS = 48 * 60 * 60 * 1000;

  function getMostrarNumPref() {
    try {
      const v = localStorage.getItem(STORAGE_KEY_MOSTRAR_NUM);
      if (v === '1') return true;
      if (v === '0') return false;
    } catch (_) { /* ignore */ }
    return !(window.matchMedia && window.matchMedia('(max-width: 768px)').matches);
  }

  function getNcUserId() {
    const id = window.NC_APP && window.NC_APP.currentUserId;
    return id != null ? Number(id) : 0;
  }

  function hasMarcarUnsavedChanges() {
    if (!marcarState.alumnos || !marcarState.alumnos.length) return false;
    for (const a of marcarState.alumnos) {
      const it = marcarState.items[a.id] || marcarState.items[String(a.id)];
      if (!it) continue;
      if (it.asistio === true) return true;
      if (String(it.observacion || '').trim()) return true;
    }
    return false;
  }

  function buildMarcarDraftFromUi(extra) {
    const fechaInp = contentEl && contentEl.querySelector('#nc-asis-fecha');
    const docenteSel = contentEl && contentEl.querySelector('#nc-asis-docente');
    const aulaSel = contentEl && contentEl.querySelector('#nc-asis-aula');
    const grupoSel = contentEl && contentEl.querySelector('#nc-asis-grupo');
    const materiaSel = contentEl && contentEl.querySelector('#nc-asis-materia');
    const reemplazanteChk = contentEl && contentEl.querySelector('#nc-asis-reemplazante-chk');
    const reemplazanteSel = contentEl && contentEl.querySelector('#nc-asis-reemplazante');
    const reemplazanteMotivoInp = contentEl && contentEl.querySelector('#nc-asis-reemplazante-motivo');
    const xiFacWrap = contentEl && contentEl.querySelector('#nc-asis-xi-fac-wrap');
    const xiIds = [];
    if (xiFacWrap) {
      xiFacWrap.querySelectorAll('.nc-asis-xi-fac-cb:checked').forEach(cb => {
        const fid = Number(cb.getAttribute('data-facultad-id') || 0);
        if (fid > 0) xiIds.push(fid);
      });
    }
    const capsCarWrap = contentEl && contentEl.querySelector('#nc-asis-caps-car-wrap');
    const capsIds = [];
    if (capsCarWrap) {
      capsCarWrap.querySelectorAll('.nc-asis-caps-car-cb:checked').forEach(cb => {
        String(cb.getAttribute('data-carrera-ids') || '').split(',').forEach(part => {
          const cid = Number(String(part).trim());
          if (cid > 0) capsIds.push(cid);
        });
      });
    }
    const titularId = docenteSel && docenteSel.value ? Number(docenteSel.value) : null;
    const replId = (reemplazanteChk && reemplazanteChk.checked && reemplazanteSel && reemplazanteSel.value)
      ? Number(reemplazanteSel.value)
      : null;
    const encargadoId = replId || titularId || marcarState.docente_encargado_id || null;
    const items = {};
    Object.keys(marcarState.items || {}).forEach(k => {
      const it = marcarState.items[k];
      items[String(k)] = { asistio: !!it.asistio, observacion: String(it.observacion || '') };
    });
    return {
      userId: getNcUserId(),
      savedAt: Date.now(),
      fecha: (fechaInp && fechaInp.value) || marcarState.fecha || '',
      docente_encargado_id: encargadoId,
      docente_titular_id: titularId,
      materia_id: materiaSel && materiaSel.value ? Number(materiaSel.value) : (marcarState.materia_id || null),
      grupo_id: grupoSel && grupoSel.value ? Number(grupoSel.value) : (marcarState.grupo_id || null),
      aula_id: aulaSel && aulaSel.value ? Number(aulaSel.value) : (marcarState.aula_id || null),
      curso_id: marcarState.curso_id || null,
      facultad_id: marcarState.facultad_id || null,
      carrera_id: marcarState.carrera_id || null,
      subgrupo: marcarState.subgrupo || null,
      sortBy: marcarState.sortBy || 'apellido',
      otra_materia: !!(contentEl && contentEl.querySelector('#nc-asis-otra-materia-chk') && contentEl.querySelector('#nc-asis-otra-materia-chk').checked),
      reemplazante: {
        checked: !!(reemplazanteChk && reemplazanteChk.checked),
        id: reemplazanteSel && reemplazanteSel.value ? Number(reemplazanteSel.value) : null,
        motivo: reemplazanteMotivoInp ? String(reemplazanteMotivoInp.value || '') : '',
      },
      xiFacultadIds: xiIds,
      capsCarreraIds: capsIds,
      alumnos: (marcarState.alumnos || []).map(a => ({
        id: a.id,
        nombres: a.nombres,
        apellidos: a.apellidos,
        ci: a.ci,
        aula_id: a.aula_id,
        aula_nombre: a.aula_nombre,
        curso_nombre: a.curso_nombre,
      })),
      items,
      ...(extra || {}),
    };
  }

  function loadMarcarDraft() {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY_MARCAR_DRAFT);
      if (!raw) return null;
      const d = JSON.parse(raw);
      if (!d || typeof d !== 'object') return null;
      if (Number(d.userId) !== getNcUserId()) return null;
      if (d.savedAt && Date.now() - Number(d.savedAt) > MARCAR_DRAFT_MAX_AGE_MS) {
        sessionStorage.removeItem(STORAGE_KEY_MARCAR_DRAFT);
        return null;
      }
      return d;
    } catch (_) {
      return null;
    }
  }

  function clearMarcarDraft() {
    marcarDraftDirty = false;
    try { sessionStorage.removeItem(STORAGE_KEY_MARCAR_DRAFT); } catch (_) { /* ignore */ }
    updateMarcarDraftHint();
  }

  function saveMarcarDraftImmediate() {
    if (!isActiveSub('marcar') || !contentEl) return;
    const hasSession = marcarState.grupo_id && marcarState.materia_id;
    if (!hasSession && (!marcarState.alumnos || !marcarState.alumnos.length)) {
      if (!marcarDraftDirty) {
        try { sessionStorage.removeItem(STORAGE_KEY_MARCAR_DRAFT); } catch (_) { /* ignore */ }
      }
      return;
    }
    if ((!marcarState.alumnos || !marcarState.alumnos.length) && !marcarDraftDirty) return;
    try {
      sessionStorage.setItem(STORAGE_KEY_MARCAR_DRAFT, JSON.stringify(buildMarcarDraftFromUi()));
    } catch (_) { /* ignore */ }
    updateMarcarDraftHint();
  }

  function scheduleMarcarDraftSave() {
    marcarDraftDirty = true;
    if (marcarDraftSaveTimer) clearTimeout(marcarDraftSaveTimer);
    marcarDraftSaveTimer = setTimeout(() => {
      marcarDraftSaveTimer = null;
      saveMarcarDraftImmediate();
    }, 400);
  }

  function updateMarcarDraftHint(restored) {
    const hint = contentEl && contentEl.querySelector('#nc-asis-marcar-draft-hint');
    if (!hint) return;
    const draft = loadMarcarDraft();
    if (restored) {
      hint.textContent = 'Borrador recuperado en este dispositivo. Revise la lista y pulse «Guardar asistencia» para registrar en el servidor.';
      hint.style.background = '#e8f5e9';
      hint.style.borderColor = '#a5d6a7';
      return;
    }
    if (draft && draft.grupo_id && hasMarcarUnsavedChanges()) {
      hint.textContent = 'Hay un borrador sin guardar en el servidor en este dispositivo. Los cambios se actualizan solos; use «Guardar asistencia» cuando termine.';
      hint.style.background = '#fff8e1';
      hint.style.borderColor = '#ffe082';
    } else {
      hint.textContent = 'Los cambios se guardan automáticamente en este dispositivo hasta pulsar «Guardar asistencia». Si cierra la pestaña, podrá recuperarlos al volver aquí.';
      hint.style.background = '#f5f5f5';
      hint.style.borderColor = '#e0e0e0';
    }
  }

  function installMarcarLeaveWarning() {
    if (installMarcarLeaveWarning._done) return;
    installMarcarLeaveWarning._done = true;
    window.addEventListener('beforeunload', (e) => {
      if (!marcarDraftDirty || !hasMarcarUnsavedChanges()) return;
      e.preventDefault();
      e.returnValue = '';
      return '';
    });
    window.addEventListener('pagehide', () => {
      if (marcarDraftDirty || hasMarcarUnsavedChanges()) saveMarcarDraftImmediate();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && (marcarDraftDirty || hasMarcarUnsavedChanges())) {
        saveMarcarDraftImmediate();
      }
    });
  }

  async function renderMarcar() {
    if (!isActiveSub('marcar')) return;
    installMarcarLeaveWarning();
    let materias = [], aulas = [], cursos = [], facultades = [], carreras = [];
    try {
      const yo = getNcUserId();
      const [aulasRes, facRes, docRes, carRes, perfil] = await Promise.all([
        api('/aulas'),
        api('/facultades'),
        api('/docentes'),
        api('/carreras'),
        yo ? api('/docentes/' + yo + '/perfil').catch(() => null) : null,
      ]);
      aulas = Array.isArray(aulasRes) ? aulasRes : (aulasRes && aulasRes.items ? aulasRes.items : []);
      facultades = Array.isArray(facRes) ? facRes : (facRes && facRes.items ? facRes.items : []);
      carreras = Array.isArray(carRes) ? carRes : (carRes && Array.isArray(carRes.items) ? carRes.items : []);
      const docItems = (docRes && docRes.items) ? docRes.items : [];
      // /docentes trae solo el rol Docente. Un administrador o funcionario con alguna materia asignada también
      // puede ser el titular: se agrega a la lista y más abajo queda elegido, igual que un docente.
      if (perfil && perfil.docente && (perfil.materias || []).length && !docItems.some(d => Number(d.id) === yo)) {
        docItems.push({ id: yo, display_name: perfil.docente.nombre });
        docItems.sort((a, b) => String(a.display_name || '').localeCompare(String(b.display_name || '')));
      }
      window.ncAsisDocentesCache = docItems;
    } catch (_) {}
    if (!isActiveSub('marcar')) return;
    const codigoAulaFisicaSet = new Set(['K','L','M','N','X','P','Z','S']);
    const aulasFisicas = aulas.filter(a => {
      const raw = String(a.nombre || '').trim();
      const code = raw.split('->')[0].trim().toUpperCase();
      return codigoAulaFisicaSet.has(code);
    });
    const today = localDateYMD(new Date());
    function normXiKey(s) {
      let t = String(s || '').toLowerCase().trim();
      try {
        t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      } catch (e) { /* ignore */ }
      return t.replace(/\s+/g, ' ');
    }
    function isXiGroupName(nombre) {
      const key = normXiKey(nombre);
      return /(^|[^a-z0-9])xi($|[^a-z0-9])/.test(key);
    }
    function isCapsName(nombre) {
      const key = normXiKey(nombre);
      return /(^|[^a-z0-9])caps($|[^a-z0-9])/.test(key);
    }
    function capsCareerBucket(nombre) {
      let k = normXiKey(nombre).replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
      k = k.replace(/^ing(enieria)?\s+/, '');
      if (k.includes('informat')) return 'informatica';
      if (k.includes('civil')) return 'civil';
      if (k.includes('electromec') || (k.includes('electro') && !k.includes('electron'))) return 'electro';
      if (k.includes('industrial')) return 'industrial';
      return null;
    }
    function buildXiFacCheckboxHtml(facList) {
      const facs = Array.isArray(facList) ? facList : [];
      function findId(matchFn) {
        for (let i = 0; i < facs.length; i++) {
          const fn = normXiKey(facs[i].nombre).replace(/\./g, '');
          if (matchFn(fn)) return facs[i].id;
        }
        return null;
      }
      const defs = [
        { label: 'Humanidades', id: findId(fn => fn.includes('humanidad')) },
        // FACEA = Ciencias Económicas y Administrativas; en BD suele figurar sin el acrónimo.
        { label: 'FACEA', id: findId(fn => fn.includes('facea') || fn.includes('econom') || fn.includes('administr')) },
        { label: 'Derecho', id: findId(fn => fn.includes('derecho')) },
        { label: 'CyT', id: findId(fn => fn.includes('cyt') || fn.includes('c y t') || (fn.includes('ciencia') && fn.includes('tecnolog'))) },
      ];
      return defs.map(d => {
        const dis = !d.id;
        const idAttr = d.id ? String(d.id) : '';
        return '<label style="display:inline-flex;align-items:center;gap:6px;cursor:' + (dis ? 'not-allowed' : 'pointer') + ';opacity:' + (dis ? '0.55' : '1') + '"><input type="checkbox" class="nc-asis-xi-fac-cb" data-facultad-id="' + idAttr + '" ' + (dis ? 'disabled' : '') + ' />' + escapeHtml(d.label) + '</label>';
      }).join('');
    }
    function buildCapsCarreraCheckboxHtml(carList) {
      const cars = Array.isArray(carList) ? carList : [];
      const defs = [
        { key: 'informatica', label: 'Informática' },
        { key: 'civil', label: 'Civil' },
        { key: 'electro', label: 'Electro' },
        { key: 'industrial', label: 'Industrial' },
      ];
      const idsByKey = { informatica: [], civil: [], electro: [], industrial: [] };
      cars.forEach(c => {
        const facKey = normXiKey(c.facultad_nombre || '');
        // Solo facultad Ingeniería (no Comercial, Electrónica ni Alimentos de otras facultades).
        if (facKey !== 'ingenieria') return;
        const bucket = capsCareerBucket(c.nombre);
        if (!bucket || !idsByKey[bucket]) return;
        const id = Number(c.id);
        if (id > 0 && idsByKey[bucket].indexOf(id) === -1) idsByKey[bucket].push(id);
      });
      return defs.map(d => {
        const ids = idsByKey[d.key] || [];
        const dis = !ids.length;
        const idAttr = ids.join(',');
        return '<label style="display:inline-flex;align-items:center;gap:6px;cursor:' + (dis ? 'not-allowed' : 'pointer') + ';opacity:' + (dis ? '0.55' : '1') + '"><input type="checkbox" class="nc-asis-caps-car-cb" data-carrera-ids="' + idAttr + '" data-carrera-key="' + d.key + '" ' + (dis ? 'disabled' : '') + ' />' + escapeHtml(d.label) + '</label>';
      }).join('');
    }
    const xiFacCbHtml = buildXiFacCheckboxHtml(facultades);
    const capsCarCbHtml = buildCapsCarreraCheckboxHtml(carreras);
    const mostrarNumInit = getMostrarNumPref();
    marcarState = { fecha: today, materia_id: '', grupo_id: '', aula_id: '', curso_id: '', facultad_id: '', carrera_id: '', docente_encargado_id: null, alumnos: [], items: {}, sortBy: 'apellido' };
    contentEl.innerHTML = `
      <div class="nc-card">
        <h3 style="margin:0 0 14px">Marcar asistencia de un grupo</h3>
        <p id="nc-asis-marcar-draft-hint" style="margin:0 0 14px;padding:10px 12px;font-size:13px;color:#555;background:#f5f5f5;border:1px solid #e0e0e0;border-radius:6px;line-height:1.45">Los cambios se guardan automáticamente en este dispositivo hasta pulsar «Guardar asistencia». Si cierra la pestaña, podrá recuperarlos al volver aquí.</p>
        <div class="nc-row nc-row-wrap" style="gap:12px;margin-bottom:16px">
          <div class="nc-field">
            <label>Fecha</label>
            <input type="date" id="nc-asis-fecha" value="${today}" />
          </div>
          <div class="nc-field">
            <label>Docente Titular</label>
            <select id="nc-asis-docente">
              <option value="">Seleccione docente</option>
              ${(window.ncAsisDocentesCache || []).map(d => '<option value="' + d.id + '">' + escapeHtml(d.display_name || ('Usuario ' + d.id)) + '</option>').join('')}
            </select>
          </div>
          <div class="nc-field">
            <label>Materia</label>
            <select id="nc-asis-materia">
              <option value="">Seleccione docente primero</option>
            </select>
          </div>
          <div class="nc-field">
            <label>Aula física</label>
            <select id="nc-asis-aula">
              <option value="">Seleccione aula</option>
              ${aulasFisicas.map(a => {
                const raw = String(a.nombre || '').trim();
                const code = raw.split('->')[0].trim().toUpperCase();
                return '<option value="' + a.id + '">' + escapeHtml(code) + '</option>';
              }).join('')}
            </select>
          </div>
          <div class="nc-field">
            <label>Grupo</label>
            <select id="nc-asis-grupo">
              <option value="">Seleccione grupo</option>
              ${aulas.map(a => '<option value="' + a.id + '">' + escapeHtml(a.nombre) + '</option>').join('')}
            </select>
          </div>
        </div>
        <div class="nc-row nc-row-wrap" id="nc-asis-xi-fac-wrap" style="display:none;gap:14px;margin-bottom:16px;align-items:flex-start">
          <div class="nc-field" style="flex:1;min-width:280px">
            <label style="display:block;margin-bottom:6px;font-weight:500">Filtrar por facultad (grupo Xi)</label>
            <div class="nc-row nc-row-wrap" style="gap:16px;align-items:center">
              ${xiFacCbHtml}
            </div>
            <p style="margin:6px 0 0;font-size:12px;color:#666">Podés marcar una o varias facultades para acotar la lista de alumnos del grupo.</p>
          </div>
        </div>
        <div class="nc-row nc-row-wrap" id="nc-asis-caps-car-wrap" style="display:none;gap:14px;margin-bottom:16px;align-items:flex-start">
          <div class="nc-field" style="flex:1;min-width:280px">
            <label style="display:block;margin-bottom:6px;font-weight:500">Filtrar por carrera (grupo CAPS)</label>
            <div class="nc-row nc-row-wrap" style="gap:16px;align-items:center">
              ${capsCarCbHtml}
            </div>
            <p style="margin:6px 0 0;font-size:12px;color:#666">Podés marcar una o varias carreras de Ingeniería. Ing. e Ingeniería se tratan como la misma carrera.</p>
          </div>
        </div>
        <div class="nc-row nc-row-wrap" style="gap:12px;margin-bottom:16px;align-items:flex-end">
          <div class="nc-field" style="min-width:160px;display: flex;align-items: flex-start;">
            <label class="nc-asis-chk-label">
              <input type="checkbox" id="nc-asis-reemplazante-chk" />
              Reemplazante
            </label>
          </div>
          <div class="nc-field" style="min-width:160px;display: flex;align-items: flex-start;">
            <label class="nc-asis-chk-label" title="Permite elegir cualquier materia de Newton, no solo las asignadas al docente">
              <input type="checkbox" id="nc-asis-otra-materia-chk" />
              Otra materia
            </label>
          </div>
          <div class="nc-field" id="nc-asis-reemplazante-wrap" style="display:none;min-width:260px">
            <label>Docente reemplazante *</label>
            <select id="nc-asis-reemplazante">
              <option value="">Seleccione reemplazante</option>
              ${(window.ncAsisDocentesCache || []).map(d => '<option value="' + d.id + '">' + escapeHtml(d.display_name || ('Usuario ' + d.id)) + '</option>').join('')}
            </select>
          </div>
          <div class="nc-field" id="nc-asis-reemplazante-motivo-wrap" style="display:none;min-width:300px;flex:1">
            <label>Motivo *</label>
            <textarea id="nc-asis-reemplazante-motivo" rows="2" placeholder="Motivo del reemplazo y materia/actividad desarrollada por el grupo" style="width:100%;padding:8px;border:1px solid #ddd;border-radius:6px"></textarea>
          </div>
        </div>
        <div class="nc-row nc-row-wrap" style="gap:12px;margin-bottom:16px;align-items:flex-end">
          <div class="nc-field" style="min-width:220px;display:none">
            <label style="display:flex;align-items:center;gap:8px;user-select:none">
              <input type="checkbox" id="nc-asis-use-subgrupos" />
              Usar subgrupos
            </label>
          </div>
          <div class="nc-field" id="nc-asis-sub-fac-wrap" style="display:none">
            <label>Facultad (subgrupos)</label>
            <select id="nc-asis-sub-fac">
              <option value="">Seleccione facultad</option>
              ${facultades.map(f => '<option value="' + f.id + '">' + escapeHtml(f.nombre) + '</option>').join('')}
            </select>
          </div>
          <div class="nc-field" id="nc-asis-sub-car-wrap" style="display:none">
            <label>Carrera (opcional)</label>
            <select id="nc-asis-sub-car">
              <option value="">Todas</option>
            </select>
          </div>
          <div class="nc-field" id="nc-asis-subgrupo-wrap" style="display:none">
            <label>Subgrupo</label>
            <select id="nc-asis-subgrupo" disabled>
              <option value="">Seleccione facultad o carrera</option>
            </select>
          </div>
        </div>
        <div id="nc-asis-marcar-list-wrap" style="display:none">
          <div class="nc-row" style="margin-bottom:12px;flex-wrap:wrap;gap:8px;align-items:center">
            <input type="text" id="nc-asis-buscar" placeholder="Buscar por nombre, apellido o CI" style="max-width:280px;padding:8px" />
            <div>
              <label style="display:block;margin-bottom:4px;font-size:12px;color:#666">Ordenar por</label>
              <select id="nc-asis-orden" style="padding:6px 8px;border:1px solid #ddd;border-radius:4px;font-size:13px">
                <option value="apellido" selected>Apellido</option>
                <option value="nombre">Nombre</option>
              </select>
            </div>
            <label class="nc-asis-chk-label" title="Ocultar N° deja más espacio para marcar asistencia en el celular">
              <input type="checkbox" id="nc-asis-mostrar-num" ${mostrarNumInit ? 'checked' : ''} />
              Mostrar N°
            </label>
            <span id="nc-asis-contador" style="font-weight:600;margin-left:auto"></span>
          </div>
          <div class="nc-asis-marcar-scroll">
            <table class="nc-table${mostrarNumInit ? '' : ' nc-asis-hide-num'}" id="nc-asis-marcar-table">
              <thead><tr>
                <th class="nc-asis-col-num">N°</th>
                <th class="nc-asis-col-nombre">Nombre</th>
                <th class="nc-asis-col-apellido">Apellido</th>
                <th class="nc-asis-col-asistio">Asistió</th>
                <th class="nc-asis-col-obs">Observación</th>
              </tr></thead>
              <tbody id="nc-asis-marcar-tbody"></tbody>
            </table>
          </div>
          <div class="nc-row" style="margin-top:16px;gap:8px;flex-wrap:wrap">
            <button type="button" class="nc-btn" id="nc-asis-guardar">Guardar asistencia</button>
            <button type="button" class="nc-btn" id="nc-asis-agregar-invitado" style="background:#fff;color:#333;border:1px solid #ccc">Agregar alumno invitado</button>
          </div>
        </div>
        <p id="nc-asis-marcar-msg" style="opacity:.8">Seleccione Fecha, Docente, Materia y Grupo para cargar la lista. La materia define el curso para la sesión, junto al grupo seleccionado.</p>
      </div>
    `;

    const fechaInp = contentEl.querySelector('#nc-asis-fecha');
    const docenteSel = contentEl.querySelector('#nc-asis-docente');
    const aulaSel = contentEl.querySelector('#nc-asis-aula');
    const grupoSel = contentEl.querySelector('#nc-asis-grupo');
    const materiaSel = contentEl.querySelector('#nc-asis-materia');
    const otraMateriaChk = contentEl.querySelector('#nc-asis-otra-materia-chk');
    const mostrarNumChk = contentEl.querySelector('#nc-asis-mostrar-num');
    const reemplazanteChk = contentEl.querySelector('#nc-asis-reemplazante-chk');
    const reemplazanteWrap = contentEl.querySelector('#nc-asis-reemplazante-wrap');
    const reemplazanteSel = contentEl.querySelector('#nc-asis-reemplazante');
    const reemplazanteMotivoWrap = contentEl.querySelector('#nc-asis-reemplazante-motivo-wrap');
    const reemplazanteMotivoInp = contentEl.querySelector('#nc-asis-reemplazante-motivo');
    const useSubgruposChk = contentEl.querySelector('#nc-asis-use-subgrupos');
    if (useSubgruposChk) {
      // Eliminamos el uso de subgrupos: los ocultamos para que los grupos (nuevos) sean la única forma.
      useSubgruposChk.checked = false;
      useSubgruposChk.style.display = 'none';
    }
    const subFacWrap = contentEl.querySelector('#nc-asis-sub-fac-wrap');
    const subCarWrap = contentEl.querySelector('#nc-asis-sub-car-wrap');
    const subFacSel = contentEl.querySelector('#nc-asis-sub-fac');
    const subCarSel = contentEl.querySelector('#nc-asis-sub-car');
    const subgrupoWrap = contentEl.querySelector('#nc-asis-subgrupo-wrap');
    const subgrupoSel = contentEl.querySelector('#nc-asis-subgrupo');
    const listWrap = contentEl.querySelector('#nc-asis-marcar-list-wrap');
    const msg = contentEl.querySelector('#nc-asis-marcar-msg');
    const xiFacWrap = contentEl.querySelector('#nc-asis-xi-fac-wrap');
    const capsCarWrap = contentEl.querySelector('#nc-asis-caps-car-wrap');
    const btnAgregarInvitado = contentEl.querySelector('#nc-asis-agregar-invitado');
    function getSelectedGrupo() {
      const id = grupoSel && grupoSel.value ? grupoSel.value : '';
      if (!id) return null;
      const fromList = aulas.find(a => String(a.id) === String(id)) || null;
      if (fromList) return fromList;
      const opt = grupoSel && grupoSel.selectedOptions && grupoSel.selectedOptions[0];
      const label = opt ? String(opt.textContent || '').trim() : '';
      if (!label) return null;
      return { id, nombre: label, curso_id: null };
    }
    function isCapsContext() {
      const g = getSelectedGrupo();
      if (!g) return false;
      if (isCapsName(g.nombre)) return true;
      const opt = grupoSel && grupoSel.selectedOptions && grupoSel.selectedOptions[0];
      const label = opt ? String(opt.textContent || '').trim() : '';
      return isCapsName(label);
    }
    function syncXiFacultadesPanel() {
      const g = getSelectedGrupo();
      const show = !!(g && isXiGroupName(g.nombre));
      if (!xiFacWrap) return;
      xiFacWrap.style.display = show ? 'block' : 'none';
      if (!show) {
        xiFacWrap.querySelectorAll('.nc-asis-xi-fac-cb').forEach(cb => { cb.checked = false; });
      }
    }
    function syncCapsCarrerasPanel() {
      const show = isCapsContext();
      if (!capsCarWrap) return;
      capsCarWrap.style.display = show ? 'block' : 'none';
      if (!show) {
        capsCarWrap.querySelectorAll('.nc-asis-caps-car-cb').forEach(cb => { cb.checked = false; });
      }
    }
    function syncGrupoFilterPanels() {
      syncXiFacultadesPanel();
      syncCapsCarrerasPanel();
    }
    function isCASS() {
      const a = getSelectedGrupo();
      return a && a.curso_nombre && String(a.curso_nombre).toUpperCase().indexOf('CASS') !== -1;
    }
    function setSubgruposUIEnabled(on) {
      const show = !!on;
      if (subFacWrap) subFacWrap.style.display = show ? 'block' : 'none';
      if (subCarWrap) subCarWrap.style.display = show ? 'block' : 'none';
      if (subgrupoWrap) subgrupoWrap.style.display = show ? 'block' : 'none';
      if (!show) {
        if (subFacSel) subFacSel.value = '';
        if (subCarSel) subCarSel.innerHTML = '<option value="">Todas</option>';
        if (subgrupoSel) {
          subgrupoSel.value = '';
          subgrupoSel.disabled = true;
          subgrupoSel.innerHTML = '<option value="">Seleccione facultad o carrera</option>';
        }
        marcarState.facultad_id = null;
        marcarState.carrera_id = null;
        marcarState.subgrupo = null;
      }
    }

    async function refreshCarrerasPorFacultad(fid) {
      if (!subCarSel) return;
      if (!fid) {
        subCarSel.innerHTML = '<option value="">Todas</option>';
        return;
      }
      try {
        const rows = await api('/carreras?facultad_id=' + encodeURIComponent(fid));
        const list = Array.isArray(rows) ? rows : (rows && Array.isArray(rows.items) ? rows.items : []);
        subCarSel.innerHTML = '<option value="">Todas</option>' + list.map(c => '<option value="' + c.id + '">' + escapeHtml(c.nombre) + '</option>').join('');
      } catch (_) {
        subCarSel.innerHTML = '<option value="">Error al cargar</option>';
      }
    }

    async function refreshSubgruposOpciones() {
      if (!subgrupoSel) return;
      // Prioridad: carrera > facultad.
      const fid = subFacSel && subFacSel.value ? Number(subFacSel.value) : null;
      const cid = subCarSel && subCarSel.value ? Number(subCarSel.value) : null;
      marcarState.facultad_id = fid;
      marcarState.carrera_id = cid;

      const grupo_id = grupoSel && grupoSel.value ? Number(grupoSel.value) : null;
      const materia_id = materiaSel && materiaSel.value ? Number(materiaSel.value) : null;
      if (!grupo_id || !materia_id || (!fid && !cid)) {
        subgrupoSel.disabled = true;
        subgrupoSel.innerHTML = '<option value="">Seleccione facultad o carrera</option>';
        subgrupoSel.value = '';
        marcarState.subgrupo = null;
        return;
      }
      let url = '/alumnos/subgrupos?aula_id=' + encodeURIComponent(grupo_id) + '&materia_id=' + encodeURIComponent(materia_id);
      if (cid) url += '&carrera_id=' + encodeURIComponent(cid);
      else if (fid) url += '&facultad_id=' + encodeURIComponent(fid);

      try {
        const res = await api(url);
        const items = (res && Array.isArray(res.items)) ? res.items : [];
        if (!items.length) {
          subgrupoSel.disabled = true;
          subgrupoSel.innerHTML = '<option value="">Sin subgrupos</option>';
          subgrupoSel.value = '';
          marcarState.subgrupo = null;
          return;
        }
        subgrupoSel.disabled = false;
        subgrupoSel.innerHTML = '<option value="">Todos los subgrupos</option>' + items.map(sg => '<option value="' + escapeHtml(String(sg)) + '">' + escapeHtml(String(sg)) + '</option>').join('');
      } catch (_) {
        subgrupoSel.disabled = true;
        subgrupoSel.innerHTML = '<option value="">Error al cargar</option>';
      }
    }

    function openAgregarInvitadoModal() {
      const modal = el('div', { class: 'nc-modal-overlay' });
      modal.innerHTML = `
        <div class="nc-modal nc-modal-scroll" style="max-width:600px;width:100%;background:#fff;border-radius:8px;box-shadow:0 4px 20px rgba(0,0,0,0.12)">
          <div class="nc-modal-header" style="padding:16px 20px;border-bottom:1px solid #e0e0e0;background:#fff;border-radius:8px 8px 0 0;display:flex;align-items:center;justify-content:space-between">
            <h3 style="margin:0;font-size:18px;font-weight:600;color:#333">Agregar alumno invitado</h3>
            <button type="button" class="nc-modal-close" style="color:#555;font-size:24px;font-weight:bold;background:transparent;border:none;cursor:pointer;padding:0;width:32px;height:32px;display:flex;align-items:center;justify-content:center;line-height:1">&times;</button>
          </div>
          <div class="nc-modal-body" style="padding:20px;max-height:calc(90vh - 160px);overflow-y:auto">
            <p style="margin:0 0 8px;color:#555;font-size:14px">Busque por CI, nombre o apellido para agregar un alumno que no pertenece a este grupo aula.</p>
            <input type="text" id="nc-asis-extra-search" placeholder="Buscar por CI, nombre o apellido" style="width:100%;padding:8px 10px;border:1px solid #ddd;border-radius:6px;font-size:14px;margin-bottom:12px" />
            <div id="nc-asis-extra-results" style="min-height:40px;font-size:14px;color:#555"></div>
          </div>
          <div class="nc-modal-footer" style="padding:12px 20px;border-top:1px solid #e0e0e0;background:#fafafa;border-radius:0 0 8px 8px;display:flex;justify-content:flex-end;gap:10px">
            <button type="button" class="nc-btn nc-modal-close-btn" style="background:#fff;color:#333;padding:8px 18px;border:1px solid #333;border-radius:6px;cursor:pointer">Cerrar</button>
          </div>
        </div>
      `;
      const close = () => modal.remove();
      modal.onclick = (e) => { if (e.target === modal) close(); };
      const btnClose = modal.querySelector('.nc-modal-close-btn');
      const btnX = modal.querySelector('.nc-modal-close');
      if (btnClose) btnClose.onclick = close;
      if (btnX) btnX.onclick = close;
      document.body.appendChild(modal);

      const searchInput = modal.querySelector('#nc-asis-extra-search');
      const resultsEl = modal.querySelector('#nc-asis-extra-results');
      let timer = null;

      async function doSearch(term) {
        const q = (term || '').trim();
        if (q.length < 3) {
          resultsEl.innerHTML = '<p style="margin:8px 0;color:#777">Escriba al menos 3 caracteres para buscar.</p>';
          return;
        }
        resultsEl.innerHTML = '<p style="margin:8px 0;color:#777">Buscando...</p>';
        try {
          const res = await api('/alumnos?search=' + encodeURIComponent(q) + '&order_by=apellidos&order=ASC');
          const items = (res && res.items) ? res.items : (Array.isArray(res) ? res : []);
          if (!items.length) {
            resultsEl.innerHTML = '<p style="margin:8px 0;color:#777">No se encontraron alumnos con ese criterio.</p>';
            return;
          }
          resultsEl.innerHTML = items.map(a => {
            const ya = marcarState.alumnos.some(x => Number(x.id) === Number(a.id));
            const esOtraAula = a.aula_id && String(a.aula_id) !== String(marcarState.aula_id);
            const extraLabel = esOtraAula ? ' • Otro grupo' : '';
            return `
              <div data-alumno-id="${a.id}" style="display:flex;align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid #eee">
                <div>
                  <div style="font-weight:500">${escapeHtml(((a.nombres || '') + ' ' + (a.apellidos || '')).trim() || '-')}</div>
                  <div style="font-size:12px;color:#666">CI: ${escapeHtml(a.ci || '-')}<span style="color:${esOtraAula ? '#c62828' : '#999'}">${extraLabel}</span></div>
                </div>
                ${ya ? '<span style="font-size:12px;color:#999">Ya agregado</span>' : '<button type="button" class="nc-btn" data-add-invitado="' + a.id + '" style="padding:4px 10px;font-size:12px">Agregar</button>'}
              </div>
            `;
          }).join('');
          resultsEl.querySelectorAll('[data-add-invitado]').forEach(btn => {
            btn.onclick = () => {
              const id = Number(btn.getAttribute('data-add-invitado'));
              const alumno = items.find(x => Number(x.id) === id);
              if (!alumno) return;
              if (!marcarState.alumnos.some(x => Number(x.id) === id)) {
                marcarState.alumnos.push(alumno);
                if (!marcarState.items[id]) marcarState.items[id] = { asistio: false, observacion: '' };
                renderMarcarTable();
                scheduleMarcarDraftSave();
              }
              close();
            };
          });
        } catch (e) {
          resultsEl.innerHTML = '<p style="margin:8px 0;color:#b00">Error al buscar: ' + escapeHtml(e && e.message ? e.message : String(e)) + '</p>';
        }
      }

      if (searchInput) {
        searchInput.addEventListener('input', () => {
          const value = searchInput.value || '';
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => doSearch(value), 350);
        });
        searchInput.focus();
      }
      doSearch('');
    }

    async function loadAlumnos(opts) {
      const mergeItems = opts && opts.mergeItems ? opts.mergeItems : null;
      const mergeAlumnos = opts && opts.mergeAlumnos ? opts.mergeAlumnos : null;
      const grupo_id = grupoSel && grupoSel.value ? grupoSel.value : '';
      const materia_id = materiaSel && materiaSel.value ? materiaSel.value : '';
      // Importante: el grupo se filtra por docentes+materia en el frontend y por
      // membresías reales en el backend. No aplicamos filtro de curso aquí,
      // porque el curso asociado a una "aula/grupo" puede no coincidir con el curso
      // en el que el alumno está inscrito.
      const curso_id = '';
      const docente_id = docenteSel && docenteSel.value ? docenteSel.value : '';
      if (!docente_id) { listWrap.style.display = 'none'; msg.style.display = 'block'; msg.textContent = 'Seleccione docente.'; return; }
      if (!materia_id) { listWrap.style.display = 'none'; msg.style.display = 'block'; msg.textContent = 'Seleccione materia.'; return; }
      if (!grupo_id) { listWrap.style.display = 'none'; msg.style.display = 'block'; msg.textContent = 'Seleccione grupo.'; return; }
      msg.style.display = 'none';
      try {
        // Volvemos a filtrar principalmente por aula_id (compatibilidad con datos existentes)
        let url = '/alumnos?aula_id=' + encodeURIComponent(grupo_id);
        // Sin filtro por curso.
        if (useSubgruposChk && useSubgruposChk.checked) {
          const fid = subFacSel && subFacSel.value ? subFacSel.value : '';
          const cid = subCarSel && subCarSel.value ? subCarSel.value : '';
          if (cid) url += '&carrera_id=' + encodeURIComponent(cid);
          else if (fid) url += '&facultad_id=' + encodeURIComponent(fid);
        }
        if (subgrupoSel && subgrupoSel.value) url += '&subgrupo=' + encodeURIComponent(subgrupoSel.value);
        if (materia_id) url += '&materia_id=' + encodeURIComponent(materia_id);
        if (xiFacWrap && xiFacWrap.style.display !== 'none') {
          const xiIds = [];
          xiFacWrap.querySelectorAll('.nc-asis-xi-fac-cb:checked').forEach(cb => {
            const fid = Number(cb.getAttribute('data-facultad-id') || 0);
            if (fid > 0) xiIds.push(fid);
          });
          if (xiIds.length) url += '&facultad_ids=' + encodeURIComponent(xiIds.join(','));
        }
        if (capsCarWrap && capsCarWrap.style.display !== 'none') {
          const capsIds = [];
          capsCarWrap.querySelectorAll('.nc-asis-caps-car-cb:checked').forEach(cb => {
            String(cb.getAttribute('data-carrera-ids') || '').split(',').forEach(part => {
              const cid = Number(String(part).trim());
              if (cid > 0) capsIds.push(cid);
            });
          });
          if (capsIds.length) url += '&carrera_ids=' + encodeURIComponent(capsIds.join(','));
        }
        const res = await api(url);
        let list = (res && res.items) ? res.items : (Array.isArray(res) ? res : []);
        marcarState.alumnos = list;
        marcarState.grupo_id = grupo_id;
        marcarState.aula_id = aulaSel && aulaSel.value ? aulaSel.value : '';
        marcarState.curso_id = null;
        marcarState.facultad_id = (useSubgruposChk && useSubgruposChk.checked && subFacSel && subFacSel.value) ? Number(subFacSel.value) : null;
        marcarState.carrera_id = (useSubgruposChk && useSubgruposChk.checked && subCarSel && subCarSel.value) ? Number(subCarSel.value) : null;
        marcarState.materia_id = materia_id;
        marcarState.fecha = fechaInp.value;
        const titularId = docenteSel && docenteSel.value ? Number(docenteSel.value) : null;
        const replId = (reemplazanteChk && reemplazanteChk.checked && reemplazanteSel && reemplazanteSel.value)
          ? Number(reemplazanteSel.value)
          : null;
        marcarState.docente_encargado_id = replId || titularId;
        marcarState.subgrupo = subgrupoSel && subgrupoSel.value ? subgrupoSel.value : null;
        if (mergeItems) {
          const merged = {};
          list.forEach(a => {
            const sid = String(a.id);
            const fromDraft = mergeItems[sid] || mergeItems[a.id];
            merged[a.id] = fromDraft
              ? { asistio: !!fromDraft.asistio, observacion: String(fromDraft.observacion || '') }
              : { asistio: false, observacion: '' };
          });
          if (mergeAlumnos && Array.isArray(mergeAlumnos)) {
            mergeAlumnos.forEach(a => {
              const aid = Number(a.id);
              if (!aid) return;
              if (!marcarState.alumnos.some(x => Number(x.id) === aid)) {
                marcarState.alumnos.push(a);
              }
              const sid = String(aid);
              if (!merged[aid]) {
                const fromDraft = mergeItems[sid] || mergeItems[aid];
                merged[aid] = fromDraft
                  ? { asistio: !!fromDraft.asistio, observacion: String(fromDraft.observacion || '') }
                  : { asistio: false, observacion: '' };
              }
            });
          }
          marcarState.items = merged;
          marcarDraftDirty = hasMarcarUnsavedChanges();
        } else {
          marcarState.items = {};
          list.forEach(a => { marcarState.items[a.id] = { asistio: false, observacion: '' }; });
        }
        renderMarcarTable();
        listWrap.style.display = 'block';
        scheduleMarcarDraftSave();
        if (!mergeItems) updateMarcarDraftHint();
      } catch (e) {
        msg.textContent = 'Error al cargar alumnos: ' + e.message;
        msg.style.display = 'block';
        listWrap.style.display = 'none';
      }
    }

    function renderMarcarTable() {
      const search = (contentEl.querySelector('#nc-asis-buscar') || {}).value || '';
      const term = search.toLowerCase().trim();
      let filtered = marcarState.alumnos.slice();
      if (term) {
        filtered = filtered.filter(a =>
          (a.nombres || '').toLowerCase().includes(term) ||
          (a.apellidos || '').toLowerCase().includes(term) ||
          (a.ci || '').toLowerCase().includes(term)
        );
      }
      const sortBy = marcarState.sortBy || 'apellido';
      filtered.sort((a, b) => {
        const an = (a.nombres || '').toLowerCase();
        const aa = (a.apellidos || '').toLowerCase();
        const bn = (b.nombres || '').toLowerCase();
        const ba = (b.apellidos || '').toLowerCase();
        if (sortBy === 'nombre') {
          return an.localeCompare(bn) || aa.localeCompare(ba);
        }
        return aa.localeCompare(ba) || an.localeCompare(bn);
      });
      const tbody = contentEl.querySelector('#nc-asis-marcar-tbody');
      if (!tbody) return;
      tbody.innerHTML = filtered.map((a, idx) => {
        const it = marcarState.items[a.id] || { asistio: false, observacion: '' };
        const asistioId = `nc-asis-toggle-${a.id}`;
        return `
          <tr data-alumno-id="${a.id}">
            <td class="nc-asis-col-num" style="color:#666;font-weight:600">${idx + 1}</td>
            <td class="nc-asis-col-nombre">${escapeHtml(a.nombres || '')}</td>
            <td class="nc-asis-col-apellido">${escapeHtml(a.apellidos || '')}</td>
            <td class="nc-asis-col-asistio nc-asis-acciones">
              <label class="nc-toggle-switch" title="${it.asistio ? 'Asistió' : 'No asistió'}">
                <input type="checkbox" id="${asistioId}" data-alumno-id="${a.id}" ${it.asistio ? 'checked' : ''} />
                <span class="nc-toggle-slider"></span>
              </label>
            </td>
            <td class="nc-asis-col-obs"><input type="text" class="nc-asis-obs" data-alumno-id="${a.id}" value="${escapeHtml(it.observacion || '')}" placeholder="Obs." style="padding:6px" /></td>
          </tr>
        `;
      }).join('');

      const presentes = marcarState.alumnos.filter(a => (marcarState.items[a.id] || {}).asistio !== false).length;
      const contador = contentEl.querySelector('#nc-asis-contador');
      if (contador) contador.textContent = presentes + ' / ' + marcarState.alumnos.length + ' alumnos';

      tbody.querySelectorAll('input[type="checkbox"][data-alumno-id]').forEach(toggle => {
        toggle.onchange = function () {
          const aid = Number(toggle.dataset.alumnoId);
          const asistio = toggle.checked;
          if (!marcarState.items[aid]) marcarState.items[aid] = { asistio: false, observacion: '' };
          marcarState.items[aid].asistio = asistio;
          const pres = marcarState.alumnos.filter(a => (marcarState.items[a.id] || {}).asistio !== false).length;
          if (contador) contador.textContent = pres + ' / ' + marcarState.alumnos.length + ' alumnos';
          scheduleMarcarDraftSave();
        };
      });
      tbody.querySelectorAll('.nc-asis-obs').forEach(inp => {
        inp.oninput = function () {
          const aid = Number(inp.dataset.alumnoId);
          if (!marcarState.items[aid]) marcarState.items[aid] = { asistio: false, observacion: '' };
          marcarState.items[aid].observacion = inp.value.trim();
          scheduleMarcarDraftSave();
        };
      });
    }

    async function loadDocentesPorMateria(materiaId) {
      const sel = contentEl.querySelector('#nc-asis-docente');
      if (!sel) return;
      sel.innerHTML = '<option value="">Seleccione docente</option>';
      marcarState.docente_encargado_id = null;
      if (!materiaId) {
        sel.innerHTML = '<option value="">Seleccione materia primero</option>';
        return;
      }
      try {
        const res = await api('/materias/' + encodeURIComponent(materiaId) + '/docentes');
        const items = (res && res.items) ? res.items : [];
        items.forEach(d => {
          const opt = document.createElement('option');
          opt.value = d.user_id;
          opt.textContent = escapeHtml(d.display_name || ('Usuario ' + d.user_id));
          sel.appendChild(opt);
        });
        // Autocompletar el docente si el usuario actual es uno de los docentes de la materia.
        const currentId = (typeof currentUserId !== 'undefined' && currentUserId != null)
          ? Number(currentUserId)
          : null;
        if (currentId && items.some(d => Number(d.user_id) === currentId)) {
          sel.value = String(currentId);
          marcarState.docente_encargado_id = currentId;
        }
      } catch (_) {
        sel.innerHTML = '<option value="">Error al cargar docentes</option>';
      }
    }

    let allowedCursoIds = [];

    function getAulaFisicaCodeFromNombre(nombre) {
      return String(nombre || '').trim().split('->')[0].trim().toUpperCase();
    }
    function getAulaById(id) {
      return aulas.find(a => String(a.id) === String(id)) || null;
    }

    function refiltrarGrupoYCargarOpciones(filtroFisicaCode) {
      if (!grupoSel) return;
      // Regla: el aula física (K,L,M,N,X,Z,P,S) NO filtra los grupos.
      // Pero: si una fila tiene nombre tipo `K -> Kappa`, `L -> Lambda`, etc,
      // en "Grupo" debemos mostrar Kappa/Lambda (no excluirla).
      let gruposFiltrados = [];
      for (const a of (aulas || [])) {
        const nombre = String(a.nombre || '');
        const hasArrow = nombre.indexOf('->') !== -1;
        const code = getAulaFisicaCodeFromNombre(nombre);
        const isFisica = (codigoAulaFisicaSet && codigoAulaFisicaSet.has(code));

        // Excluimos solo las aulas físicas "puras" sin `->` (ej. nombre = "K")
        if (isFisica && !hasArrow) continue;
        gruposFiltrados.push(a);
      }
      grupoSel.innerHTML = '<option value="">Seleccione grupo</option>' + gruposFiltrados.map(a => {
        const nombre = String(a.nombre || '');
        const label = nombre.indexOf('->') !== -1 ? nombre.split('->')[1].trim() : nombre;
        return '<option value="' + a.id + '">' + escapeHtml(label) + '</option>';
      }).join('');

      marcarState.grupo_id = null;
      marcarState.curso_id = null;
      grupoSel.value = '';
      marcarState.alumnos = [];
      marcarState.items = {};
      if (listWrap) listWrap.style.display = 'none';
      if (msg) { msg.style.display = 'block'; msg.textContent = 'Seleccione el Grupo para cargar la lista.'; }
      syncGrupoFilterPanels();
    }

    async function cargarGruposPorMateria(materiaId) {
      if (!grupoSel) return;
      if (!materiaId) {
        grupoSel.innerHTML = '<option value="">Seleccione grupo</option>';
        syncGrupoFilterPanels();
        return;
      }
      try {
        const res = await api('/asistencia/materias/' + encodeURIComponent(materiaId) + '/grupos');
        const items = (res && res.items) ? res.items : [];

        // Filtro de UI: excluir las aulas físicas "puras" (K, L, M, ... sin `->`).
        // Si el nombre tiene `->` (ej. `K -> Kappa`), lo mostramos como grupo.
        const filtered = items.filter(a => {
          const raw = String(a.nombre || '').trim();
          const hasArrow = raw.indexOf('->') !== -1;
          const code = getAulaFisicaCodeFromNombre(raw);
          const isFisica = codigoAulaFisicaSet.has(code);
          return !(isFisica && !hasArrow);
        });

        grupoSel.innerHTML = '<option value="">Seleccione grupo</option>' + filtered.map(a => {
          const raw = String(a.nombre || '').trim();
          const label = raw.indexOf('->') !== -1 ? raw.split('->')[1].trim() : raw;
          return '<option value="' + a.id + '">' + escapeHtml(label) + '</option>';
        }).join('');

        // Reset de estado de lista porque cambió el dropdown de grupos.
        marcarState.grupo_id = null;
        marcarState.curso_id = null;
        grupoSel.value = '';
        marcarState.alumnos = [];
        marcarState.items = {};
        if (listWrap) listWrap.style.display = 'none';
        if (msg) { msg.style.display = 'block'; msg.textContent = 'Seleccione el Grupo para cargar la lista.'; }
        syncGrupoFilterPanels();
      } catch (e) {
        grupoSel.innerHTML = '<option value="">Error al cargar grupos</option>';
        syncGrupoFilterPanels();
      }
    }

    async function refreshAulasFisicasYGruposPorDocenteMateria() {
      const didTit = docenteSel && docenteSel.value ? docenteSel.value : '';
      const didRepl = (reemplazanteChk && reemplazanteChk.checked && reemplazanteSel && reemplazanteSel.value)
        ? reemplazanteSel.value
        : '';
      const did = didRepl || didTit;
      const materiaId = materiaSel && materiaSel.value ? materiaSel.value : '';

      if (!did || !materiaId) {
        allowedCursoIds = [];
        if (aulaSel) aulaSel.innerHTML = '<option value="">Seleccione aula</option>';
        if (grupoSel) grupoSel.innerHTML = '<option value="">Seleccione grupo</option>';
        marcarState.aula_id = '';
        marcarState.grupo_id = null;
        marcarState.curso_id = null;
        marcarState.alumnos = [];
        marcarState.items = {};
        if (listWrap) listWrap.style.display = 'none';
        if (msg) { msg.style.display = 'block'; msg.textContent = 'Seleccione docente y materia para cargar las opciones.'; }
        syncGrupoFilterPanels();
        return;
      }

      // Para evitar dropdowns vacíos: mostramos aulas físicas y grupos según la base
      // de `aulas`, y dejamos que `/alumnos` filtre por materia y membresías reales.
      const fisicaCodeSel = aulaSel && aulaSel.value ? getAulaFisicaCodeFromNombre(getAulaById(aulaSel.value)?.nombre) : null;

      if (aulaSel) {
        aulaSel.innerHTML = '<option value="">Seleccione aula</option>' + aulasFisicas.map(a => {
          const code = getAulaFisicaCodeFromNombre(a.nombre);
          return '<option value="' + a.id + '">' + escapeHtml(code) + '</option>';
        }).join('');
        if (fisicaCodeSel && !aulasFisicas.some(a => String(a.id) === String(aulaSel.value))) {
          aulaSel.value = '';
        }
      }
      // El dropdown de grupos debe mostrar solo los grupos con alumnos inscriptos a esta materia.
      await cargarGruposPorMateria(materiaId);
      syncGrupoFilterPanels();
    }

    if (aulaSel) aulaSel.addEventListener('change', async () => {
      marcarState.aula_id = aulaSel.value ? Number(aulaSel.value) : null;
      // El aula física no debe filtrar el dropdown de grupos.
    });

    if (grupoSel) grupoSel.addEventListener('change', async () => {
      marcarState.grupo_id = grupoSel.value ? Number(grupoSel.value) : null;
      const selectedGrupo = getSelectedGrupo();
      marcarState.curso_id = (selectedGrupo && selectedGrupo.curso_id) ? Number(selectedGrupo.curso_id) : null;
      syncGrupoFilterPanels();
      if (useSubgruposChk && useSubgruposChk.checked) await refreshSubgruposOpciones();
      await loadAlumnos();
    });

    if (materiaSel) materiaSel.addEventListener('change', async () => {
      marcarState.materia_id = materiaSel.value ? Number(materiaSel.value) : null;
      // Refrescar opciones de aulas/grupos para que solo muestre grupos de la materia seleccionada.
      await refreshAulasFisicasYGruposPorDocenteMateria();
    });
    if (useSubgruposChk) useSubgruposChk.addEventListener('change', async () => {
      const on = !!useSubgruposChk.checked;
      setSubgruposUIEnabled(on);
      if (on) {
        await refreshCarrerasPorFacultad(subFacSel && subFacSel.value ? subFacSel.value : '');
        await refreshSubgruposOpciones();
      }
      loadAlumnos();
    });
    if (subFacSel) subFacSel.addEventListener('change', async () => {
      await refreshCarrerasPorFacultad(subFacSel.value);
      if (subCarSel) subCarSel.value = '';
      await refreshSubgruposOpciones();
      loadAlumnos();
    });
    if (subCarSel) subCarSel.addEventListener('change', async () => {
      await refreshSubgruposOpciones();
      loadAlumnos();
    });
    if (subgrupoSel) subgrupoSel.addEventListener('change', () => { marcarState.subgrupo = subgrupoSel.value ? subgrupoSel.value : null; loadAlumnos(); });
    if (xiFacWrap) {
      xiFacWrap.addEventListener('change', (e) => {
        const t = e.target;
        if (t && t.classList && t.classList.contains('nc-asis-xi-fac-cb')) loadAlumnos();
      });
    }
    if (capsCarWrap) {
      capsCarWrap.addEventListener('change', (e) => {
        const t = e.target;
        if (t && t.classList && t.classList.contains('nc-asis-caps-car-cb')) loadAlumnos();
      });
    }
    if (reemplazanteChk && reemplazanteWrap) {
      reemplazanteChk.addEventListener('change', () => {
        const on = !!reemplazanteChk.checked;
        reemplazanteWrap.style.display = on ? 'block' : 'none';
        if (reemplazanteMotivoWrap) reemplazanteMotivoWrap.style.display = on ? 'block' : 'none';
        if (!on && reemplazanteSel) reemplazanteSel.value = '';
        if (!on && reemplazanteMotivoInp) reemplazanteMotivoInp.value = '';
      });
    }
    if (reemplazanteSel) reemplazanteSel.addEventListener('change', () => loadAlumnos());
    fechaInp.addEventListener('change', () => {
      marcarState.fecha = fechaInp.value;
      scheduleMarcarDraftSave();
    });
    contentEl.addEventListener('change', (e) => {
      const sel = e.target;
      if (sel && sel.id === 'nc-asis-orden') {
        marcarState.sortBy = sel.value === 'nombre' ? 'nombre' : 'apellido';
        renderMarcarTable();
      }
    });
    if (mostrarNumChk) {
      mostrarNumChk.addEventListener('change', () => {
        const show = !!mostrarNumChk.checked;
        const table = contentEl.querySelector('#nc-asis-marcar-table');
        if (table) table.classList.toggle('nc-asis-hide-num', !show);
        try { localStorage.setItem(STORAGE_KEY_MOSTRAR_NUM, show ? '1' : '0'); } catch (_) { /* ignore */ }
      });
    }
    let allMateriasCache = null;
    function isOtraMateria() {
      return !!(otraMateriaChk && otraMateriaChk.checked);
    }
    async function fetchAllMaterias() {
      if (allMateriasCache) return allMateriasCache;
      const matRes = await api('/materias?activo=1');
      allMateriasCache = (matRes && matRes.items) ? matRes.items : [];
      return allMateriasCache;
    }
    function fillMateriaSelect(matItems, keepValue) {
      if (!materiaSel) return;
      const items = Array.isArray(matItems) ? matItems : [];
      materiaSel.innerHTML = '<option value="">Seleccione materia</option>' + items.map(m => '<option value="' + m.id + '">' + escapeHtml(m.nombre) + '</option>').join('');
      if (keepValue && items.some(m => String(m.id) === String(keepValue))) {
        materiaSel.value = String(keepValue);
      }
    }
    async function loadMateriasYCursosPorDocente(did, opts) {
      const keepValue = opts && opts.keepValue != null
        ? String(opts.keepValue)
        : (materiaSel && materiaSel.value ? String(materiaSel.value) : '');
      if (isOtraMateria()) {
        try {
          fillMateriaSelect(await fetchAllMaterias(), keepValue);
        } catch (_) {
          if (materiaSel) materiaSel.innerHTML = '<option value="">Error al cargar</option>';
        }
        return;
      }
      if (!did) {
        if (materiaSel) materiaSel.innerHTML = '<option value="">Seleccione docente primero</option>';
        return;
      }
      try {
        const matRes = await api('/docentes/' + encodeURIComponent(did) + '/materias');
        fillMateriaSelect((matRes && matRes.items) ? matRes.items : [], keepValue);
      } catch (_) {
        if (materiaSel) materiaSel.innerHTML = '<option value="">Error al cargar</option>';
      }
    }
    function resetGrupoYLista(message) {
      allowedCursoIds = [];
      marcarState.materia_id = null;
      marcarState.grupo_id = null;
      marcarState.curso_id = null;
      marcarState.aula_id = '';
      if (aulaSel) aulaSel.innerHTML = '<option value="">Seleccione aula</option>';
      if (grupoSel) grupoSel.innerHTML = '<option value="">Seleccione grupo</option>';
      marcarState.alumnos = [];
      marcarState.items = {};
      if (listWrap) listWrap.style.display = 'none';
      if (msg) { msg.style.display = 'block'; msg.textContent = message || 'Seleccione Materia para cargar las opciones.'; }
      syncGrupoFilterPanels();
    }
    if (otraMateriaChk) {
      otraMateriaChk.addEventListener('change', async () => {
        const did = docenteSel && docenteSel.value ? docenteSel.value : '';
        const prev = materiaSel && materiaSel.value ? materiaSel.value : '';
        await loadMateriasYCursosPorDocente(did, { keepValue: prev });
        const stillSelected = materiaSel && materiaSel.value && String(materiaSel.value) === String(prev);
        if (!stillSelected) {
          resetGrupoYLista(isOtraMateria() ? 'Seleccione materia para cargar las opciones.' : 'Seleccione Materia para cargar las opciones.');
        } else {
          marcarState.materia_id = Number(materiaSel.value);
        }
        scheduleMarcarDraftSave();
      });
    }
    if (docenteSel) docenteSel.addEventListener('change', async () => {
      const did = docenteSel.value;
      const replId = (reemplazanteChk && reemplazanteChk.checked && reemplazanteSel && reemplazanteSel.value)
        ? Number(reemplazanteSel.value)
        : null;
      marcarState.docente_encargado_id = replId || (did ? Number(did) : null);
      const keepMateria = isOtraMateria() && materiaSel && materiaSel.value ? materiaSel.value : '';
      await loadMateriasYCursosPorDocente(did, { keepValue: keepMateria });
      if (keepMateria && materiaSel && String(materiaSel.value) === String(keepMateria)) {
        marcarState.materia_id = Number(keepMateria);
        scheduleMarcarDraftSave();
        return;
      }
      resetGrupoYLista('Seleccione Materia para cargar las opciones.');
    });
    const currentUserId = (window.NC_APP && window.NC_APP.currentUserId != null) ? Number(window.NC_APP.currentUserId) : null;
    const docentes = (window.ncAsisDocentesCache && Array.isArray(window.ncAsisDocentesCache)) ? window.ncAsisDocentesCache : [];
    const busqueda = contentEl.querySelector('#nc-asis-buscar');
    if (busqueda) busqueda.addEventListener('input', () => renderMarcarTable());

    // Configuración del selector de cursos (checkbox desplegable)
    // selector de cursos multi ya no se usa

    const btnGuardarAsist = contentEl.querySelector('#nc-asis-guardar');
    btnGuardarAsist.addEventListener('click', withButtonLock(btnGuardarAsist, async () => {
      if (!marcarState.fecha || !marcarState.docente_encargado_id || !marcarState.grupo_id || !marcarState.materia_id) {
        alert('Seleccione fecha, docente, materia y grupo.');
        return;
      }
      const isReemplazo = !!(reemplazanteChk && reemplazanteChk.checked);
      const motivoReemplazo = reemplazanteMotivoInp ? String(reemplazanteMotivoInp.value || '').trim() : '';
      if (isReemplazo) {
        if (!reemplazanteSel || !reemplazanteSel.value) {
          alert('Seleccione el docente reemplazante.');
          return;
        }
        if (!motivoReemplazo) {
          alert('Ingrese el motivo del reemplazo.');
          return;
        }
      }
      if (!confirm('¿Guardar el registro de asistencia? Esta acción guardará la lista actual.')) return;
      const items = marcarState.alumnos.map(a => ({
        alumno_id: a.id,
        asistio: (marcarState.items[a.id] || {}).asistio !== false ? 1 : 0,
        observacion: (marcarState.items[a.id] || {}).observacion || '',
      }));
      const body = {
        fecha: marcarState.fecha,
        materia_id: marcarState.materia_id ? Number(marcarState.materia_id) : null,
        aula_id: marcarState.aula_id ? Number(marcarState.aula_id) : null,
        docente_encargado_id: marcarState.docente_encargado_id,
        items,
      };
      body.observacion_general = isReemplazo ? motivoReemplazo : null;
      if (marcarState.grupo_id) body.grupo_id = Number(marcarState.grupo_id);
      if (marcarState.subgrupo) body.subgrupo = marcarState.subgrupo;
      try {
        await api('/asistencia/sesiones', {
          method: 'POST',
          body: JSON.stringify(body),
        });
        alert('Asistencia guardada correctamente.');
        marcarState.items = {};
        clearMarcarDraft();
        renderMarcarTable();
      } catch (e) {
        alert('Error al guardar: ' + e.message);
      }
    }, { loadingText: 'Guardando...' }));

    setSubgruposUIEnabled(false);
    const btnInv = contentEl.querySelector('#nc-asis-agregar-invitado');
    if (btnInv) btnInv.addEventListener('click', () => openAgregarInvitadoModal());

    async function tryRestoreMarcarDraft() {
      const draft = loadMarcarDraft();
      if (!draft || !draft.grupo_id || !draft.materia_id || !draft.docente_encargado_id) {
        updateMarcarDraftHint();
        return;
      }
      try {
        if (fechaInp && draft.fecha) {
          fechaInp.value = draft.fecha;
          marcarState.fecha = draft.fecha;
        }
        const titularRestore = draft.docente_titular_id || draft.docente_encargado_id;
        if (otraMateriaChk) otraMateriaChk.checked = !!draft.otra_materia;
        if (docenteSel && titularRestore) {
          docenteSel.value = String(titularRestore);
          marcarState.docente_encargado_id = Number(titularRestore);
          await loadMateriasYCursosPorDocente(String(titularRestore), { keepValue: draft.materia_id || '' });
        } else if (draft.otra_materia) {
          await loadMateriasYCursosPorDocente('', { keepValue: draft.materia_id || '' });
        }
        if (materiaSel && draft.materia_id) {
          materiaSel.value = String(draft.materia_id);
          marcarState.materia_id = Number(draft.materia_id);
          await refreshAulasFisicasYGruposPorDocenteMateria();
        }
        if (aulaSel && draft.aula_id) aulaSel.value = String(draft.aula_id);
        if (grupoSel && draft.grupo_id) {
          grupoSel.value = String(draft.grupo_id);
          marcarState.grupo_id = Number(draft.grupo_id);
          const selectedGrupo = getSelectedGrupo();
          marcarState.curso_id = (selectedGrupo && selectedGrupo.curso_id) ? Number(selectedGrupo.curso_id) : null;
        }
        syncGrupoFilterPanels();
        if (draft.xiFacultadIds && draft.xiFacultadIds.length && xiFacWrap) {
          const idSet = new Set(draft.xiFacultadIds.map(Number));
          xiFacWrap.querySelectorAll('.nc-asis-xi-fac-cb').forEach(cb => {
            const fid = Number(cb.getAttribute('data-facultad-id') || 0);
            cb.checked = idSet.has(fid);
          });
        }
        if (draft.capsCarreraIds && draft.capsCarreraIds.length && capsCarWrap) {
          const idSet = new Set(draft.capsCarreraIds.map(Number));
          capsCarWrap.querySelectorAll('.nc-asis-caps-car-cb').forEach(cb => {
            const ids = String(cb.getAttribute('data-carrera-ids') || '').split(',').map(Number);
            cb.checked = ids.some(id => id > 0 && idSet.has(id));
          });
        }
        if (draft.reemplazante && reemplazanteChk) {
          reemplazanteChk.checked = !!draft.reemplazante.checked;
          if (reemplazanteWrap) reemplazanteWrap.style.display = draft.reemplazante.checked ? 'block' : 'none';
          if (reemplazanteMotivoWrap) reemplazanteMotivoWrap.style.display = draft.reemplazante.checked ? 'block' : 'none';
          if (reemplazanteSel && draft.reemplazante.id) reemplazanteSel.value = String(draft.reemplazante.id);
          if (reemplazanteMotivoInp && draft.reemplazante.motivo) reemplazanteMotivoInp.value = draft.reemplazante.motivo;
        }
        if (draft.sortBy) {
          marcarState.sortBy = draft.sortBy;
          const ordenSel = contentEl.querySelector('#nc-asis-orden');
          if (ordenSel) ordenSel.value = draft.sortBy === 'nombre' ? 'nombre' : 'apellido';
        }
        await loadAlumnos({
          mergeItems: draft.items || {},
          mergeAlumnos: draft.alumnos || [],
        });
        updateMarcarDraftHint(true);
      } catch (_) {
        updateMarcarDraftHint();
      }
    }

    const draftOnLoad = loadMarcarDraft();
    let restoredFromDraft = false;
    if (draftOnLoad && draftOnLoad.grupo_id && draftOnLoad.materia_id) {
      await tryRestoreMarcarDraft();
      restoredFromDraft = marcarState.alumnos.length > 0;
    }
    if (!restoredFromDraft && currentUserId && docenteSel && docentes.some(d => Number(d.id) === currentUserId)) {
      docenteSel.value = String(currentUserId);
      marcarState.docente_encargado_id = currentUserId;
      await loadMateriasYCursosPorDocente(String(currentUserId));
      allowedCursoIds = [];
      if (aulaSel) aulaSel.innerHTML = '<option value="">Seleccione aula</option>';
      if (grupoSel) grupoSel.innerHTML = '<option value="">Seleccione grupo</option>';
      marcarState.materia_id = null;
      marcarState.grupo_id = null;
      marcarState.curso_id = null;
      marcarState.aula_id = '';
      marcarState.alumnos = [];
      marcarState.items = {};
      updateMarcarDraftHint();
    } else if (!restoredFromDraft) {
      updateMarcarDraftHint();
    }
  }

  // ---------- Reportes ----------
  async function renderReportes() {
    if (!isActiveSub('reportes')) return;
    contentEl.innerHTML = '<div class="nc-card"><p>Cargando...</p></div>';
    let materias = [], aulas = [];
    try {
      const [matRes, aulasRes] = await Promise.all([api('/materias'), api('/aulas')]);
      materias = (matRes && matRes.items) ? matRes.items : [];
      aulas = Array.isArray(aulasRes) ? aulasRes : (aulasRes && aulasRes.items ? aulasRes.items : []);
    } catch (_) {}
    if (!isActiveSub('reportes')) return;
    const perms = await getPermissions();
    const canManageAttendance = !!(perms && perms.can_manage_attendance);
    const canExport = !!(perms && perms.is_admin);
    const showAuditCols = canManageAttendance;
    const aulasGrupo = filterAulasGrupoDropdown(aulas);
    let repLoadGen = 0;
    const rangeRep = defaultAsisDateRange(24);
    const fromStr = rangeRep.from;
    const toStr = rangeRep.to;
    contentEl.innerHTML = `
      <div class="nc-card">
        <h3 style="margin:0 0 14px">Reportes de asistencia</h3>
        <p style="margin:0 0 10px;font-size:13px;color:#666">Filtrá por fechas, materia y/o grupo. Los cambios en los filtros actualizan el listado automáticamente.</p>
        <div class="nc-row nc-row-wrap" style="gap:12px;margin-bottom:16px">
          <div class="nc-field">
            <label>Desde</label>
            <input type="date" id="nc-asis-rep-from" value="${fromStr}" />
          </div>
          <div class="nc-field">
            <label>Hasta</label>
            <input type="date" id="nc-asis-rep-to" value="${toStr}" />
          </div>
          <div class="nc-field">
            <label>Materia</label>
            <select id="nc-asis-rep-materia"><option value="">Todas</option>${materias.map(m => '<option value="' + m.id + '">' + escapeHtml(m.nombre) + '</option>').join('')}</select>
          </div>
          <div class="nc-field">
            <label>Grupo</label>
            <select id="nc-asis-rep-aula"><option value="">Todas</option>${aulasGrupo.map(a => '<option value="' + a.id + '">' + escapeHtml(aulaGrupoOptionLabel(a)) + '</option>').join('')}</select>
          </div>
          <div class="nc-field" style="flex:1;min-width:180px">
            <label>Buscar</label>
            <input type="search" id="nc-asis-rep-search" placeholder="Materia, docente, grupo…" />
          </div>
          <button type="button" class="nc-btn" id="nc-asis-rep-buscar">Buscar</button>
          ${canExport ? '<button type="button" class="nc-btn" id="nc-asis-rep-export-csv" style="margin-left:8px">Exportar CSV</button><button type="button" class="nc-btn" id="nc-asis-rep-export-pdf">Exportar PDF</button>' : ''}
        </div>
        <div id="nc-asis-rep-summary" style="margin-bottom:16px"></div>
        <div id="nc-asis-rep-list" class="nc-asis-table-scroll"></div>
      </div>
    `;

    let lastReportItems = [];

    function grupoLabelSesion(s) {
      if (sesionEsSimulacro(s)) return 'Simulacro';
      return grupoDisplay(s.grupo_nombre, s.es_simulacro, s)
        || aulaFisicaDisplay(s.aula_fisica_nombre)
        || String(s.grupo_nombre || s.aula_fisica_nombre || '');
    }

    function buildResumenHtml(items) {
      if (!Array.isArray(items) || !items.length) return '';
      let totalPresentes = 0;
      let totalRegistros = 0;
      const porGrupo = {};
      items.forEach(s => {
        const ratio = String(s.presentes_total || '0/0').split('/');
        const presentes = Number(ratio[0]) || 0;
        const total = Number(ratio[1]) || 0;
        totalPresentes += presentes;
        totalRegistros += total;
        const gn = grupoLabelSesion(s);
        const key = gn + '|' + String(s.materia_nombre || '');
        if (!porGrupo[key]) {
          porGrupo[key] = {
            aula_nombre: gn,
            materia_nombre: s.materia_nombre || '',
            sesiones: 0,
            presentes: 0,
            total: 0
          };
        }
        const g = porGrupo[key];
        g.sesiones += 1;
        g.presentes += presentes;
        g.total += total;
      });
      if (!totalRegistros) return '';
      const pctGeneral = (totalPresentes * 100 / totalRegistros).toFixed(1);
      const totalAusencias = totalRegistros - totalPresentes;
      const grupos = Object.values(porGrupo).sort((a, b) => {
        const an = (a.aula_nombre || '') + ' ' + (a.materia_nombre || '');
        const bn = (b.aula_nombre || '') + ' ' + (b.materia_nombre || '');
        return an.localeCompare(bn, 'es');
      });
      const filas = grupos.map(g => {
        const pct = g.total ? (g.presentes * 100 / g.total).toFixed(1) : '0.0';
        const aus = g.total - g.presentes;
        return `
          <tr>
            <td>${escapeHtml(g.aula_nombre || '')}</td>
            <td>${escapeHtml(g.materia_nombre || '')}</td>
            <td>${g.presentes}/${g.total} (${pct}%)</td>
            <td>${aus}</td>
            <td>${g.sesiones}</td>
          </tr>
        `;
      }).join('');
      return `
        <div class="nc-report-summary-card" style="border:1px solid #e0e0e0;border-radius:8px;padding:16px 18px;background:linear-gradient(135deg,#f5fbff,#f0f4ff)">
          <div style="display:flex;flex-wrap:wrap;gap:18px;align-items:center;margin-bottom:14px">
            <div style="display:flex;align-items:center;gap:14px">
              <div style="position:relative;width:70px;height:70px">
                <svg viewBox="0 0 42 42" width="70" height="70">
                  <circle cx="21" cy="21" r="15.915" fill="none" stroke="#e0e7ff" stroke-width="6"></circle>
                  <circle cx="21" cy="21" r="15.915" fill="none"
                    stroke="#2e7d32"
                    stroke-width="6"
                    stroke-dasharray="${pctGeneral} ${100 - pctGeneral}"
                    stroke-dashoffset="25"
                    stroke-linecap="round"
                    transform="rotate(-90 21 21)"></circle>
                  <text x="21" y="22" text-anchor="middle" font-size="11" fill="#222" font-weight="600">${pctGeneral}%</text>
                </svg>
              </div>
              <div>
                <div style="font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#777">Promedio general</div>
                <div style="font-size:13px;color:#555">Presentes: <strong>${totalPresentes}</strong> de <strong>${totalRegistros}</strong></div>
              </div>
            </div>
            <div>
              <div style="font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#777">Ausencias totales</div>
              <div style="font-size:18px;font-weight:600;color:#c62828">${totalAusencias}</div>
            </div>
          </div>
          <div style="overflow:auto;max-height:260px;border-top:1px solid #e0e0e0;margin-top:6px;padding-top:8px">
            <table class="nc-table" style="width:100%;font-size:12px">
              <thead>
                <tr>
                  <th>Grupo</th>
                  <th>Materia</th>
                  <th>Asistencia acumulada</th>
                  <th>Ausencias</th>
                  <th>Sesiones</th>
                </tr>
              </thead>
              <tbody>
                ${filas}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    function aulaFisicaDisplay(nombre) {
      const s = String(nombre || '').trim();
      if (!s) return '';
      if (s.includes('->')) {
        const left = s.split('->')[0].trim().toUpperCase();
        return left;
      }
      // Soporta casos como "(K) Kappa" o " ( Z ) Zeta "
      const m = s.match(/^\(?\s*([KLMNXPZS])\s*\)?/i);
      if (m && m[1]) return String(m[1]).toUpperCase();
      return s.toUpperCase();
    }

    function grupoDisplay(nombre, esSimulacro, sesion) {
      if (sesionEsSimulacro(sesion) || Number(esSimulacro) === 1 || String(nombre || '').trim().toLowerCase() === 'simulacro') return 'Simulacro';
      let s = String(nombre || '').trim();
      if (!s) return '';
      if (s.includes('->')) s = s.split('->')[1].trim();
      // Limpia prefijos del tipo "(Z) " => "Zeta"
      s = s.replace(/^\(\s*[A-Za-z0-9]+\s*\)\s*/,'').trim();
      return s;
    }

    function reemplazanteDisplay(s) {
      const flag = (Number(s.es_reemplazante || 0) === 1);
      if (!flag) return 'No';
      const n = String(s.docente_encargado_nombre || '').trim();
      return n ? ('Sí: ' + n) : 'Sí';
    }

    function getRepFilters() {
      return {
        fecha_desde: (contentEl.querySelector('#nc-asis-rep-from') || {}).value || '',
        fecha_hasta: (contentEl.querySelector('#nc-asis-rep-to') || {}).value || '',
        materia_id: (contentEl.querySelector('#nc-asis-rep-materia') || {}).value || '',
        aula_id: (contentEl.querySelector('#nc-asis-rep-aula') || {}).value || '',
        search: (contentEl.querySelector('#nc-asis-rep-search') || {}).value || '',
      };
    }

    async function loadReportes() {
      if (!listPanelReady('#nc-asis-rep-from')) return;
      const filters = getRepFilters();
      if (filters.fecha_desde && filters.fecha_hasta && filters.fecha_desde > filters.fecha_hasta) {
        alert('La fecha «Desde» no puede ser posterior a «Hasta».');
        return;
      }
      const gen = ++repLoadGen;
      const listEl = contentEl.querySelector('#nc-asis-rep-list');
      if (listEl) listEl.innerHTML = '<p style="opacity:.7">Buscando registros...</p>';
      const q = buildSesionesQuery(filters);
      try {
        const res = await api('/asistencia/sesiones?' + q);
        if (gen !== repLoadGen || !listPanelReady('#nc-asis-rep-from')) return;
        const items = filterSesionesItems(parseSesionesItems(res), filters);
        lastReportItems = items;
        const summaryEl = contentEl.querySelector('#nc-asis-rep-summary');
        if (!listEl) return;
        if (!items.length) {
          if (summaryEl) summaryEl.innerHTML = '';
          const rangoTxt = (filters.fecha_desde || filters.fecha_hasta) ? (' entre <strong>' + escapeHtml(filters.fecha_desde || '…') + '</strong> y <strong>' + escapeHtml(filters.fecha_hasta || '…') + '</strong>') : '';
          listEl.innerHTML = '<p style="opacity:.8">No hay registros' + rangoTxt + ' con los filtros elegidos.</p>';
          return;
        }
        if (summaryEl) {
          summaryEl.innerHTML = buildResumenHtml(items);
        }
        listEl.innerHTML = `
          <table class="nc-table" style="width:100%">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Curso</th>
                <th>Materia</th>
                <th>Docente</th>
                <th>Aula (lugar físico)</th>
                <th>Grupo</th>
                <th>Reemplazante</th>
                <th>Presentes</th>
                ${showAuditCols ? '<th>Registró</th><th>Creado</th><th>Modificado por</th><th>Fecha mod.</th>' : ''}
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              ${items.map(s => {
                const puedeEditar = canUserEditSesion(s, perms);
                return `
                <tr data-asistencia-id="${s.id}">
                  <td>${escapeHtml(s.fecha || '')}</td>
                  <td>${escapeHtml(s.curso_nombre || '')}</td>
                  <td>${escapeHtml(s.materia_nombre || '')}</td>
                  <td>${escapeHtml(s.docente_encargado_nombre || '-')}</td>
                  <td>${escapeHtml(aulaFisicaDisplay(s.aula_fisica_nombre))}</td>
                  <td>${escapeHtml(grupoDisplay(s.grupo_nombre, s.es_simulacro, s))}</td>
                  <td>${escapeHtml(reemplazanteDisplay(s))}</td>
                  <td class="nc-presentes-cell">${escapeHtml(s.presentes_total || '0/0')}</td>
                  ${showAuditCols ? '<td>' + escapeHtml(s.creado_por_nombre || '') + '</td><td>' + escapeHtml(s.created_at || '') + '</td><td>' + escapeHtml(s.modificado_por_nombre || '-') + '</td><td>' + escapeHtml(s.modified_at || '-') + '</td>' : ''}
                  <td>${puedeEditar ? '<button type="button" class="nc-btn" data-edit-sesion="' + s.id + '">Editar</button> ' + '<button type="button" class="nc-btn" data-delete-sesion="' + s.id + '" style="background:#c62828;color:#fff;margin-left:4px">Eliminar</button>' : '<span style="color:#999">—</span>'}</td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        `;
        listEl.querySelectorAll('[data-edit-sesion]').forEach(btn => {
          btn.onclick = () => openEditarSesionModal(Number(btn.dataset.editSesion));
        });
        listEl.querySelectorAll('[data-delete-sesion]').forEach(btn => {
          btn.onclick = async () => {
            if (!confirm('¿Eliminar esta asistencia? No se podrá recuperar.')) return;
            try {
              await api('/asistencia/sesiones/' + btn.dataset.deleteSesion, { method: 'DELETE' });
              loadReportes();
            } catch (err) {
              alert(err && err.message ? err.message : 'Error al eliminar.');
            }
          };
        });
      } catch (e) {
        const repList = contentEl && contentEl.querySelector('#nc-asis-rep-list');
        if (repList) repList.innerHTML = '<p style="color:#b00">Error: ' + escapeHtml(e.message) + '</p>';
      }
    }

    const btnRepBuscar = contentEl.querySelector('#nc-asis-rep-buscar');
    if (btnRepBuscar) btnRepBuscar.onclick = withButtonLock(btnRepBuscar, loadReportes, { loadingText: 'Buscando...' });
    const repFrom = contentEl.querySelector('#nc-asis-rep-from');
    const repTo = contentEl.querySelector('#nc-asis-rep-to');
    const repMat = contentEl.querySelector('#nc-asis-rep-materia');
    const repAula = contentEl.querySelector('#nc-asis-rep-aula');
    const repSearch = contentEl.querySelector('#nc-asis-rep-search');
    let repSearchTimer = null;
    function scheduleRepLoad() {
      clearTimeout(repSearchTimer);
      repSearchTimer = setTimeout(loadReportes, 280);
    }
    if (repFrom) repFrom.addEventListener('change', loadReportes);
    if (repTo) repTo.addEventListener('change', loadReportes);
    if (repMat) repMat.addEventListener('change', loadReportes);
    if (repAula) repAula.addEventListener('change', loadReportes);
    if (repSearch) repSearch.addEventListener('input', scheduleRepLoad);

    function exportResumenCSV() {
      if (!lastReportItems || !lastReportItems.length) {
        alert('Primero genere un reporte para poder exportar el resumen.');
        return;
      }
      const header = ['Grupo', 'Materia', 'Presentes', 'Total', 'Porcentaje', 'Ausencias', 'Sesiones'];
      const map = {};
      lastReportItems.forEach(s => {
        const ratio = String(s.presentes_total || '0/0').split('/');
        const presentes = Number(ratio[0]) || 0;
        const total = Number(ratio[1]) || 0;
        const gn = grupoLabelSesion(s);
        const key = gn + '|' + String(s.materia_nombre || '');
        if (!map[key]) {
          map[key] = {
            aula_nombre: gn,
            materia_nombre: s.materia_nombre || '',
            presentes: 0,
            total: 0,
            sesiones: 0
          };
        }
        const g = map[key];
        g.presentes += presentes;
        g.total += total;
        g.sesiones += 1;
      });
      const rows = Object.values(map).map(g => {
        const pct = g.total ? (g.presentes * 100 / g.total).toFixed(1) : '0.0';
        const aus = g.total - g.presentes;
        return [
          g.aula_nombre,
          g.materia_nombre,
          String(g.presentes),
          String(g.total),
          pct + '%',
          String(aus),
          String(g.sesiones)
        ];
      });
      const csvLines = [header.join(','), ...rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))];
      const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const fromVal = document.getElementById('nc-asis-rep-from')?.value || '';
      const toVal = document.getElementById('nc-asis-rep-to')?.value || '';
      a.download = 'resumen-asistencia-' + (fromVal || 'desde') + '-' + (toVal || 'hasta') + '.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }

    function exportResumenPDF() {
      if (!lastReportItems || !lastReportItems.length) {
        alert('Primero genere un reporte para poder exportar el resumen.');
        return;
      }
      const summaryEl = contentEl.querySelector('#nc-asis-rep-summary');
      const fromVal = document.getElementById('nc-asis-rep-from')?.value || '';
      const toVal = document.getElementById('nc-asis-rep-to')?.value || '';
      const win = window.open('', '_blank');
      if (!win) {
        alert('El navegador bloqueó la ventana de impresión. Permita ventanas emergentes para exportar en PDF.');
        return;
      }
      const htmlResumen = summaryEl ? summaryEl.innerHTML : '';
      win.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8" />
          <title>Resumen de asistencia</title>
          <style>
            body { font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; margin:20px; }
            h1 { font-size:20px; margin-bottom:4px; }
            h2 { font-size:14px; margin-top:0; color:#666; }
            table { border-collapse: collapse; width: 100%; font-size:11px; }
            th, td { border: 1px solid #ddd; padding: 6px 8px; text-align:left; }
            th { background:#f0f4ff; }
          </style>
        </head>
        <body>
          <h1>Resumen de asistencia</h1>
          <h2>Rango: ${fromVal || '-'} a ${toVal || '-'}</h2>
          ${htmlResumen}
        </body>
        </html>
      `);
      win.document.close();
      win.focus();
      setTimeout(() => {
        win.print();
      }, 300);
    }

    async function downloadExport(tipo) {
      const aula_id = contentEl.querySelector('#nc-asis-rep-aula').value;
      const fecha_desde = contentEl.querySelector('#nc-asis-rep-from').value;
      const fecha_hasta = contentEl.querySelector('#nc-asis-rep-to').value;
      const materia_id = contentEl.querySelector('#nc-asis-rep-materia').value;
      if (!aula_id) { alert('Para exportar indique grupo.'); return; }
      if (!fecha_desde || !fecha_hasta) { alert('Para exportar indique rango Desde y Hasta.'); return; }
      const baseUrl = (typeof API !== 'undefined' && API) ? API : (window.NC_APP && window.NC_APP.apiUrl ? (String(window.NC_APP.apiUrl).startsWith('http') ? String(window.NC_APP.apiUrl) : (window.location.origin + String(window.NC_APP.apiUrl))).replace(/\/$/, '') : '');
      let url = baseUrl + '/asistencia/export/' + tipo + '?fecha_desde=' + encodeURIComponent(fecha_desde) + '&fecha_hasta=' + encodeURIComponent(fecha_hasta) + '&aula_id=' + encodeURIComponent(aula_id) + '&vista=calendario&nc_ts=' + Date.now();
      if (materia_id) url += '&materia_id=' + encodeURIComponent(materia_id);
      try {
        const res = await fetch(url, { credentials: 'same-origin', headers: { 'X-WP-Nonce': nonce } });
        if (!res.ok) {
          let msg = res.status === 401 ? 'Sin permisos para exportar. Inicie sesión.' : (res.status === 404 ? 'No se encontró el servicio de exportación. Compruebe que el módulo esté activo.' : 'Error al exportar.');
          try {
            const text = await res.text();
            const j = JSON.parse(text);
            if (j && j.message) msg = j.message;
          } catch (_) {}
          throw new Error(msg);
        }
        const blob = await res.blob();
        const name = (res.headers.get('Content-Disposition') || '').match(/filename="?([^";]+)"?/);
        const filename = name ? name[1] : 'reporte-asistencia-' + fecha_desde + '-' + fecha_hasta + '.' + (tipo === 'pdf' ? 'pdf' : 'csv');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        a.click();
        URL.revokeObjectURL(a.href);
      } catch (e) {
        alert(e && e.message ? e.message : 'Error al exportar.');
      }
    }
    if (canExport) {
      const btnExportCsv = contentEl.querySelector('#nc-asis-rep-export-csv');
      const btnExportPdf = contentEl.querySelector('#nc-asis-rep-export-pdf');
      if (btnExportCsv) btnExportCsv.onclick = withButtonLock(btnExportCsv, () => { downloadExport('csv'); exportResumenCSV(); }, { loadingText: 'Exportando...' });
      if (btnExportPdf) btnExportPdf.onclick = withButtonLock(btnExportPdf, () => { downloadExport('pdf'); exportResumenPDF(); }, { loadingText: 'Exportando...' });
    }

    loadReportes();
  }

  // ---------- Reporte de periodo (gráficos + grilla) ----------
  async function renderReportePeriodo() {
    if (!isActiveSub('reporte-periodo')) return;
    contentEl.innerHTML = '<div class="nc-card"><p>Cargando...</p></div>';
    let cursos = [], aulas = [], materias = [];
    try {
      const [cursosRes, aulasRes, matRes] = await Promise.all([
        api('/cursos'),
        api('/aulas'),
        api('/materias?activo=1'),
      ]);
      cursos = Array.isArray(cursosRes) ? cursosRes : (cursosRes && cursosRes.items ? cursosRes.items : []);
      aulas = Array.isArray(aulasRes) ? aulasRes : (aulasRes && aulasRes.items ? aulasRes.items : []);
      materias = (matRes && matRes.items) ? matRes.items : [];
    } catch (_) {}
    if (!isActiveSub('reporte-periodo')) return;

    const aulasGrupoAll = filterAulasGrupoDropdown(aulas);
    const range = (function () {
      const now = new Date();
      const from = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: localDateYMD(from), to: localDateYMD(now) };
    })();

    contentEl.innerHTML = `
      <div class="nc-card nc-rep-periodo-print">
        <h3 style="margin:0 0 8px">Reporte de asistencia por periodo</h3>
        <p style="margin:0 0 14px;font-size:13px;color:#666">El curso y el rango de fechas son obligatorios. Grupo y materia son opcionales.</p>
        <div class="nc-row nc-row-wrap nc-rep-periodo-toolbar" style="gap:12px;margin-bottom:16px;align-items:flex-end">
          <div class="nc-field" style="min-width:180px;flex:1">
            <label>Curso *</label>
            <select id="nc-asis-rp-curso">
              <option value="">Seleccione curso</option>
              ${cursos.map(c => '<option value="' + c.id + '">' + escapeHtml(c.nombre) + '</option>').join('')}
            </select>
          </div>
          <div class="nc-field" style="min-width:160px;flex:1">
            <label>Grupo</label>
            <select id="nc-asis-rp-grupo"><option value="">Todos</option></select>
          </div>
          <div class="nc-field" style="min-width:160px;flex:1">
            <label>Materia</label>
            <select id="nc-asis-rp-materia"><option value="">Todas</option>${materias.map(m => '<option value="' + m.id + '">' + escapeHtml(m.nombre) + '</option>').join('')}</select>
          </div>
          <div class="nc-field" style="min-width:140px">
            <label>Desde *</label>
            <input type="date" id="nc-asis-rp-from" value="${range.from}" />
          </div>
          <div class="nc-field" style="min-width:140px">
            <label>Hasta *</label>
            <input type="date" id="nc-asis-rp-to" value="${range.to}" />
          </div>
          <button type="button" class="nc-btn" id="nc-asis-rp-generar" style="background:#2e7d32;color:#fff">Generar reporte</button>
          <button type="button" class="nc-btn" id="nc-asis-rp-print">Imprimir / PDF</button>
          <button type="button" class="nc-btn" id="nc-asis-rp-csv">Exportar CSV</button>
        </div>
        <div id="nc-asis-rp-result"><p style="opacity:.75">Seleccione un curso y pulse «Generar reporte».</p></div>
      </div>
    `;

    const selCurso = contentEl.querySelector('#nc-asis-rp-curso');
    const selGrupo = contentEl.querySelector('#nc-asis-rp-grupo');
    const selMateria = contentEl.querySelector('#nc-asis-rp-materia');
    const inpFrom = contentEl.querySelector('#nc-asis-rp-from');
    const inpTo = contentEl.querySelector('#nc-asis-rp-to');
    const resultEl = contentEl.querySelector('#nc-asis-rp-result');
    let lastReporte = null;

    function fillGrupoOptions(cursoId) {
      const cid = Number(cursoId) || 0;
      const curso = cursos.find(c => Number(c.id) === cid);
      let list = [];
      if (cid) {
        if (isCnaCursoNombre(curso && curso.nombre)) {
          list = aulasGrupoAll.filter(a => isCnaGrupoNombre(a.nombre));
        } else {
          list = aulasGrupoAll.filter(a => Number(a.curso_id) === cid);
          if (!list.length) list = aulasGrupoAll;
        }
      }
      const current = selGrupo ? selGrupo.value : '';
      if (!selGrupo) return;
      selGrupo.innerHTML = '<option value="">Todos</option>' + list.map(a =>
        '<option value="' + a.id + '">' + escapeHtml(aulaGrupoOptionLabel(a)) + '</option>'
      ).join('');
      if (current && list.some(a => String(a.id) === String(current))) selGrupo.value = current;
    }

    async function fillMateriaOptions(cursoId) {
      const cid = Number(cursoId) || 0;
      let list = materias;
      if (cid) {
        try {
          const res = await api('/asistencia/cursos/' + cid + '/materias');
          const items = (res && res.items) ? res.items : [];
          if (items.length) {
            list = items.map(m => ({ id: m.materia_id || m.id, nombre: m.materia_nombre || m.nombre }));
          }
        } catch (_) {}
      }
      const current = selMateria ? selMateria.value : '';
      if (!selMateria) return;
      selMateria.innerHTML = '<option value="">Todas</option>' + list.map(m =>
        '<option value="' + m.id + '">' + escapeHtml(m.nombre) + '</option>'
      ).join('');
      if (current && list.some(m => String(m.id) === String(current))) selMateria.value = current;
    }

    fillGrupoOptions('');

    if (selCurso) {
      selCurso.addEventListener('change', async () => {
        fillGrupoOptions(selCurso.value);
        await fillMateriaOptions(selCurso.value);
      });
    }

    function formatDateDM(ymd) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
      if (!m) return ymd || '';
      return m[3] + '/' + m[2];
    }
    function formatDateDMY(ymd) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
      if (!m) return ymd || '';
      return m[3] + '/' + m[2] + '/' + m[1];
    }

    function buildPieSvg(presentes, ausentes, size) {
      size = size || 112;
      const cx = 21;
      const cy = 21;
      const r = 18;
      const total = Number(presentes) + Number(ausentes);
      const wrapOpen = '<svg viewBox="0 0 42 42" width="' + size + '" height="' + size + '" aria-hidden="true">';
      const wrapClose = '</svg>';
      if (total <= 0) {
        return wrapOpen + '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="#e0e0e0"></circle>' + wrapClose;
      }
      if (Number(ausentes) <= 0) {
        return wrapOpen + '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="#2e7d32"></circle>' + wrapClose;
      }
      if (Number(presentes) <= 0) {
        return wrapOpen + '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="#c62828"></circle>' + wrapClose;
      }
      const pct = Number(presentes) / total;
      const start = -Math.PI / 2;
      const end = start + (pct * 2 * Math.PI);
      const x1 = cx + r * Math.cos(start);
      const y1 = cy + r * Math.sin(start);
      const x2 = cx + r * Math.cos(end);
      const y2 = cy + r * Math.sin(end);
      const large = pct > 0.5 ? 1 : 0;
      const d = 'M ' + cx + ' ' + cy + ' L ' + x1.toFixed(3) + ' ' + y1.toFixed(3)
        + ' A ' + r + ' ' + r + ' 0 ' + large + ' 1 ' + x2.toFixed(3) + ' ' + y2.toFixed(3) + ' Z';
      return wrapOpen
        + '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="#c62828"></circle>'
        + '<path d="' + d + '" fill="#2e7d32"></path>'
        + wrapClose;
    }

    function alumnoNombre(al) {
      const ap = String((al && al.apellidos) || '').trim();
      const no = String((al && al.nombres) || '').trim();
      return (ap + (ap && no ? ', ' : '') + no).trim() || 'Sin nombre';
    }

    function diaStatus(val) {
      if (val === 1 || val === '1' || val === true) return 'si';
      if (val === 0 || val === '0' || val === false) return 'no';
      return 'na';
    }

    function diaMarkMeta(st) {
      if (st === 'si') return { fill: '#2e7d32', stroke: '#1b5e20', label: 'S', title: 'Asistió' };
      if (st === 'no') return { fill: '#c62828', stroke: '#8e0000', label: 'N', title: 'Ausente' };
      return { fill: '#eeeeee', stroke: '#bdbdbd', label: '–', title: 'Sin registro' };
    }

    function diaBoxHtml(st, fechaLabel) {
      const m = diaMarkMeta(st);
      const title = m.title + ' — ' + fechaLabel;
      return '<td class="nc-rep-dia-cell" title="' + escapeHtml(title) + '" style="background:' + m.fill + ';-webkit-print-color-adjust:exact;print-color-adjust:exact">'
        + '<svg class="nc-rep-dia-box" width="16" height="16" viewBox="0 0 16 16" aria-label="' + escapeHtml(m.title) + '">'
        + '<rect x="0.5" y="0.5" width="15" height="15" rx="3" fill="' + m.fill + '" stroke="' + m.stroke + '"/>'
        + '<text x="8" y="12" text-anchor="middle" font-size="9" font-weight="700" fill="' + (st === 'na' ? '#666' : '#fff') + '">' + m.label + '</text>'
        + '</svg></td>';
    }

    function legendSwatchHtml(fill, stroke) {
      return '<svg class="nc-rep-periodo-swatch" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">'
        + '<rect x="0.5" y="0.5" width="11" height="11" rx="2" fill="' + fill + '" stroke="' + (stroke || fill) + '"/>'
        + '</svg>';
    }

    function renderReporteHtml(data) {
      const cursoNom = (data.curso && data.curso.nombre) ? data.curso.nombre : '—';
      const grupoNom = (data.grupo && data.grupo.nombre) ? data.grupo.nombre : 'Todos';
      const materiaNom = (data.materia && data.materia.nombre) ? data.materia.nombre : 'Todas';
      const totalClases = Number(data.total_clases) || 0;
      const dias = Array.isArray(data.dias) ? data.dias : [];
      const alumnos = Array.isArray(data.alumnos) ? data.alumnos : [];
      const showGrupoCol = !data.grupo;

      const pies = dias.map((d, i) => {
        const presentes = Number(d.presentes) || 0;
        const ausentes = Number(d.ausentes) || 0;
        const total = Number(d.total) || (presentes + ausentes);
        return `
          <div class="nc-rep-periodo-pie">
            ${buildPieSvg(presentes, ausentes)}
            <div class="pie-ratio">${presentes}/${total}</div>
            <div class="pie-day">${escapeHtml(formatDateDM(d.fecha))}</div>
            <div class="pie-sub">día ${i + 1} de ${totalClases} clases</div>
          </div>
        `;
      }).join('');

      const headDays = dias.map(d => '<th class="nc-rep-dia-th" title="' + escapeHtml(d.fecha) + '">' + escapeHtml(formatDateDM(d.fecha)) + '</th>').join('');
      const rows = alumnos.map((al, idx) => {
        const boxes = dias.map(d => {
          const st = diaStatus(al.dias ? al.dias[d.fecha] : null);
          return diaBoxHtml(st, formatDateDM(d.fecha));
        }).join('');
        return `
          <tr>
            <td>${idx + 1}</td>
            <td class="nc-rep-alum-name">${escapeHtml(alumnoNombre(al))}</td>
            ${showGrupoCol ? '<td>' + escapeHtml(al.grupo_nombre || '') + '</td>' : ''}
            <td><strong>${Number(al.asistidas) || 0}/${Number(al.total_clases) || 0}</strong></td>
            ${boxes}
          </tr>
        `;
      }).join('');

      if (!dias.length) {
        return `
          <div class="nc-rep-periodo-meta">
            <div class="nc-rep-periodo-meta-item"><div class="lbl">Curso — Grupo</div><div class="val">${escapeHtml(cursoNom)} — ${escapeHtml(grupoNom)}</div></div>
            <div class="nc-rep-periodo-meta-item"><div class="lbl">Materia</div><div class="val">${escapeHtml(materiaNom)}</div></div>
            <div class="nc-rep-periodo-meta-item"><div class="lbl">Periodo</div><div class="val">${escapeHtml(formatDateDMY(data.fecha_desde))} a ${escapeHtml(formatDateDMY(data.fecha_hasta))}</div></div>
            <div class="nc-rep-periodo-meta-item"><div class="lbl">Total de clases</div><div class="val">0</div></div>
          </div>
          <p style="opacity:.8">No hay clases registradas en el periodo seleccionado con esos filtros.</p>
        `;
      }

      return `
        <div class="nc-rep-periodo-meta">
          <div class="nc-rep-periodo-meta-item"><div class="lbl">Curso — Grupo</div><div class="val">${escapeHtml(cursoNom)} — ${escapeHtml(grupoNom)}</div></div>
          <div class="nc-rep-periodo-meta-item"><div class="lbl">Materia</div><div class="val">${escapeHtml(materiaNom)}</div></div>
          <div class="nc-rep-periodo-meta-item"><div class="lbl">Periodo</div><div class="val">${escapeHtml(formatDateDMY(data.fecha_desde))} a ${escapeHtml(formatDateDMY(data.fecha_hasta))}</div></div>
          <div class="nc-rep-periodo-meta-item"><div class="lbl">Total de clases</div><div class="val">${totalClases}</div></div>
          <div class="nc-rep-periodo-meta-item"><div class="lbl">Alumnos</div><div class="val">${alumnos.length}</div></div>
        </div>
        <div class="nc-rep-periodo-legend">
          <span>${legendSwatchHtml('#2e7d32', '#1b5e20')} Asistieron (S)</span>
          <span>${legendSwatchHtml('#c62828', '#8e0000')} No asistieron (N)</span>
          ${!data.grupo ? '<span>' + legendSwatchHtml('#eeeeee', '#bdbdbd') + ' Sin registro</span>' : ''}
        </div>
        <div class="nc-rep-periodo-pies">${pies}</div>
        <h4 style="margin:0 0 10px;font-size:15px">Lista de estudiantes</h4>
        <div class="nc-asis-table-scroll">
          <table class="nc-table" id="nc-asis-rep-periodo-table" style="width:100%">
            <thead>
              <tr>
                <th>#</th>
                <th>Alumno</th>
                ${showGrupoCol ? '<th>Grupo</th>' : ''}
                <th>N° de clases</th>
                ${headDays}
              </tr>
            </thead>
            <tbody>
              ${rows || '<tr><td colspan="' + (3 + (showGrupoCol ? 1 : 0) + dias.length) + '">No hay alumnos para mostrar.</td></tr>'}
            </tbody>
          </table>
        </div>
      `;
    }

    async function generarReporte() {
      if (!isActiveSub('reporte-periodo')) return;
      const curso_id = selCurso ? selCurso.value : '';
      const grupo_id = selGrupo ? selGrupo.value : '';
      const materia_id = selMateria ? selMateria.value : '';
      const fecha_desde = inpFrom ? inpFrom.value : '';
      const fecha_hasta = inpTo ? inpTo.value : '';
      if (!curso_id) {
        alert('Seleccione un curso para generar el reporte.');
        return;
      }
      if (!fecha_desde || !fecha_hasta) {
        alert('Indique el periodo (desde y hasta).');
        return;
      }
      if (fecha_desde > fecha_hasta) {
        alert('La fecha «Desde» no puede ser posterior a «Hasta».');
        return;
      }
      if (resultEl) resultEl.innerHTML = '<p style="opacity:.7">Generando reporte...</p>';
      lastReporte = null;
      let q = 'curso_id=' + encodeURIComponent(curso_id)
        + '&fecha_desde=' + encodeURIComponent(fecha_desde)
        + '&fecha_hasta=' + encodeURIComponent(fecha_hasta);
      if (grupo_id) q += '&grupo_id=' + encodeURIComponent(grupo_id) + '&aula_id=' + encodeURIComponent(grupo_id);
      if (materia_id) q += '&materia_id=' + encodeURIComponent(materia_id);
      try {
        const data = await api('/asistencia/reporte-periodo?' + q);
        if (!isActiveSub('reporte-periodo') || !listPanelReady('#nc-asis-rp-curso')) return;
        lastReporte = data;
        if (resultEl) resultEl.innerHTML = renderReporteHtml(data);
      } catch (e) {
        if (resultEl) resultEl.innerHTML = '<p style="color:#b00">Error: ' + escapeHtml(e && e.message ? e.message : 'No se pudo generar el reporte.') + '</p>';
      }
    }

    function printReporte() {
      if (!lastReporte) {
        alert('Primero genere un reporte para poder imprimir.');
        return;
      }
      const htmlResumen = resultEl ? resultEl.innerHTML : '';
      const win = window.open('', '_blank');
      if (!win) {
        alert('El navegador bloqueó la ventana de impresión. Permita ventanas emergentes para exportar en PDF.');
        return;
      }
      win.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8" />
          <title>Reporte de asistencia por periodo</title>
          <style>
            body { font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; margin:20px; color:#222; }
            h1 { font-size:20px; margin-bottom:12px; }
            .nc-rep-periodo-meta { display:flex; flex-wrap:wrap; gap:12px 28px; margin-bottom:18px; padding:12px 14px; background:#f5f7ff; border:1px solid #e0e7ff; border-radius:8px; }
            .nc-rep-periodo-meta-item .lbl { font-size:11px; text-transform:uppercase; letter-spacing:.04em; color:#6b6f80; }
            .nc-rep-periodo-meta-item .val { font-size:14px; font-weight:600; }
            * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
            .nc-rep-periodo-legend { display:flex; gap:16px; font-size:13px; margin-bottom:12px; }
            .nc-rep-periodo-swatch { width:12px; height:12px; display:inline-block; margin-right:6px; vertical-align:middle; }
            .nc-rep-periodo-pies { display:flex; flex-wrap:wrap; gap:16px 20px; margin-bottom:20px; }
            .nc-rep-periodo-pie { text-align:center; width:130px; }
            .nc-rep-periodo-pie svg { display:block; margin:0 auto 8px; }
            .pie-ratio { font-size:13px; font-weight:600; }
            .pie-day { font-size:12px; color:#555; }
            .pie-sub { font-size:11px; color:#888; }
            table { border-collapse: collapse; width: 100%; font-size:11px; }
            th, td { border: 1px solid #ddd; padding: 5px 6px; text-align:left; }
            th { background:#f0f4ff; }
            .nc-rep-dia-th { writing-mode: vertical-rl; transform: rotate(180deg); height:64px; min-width:24px; font-size:10px; }
            .nc-rep-dia-cell { text-align:center; padding:4px 3px !important; }
            .nc-rep-dia-box { width:14px; height:14px; display:inline-block; vertical-align:middle; }
          </style>
        </head>
        <body>
          <h1>Reporte de asistencia por periodo</h1>
          ${htmlResumen}
        </body>
        </html>
      `);
      win.document.close();
      win.focus();
      setTimeout(() => { win.print(); }, 300);
    }

    function exportCsvReporte() {
      if (!lastReporte || !Array.isArray(lastReporte.alumnos) || !lastReporte.alumnos.length) {
        alert('Primero genere un reporte para poder exportar.');
        return;
      }
      const dias = Array.isArray(lastReporte.dias) ? lastReporte.dias : [];
      const showGrupoCol = !lastReporte.grupo;
      const header = ['#', 'Alumno'];
      if (showGrupoCol) header.push('Grupo');
      header.push('Asistidas', 'Total clases');
      dias.forEach(d => header.push(formatDateDM(d.fecha)));
      const rows = lastReporte.alumnos.map((al, idx) => {
        const row = [String(idx + 1), alumnoNombre(al)];
        if (showGrupoCol) row.push(al.grupo_nombre || '');
        row.push(String(al.asistidas || 0), String(al.total_clases || 0));
        dias.forEach(d => {
          const st = diaStatus(al.dias ? al.dias[d.fecha] : null);
          row.push(st === 'si' ? 'Sí' : (st === 'no' ? 'No' : '-'));
        });
        return row;
      });
      const csvLines = [header.join(','), ...rows.map(r => r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(','))];
      const blob = new Blob(['\ufeff' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      const fromVal = lastReporte.fecha_desde || '';
      const toVal = lastReporte.fecha_hasta || '';
      a.download = 'reporte-asistencia-periodo-' + (fromVal || 'desde') + '-' + (toVal || 'hasta') + '.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }

    const btnGen = contentEl.querySelector('#nc-asis-rp-generar');
    const btnPrint = contentEl.querySelector('#nc-asis-rp-print');
    const btnCsv = contentEl.querySelector('#nc-asis-rp-csv');
    if (btnGen) btnGen.onclick = withButtonLock(btnGen, generarReporte, { loadingText: 'Generando...' });
    if (btnPrint) btnPrint.onclick = printReporte;
    if (btnCsv) btnCsv.onclick = exportCsvReporte;
  }

  // ---------- Mis asistencias registradas ----------
  async function renderMisAsistencias() {
    if (!isActiveSub('mis-asistencias')) return;
    contentEl.innerHTML = '<div class="nc-card"><p>Cargando...</p></div>';
    let materias = [], aulas = [];
    try {
      const [matRes, aulasRes] = await Promise.all([
        // Un docente recibe solo sus materias y grupos, más los de las listas que registró.
        api('/materias?mis_materias=1'),
        api('/aulas?mis_cursos=1&registradas=1'),
      ]);
      materias = (matRes && matRes.items) ? matRes.items : [];
      aulas = Array.isArray(aulasRes) ? aulasRes : (aulasRes && aulasRes.items ? aulasRes.items : []);
    } catch (_) {}
    if (!isActiveSub('mis-asistencias')) return;
    const perms = await getPermissions();
    if (!isActiveSub('mis-asistencias')) return;
    const canManageAttendance = !!(perms && perms.can_manage_attendance);
    const showAuditCols = canManageAttendance;
    let misLoadGen = 0;

    function aulaFisicaDisplay(nombre) {
      const s = String(nombre || '').trim();
      if (!s) return '';
      if (s.includes('->')) {
        const left = s.split('->')[0].trim().toUpperCase();
        return left;
      }
      // Soporta casos como "(K) Kappa" o " ( Z ) Zeta "
      const m = s.match(/^\(?\s*([KLMNXPZS])\s*\)?/i);
      if (m && m[1]) return String(m[1]).toUpperCase();
      return s.toUpperCase();
    }

    function grupoDisplay(nombre, esSimulacro, sesion) {
      if (sesionEsSimulacro(sesion) || Number(esSimulacro) === 1 || String(nombre || '').trim().toLowerCase() === 'simulacro') return 'Simulacro';
      let s = String(nombre || '').trim();
      if (!s) return '';
      if (s.includes('->')) s = s.split('->')[1].trim();
      // Limpia prefijos del tipo "(Z) " => "Zeta"
      s = s.replace(/^\(\s*[A-Za-z0-9]+\s*\)\s*/,'').trim();
      return s;
    }

    function reemplazanteDisplay(s) {
      const flag = (Number(s.es_reemplazante || 0) === 1);
      if (!flag) return 'No';
      const n = String(s.docente_encargado_nombre || '').trim();
      return n ? ('Sí: ' + n) : 'Sí';
    }
    const aulasGrupoMis = filterAulasGrupoDropdown(aulas);
    const rangeMis = defaultAsisDateRange(24);
    const fromStr = rangeMis.from;
    const toStr = rangeMis.to;
    contentEl.innerHTML = `
      <div class="nc-card">
        <h3 style="margin:0 0 14px">Mis asistencias registradas</h3>
        <p style="margin:0 0 10px;font-size:13px;color:#666">Solo las listas que registraste vos (columna «Registró»). Por defecto: últimos 24 meses.</p>
        <div class="nc-row nc-row-wrap" style="gap:12px;margin-bottom:16px">
          <div class="nc-field">
            <label>Desde</label>
            <input type="date" id="nc-asis-mis-from" value="${fromStr}" />
          </div>
          <div class="nc-field">
            <label>Hasta</label>
            <input type="date" id="nc-asis-mis-to" value="${toStr}" />
          </div>
          <div id="nc-asis-mis-materia"></div>
          <div id="nc-asis-mis-aula"></div>
          <div class="nc-field" style="flex:1;min-width:180px">
            <label>Buscar</label>
            <input type="search" id="nc-asis-mis-search" placeholder="Materia, grupo…" />
          </div>
          <button type="button" class="nc-btn" id="nc-asis-mis-buscar">Buscar</button>
        </div>
        <div id="nc-asis-mis-list" class="nc-asis-table-scroll"></div>
      </div>
    `;

    // Materia y Grupo: se pueden marcar varias opciones.
    function mountMisFiltro(id, label, allLabel, options) {
      const ctrl = createMultiCheckSelect({ id, label, allLabel, options, onChange: () => scheduleMisLoad() });
      ctrl.el.style.flex = '0 0 200px';
      ctrl.el.querySelector('label').style.marginBottom = '0';
      contentEl.querySelector('#' + id).replaceWith(ctrl.el);
      return ctrl;
    }
    const misMateria = mountMisFiltro('nc-asis-mis-materia', 'Materia', 'Todas', materias);
    const misGrupo = mountMisFiltro('nc-asis-mis-aula', 'Grupo', 'Todos',
      aulasGrupoMis.map(a => ({ id: a.id, nombre: aulaGrupoOptionLabel(a) })));

    function getMisFilters() {
      return {
        fecha_desde: (contentEl.querySelector('#nc-asis-mis-from') || {}).value || '',
        fecha_hasta: (contentEl.querySelector('#nc-asis-mis-to') || {}).value || '',
        materia_ids: misMateria.getValues(),
        grupo_ids: misGrupo.getValues(),
        search: (contentEl.querySelector('#nc-asis-mis-search') || {}).value || '',
      };
    }

    async function loadMis() {
      if (!listPanelReady('#nc-asis-mis-from')) return;
      const filters = getMisFilters();
      if (filters.fecha_desde && filters.fecha_hasta && filters.fecha_desde > filters.fecha_hasta) {
        alert('La fecha «Desde» no puede ser posterior a «Hasta».');
        return;
      }
      const gen = ++misLoadGen;
      const listEl = contentEl.querySelector('#nc-asis-mis-list');
      if (listEl) listEl.innerHTML = '<p style="opacity:.7">Buscando registros...</p>';
      const q = buildSesionesQuery(Object.assign({}, filters, { solo_mias: true }));
      try {
        const res = await api('/asistencia/sesiones?' + q);
        if (gen !== misLoadGen || !listPanelReady('#nc-asis-mis-from')) return;
        const items = filterSesionesItems(parseSesionesItems(res), filters);
        if (!listEl) return;
        if (!items.length) {
          const rangoTxt = (filters.fecha_desde || filters.fecha_hasta) ? (' entre <strong>' + escapeHtml(filters.fecha_desde || '…') + '</strong> y <strong>' + escapeHtml(filters.fecha_hasta || '…') + '</strong>') : '';
          listEl.innerHTML = '<p style="opacity:.8">No registraste asistencias' + rangoTxt + ' con los filtros elegidos.</p>';
          return;
        }
        listEl.innerHTML = `
          <table class="nc-table" style="width:100%">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Curso</th>
                <th>Materia</th>
                <th>Docente</th>
                <th>Aula (lugar físico)</th>
                <th>Grupo</th>
                <th>Reemplazante</th>
                <th>Presentes</th>
                ${showAuditCols ? '<th>Registró</th><th>Creado</th><th>Modificado por</th><th>Fecha mod.</th>' : ''}
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              ${items.map(s => {
                const puedeEditar = canUserEditSesion(s, perms);
                return `
                <tr data-asistencia-id="${s.id}">
                  <td>${escapeHtml(s.fecha || '')}</td>
                  <td>${escapeHtml(s.curso_nombre || '')}</td>
                  <td>${escapeHtml(s.materia_nombre || '')}</td>
                  <td>${escapeHtml(s.docente_encargado_nombre || '-')}</td>
                  <td>${escapeHtml(aulaFisicaDisplay(s.aula_fisica_nombre))}</td>
                  <td>${escapeHtml(grupoDisplay(s.grupo_nombre, s.es_simulacro, s))}</td>
                  <td>${escapeHtml(reemplazanteDisplay(s))}</td>
                  <td class="nc-presentes-cell">${escapeHtml(s.presentes_total || '0/0')}</td>
                  ${showAuditCols ? '<td>' + escapeHtml(s.creado_por_nombre || '') + '</td><td>' + escapeHtml(s.created_at || '') + '</td><td>' + escapeHtml(s.modificado_por_nombre || '-') + '</td><td>' + escapeHtml(s.modified_at || '-') + '</td>' : ''}
                  <td>${puedeEditar ? '<button type="button" class="nc-btn" data-edit-sesion="' + s.id + '">Editar</button> ' + '<button type="button" class="nc-btn" data-delete-sesion="' + s.id + '" style="background:#c62828;color:#fff;margin-left:4px">Eliminar</button>' : '<span style="color:#999">—</span>'}</td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        `;
        listEl.querySelectorAll('[data-edit-sesion]').forEach(btn => {
          btn.onclick = () => openEditarSesionModal(Number(btn.dataset.editSesion));
        });
        listEl.querySelectorAll('[data-delete-sesion]').forEach(btn => {
          btn.onclick = async () => {
            if (!confirm('¿Eliminar esta asistencia? No se podrá recuperar.')) return;
            try {
              await api('/asistencia/sesiones/' + btn.dataset.deleteSesion, { method: 'DELETE' });
              loadMis();
            } catch (err) {
              alert(err && err.message ? err.message : 'Error al eliminar.');
            }
          };
        });
      } catch (e) {
        const listEl = contentEl && contentEl.querySelector('#nc-asis-mis-list');
        if (listEl) listEl.innerHTML = '<p style="color:#b00">Error: ' + escapeHtml(e.message) + '</p>';
      }
    }

    const btnBuscar = contentEl.querySelector('#nc-asis-mis-buscar');
    if (btnBuscar) btnBuscar.onclick = withButtonLock(btnBuscar, loadMis, { loadingText: 'Buscando...' });
    const misFrom = contentEl.querySelector('#nc-asis-mis-from');
    const misTo = contentEl.querySelector('#nc-asis-mis-to');
    const misSearch = contentEl.querySelector('#nc-asis-mis-search');
    let misSearchTimer = null;
    function scheduleMisLoad() {
      clearTimeout(misSearchTimer);
      misSearchTimer = setTimeout(loadMis, 280);
    }
    if (misFrom) misFrom.addEventListener('change', loadMis);
    if (misTo) misTo.addEventListener('change', loadMis);
    if (misSearch) misSearch.addEventListener('input', scheduleMisLoad);
    loadMis();
  }

  function openEditarSesionModal(sesionId) {
    if (window.NC_AppState) {
      window.NC_AppState.setModal({ type: 'editar_sesion', sesionId: Number(sesionId) });
      window.NC_AppState.persistRoute({ mainTab: 'asistencia-main', asistenciaSub: activeSubId || 'mis-asistencias' });
    }
    const modal = el('div', { class: 'nc-modal-overlay', id: 'nc-asis-edit-modal' });
    modal.innerHTML = `
      <div class="nc-modal nc-modal-scroll" style="max-width:900px;max-height:90vh;background:#fff;border-radius:8px;box-shadow:0 4px 20px rgba(0,0,0,0.12)">
        <div class="nc-modal-header" style="padding:16px 20px;border-bottom:1px solid #e0e0e0;background:#fff;border-radius:8px 8px 0 0;display:flex;align-items:center;justify-content:space-between">
          <h3 style="margin:0;font-size:18px;font-weight:600;color:#333">Editar asistencia</h3>
          <button type="button" class="nc-modal-close" style="color:#555;font-size:24px;font-weight:bold;background:transparent;border:none;cursor:pointer;padding:0;width:32px;height:32px;display:flex;align-items:center;justify-content:center;line-height:1">&times;</button>
        </div>
        <div class="nc-modal-body" style="padding:20px;max-height:calc(90vh - 160px);overflow-y:auto">
          <p style="color:#666">Cargando...</p>
        </div>
        <div class="nc-modal-footer" style="padding:16px 20px;border-top:1px solid #e0e0e0;background:#fafafa;border-radius:0 0 8px 8px;display:flex;gap:10px;justify-content:flex-end">
          <button type="button" class="nc-btn nc-asis-edit-cancel" style="background:#fff;color:#333;padding:8px 18px;border:1px solid #333;border-radius:6px;cursor:pointer">Cerrar</button>
          <button type="button" class="nc-btn" id="nc-asis-edit-save" style="background:#333;color:#fff;padding:8px 18px;border:none;border-radius:6px;cursor:pointer;font-weight:500">Guardar cambios</button>
        </div>
      </div>
    `;
    const closeEditModal = () => {
      if (window.NC_AppState) window.NC_AppState.clearModal();
      modal.remove();
    };
    modal.querySelector('.nc-modal-close').onclick = closeEditModal;
    modal.querySelector('.nc-asis-edit-cancel').onclick = closeEditModal;
    modal.onclick = (e) => { if (e.target === modal) closeEditModal(); };
    document.body.appendChild(modal);

    let editItemsFull = [];
    let editItems = [];
    let editSortBy = 'apellido'; // 'nombre' | 'apellido' | 'presentes' | 'ausentes'

    function isEditItemPresent(it) {
      return it.asistio === 1 || it.asistio === true || it.asistio === '1';
    }

    function compareEditItemsByName(a, b, byNombre) {
      const an = (a.alumno_nombres || '').toLowerCase();
      const aa = (a.alumno_apellidos || '').toLowerCase();
      const bn = (b.alumno_nombres || '').toLowerCase();
      const ba = (b.alumno_apellidos || '').toLowerCase();
      if (byNombre) return an.localeCompare(bn) || aa.localeCompare(ba);
      return aa.localeCompare(ba) || an.localeCompare(bn);
    }
    let editSesionInfo = null;

    let editMateriasList = [];
    let editDocentesList = [];
    function renderEditTable() {
      const bodyEl = modal.querySelector('.nc-modal-body');

      const sesion = editSesionInfo || {};
      const materiaOpts = editMateriasList.map(m => `<option value="${m.id}" ${Number(sesion.materia_id) === Number(m.id) ? 'selected' : ''}>${escapeHtml(m.nombre)}</option>`).join('');
      const docenteOpts = editDocentesList.map(d => `<option value="${d.user_id}" ${Number(sesion.docente_encargado_id) === Number(d.user_id) ? 'selected' : ''}>${escapeHtml(d.display_name || 'Usuario ' + d.user_id)}</option>`).join('');
      const sessionBlock = editSesionInfo ? `
        <div style="display:flex;gap:20px;flex-wrap:wrap;margin-bottom:24px">
          <div style="flex-shrink:0;width:90px;height:90px;background:#f0f7ff;border-radius:8px;border:1px solid #cce;display:flex;align-items:center;justify-content:center;color:#2e7d32;font-size:12px;font-weight:600">SESIÓN</div>
          <div style="flex:1;min-width:200px">
            <div style="margin-bottom:12px">
              <label style="display:block;margin-bottom:4px;font-size:12px;color:#666;font-weight:600">Materia</label>
              <select id="nc-asis-edit-materia" style="padding:8px 10px;border:1px solid #ddd;border-radius:6px;font-size:14px;width:100%;max-width:280px">
                <option value="">Seleccione materia</option>${materiaOpts}
              </select>
            </div>
            <div style="margin-bottom:12px">
              <label style="display:block;margin-bottom:4px;font-size:12px;color:#666;font-weight:600">Docente</label>
              <select id="nc-asis-edit-docente" style="padding:8px 10px;border:1px solid #ddd;border-radius:6px;font-size:14px;width:100%;max-width:280px">
                <option value="">Sin docente</option>${docenteOpts}
              </select>
            </div>
            <p style="margin:0 0 4px;font-size:14px;color:#555">Fecha: ${escapeHtml(sesion.fecha || '-')}</p>
            ${sesionEsSimulacro(sesion) || String(sesion.grupo_label || '').toLowerCase() === 'simulacro'
              ? '<p style="margin:0 0 4px;font-size:14px;color:#555">Grupo: Simulacro</p>'
                + '<p style="margin:0;font-size:14px;color:#555">Aula f\u00edsica: ' + escapeHtml(aulaFisicaCode({ nombre: sesion.aula_nombre || sesion.aula_fisica_nombre || '' }) || '-') + '</p>'
              : '<p style="margin:0;font-size:14px;color:#555">Grupo: ' + escapeHtml(sesion.grupo_label || sesion.aula_nombre || '-') + '</p>'}
          </div>
        </div>
        <h4 style="margin:0 0 8px;font-size:15px;font-weight:600;color:#333">Lista de alumnos <span style="font-weight:400;color:#777;font-size:13px">(${editItemsFull.length} alumnos)</span></h4>
      ` : '<h4 style="margin:0 0 12px;font-size:15px;font-weight:600;color:#333">Lista de alumnos</h4>';
      bodyEl.innerHTML = sessionBlock + `
        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;margin-bottom:16px">
          <div style="flex:1;min-width:200px">
            <label style="display:block;margin-bottom:4px;font-size:12px;color:#666">Buscar por nombre, apellido o CI</label>
            <input type="text" id="nc-asis-edit-search" placeholder="Buscar..." style="padding:8px 10px;border:1px solid #ddd;border-radius:6px;font-size:14px;width:100%" />
          </div>
          <div style="flex:0 0 200px">
            <label style="display:block;margin-bottom:4px;font-size:12px;color:#666">Ordenar por</label>
            <select id="nc-asis-edit-orden" style="padding:8px 10px;border:1px solid #ddd;border-radius:6px;font-size:14px;width:100%">
              <option value="apellido" ${editSortBy === 'apellido' ? 'selected' : ''}>Apellido</option>
              <option value="nombre" ${editSortBy === 'nombre' ? 'selected' : ''}>Nombre</option>
              <option value="presentes" ${editSortBy === 'presentes' ? 'selected' : ''}>Presentes primero</option>
              <option value="ausentes" ${editSortBy === 'ausentes' ? 'selected' : ''}>Ausentes primero</option>
            </select>
          </div>
          <button type="button" class="nc-btn" id="nc-asis-edit-agregar-invitado" style="background:#fff;color:#333;border:1px solid #ccc;padding:8px 14px;border-radius:6px;font-size:13px">Agregar alumno invitado</button>
        </div>
        <div id="nc-asis-historial-tbody" style="overflow:auto;max-height:380px;border:1px solid #e8e8e8;border-radius:6px">
          <table class="nc-table" style="width:100%;border-collapse:collapse;font-size:13px">
            <thead>
              <tr style="background:#f5f5f5">
                <th style="padding:10px;text-align:left;border-bottom:2px solid #ddd">Alumno</th>
                <th style="padding:10px;text-align:left;border-bottom:2px solid #ddd">Apellidos</th>
                <th style="padding:10px;text-align:left;border-bottom:2px solid #ddd">CI</th>
                <th style="padding:10px;text-align:center;border-bottom:2px solid #ddd">Asistió</th>
                ${sesionEsSimulacro(sesion) ? '<th style="padding:10px;text-align:center;border-bottom:2px solid #ddd" title="Editable">Hora entrega</th>' : ''}
                <th style="padding:10px;text-align:left;border-bottom:2px solid #ddd">Observación</th>
              </tr>
            </thead>
            <tbody></tbody>
          </table>
        </div>
      `;
      
      const tableWrap = bodyEl.querySelector('#nc-asis-historial-tbody');
      const tableBody = tableWrap ? tableWrap.querySelector('tbody') : null;
      const editEsSim = sesionEsSimulacro(sesion);

      function renderEditRows() {
        if (!tableBody) return;
        const sortFn = (a, b) => {
          if (editSortBy === 'presentes' || editSortBy === 'ausentes') {
            const pa = isEditItemPresent(a);
            const pb = isEditItemPresent(b);
            if (pa !== pb) {
              if (editSortBy === 'presentes') return pa ? -1 : 1;
              return pa ? 1 : -1;
            }
            return compareEditItemsByName(a, b, false);
          }
          if (editSortBy === 'nombre') {
            return compareEditItemsByName(a, b, true);
          }
          return compareEditItemsByName(a, b, false);
        };
        const baseList = [...editItemsFull].sort(sortFn);
        const displayList = editItems.length ? editItems.slice().sort(sortFn) : baseList;

        tableBody.innerHTML = displayList.map(it => {
          const asistioId = `nc-asis-edit-toggle-${it.id > 0 ? it.id : 'n' + it.alumno_id}`;
          const asistioChecked = it.asistio === 1 || it.asistio === true || it.asistio === '1';
          const horaVal = asistioChecked ? horaInputValue(it.hora_registro) : '';
          return `
            <tr data-edit-key="${it.id > 0 ? it.id : 'new-' + it.alumno_id}" data-item-id="${it.id}" data-alumno-id="${it.alumno_id}" style="border-bottom:1px solid #eee">
              <td style="padding:10px">${escapeHtml(it.alumno_nombres || '')}</td>
              <td style="padding:10px">${escapeHtml(it.alumno_apellidos || '')}</td>
              <td style="padding:10px">${escapeHtml(it.alumno_ci || '')}</td>
              <td style="padding:10px;text-align:center">
                <label class="nc-toggle-switch" title="${asistioChecked ? 'Asistió' : 'No asistió'}">
                  <input type="checkbox" id="${asistioId}" data-item-id="${it.id}" data-alumno-id="${it.alumno_id}" ${asistioChecked ? 'checked' : ''} />
                  <span class="nc-toggle-slider"></span>
                </label>
              </td>
              ${editEsSim ? `<td class="nc-asis-edit-hora" style="padding:10px;text-align:center;white-space:nowrap">${
                asistioChecked
                  ? `<input type="time" class="nc-asis-edit-hora-inp" data-item-id="${it.id}" data-alumno-id="${it.alumno_id}" value="${escapeHtml(horaVal)}" title="Editable: corregí o cargá la hora de entrega" style="width:118px;padding:4px 6px;border:1px solid #ddd;border-radius:4px;font-variant-numeric:tabular-nums" />`
                  : '<span style="color:#aaa">—</span>'
              }</td>` : ''}
              <td style="padding:10px">
                <input type="text" class="nc-asis-edit-obs" data-item-id="${it.id}" data-alumno-id="${it.alumno_id}" value="${escapeHtml(it.observacion || '')}" style="width:100%;max-width:180px;padding:6px;border:1px solid #ddd;border-radius:4px" />
              </td>
            </tr>
          `;
        }).join('');

        function findEditItem(itemId, alumnoId) {
          const id = Number(itemId);
          const aid = Number(alumnoId);
          return editItemsFull.find(x => (id > 0 && Number(x.id) === id) || (Number(x.id) === 0 && Number(x.alumno_id) === aid));
        }
        function bindEditHoraInput(inp) {
          const apply = () => {
            const it = findEditItem(inp.dataset.itemId, inp.dataset.alumnoId);
            if (!it || !(it.asistio === true || it.asistio === 1 || it.asistio === '1')) return;
            const norm = normalizeHoraInput(inp.value);
            if (!norm) {
              const fallback = paraguayNowTime();
              it.hora_registro = fallback;
              inp.value = horaInputValue(fallback);
            } else {
              it.hora_registro = norm;
              inp.value = horaInputValue(norm);
            }
          };
          inp.onchange = apply;
          inp.onblur = apply;
        }
        tableBody.querySelectorAll('input[type="checkbox"][data-item-id]').forEach(toggle => {
          toggle.onchange = function () {
            const it = findEditItem(toggle.dataset.itemId, toggle.dataset.alumnoId);
            if (it) {
              it.asistio = toggle.checked;
              if (editEsSim) {
                // Desmarcar borra hora; remarcar propone hora actual (editable).
                it.hora_registro = toggle.checked ? paraguayNowTime() : '';
                const row = toggle.closest('tr');
                const horaCell = row && row.querySelector('.nc-asis-edit-hora');
                if (horaCell) {
                  if (toggle.checked) {
                    const hv = horaInputValue(it.hora_registro);
                    horaCell.innerHTML = `<input type="time" class="nc-asis-edit-hora-inp" data-item-id="${it.id}" data-alumno-id="${it.alumno_id}" value="${escapeHtml(hv)}" title="Editable: corregí o cargá la hora de entrega" style="width:118px;padding:4px 6px;border:1px solid #ddd;border-radius:4px;font-variant-numeric:tabular-nums" />`;
                    const horaInp = horaCell.querySelector('.nc-asis-edit-hora-inp');
                    if (horaInp) bindEditHoraInput(horaInp);
                  } else {
                    horaCell.innerHTML = '<span style="color:#aaa">—</span>';
                  }
                }
              }
            }
            if (editSortBy === 'presentes' || editSortBy === 'ausentes') renderEditRows();
          };
        });
        tableBody.querySelectorAll('.nc-asis-edit-hora-inp').forEach(bindEditHoraInput);
  
        tableBody.querySelectorAll('.nc-asis-edit-obs').forEach(inp => {
          inp.oninput = () => {
            const it = findEditItem(inp.dataset.itemId, inp.dataset.alumnoId);
            if (it) it.observacion = inp.value.trim();
          };
        });
      }

      renderEditRows();

      const searchInput = bodyEl.querySelector('#nc-asis-edit-search');
      if (searchInput) {
        searchInput.oninput = function() {
          const term = this.value.toLowerCase().trim();
          if (!term) {
            editItems = [];
          } else {
            editItems = editItemsFull.filter(it =>
              (it.alumno_nombres || '').toLowerCase().includes(term) ||
              (it.alumno_apellidos || '').toLowerCase().includes(term) ||
              (it.alumno_ci || '').toLowerCase().includes(term)
            );
          }
          renderEditRows();
        };
      }

      const ordenSel = bodyEl.querySelector('#nc-asis-edit-orden');
      if (ordenSel) {
        ordenSel.onchange = function() {
          const v = this.value;
          editSortBy = (v === 'nombre' || v === 'presentes' || v === 'ausentes') ? v : 'apellido';
          renderEditRows();
        };
      }
      const btnAgregarInv = bodyEl.querySelector('#nc-asis-edit-agregar-invitado');
      if (btnAgregarInv) {
        btnAgregarInv.onclick = function openEditInvitadoModal() {
          const overlay = el('div', { class: 'nc-modal-overlay' });
          overlay.innerHTML = `
            <div class="nc-modal" style="max-width:500px;width:100%;background:#fff;border-radius:8px;box-shadow:0 4px 20px rgba(0,0,0,0.12);padding:20px">
              <h4 style="margin:0 0 12px;font-size:16px">Agregar alumno invitado</h4>
              <p style="margin:0 0 10px;font-size:13px;color:#666">Busque por CI, nombre o apellido (mín. 3 caracteres).</p>
              <input type="text" id="nc-asis-edit-extra-search" placeholder="Buscar..." style="width:100%;padding:8px 10px;border:1px solid #ddd;border-radius:6px;margin-bottom:12px" />
              <div id="nc-asis-edit-extra-results" style="max-height:240px;overflow-y:auto;font-size:14px"></div>
              <div style="margin-top:12px;display:flex;justify-content:flex-end"><button type="button" class="nc-btn nc-modal-close-btn" style="background:#fff;color:#333;border:1px solid #333;padding:8px 16px;border-radius:6px">Cerrar</button></div>
            </div>
          `;
          const closeOverlay = () => overlay.remove();
          overlay.onclick = (e) => { if (e.target === overlay) closeOverlay(); };
          overlay.querySelector('.nc-modal-close-btn').onclick = closeOverlay;
          document.body.appendChild(overlay);
          const searchInput = overlay.querySelector('#nc-asis-edit-extra-search');
          const resultsEl = overlay.querySelector('#nc-asis-edit-extra-results');
          let timer = null;
          async function doSearch(term) {
            const q = (term || '').trim();
            if (q.length < 3) { resultsEl.innerHTML = '<p style="color:#777;margin:8px 0">Escriba al menos 3 caracteres.</p>'; return; }
            resultsEl.innerHTML = '<p style="color:#777;margin:8px 0">Buscando...</p>';
            try {
              const res = await api('/alumnos?search=' + encodeURIComponent(q) + '&order_by=apellidos&order=ASC');
              const items = (res && res.items) ? res.items : (Array.isArray(res) ? res : []);
              const existingIds = new Set(editItemsFull.map(x => Number(x.alumno_id)));
              if (!items.length) { resultsEl.innerHTML = '<p style="color:#777;margin:8px 0">No se encontraron alumnos.</p>'; return; }
              resultsEl.innerHTML = items.map(a => {
                const ya = existingIds.has(Number(a.id));
                return `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid #eee">
                  <span>${escapeHtml(((a.nombres||'')+' '+(a.apellidos||'')).trim() || '-')} <span style="color:#666;font-size:12px">CI: ${escapeHtml(a.ci||'')}</span></span>
                  ${ya ? '<span style="font-size:12px;color:#999">Ya en lista</span>' : '<button type="button" class="nc-btn" data-add-edit-inv="' + a.id + '" style="padding:4px 10px;font-size:12px">Agregar</button>'}
                </div>`;
              }).join('');
              resultsEl.querySelectorAll('[data-add-edit-inv]').forEach(btn => {
                btn.onclick = () => {
                  const id = Number(btn.dataset.addEditInv);
                  const a = items.find(x => Number(x.id) === id);
                  if (!a || existingIds.has(id)) return;
                  editItemsFull.push({ id: 0, alumno_id: a.id, alumno_nombres: a.nombres || '', alumno_apellidos: a.apellidos || '', alumno_ci: a.ci || '', asistio: 0, observacion: '' });
                  closeOverlay();
                  renderEditTable();
                };
              });
            } catch (e) {
              resultsEl.innerHTML = '<p style="color:#b00;margin:8px 0">Error: ' + escapeHtml(e && e.message ? e.message : String(e)) + '</p>';
            }
          }
          if (searchInput) {
            searchInput.oninput = () => { const v = searchInput.value || ''; if (timer) clearTimeout(timer); timer = setTimeout(() => doSearch(v), 350); };
            searchInput.focus();
          }
          doSearch('');
        };
      }
    }
    
    Promise.all([
      api('/asistencia/sesiones/' + sesionId),
      api('/materias?activo=1')
    ]).then(([sesion, matRes]) => {
      editSesionInfo = {
        fecha: sesion.fecha,
        materia_id: sesion.materia_id,
        materia_nombre: sesion.materia_nombre,
        aula_nombre: sesion.aula_nombre,
        aula_fisica_nombre: sesion.aula_fisica_nombre || sesion.aula_nombre,
        es_simulacro: sesionEsSimulacro(sesion) ? 1 : 0,
        simulacro_id: sesion.simulacro_id,
        grupo_label: sesionEsSimulacro(sesion) ? 'Simulacro' : (sesion.grupo_nombre || sesion.aula_nombre || '-'),
        docente_encargado_id: sesion.docente_encargado_id,
        docente_encargado_nombre: sesion.docente_encargado_nombre
      };
      editMateriasList = (matRes && matRes.items) ? matRes.items : [];
      editItemsFull = (sesion.items || []).map(i => ({
        ...i,
        id: Number(i.id) || 0,
        alumno_id: Number(i.alumno_id) || 0,
        asistio: i.asistio === 1 || i.asistio === true || i.asistio === '1',
        hora_registro: i.hora_registro || '',
      }));
      editItems = [];
      const materiaId = sesion.materia_id;
      return materiaId ? api('/materias/' + materiaId + '/docentes') : Promise.resolve({ items: [] });
    }).then(docRes => {
      editDocentesList = (docRes && docRes.items) ? docRes.items : [];
      renderEditTable();
      const materiaSel = modal.querySelector('#nc-asis-edit-materia');
      const docenteSel = modal.querySelector('#nc-asis-edit-docente');
      if (materiaSel) {
        materiaSel.addEventListener('change', async () => {
          const mid = materiaSel.value;
          editDocentesList = [];
          if (mid) {
            try {
              const r = await api('/materias/' + mid + '/docentes');
              editDocentesList = (r && r.items) ? r.items : [];
            } catch (_) {}
          }
          docenteSel.innerHTML = '<option value="">Sin docente</option>' + editDocentesList.map(d => `<option value="${d.user_id}">${escapeHtml(d.display_name || 'Usuario ' + d.user_id)}</option>`).join('');
        });
      }
    }).catch(() => {
      modal.querySelector('.nc-modal-body').innerHTML = '<p style="color:#b00">Error al cargar la sesión.</p>';
    });

    const btnEditSave = modal.querySelector('#nc-asis-edit-save');
    btnEditSave.onclick = withButtonLock(btnEditSave, async () => {
      modal.querySelectorAll('.nc-asis-edit-obs').forEach(inp => {
        const itemId = Number(inp.dataset.itemId);
        const it = editItemsFull.find(x => Number(x.id) === itemId);
        if (it) it.observacion = (inp.value || '').trim();
      });
      if (editItemsFull.length === 0) {
        alert('No hay datos de asistencia para guardar.');
        return;
      }
      const itemsPayload = editItemsFull.map(i => {
        const presente = (i.asistio === true || i.asistio === 1 || i.asistio === '1');
        const row = {
          id: Number(i.id) || 0,
          alumno_id: Number(i.alumno_id) || 0,
          asistio: presente ? 1 : 0,
          observacion: (i.observacion != null ? i.observacion : '') + '',
        };
        if (editSesionInfo && sesionEsSimulacro(editSesionInfo)) {
          row.hora_registro = presente ? (i.hora_registro || paraguayNowTime()) : null;
        }
        return row;
      });
      const materiaSel = modal.querySelector('#nc-asis-edit-materia');
      const docenteSel = modal.querySelector('#nc-asis-edit-docente');
      const materia_id = materiaSel && materiaSel.value ? Number(materiaSel.value) : null;
      const docente_encargado_id = docenteSel ? (docenteSel.value ? Number(docenteSel.value) : null) : undefined;
      const body = { items: itemsPayload };
      if (materia_id) body.materia_id = materia_id;
      if (docenteSel) body.docente_encargado_id = docente_encargado_id;
      try {
        const res = await fetch(API + '/asistencia/sesiones/' + sesionId, {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': nonce },
          body: JSON.stringify(body)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error((data && data.message) || data.code || res.statusText || 'Error al guardar');
        
        // ✨ NUEVO: Obtener totales actualizados desde la API
        const presentesTotal = (data && data.presentes_total) || (data.presentes != null && data.total != null ? data.presentes + '/' + data.total : null);
        if (!presentesTotal) {
          // Si no viene en la respuesta, llamar al endpoint /total-presentes
          const totales = await getTotalPresentes(sesionId);
          if (totales) {
            const presentesFormato = totales.formato;
            actualizarContadorPresentes(sesionId, presentesFormato);
          }
        } else {
          // Actualizar con los datos que viene en la respuesta
          actualizarContadorPresentes(sesionId, presentesTotal);
        }
        
        alert('Cambios guardados correctamente.');
        closeEditModal();
        // Mantener la subsección actual y recargar su lista (Mis asistencias o Reportes)
        const activeSub = (subTabBtns && subTabBtns.find(b => b.dataset.active === '1')) ? (subTabBtns.find(b => b.dataset.active === '1').dataset.sub || 'mis-asistencias') : 'mis-asistencias';
        renderSub(activeSub);
      } catch (e) {
        alert('Error al guardar: ' + (e && e.message ? e.message : String(e)));
      }
    }, { loadingText: 'Guardando...' });
  }

  /**
   * Desplegable multi-select con checkboxes.
   * @returns {{ el: HTMLElement, getValues: () => number[], setValues: (ids:number[]) => void, setOptions: (opts:Array,{keepSelection?:boolean}) => void }}
   */
  function createMultiCheckSelect(cfg) {
    const id = cfg.id || ('nc-ms-' + Math.random().toString(36).slice(2, 8));
    const allLabel = cfg.allLabel || 'Todas';
    let options = Array.isArray(cfg.options) ? cfg.options.slice() : [];
    let selected = new Set();
    let open = false;

    const wrap = document.createElement('div');
    wrap.className = 'nc-field nc-multi-check';
    wrap.style.cssText = 'flex:1;min-width:180px;position:relative';
    wrap.innerHTML = `
      <label style="display:block;margin-bottom:6px;font-weight:600">${escapeHtml(cfg.label || '')}</label>
      <button type="button" class="nc-multi-check-btn" id="${id}-btn" aria-haspopup="listbox" aria-expanded="false"
        style="width:100%;padding:8px 10px;border:1px solid #ddd;border-radius:4px;background:#fff;text-align:left;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px;font:inherit;color:#222">
        <span class="nc-multi-check-label" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(allLabel)}</span>
        <span style="opacity:.55;flex-shrink:0">▾</span>
      </button>
      <div class="nc-multi-check-panel" id="${id}-panel" hidden
        style="position:absolute;z-index:40;left:0;right:0;top:100%;margin-top:4px;background:#fff;border:1px solid #ddd;border-radius:6px;box-shadow:0 8px 24px rgba(0,0,0,.12);max-height:260px;overflow:auto;padding:6px 0">
      </div>
    `;

    const btn = wrap.querySelector('.nc-multi-check-btn');
    const labelEl = wrap.querySelector('.nc-multi-check-label');
    const panel = wrap.querySelector('.nc-multi-check-panel');

    function syncLabel() {
      const ids = Array.from(selected);
      if (!ids.length) {
        labelEl.textContent = allLabel;
        return;
      }
      if (ids.length === 1) {
        const opt = options.find(o => Number(o.id) === ids[0]);
        labelEl.textContent = opt ? String(opt.nombre || opt.label || ids[0]) : String(ids[0]);
        return;
      }
      labelEl.textContent = ids.length + ' seleccionados';
    }

    function renderPanel() {
      const rows = [
        `<label style="display:flex;align-items:center;gap:8px;padding:7px 12px;cursor:pointer;font-size:13px;border-bottom:1px solid #f0f0f0">
          <input type="checkbox" class="nc-multi-check-all" style="width:auto;min-width:0" ${selected.size === 0 ? 'checked' : ''} />
          <span>${escapeHtml(allLabel)}</span>
        </label>`,
      ];
      options.forEach(o => {
        const oid = Number(o.id);
        if (!oid) return;
        const checked = selected.has(oid) ? 'checked' : '';
        rows.push(`<label style="display:flex;align-items:center;gap:8px;padding:7px 12px;cursor:pointer;font-size:13px">
          <input type="checkbox" class="nc-multi-check-item" style="width:auto;min-width:0" value="${oid}" ${checked} />
          <span>${escapeHtml(o.nombre || o.label || String(oid))}</span>
        </label>`);
      });
      panel.innerHTML = rows.join('');
      const allCb = panel.querySelector('.nc-multi-check-all');
      if (allCb) {
        allCb.onchange = () => {
          if (allCb.checked) {
            selected = new Set();
            renderPanel();
            syncLabel();
            if (typeof cfg.onChange === 'function') cfg.onChange(getValues());
          } else {
            allCb.checked = true;
          }
        };
      }
      panel.querySelectorAll('.nc-multi-check-item').forEach(cb => {
        cb.onchange = () => {
          const v = Number(cb.value);
          if (cb.checked) selected.add(v);
          else selected.delete(v);
          renderPanel();
          syncLabel();
          if (typeof cfg.onChange === 'function') cfg.onChange(getValues());
        };
      });
    }

    function setOpen(next) {
      open = !!next;
      panel.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    btn.onclick = (e) => {
      e.stopPropagation();
      setOpen(!open);
    };
    panel.onclick = (e) => e.stopPropagation();

    function onDocClick(e) {
      if (!wrap.contains(e.target)) setOpen(false);
    }
    document.addEventListener('click', onDocClick);

    function getValues() {
      return Array.from(selected);
    }

    function setValues(ids) {
      selected = new Set((ids || []).map(Number).filter(n => n > 0));
      renderPanel();
      syncLabel();
    }

    function setOptions(nextOpts, opts) {
      options = Array.isArray(nextOpts) ? nextOpts.slice() : [];
      const keep = !(opts && opts.keepSelection === false);
      if (keep) {
        const valid = new Set(options.map(o => Number(o.id)).filter(Boolean));
        selected = new Set(Array.from(selected).filter(idVal => valid.has(idVal)));
      } else {
        selected = new Set();
      }
      renderPanel();
      syncLabel();
    }

    renderPanel();
    syncLabel();

    wrap._ncMultiDestroy = () => document.removeEventListener('click', onDocClick);

    return { el: wrap, getValues, setValues, setOptions, syncLabel };
  }

  // ---------- Lista de alumnos (asistencia) ----------
  async function renderListaAlumnos() {
    contentEl.innerHTML = '<div class="nc-card"><p>Cargando...</p></div>';
    await getPermissions();
    const canEdit = canManageStudents();
    let aulas = [], cursos = [], materias = [], facultades = [], carreras = [];
    try {
      const [aulasRes, cursosRes, matRes, facRes, carRes] = await Promise.all([
        api('/aulas?mis_cursos=1'), // un docente recibe solo sus grupos y cursos
        api('/cursos?mis_cursos=1'),
        api('/materias?activo=1'),
        api('/facultades'),
        api('/carreras'),
      ]);
      aulas = Array.isArray(aulasRes) ? aulasRes : (aulasRes && aulasRes.items ? aulasRes.items : []);
      cursos = Array.isArray(cursosRes) ? cursosRes : (cursosRes && cursosRes.items ? cursosRes.items : []);
      materias = (matRes && matRes.items) ? matRes.items : [];
      facultades = Array.isArray(facRes) ? facRes : (facRes && facRes.items ? facRes.items : []);
      carreras = Array.isArray(carRes) ? carRes : (carRes && carRes.items ? carRes.items : []);
    } catch (_) {}
    contentEl.innerHTML = `
      <div class="nc-card">
        <h3 style="margin:0 0 14px">Lista de alumnos (asistencia)</h3>
        <div class="nc-row nc-row-wrap" id="nc-asis-list-filters" style="margin-bottom:16px;gap:12px;align-items:flex-end">
          <div id="nc-asis-list-aula-slot" style="flex:1;min-width:180px"></div>
          <div id="nc-asis-list-curso-slot" style="flex:1;min-width:180px"></div>
          <div id="nc-asis-list-facultad-slot" style="flex:1;min-width:180px"></div>
          <div id="nc-asis-list-carrera-slot" style="flex:1;min-width:180px"></div>
          <div id="nc-asis-list-materia-slot" style="flex:1;min-width:180px"></div>
          <div class="nc-field" style="flex:2;min-width:220px">
            <label style="display:block;margin-bottom:6px;font-weight:600">Buscar por CI, nombre o apellido</label>
            <input type="text" id="nc-asis-list-search" placeholder="Buscar..." style="width:100%;padding:8px;border:1px solid #ddd;border-radius:4px" />
          </div>
          <div class="nc-field" style="min-width:150px">
            <label style="display:block;margin-bottom:6px;font-weight:600">Desde</label>
            <input type="date" id="nc-asis-list-fecha-desde" style="width:100%;padding:8px;border:1px solid #ddd;border-radius:4px" />
          </div>
          <div class="nc-field" style="min-width:150px">
            <label style="display:block;margin-bottom:6px;font-weight:600">Hasta</label>
            <input type="date" id="nc-asis-list-fecha-hasta" style="width:100%;padding:8px;border:1px solid #ddd;border-radius:4px" />
          </div>
          <button type="button" class="nc-btn primary" id="nc-asis-list-buscar" style="background:#2e7d32;color:#fff;padding:8px 20px">Buscar</button>
          <button type="button" class="nc-btn" id="nc-asis-list-export-csv" style="background:#fff;color:#2e7d32;border:1px solid #2e7d32;padding:8px 20px">Exportar asistencias CSV</button>
          <button type="button" class="nc-btn" id="nc-asis-list-export-xlsx" style="background:#1b5e20;color:#fff;border:1px solid #1b5e20;padding:8px 20px" title="Excel con fondo verde (Sí) y rojo (No)">Exportar Excel (colores)</button>
        </div>
        <p id="nc-asis-list-mis-cursos" style="display:none;margin:0 0 12px;color:#555"></p>
        <p id="nc-asis-list-cursada" style="display:none;margin:0 0 12px;color:#555"></p>
        <div id="nc-asis-list-table-wrap"></div>
      </div>
    `;

    let allItems = [];
    let listSortBy = 'apellido'; // 'nombre' | 'apellido' | 'pct-asc' | 'pct-desc'
    const LIST_PAGE_SIZE = 15;
    let listPaginator = { page: 1 };

    function csvEscape(val) {
      const s = String(val == null ? '' : val);
      return '"' + s.replace(/"/g, '""') + '"';
    }

    function grupoNombreVisible(alumno) {
      const rawGrupo = String((alumno && (alumno.grupo_nombre || alumno.aula_nombre)) || '').trim();
      const subgrupo = String((alumno && alumno.subgrupo) || '').trim();
      const fisicaCodeToGrupo = { K: 'Kappa', L: 'Lambda' };
      if (rawGrupo) {
        if (rawGrupo.indexOf('->') !== -1) {
          const parts = rawGrupo.split('->');
          const right = String(parts[1] || '').trim();
          if (right) return right;
        }
        const code = rawGrupo.toUpperCase();
        if (fisicaCodeToGrupo[code] && subgrupo) return subgrupo;
        return rawGrupo;
      }
      if (subgrupo) return subgrupo;
      return '';
    }

    function downloadCsv(filename, rows) {
      const csvContent = '\ufeff' + rows.map(row => row.map(csvEscape).join(',')).join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
        a.remove();
      }, 500);
    }

    /** YYYY-MM-DD -> nombre del día en español (zona local). */
    function diaSemanaEsLargo(ymd) {
      const s = String(ymd || '').trim();
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
      if (!m) return '';
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3]);
      if (!y || !mo || !d) return '';
      const dt = new Date(y, mo - 1, d);
      const nombres = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
      return nombres[dt.getDay()] || '';
    }

    let filterCtrls = {};

    function appendIdsParam(q, key, ids) {
      if (!ids || !ids.length) return q;
      const sep = q ? '&' : '?';
      return q + sep + key + '=' + encodeURIComponent(ids.join(','));
    }

    function getListaFilterIds() {
      return {
        aula_ids: filterCtrls.aula ? filterCtrls.aula.getValues() : [],
        curso_ids: filterCtrls.curso ? filterCtrls.curso.getValues() : [],
        facultad_ids: filterCtrls.facultad ? filterCtrls.facultad.getValues() : [],
        carrera_ids: filterCtrls.carrera ? filterCtrls.carrera.getValues() : [],
        materia_ids: filterCtrls.materia ? filterCtrls.materia.getValues() : [],
      };
    }

    function mountListaFilters() {
      const slots = {
        aula: contentEl.querySelector('#nc-asis-list-aula-slot'),
        curso: contentEl.querySelector('#nc-asis-list-curso-slot'),
        facultad: contentEl.querySelector('#nc-asis-list-facultad-slot'),
        carrera: contentEl.querySelector('#nc-asis-list-carrera-slot'),
        materia: contentEl.querySelector('#nc-asis-list-materia-slot'),
      };
      const onFilterChange = () => { loadLista(); };
      filterCtrls.aula = createMultiCheckSelect({
        id: 'nc-asis-list-aula',
        label: 'Grupo',
        allLabel: 'Todas',
        options: aulas,
        onChange: onFilterChange,
      });
      filterCtrls.curso = createMultiCheckSelect({
        id: 'nc-asis-list-curso',
        label: 'Curso',
        allLabel: 'Todos',
        options: cursos,
        onChange: onFilterChange,
      });
      filterCtrls.facultad = createMultiCheckSelect({
        id: 'nc-asis-list-facultad',
        label: 'Facultad',
        allLabel: 'Todas',
        options: facultades,
        onChange: async (facIds) => {
          await refreshCarrerasLista(facIds);
          loadLista();
        },
      });
      filterCtrls.carrera = createMultiCheckSelect({
        id: 'nc-asis-list-carrera',
        label: 'Carrera',
        allLabel: 'Todas',
        options: carreras,
        onChange: onFilterChange,
      });
      filterCtrls.materia = createMultiCheckSelect({
        id: 'nc-asis-list-materia',
        label: 'Materia',
        allLabel: 'Todas',
        options: materias,
        onChange: onFilterChange,
      });
      if (slots.aula) { slots.aula.replaceWith(filterCtrls.aula.el); }
      if (slots.curso) { slots.curso.replaceWith(filterCtrls.curso.el); }
      if (slots.facultad) { slots.facultad.replaceWith(filterCtrls.facultad.el); }
      if (slots.carrera) { slots.carrera.replaceWith(filterCtrls.carrera.el); }
      if (slots.materia) { slots.materia.replaceWith(filterCtrls.materia.el); }
    }

    async function exportListaAsistenciasCsv() {
      if (!allItems.length) {
        alert('No hay alumnos para exportar. Primero aplique filtros y cargue la lista.');
        return;
      }
      const materiaIds = (filterCtrls.materia ? filterCtrls.materia.getValues() : []).map(Number).filter(Boolean);
      const materiaSet = materiaIds.length ? new Set(materiaIds) : null;
      const fechaDesde = (contentEl.querySelector('#nc-asis-list-fecha-desde') || {}).value || '';
      const fechaHasta = (contentEl.querySelector('#nc-asis-list-fecha-hasta') || {}).value || '';
      if (fechaDesde && fechaHasta && fechaDesde > fechaHasta) {
        alert('El rango de fechas es inválido: "Desde" no puede ser mayor que "Hasta".');
        return;
      }
      const byKey = {};
      const rowsByAlumnoId = {};

      const alumnoIds = allItems.map(al => Number(al.id) || 0).filter(id => id > 0);
      const CHUNK_SIZE = 20;
      const chunks = [];
      for (let i = 0; i < alumnoIds.length; i += CHUNK_SIZE) {
        chunks.push(alumnoIds.slice(i, i + CHUNK_SIZE));
      }

      let historialQuery = '';
      if (fechaDesde) historialQuery += (historialQuery ? '&' : '') + 'fecha_desde=' + encodeURIComponent(fechaDesde);
      if (fechaHasta) historialQuery += (historialQuery ? '&' : '') + 'fecha_hasta=' + encodeURIComponent(fechaHasta);
      const cursadaDe = new Map(allItems.map(al => [Number(al.id), Number(al.cursada) || 0]));

      for (const chunk of chunks) {
        const batchResults = await Promise.all(chunk.map(async (alumnoId) => {
          const q = [historialQuery, cursadaDe.get(alumnoId) ? 'cursada=' + cursadaDe.get(alumnoId) : ''].filter(Boolean).join('&');
          const historial = await api('/asistencia/alumno/' + alumnoId + '/historial' + (q ? '?' + q : ''));
          return { alumnoId, items: (historial && historial.items) ? historial.items : [] };
        }));

        batchResults.forEach(({ alumnoId, items }) => {
          if (!rowsByAlumnoId[alumnoId]) rowsByAlumnoId[alumnoId] = {};
          items.forEach(it => {
            if (materiaSet && !materiaSet.has(Number(it.materia_id || 0))) return;
            const sesionId = Number(it.asistencia_id || 0);
            const fecha = String(it.fecha || '').trim();
            const materia = String(it.materia_nombre || 'Materia').trim();
            const key = sesionId > 0 ? ('sid_' + sesionId) : (materia + '__' + fecha);
            const dia = diaSemanaEsLargo(fecha);
            const labelBase = materia + ' - ' + fecha;
            const label = dia ? (materia + ' - ' + dia + ' ' + fecha) : labelBase;
            if (!byKey[key]) {
              byKey[key] = { key, fecha, materia, label };
            }
            rowsByAlumnoId[alumnoId][key] = (it.asistio === 1 || it.asistio === true || it.asistio === '1') ? 'Sí' : 'No';
          });
        });
      }

      const cols = Object.values(byKey).sort((a, b) => {
        const fa = String(a.fecha || '');
        const fb = String(b.fecha || '');
        if (fa !== fb) return fa.localeCompare(fb);
        return String(a.materia || '').localeCompare(String(b.materia || ''));
      });

      if (!cols.length) {
        alert('No hay asistencias para exportar con los filtros actuales.');
        return;
      }

      const csvRows = [];
      csvRows.push(['CI', 'Estudiante', 'Grupo', ...cols.map(c => c.label)]);
      allItems.forEach(al => {
        const alumnoId = Number(al.id) || 0;
        const ci = String(al.ci || '').trim();
        const nombres = String(al.nombres || '').trim();
        const apellidos = String(al.apellidos || '').trim();
        const alumnoNombre = (apellidos + ', ' + nombres).trim().replace(/^,\s*/, '');
        const grupo = grupoNombreVisible(al);
        const marks = cols.map(c => (rowsByAlumnoId[alumnoId] && rowsByAlumnoId[alumnoId][c.key]) ? rowsByAlumnoId[alumnoId][c.key] : '');
        csvRows.push([ci, alumnoNombre, grupo, ...marks]);
      });

      const aulaIds = filterCtrls.aula ? filterCtrls.aula.getValues() : [];
      const aulaNombre = aulaIds.length === 1
        ? ((aulas.find(a => Number(a.id) === Number(aulaIds[0])) || {}).nombre || 'grupo')
        : (aulaIds.length ? 'varios-grupos' : 'todos');
      const fechaHoy = new Date().toISOString().slice(0, 10);
      const rangoTxt = (fechaDesde || fechaHasta) ? ('-' + (fechaDesde || 'inicio') + '_a_' + (fechaHasta || 'hoy')) : '';
      const filename = 'asistencias-lista-alumnos-' + String(aulaNombre).trim().replace(/\s+/g, '-').toLowerCase() + rangoTxt + '-' + fechaHoy + '.csv';
      downloadCsv(filename, csvRows);
    }

    async function exportListaAsistenciasXlsx() {
      if (!allItems.length) {
        alert('No hay alumnos para exportar. Primero aplique filtros y cargue la lista.');
        return;
      }
      const ids = getListaFilterIds();
      const search = (contentEl.querySelector('#nc-asis-list-search') || {}).value || '';
      const fechaDesde = (contentEl.querySelector('#nc-asis-list-fecha-desde') || {}).value || '';
      const fechaHasta = (contentEl.querySelector('#nc-asis-list-fecha-hasta') || {}).value || '';
      if (fechaDesde && fechaHasta && fechaDesde > fechaHasta) {
        alert('El rango de fechas es inválido: "Desde" no puede ser mayor que "Hasta".');
        return;
      }
      let q = 'nc_ts=' + Date.now();
      if (ids.aula_ids.length) q += '&aula_ids=' + encodeURIComponent(ids.aula_ids.join(','));
      if (ids.curso_ids.length) q += '&curso_ids=' + encodeURIComponent(ids.curso_ids.join(','));
      if (ids.facultad_ids.length) q += '&facultad_ids=' + encodeURIComponent(ids.facultad_ids.join(','));
      if (ids.carrera_ids.length) q += '&carrera_ids=' + encodeURIComponent(ids.carrera_ids.join(','));
      if (ids.materia_ids.length) q += '&materia_ids=' + encodeURIComponent(ids.materia_ids.join(','));
      if (search) q += '&search=' + encodeURIComponent(search);
      if (fechaDesde) q += '&fecha_desde=' + encodeURIComponent(fechaDesde);
      if (fechaHasta) q += '&fecha_hasta=' + encodeURIComponent(fechaHasta);
      const baseUrl = (typeof API !== 'undefined' && API)
        ? API
        : (window.NC_APP && window.NC_APP.apiUrl
          ? (String(window.NC_APP.apiUrl).startsWith('http')
            ? String(window.NC_APP.apiUrl)
            : (window.location.origin + String(window.NC_APP.apiUrl))).replace(/\/$/, '')
          : '');
      const url = baseUrl + '/asistencia/lista-alumnos/export/xlsx?' + q;
      try {
        const res = await fetch(url, { credentials: 'same-origin', headers: { 'X-WP-Nonce': nonce } });
        if (!res.ok) {
          let msg = res.status === 401 ? 'Sin permisos para exportar. Inicie sesión.' : (res.status === 404 ? 'No se encontró la exportación Excel.' : 'Error al exportar.');
          try {
            const text = await res.text();
            const j = JSON.parse(text);
            if (j && j.message) msg = j.message;
          } catch (_) {}
          throw new Error(msg);
        }
        const blob = await res.blob();
        const name = (res.headers.get('Content-Disposition') || '').match(/filename="?([^";]+)"?/);
        const filename = name ? name[1] : ('asistencias-lista-alumnos-' + new Date().toISOString().slice(0, 10) + '.xlsx');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        a.click();
        URL.revokeObjectURL(a.href);
      } catch (e) {
        alert(e && e.message ? e.message : 'Error al exportar.');
      }
    }
    
    async function refreshCarrerasLista(facIds) {
      if (!filterCtrls.carrera) return;
      const ids = Array.isArray(facIds) ? facIds.map(Number).filter(Boolean) : [];
      let list = carreras;
      if (ids.length === 1) {
        try {
          const rows = await api('/carreras?facultad_id=' + encodeURIComponent(ids[0]));
          list = Array.isArray(rows) ? rows : (rows && Array.isArray(rows.items) ? rows.items : []);
        } catch (_) {
          list = carreras.filter(c => Number(c.facultad_id) === ids[0]);
        }
      } else if (ids.length > 1) {
        const set = new Set(ids);
        list = carreras.filter(c => set.has(Number(c.facultad_id)));
      }
      filterCtrls.carrera.setOptions(list, { keepSelection: true });
    }

    // El servidor limita la lista a la cursada vigente: se avisa y el filtro Curso ofrece solo sus cursos, activos o no.
    function mostrarCursada(cursada) {
      const p = contentEl.querySelector('#nc-asis-list-cursada');
      if (!cursada || !p) return;
      const cursosCursada = cursada.cursos || [];
      const fecha = (ymd) => String(ymd || '').split('-').reverse().join('/');
      const anteriores = cursosCursada.filter(c => c.anio !== cursada.anio);
      p.style.display = '';
      p.textContent = 'Cursada ' + cursada.anio + ': ' + allItems.length + (allItems.length === 1 ? ' alumno.' : ' alumnos.')
        + (anteriores.length ? ' Incluye ' + anteriores.map(c => c.nombre + ' ' + c.anio + ', vigente hasta el ' + fecha(c.fin)).join('; ') + '.' : '')
        + ' El promedio cuenta solo la asistencia de esa cursada.';
      if (filterCtrls.curso) {
        const unicos = Array.from(new Map(cursosCursada.map(c => [Number(c.id), c])).values());
        filterCtrls.curso.setOptions(unicos, { keepSelection: true });
      }
    }

    async function loadLista() {
      const ids = getListaFilterIds();
      const search = (contentEl.querySelector('#nc-asis-list-search') || {}).value || '';
      const fechaDesde = (contentEl.querySelector('#nc-asis-list-fecha-desde') || {}).value || '';
      const fechaHasta = (contentEl.querySelector('#nc-asis-list-fecha-hasta') || {}).value || '';
      if (fechaDesde && fechaHasta && fechaDesde > fechaHasta) {
        alert('El rango de fechas es inválido: "Desde" no puede ser mayor que "Hasta".');
        return;
      }
      let q = '';
      q = appendIdsParam(q, 'aula_ids', ids.aula_ids);
      q = appendIdsParam(q, 'curso_ids', ids.curso_ids);
      q = appendIdsParam(q, 'facultad_ids', ids.facultad_ids);
      q = appendIdsParam(q, 'carrera_ids', ids.carrera_ids);
      q = appendIdsParam(q, 'materia_ids', ids.materia_ids);
      if (search) q += (q ? '&' : '?') + 'search=' + encodeURIComponent(search);
      if (fechaDesde) q += (q ? '&' : '?') + 'fecha_desde=' + encodeURIComponent(fechaDesde);
      if (fechaHasta) q += (q ? '&' : '?') + 'fecha_hasta=' + encodeURIComponent(fechaHasta);
      try {
        const res = await api('/asistencia/lista-alumnos' + q);
        allItems = (res && res.items) ? res.items : [];
        // Solo para docentes: el servidor limita la lista a los cursos de sus materias.
        const misCursos = (res && Array.isArray(res.mis_cursos)) ? res.mis_cursos : null;
        const misCursosEl = contentEl.querySelector('#nc-asis-list-mis-cursos');
        if (misCursos && misCursosEl) {
          misCursosEl.style.display = '';
          misCursosEl.textContent = misCursos.length
            ? 'Se muestran solo los alumnos de sus cursos: ' + misCursos.join(', ') + '.'
            : 'Todavía no tiene cursos: ninguna de sus materias está asignada a un curso activo. Consulte con administración.';
        }
        mostrarCursada(res && res.cursada);
        const sortFn = (a, b) => {
          if (listSortBy === 'pct-asc' || listSortBy === 'pct-desc') {
            const pa = Number(a.porcentaje ?? 0);
            const pb = Number(b.porcentaje ?? 0);
            if (pa !== pb) return listSortBy === 'pct-asc' ? pa - pb : pb - pa;
          }
          const an = (a.nombres || '').toLowerCase();
          const aa = (a.apellidos || '').toLowerCase();
          const bn = (b.nombres || '').toLowerCase();
          const ba = (b.apellidos || '').toLowerCase();
          if (listSortBy === 'nombre') {
            return an.localeCompare(bn) || aa.localeCompare(ba);
          }
          return aa.localeCompare(ba) || an.localeCompare(bn);
        };
        allItems.sort(sortFn);
        listPaginator.page = 1;
        renderTable();
      } catch (e) {
        const listWrap = contentEl && contentEl.querySelector('#nc-asis-list-table-wrap');
        if (listWrap) listWrap.innerHTML = '<p style="color:#b00">Error: ' + escapeHtml(e.message) + '</p>';
      }
    }
    
    function renderTable() {
      const wrap = contentEl.querySelector('#nc-asis-list-table-wrap');
      if (!wrap) return;
      
      if (!allItems.length) {
        wrap.innerHTML = '<p style="opacity:.8;padding:20px;text-align:center">No hay alumnos que coincidan con los filtros.</p>';
        return;
      }
      
      const totalPages = Math.ceil(allItems.length / LIST_PAGE_SIZE) || 1;
      const start = (listPaginator.page - 1) * LIST_PAGE_SIZE;
      const pageItems = allItems.slice(start, start + LIST_PAGE_SIZE);
      
      wrap.innerHTML = `
        <table class="nc-table" style="width:100%;border-collapse:collapse">
          <thead>
            <tr style="background:#f5f5f5">
              <th style="padding:12px;text-align:left;border-bottom:2px solid #ddd;font-weight:600">Nombre</th>
              <th style="padding:12px;text-align:left;border-bottom:2px solid #ddd;font-weight:600">Apellido</th>
              <th style="padding:12px;text-align:left;border-bottom:2px solid #ddd;font-weight:600">CI</th>
              <th style="padding:12px;text-align:left;border-bottom:2px solid #ddd;font-weight:600">Curso</th>
              <th style="padding:12px;text-align:left;border-bottom:2px solid #ddd;font-weight:600">Grupo</th>
              <th style="padding:12px;text-align:left;border-bottom:2px solid #ddd;font-weight:600">Promedio asistencia</th>
              <th style="padding:12px;text-align:center;border-bottom:2px solid #ddd;font-weight:600">Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${pageItems.map(a => {
              const pct = a.porcentaje ?? 0;
              const color = pct < 30 ? '#c62828' : pct < 70 ? '#f9a825' : '#2e7d32';
              return `
                <tr data-alumno-id="${a.id}" style="cursor:pointer;border-bottom:1px solid #eee;transition:background 0.2s" 
                    onmouseover="this.style.background='#f9f9f9'" onmouseout="this.style.background=''">
                  <td style="padding:12px">${escapeHtml(a.nombres || '')}</td>
                  <td style="padding:12px">${escapeHtml(a.apellidos || '')}</td>
                  <td style="padding:12px">${escapeHtml(a.ci || '')}</td>
                  <td style="padding:12px">${escapeHtml(a.curso_nombre || '')}</td>
                  <td style="padding:12px">${escapeHtml(grupoNombreVisible(a))}</td>
                  <td style="padding:12px"><span style="color:${color};font-weight:600">${a.promedio_texto || '0/0'} (${pct}%)</span></td>
                  <td style="padding:12px;text-align:center">
                    <div style="display:flex;gap:8px;justify-content:center">
                      ${canEdit ? '<button type="button" class="nc-btn" data-action="editar" style="padding:6px 12px;background:#2196f3;color:#fff;border:none;border-radius:4px;cursor:pointer">Editar</button>' : ''}
                      <button type="button" class="nc-btn" data-action="ver" style="padding:6px 12px;background:#2e7d32;color:#fff;border:none;border-radius:4px;cursor:pointer">Ver</button>
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
        ${totalPages > 1 ? `
          <div style="display:flex;justify-content:center;align-items:center;gap:12px;margin-top:16px;padding:12px">
            <button type="button" class="nc-btn" data-list-page="prev" ${listPaginator.page <= 1 ? 'disabled' : ''} style="padding:8px 16px">Anterior</button>
            <span style="font-weight:600;color:#666">Página ${listPaginator.page} de ${totalPages}</span>
            <button type="button" class="nc-btn" data-list-page="next" ${listPaginator.page >= totalPages ? 'disabled' : ''} style="padding:8px 16px">Siguiente</button>
          </div>
        ` : ''}
      `;
      
      wrap.querySelectorAll('tr[data-alumno-id]').forEach(row => {
        const aid = Number(row.dataset.alumnoId);
        const verBtn = row.querySelector('[data-action="ver"]');
        const editarBtn = row.querySelector('[data-action="editar"]');
        
        if (verBtn) {
          verBtn.onclick = (e) => { e.stopPropagation(); openModalAlumno(aid, false, allItems); };
        }
        if (editarBtn) {
          editarBtn.onclick = (e) => { e.stopPropagation(); openModalAlumno(aid, true, allItems); };
        }
        row.onclick = () => openModalAlumno(aid, false, allItems);
      });
      
      wrap.querySelector('[data-list-page="prev"]')?.addEventListener('click', () => {
        if (listPaginator.page > 1) { listPaginator.page--; renderTable(); }
      });
      wrap.querySelector('[data-list-page="next"]')?.addEventListener('click', () => {
        if (listPaginator.page < totalPages) { listPaginator.page++; renderTable(); }
      });
    }

    // Controles
    const searchInput = contentEl.querySelector('#nc-asis-list-search');
    if (searchInput) {
      searchInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') loadLista();
      });
    }
    const sortWrapper = document.createElement('div');
    sortWrapper.className = 'nc-field';
    sortWrapper.style.margin = '0 0 12px 0';
    sortWrapper.innerHTML = `
      <label style="display:block;margin-bottom:4px;font-weight:600;font-size:13px">Ordenar por</label>
      <select id="nc-asis-list-orden" style="padding:6px 8px;border:1px solid #ddd;border-radius:4px;font-size:13px">
        <option value="apellido" selected>Apellido (A-Z)</option>
        <option value="nombre">Nombre (A-Z)</option>
        <option value="pct-asc">% asistencia (menor a mayor)</option>
        <option value="pct-desc">% asistencia (mayor a menor)</option>
      </select>
    `;
    const filtersRow = contentEl.querySelector('#nc-asis-list-filters');
    if (filtersRow) {
      filtersRow.appendChild(sortWrapper);
    }
    contentEl.addEventListener('change', (e) => {
      const sel = e.target;
      if (sel && sel.id === 'nc-asis-list-orden') {
        const val = sel.value;
        if (val === 'nombre' || val === 'apellido' || val === 'pct-asc' || val === 'pct-desc') {
          listSortBy = val;
        } else {
          listSortBy = 'apellido';
        }
        if (allItems.length) {
          const sortFn = (a, b) => {
            if (listSortBy === 'pct-asc' || listSortBy === 'pct-desc') {
              const pa = Number(a.porcentaje ?? 0);
              const pb = Number(b.porcentaje ?? 0);
              if (pa !== pb) return listSortBy === 'pct-asc' ? pa - pb : pb - pa;
            }
            const an = (a.nombres || '').toLowerCase();
            const aa = (a.apellidos || '').toLowerCase();
            const bn = (b.nombres || '').toLowerCase();
            const ba = (b.apellidos || '').toLowerCase();
            if (listSortBy === 'nombre') {
              return an.localeCompare(bn) || aa.localeCompare(ba);
            }
            return aa.localeCompare(ba) || an.localeCompare(bn);
          };
          allItems.sort(sortFn);
          listPaginator.page = 1;
          renderTable();
        }
      }
    });

    mountListaFilters();

    const btnListaBuscar = contentEl.querySelector('#nc-asis-list-buscar');
    btnListaBuscar.onclick = withButtonLock(btnListaBuscar, loadLista, { loadingText: 'Buscando...' });
    const btnExportCsv = contentEl.querySelector('#nc-asis-list-export-csv');
    if (btnExportCsv) {
      btnExportCsv.onclick = withButtonLock(btnExportCsv, exportListaAsistenciasCsv, { loadingText: 'Exportando...' });
    }
    const btnExportXlsx = contentEl.querySelector('#nc-asis-list-export-xlsx');
    if (btnExportXlsx) {
      btnExportXlsx.onclick = withButtonLock(btnExportXlsx, exportListaAsistenciasXlsx, { loadingText: 'Exportando...' });
    }
    const fechaDesdeEl = contentEl.querySelector('#nc-asis-list-fecha-desde');
    const fechaHastaEl = contentEl.querySelector('#nc-asis-list-fecha-hasta');
    if (fechaDesdeEl) fechaDesdeEl.onchange = loadLista;
    if (fechaHastaEl) fechaHastaEl.onchange = loadLista;
    contentEl.querySelector('#nc-asis-list-search').addEventListener('keypress', (e) => {
      if (e.key === 'Enter') loadLista();
    });
    loadLista();
  }

  function openModalAlumno(alumnoId, editMode, alumnosList) {
    const canEditHistorial = canManageStudents();
    const list = Array.isArray(alumnosList) ? alumnosList : [];
    const currentIndex = list.length ? list.findIndex(a => Number(a.id) === Number(alumnoId)) : -1;
    const hasNav = list.length > 0 && currentIndex >= 0;

    if (window.NC_AppState) {
      window.NC_AppState.setModal({
        type: 'alumno_asistencia',
        alumnoId: Number(alumnoId),
        editMode: !!editMode,
        listIds: list.map(a => Number(a.id)).filter(Boolean),
        listIndex: currentIndex >= 0 ? currentIndex : 0,
      });
      window.NC_AppState.persistRoute({ mainTab: 'asistencia-main', asistenciaSub: activeSubId || 'lista-alumnos' });
    }

    const modal = el('div', { class: 'nc-modal-overlay' });
    modal.innerHTML = `
      <div class="nc-modal nc-modal-scroll" style="max-width:900px;max-height:90vh;background:#fff;border-radius:8px;box-shadow:0 4px 20px rgba(0,0,0,0.12)">
        <div class="nc-modal-header" style="padding:16px 20px;border-bottom:1px solid #e0e0e0;background:#fff;border-radius:8px 8px 0 0;display:flex;align-items:center;justify-content:space-between">
          <h3 style="margin:0;font-size:18px;font-weight:600;color:#333">Alumno</h3>
          <button type="button" class="nc-modal-close" style="color:#555;font-size:24px;font-weight:bold;background:transparent;border:none;cursor:pointer;padding:0;width:32px;height:32px;display:flex;align-items:center;justify-content:center;line-height:1">&times;</button>
        </div>
        <div class="nc-modal-body" style="padding:20px;max-height:calc(90vh - 160px);overflow-y:auto"><p style="color:#666">Cargando...</p></div>
        <div class="nc-modal-footer" style="padding:16px 20px;border-top:1px solid #e0e0e0;background:#fafafa;border-radius:0 0 8px 8px;display:flex;gap:10px;justify-content:flex-end">
          ${editMode && canEditHistorial ? '<button type="button" class="nc-btn" id="nc-asis-hist-guardar-todos" style="background:#333;color:#fff;padding:8px 18px;border:none;border-radius:6px;cursor:pointer;font-weight:500">Guardar cambios en historial</button>' : ''}
          <button type="button" class="nc-btn nc-modal-close-btn" style="background:#fff;color:#333;padding:8px 18px;border:1px solid #333;border-radius:6px;cursor:pointer">Cerrar</button>
        </div>
      </div>
    `;
    const closeAlumnoModal = () => {
      if (window.NC_AppState) window.NC_AppState.clearModal();
      modal.remove();
    };
    modal.querySelector('.nc-modal-close').onclick = closeAlumnoModal;
    modal.querySelector('.nc-modal-close-btn').onclick = closeAlumnoModal;
    modal.onclick = (e) => { if (e.target === modal) closeAlumnoModal(); };
    document.body.appendChild(modal);
    const body = modal.querySelector('.nc-modal-body');

    function renderBody(a, historial, listIndex, fechaDesde, fechaHasta) {
      const idx = listIndex ?? currentIndex;
      const enLista = list.find(x => Number(x.id) === Number(a.id)); // promedio de la cursada, tal como figura en la lista
      const resumen = historial.resumen || {};
      const pct = resumen.porcentaje ?? 0;
      const color = pct < 30 ? '#c62828' : pct < 70 ? '#f9a825' : '#2e7d32';
      const fromVal = escapeHtml(fechaDesde || '');
      const toVal = escapeHtml(fechaHasta || '');
      const navHtml = hasNav ? `
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:20px;padding:12px 0;border-bottom:1px solid #eee">
          <button type="button" id="nc-asis-nav-prev" style="background:#fff;color:#333;border:1px solid #ccc;padding:8px 14px;border-radius:6px;cursor:pointer;font-size:13px" ${idx <= 0 ? 'disabled' : ''}>Anterior</button>
          <span style="font-weight:500;color:#555;font-size:14px">Estudiante ${idx + 1} de ${list.length}</span>
          <button type="button" id="nc-asis-nav-next" style="background:#fff;color:#333;border:1px solid #ccc;padding:8px 14px;border-radius:6px;cursor:pointer;font-size:13px" ${idx >= list.length - 1 ? 'disabled' : ''}>Siguiente</button>
        </div>
      ` : '';
      return navHtml + `
        <div style="display:flex;gap:20px;flex-wrap:wrap;margin-bottom:24px">
          <div style="flex-shrink:0">${a.foto_url ? '<img src="' + escapeHtml(a.foto_url) + '" alt="" style="width:90px;height:90px;object-fit:cover;border-radius:8px;border:1px solid #e0e0e0" />' : '<div style="width:90px;height:90px;background:#eee;border-radius:8px;border:1px solid #ddd;display:flex;align-items:center;justify-content:center;color:#888;font-size:12px;font-weight:500">SIN FOTO</div>'}</div>
          <div style="flex:1;min-width:200px">
            <p style="margin:0 0 6px;font-weight:700;font-size:16px;color:#333">${escapeHtml((a.nombres || '') + ' ' + (a.apellidos || '')).trim() || '-'}</p>
            <p style="margin:0 0 4px;font-size:14px;color:#555">CI: ${escapeHtml(a.ci || '-')}</p>
            <p style="margin:0 0 4px;font-size:14px;color:#555">Curso: ${escapeHtml(a.curso_nombre || '-')}</p>
            <p style="margin:0 0 4px;font-size:14px;color:#555">Grupo: ${escapeHtml(a.aula_nombre || '-')}</p>
            <p style="margin:0 0 4px;font-size:14px;color:#555">Facultad: ${escapeHtml(a.facultad_nombre || '-')}</p>
            <p style="margin:0;font-size:14px;color:#555">Carrera: ${escapeHtml(a.carrera_nombre || '-')}</p>
          </div>
        </div>
        <h4 style="margin:0 0 8px;font-size:15px;font-weight:600;color:#333">Estadísticas de asistencia</h4>
        ${enLista && enLista.cursada ? '<p style="margin:0 0 4px;font-size:15px">Cursada ' + Number(enLista.cursada) + ': <strong>' + escapeHtml(enLista.promedio_texto || '0/0') + '</strong> (' + Number(enLista.porcentaje || 0) + '%)</p><p style="margin:0;font-size:12px;color:#777">Todo el historial, según las fechas elegidas abajo:</p>' : ''}
        <p id="nc-asis-hist-stats" style="margin:0 0 20px;font-size:15px"><span style="color:${color};font-weight:700">${resumen.promedio_texto || '0/0'}</span> (${pct}%)</p>
        <h4 style="margin:0 0 8px;font-size:15px;font-weight:600;color:#333">Historial de asistencia <span style="font-weight:400;color:#777;font-size:13px">(más reciente arriba)</span></h4>
        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;margin-bottom:16px">
          <div>
            <label style="display:block;margin-bottom:4px;font-size:12px;color:#666">Desde</label>
            <input type="date" id="nc-asis-hist-from" value="${fromVal}" style="padding:8px 10px;border:1px solid #ddd;border-radius:6px;font-size:14px" />
          </div>
          <div>
            <label style="display:block;margin-bottom:4px;font-size:12px;color:#666">Hasta</label>
            <input type="date" id="nc-asis-hist-to" value="${toVal}" style="padding:8px 10px;border:1px solid #ddd;border-radius:6px;font-size:14px" />
          </div>
          <button type="button" id="nc-asis-hist-refresh" style="background:#333;color:#fff;padding:8px 16px;border:none;border-radius:6px;cursor:pointer;font-size:14px">Buscar</button>
          <button type="button" id="nc-asis-hist-limpiar" style="background:#fff;color:#333;padding:8px 16px;border:1px solid #333;border-radius:6px;cursor:pointer;font-size:14px">Limpiar</button>
          ${(permissionsCache && permissionsCache.is_admin) ? '<button type="button" id="nc-asis-hist-csv" style="background:#fff;color:#333;padding:8px 16px;border:1px solid #333;border-radius:6px;cursor:pointer;font-size:14px">Exportar CSV</button><button type="button" id="nc-asis-hist-pdf" style="background:#fff;color:#333;padding:8px 16px;border:1px solid #333;border-radius:6px;cursor:pointer;font-size:14px">Exportar PDF</button>' : ''}
        </div>
        <div id="nc-asis-historial-tbody" style="overflow:auto;max-height:380px;border:1px solid #e8e8e8;border-radius:6px"></div>
      `;
    }

    const state = { alumnoId, listIndex: currentIndex };
    let historialItems = [];
    function currentHistDates() {
      return {
        from: body.querySelector('#nc-asis-hist-from')?.value || '',
        to: body.querySelector('#nc-asis-hist-to')?.value || '',
      };
    }
    function historialPath(id, from, to) {
      let q = '';
      if (from) q += (q ? '&' : '') + 'fecha_desde=' + encodeURIComponent(from);
      if (to) q += (q ? '&' : '') + 'fecha_hasta=' + encodeURIComponent(to);
      return '/asistencia/alumno/' + id + '/historial' + (q ? '?' + q : '');
    }
    function paintStats(resumen) {
      const elStats = body.querySelector('#nc-asis-hist-stats');
      if (!elStats) return;
      const pct = Number((resumen && resumen.porcentaje) ?? 0);
      const color = pct < 30 ? '#c62828' : pct < 70 ? '#f9a825' : '#2e7d32';
      const texto = (resumen && resumen.promedio_texto) ? String(resumen.promedio_texto) : '0/0';
      elStats.innerHTML = '<span style="color:' + color + ';font-weight:700">' + escapeHtml(texto) + '</span> (' + pct + '%)';
    }
    const initialFrom = (contentEl && contentEl.querySelector('#nc-asis-list-fecha-desde') || {}).value || '';
    const initialTo = (contentEl && contentEl.querySelector('#nc-asis-list-fecha-hasta') || {}).value || '';
    Promise.all([api('/alumnos/' + alumnoId), api(historialPath(alumnoId, initialFrom, initialTo))]).then(([alumno, historial]) => {
      body.innerHTML = renderBody(alumno, historial, state.listIndex, initialFrom, initialTo);
    function bindHandlers() {
      const histTbody = body.querySelector('#nc-asis-historial-tbody');
      if (!histTbody) return;
      function renderHistorial() {
        const { from, to } = currentHistDates();
        if (from && to && from > to) {
          alert('El rango de fechas es inválido: "Desde" no puede ser mayor que "Hasta".');
          return;
        }
        api(historialPath(state.alumnoId, from, to)).then(h => {
          paintStats(h.resumen || {});
          historialItems = (h.items || []).map(it => ({
            ...it,
            item_id: Number(it.item_id) || 0,
            asistio: it.asistio === 1 || it.asistio === true || it.asistio === '1'
          }));
          const items = historialItems;
          const isEdit = editMode && canEditHistorial;
          if (!items.length) {
            histTbody.innerHTML = '<p style="opacity:.8">Sin registros.</p>';
            return;
          }
          histTbody.innerHTML = `
            <table class="nc-table" style="width:100%;border-collapse:collapse;font-size:13px">
              <thead>
                <tr style="background:#f5f5f5">
                  <th style="padding:10px;text-align:left;border-bottom:2px solid #ddd">Fecha</th>
                  <th style="padding:10px;text-align:left;border-bottom:2px solid #ddd">Materia</th>
                  <th style="padding:10px;text-align:left;border-bottom:2px solid #ddd">Docente</th>
                  <th style="padding:10px;text-align:left;border-bottom:2px solid #ddd">Registrado por</th>
                  <th style="padding:10px;text-align:left;border-bottom:2px solid #ddd">Última modificación</th>
                  <th style="padding:10px;text-align:center;border-bottom:2px solid #ddd">Asistió</th>
                  <th style="padding:10px;text-align:left;border-bottom:2px solid #ddd">Observación</th>
                </tr>
              </thead>
              <tbody>
                ${items.map((it, idx) => {
                  const id = Number(it.item_id) || 0;
                  const ultimaMod = it.item_modified_at ? (it.item_modified_at + '').replace('T', ' ').substring(0, 16) : '-';
                  if (isEdit) {
                    return `
                      <tr data-item-id="${id}" style="border-bottom:1px solid #eee">
                        <td style="padding:10px">${escapeHtml(it.fecha || '')}</td>
                        <td style="padding:10px">${escapeHtml(it.materia_nombre || '')}</td>
                        <td style="padding:10px">${escapeHtml(it.docente_nombre || '')}</td>
                        <td style="padding:10px">${escapeHtml(it.creado_por_nombre || '-')}</td>
                        <td style="padding:10px">${escapeHtml(ultimaMod)}</td>
                        <td style="padding:10px;text-align:center">
                          <label class="nc-toggle-switch" title="Asistió">
                            <input type="checkbox" class="nc-hist-asistio" data-item-id="${id}" ${it.asistio ? 'checked' : ''} />
                            <span class="nc-toggle-slider"></span>
                          </label>
                        </td>
                        <td style="padding:10px">
                          <input type="text" class="nc-hist-obs" data-item-id="${id}" value="${escapeHtml(it.observacion || '')}" style="width:100%;max-width:180px;padding:6px;border:1px solid #ddd;border-radius:4px" />
                        </td>
                      </tr>
                    `;
                  }
                  return `
                    <tr style="border-bottom:1px solid #eee">
                      <td style="padding:10px">${escapeHtml(it.fecha || '')}</td>
                      <td style="padding:10px">${escapeHtml(it.materia_nombre || '')}</td>
                      <td style="padding:10px">${escapeHtml(it.docente_nombre || '')}</td>
                      <td style="padding:10px">${escapeHtml(it.creado_por_nombre || '-')}</td>
                      <td style="padding:10px">${escapeHtml(ultimaMod)}</td>
                      <td style="padding:10px;text-align:center">${it.asistio ? 'Sí' : 'No'}</td>
                      <td style="padding:10px">${escapeHtml(it.observacion || '')}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          `;
          if (isEdit) {
            histTbody.querySelectorAll('.nc-hist-asistio').forEach(toggle => {
              toggle.onchange = function() {
                const itemId = Number(this.dataset.itemId);
                const it = historialItems.find(x => Number(x.item_id) === itemId);
                if (it) it.asistio = this.checked;
              };
            });
            histTbody.querySelectorAll('.nc-hist-obs').forEach(inp => {
              inp.oninput = function() {
                const itemId = Number(this.dataset.itemId);
                const it = historialItems.find(x => Number(x.item_id) === itemId);
                if (it) it.observacion = this.value.trim();
              };
            });
          }
        }).catch(() => { histTbody.innerHTML = '<p style="color:#b00">Error al cargar historial.</p>'; });
      }
      renderHistorial();
      (function () {
        const refreshBtn = body.querySelector('#nc-asis-hist-refresh');
        const csvBtn = body.querySelector('#nc-asis-hist-csv');
        const pdfBtn = body.querySelector('#nc-asis-hist-pdf');
        if (refreshBtn) refreshBtn.onclick = withButtonLock(refreshBtn, () => { renderHistorial(); }, { loadingText: 'Actualizando...' });
        if (csvBtn) csvBtn.onclick = withButtonLock(csvBtn, () => {
          const from = body.querySelector('#nc-asis-hist-from')?.value || '';
          const to = body.querySelector('#nc-asis-hist-to')?.value || '';
          return exportAlumnoAsistenciaFile(state.alumnoId, 'csv', from || undefined, to || undefined).catch(e => alert(e.message));
        }, { loadingText: 'Exportando...' });
        if (pdfBtn) pdfBtn.onclick = withButtonLock(pdfBtn, () => {
          const from = body.querySelector('#nc-asis-hist-from')?.value || '';
          const to = body.querySelector('#nc-asis-hist-to')?.value || '';
          return exportAlumnoAsistenciaFile(state.alumnoId, 'pdf', from || undefined, to || undefined).catch(e => alert(e.message));
        }, { loadingText: 'Exportando...' });
      })();
      const limpiarBtn = body.querySelector('#nc-asis-hist-limpiar');
      if (limpiarBtn) {
        limpiarBtn.onclick = () => {
          const fromEl = body.querySelector('#nc-asis-hist-from');
          const toEl = body.querySelector('#nc-asis-hist-to');
          if (fromEl) fromEl.value = '';
          if (toEl) toEl.value = '';
          renderHistorial();
        };
      }
      const navPrev = body.querySelector('#nc-asis-nav-prev');
      const navNext = body.querySelector('#nc-asis-nav-next');
      if (hasNav && (navPrev || navNext)) {
        if (navPrev) navPrev.onclick = () => {
          if (state.listIndex <= 0) return;
          const { from, to } = currentHistDates();
          state.listIndex--;
          state.alumnoId = list[state.listIndex].id;
          Promise.all([api('/alumnos/' + state.alumnoId), api(historialPath(state.alumnoId, from, to))]).then(([al, hist]) => {
            body.innerHTML = renderBody(al, hist, state.listIndex, from, to);
            bindHandlers();
          }).catch(() => { body.innerHTML = '<p style="color:#b00">Error al cargar.</p>'; });
        };
        if (navNext) navNext.onclick = () => {
          if (state.listIndex >= list.length - 1) return;
          const { from, to } = currentHistDates();
          state.listIndex++;
          state.alumnoId = list[state.listIndex].id;
          Promise.all([api('/alumnos/' + state.alumnoId), api(historialPath(state.alumnoId, from, to))]).then(([al, hist]) => {
            body.innerHTML = renderBody(al, hist, state.listIndex, from, to);
            bindHandlers();
          }).catch(() => { body.innerHTML = '<p style="color:#b00">Error al cargar.</p>'; });
        };
      }
      const btnGuardar = modal.querySelector('#nc-asis-hist-guardar-todos');
      if (btnGuardar && editMode && canEditHistorial) {
        btnGuardar.onclick = withButtonLock(btnGuardar, async () => {
          const toggles = histTbody.querySelectorAll('.nc-hist-asistio');
          const inputs = histTbody.querySelectorAll('.nc-hist-obs');
          const toSave = [];
          toggles.forEach(t => toSave.push({ item_id: Number(t.dataset.itemId) || 0, asistio: t.checked, observacion: '' }));
          inputs.forEach(inp => {
            const id = Number(inp.dataset.itemId) || 0;
            const o = toSave.find(x => x.item_id === id);
            if (o) o.observacion = inp.value.trim();
          });
          try {
            for (const it of toSave) {
              await api('/asistencia/items/' + it.item_id, {
                method: 'PUT',
                body: JSON.stringify({ asistio: it.asistio ? 1 : 0, observacion: it.observacion || '' }),
              });
            }
            alert('Cambios guardados.');
            closeAlumnoModal();
            if (contentEl && contentEl.isConnected) renderSub('lista-alumnos');
          } catch (e) {
            alert('Error al guardar: ' + e.message);
          }
        }, { loadingText: 'Guardando...' });
      }
    };
    bindHandlers();
    }).catch(() => {
      body.innerHTML = '<p style="color:#b00">Error al cargar datos del alumno.</p>';
    });
  }

  // ---------- Materias (Administrador > Materias) ----------
  async function renderMateriasAdmin(view) {
    viewEl = view;
    viewEl.innerHTML = '';
    contentEl = el('div', { class: 'nc-asistencia-content' });
    viewEl.appendChild(contentEl);
    subTabBtns = [];
    activeSubId = 'materias';
    ensureStyles();
    await renderMaterias();
  }

  async function renderMaterias() {
    contentEl.innerHTML = '<div class="nc-card"><p>Cargando...</p></div>';
    let materias = [], usuarios = [];
    try {
      const [matRes, usrRes] = await Promise.all([api('/materias'), api('/usuarios')]);
      materias = (matRes && matRes.items) ? matRes.items : [];
      usuarios = (usrRes && usrRes.items) ? usrRes.items : [];
    } catch (_) {}
    if (!isActiveSub('materias')) return;
    contentEl.innerHTML = `
      <div class="nc-card" style="background:#fff;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,0.1)">
        <h3 style="margin:0 0 20px;font-size:24px;color:#333;border-bottom:3px solid #2e7d32;padding-bottom:12px">Materias y Docentes</h3>
        <div style="background:linear-gradient(135deg,#e8f5e9 0%,#c8e6c9 100%);padding:20px;border-radius:8px;margin-bottom:24px;border:1px solid #a5d6a7">
          <div class="nc-row" style="flex-wrap:wrap;gap:12px;align-items:flex-end">
            <div style="flex:1;min-width:250px">
              <label style="display:block;margin-bottom:8px;font-weight:600;color:#2e7d32">Nombre de la materia</label>
              <input type="text" id="nc-asis-mat-nombre" placeholder="Ej: Álgebra, Física, Química..." style="width:100%;padding:12px;border:2px solid #a5d6a7;border-radius:6px;font-size:14px;transition:border-color 0.3s" 
                     onfocus="this.style.borderColor='#2e7d32'" onblur="this.style.borderColor='#a5d6a7'" />
            </div>
            <button type="button" class="nc-btn primary" id="nc-asis-mat-crear" style="background:#2e7d32;color:#fff;padding:12px 24px;border:none;border-radius:6px;font-weight:600;cursor:pointer;transition:background 0.3s;box-shadow:0 2px 4px rgba(0,0,0,0.1)"
                    onmouseover="this.style.background='#1b5e20'" onmouseout="this.style.background='#2e7d32'">
              ➕ Crear materia
            </button>
          </div>
        </div>
        <div style="overflow-x:auto">
          <table class="nc-table" style="width:100%;border-collapse:collapse;background:#fff">
            <thead>
              <tr style="background:linear-gradient(135deg,#2e7d32 0%,#1b5e20 100%);color:#fff">
                <th style="padding:16px;text-align:left;font-weight:600;font-size:15px">Materia</th>
                <th style="padding:16px;text-align:left;font-weight:600;font-size:15px">Docentes asignados</th>
                <th style="padding:16px;text-align:center;font-weight:600;font-size:15px">Acciones</th>
              </tr>
            </thead>
            <tbody id="nc-asis-mat-tbody">
              ${materias.map(m => `
                <tr data-materia-id="${m.id}" style="border-bottom:1px solid #e0e0e0;transition:background 0.2s" 
                    onmouseover="this.style.background='#f5f5f5'" onmouseout="this.style.background=''">
                  <td style="padding:16px;font-weight:600;color:#333;font-size:15px">${escapeHtml(m.nombre || '')}</td>
                  <td class="nc-asis-mat-docentes" data-materia-id="${m.id}" style="padding:16px">-</td>
                  <td style="padding:16px;text-align:center">
                    <button type="button" class="nc-btn" data-add-doc="${m.id}" style="background:#2196f3;color:#fff;padding:8px 16px;border:none;border-radius:6px;cursor:pointer;font-weight:500;transition:background 0.3s"
                            onmouseover="this.style.background='#1976d2'" onmouseout="this.style.background='#2196f3'">
                      👤 Añadir docente
                    </button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
    materias.forEach(m => loadDocentesMateria(m.id, contentEl.querySelector('.nc-asis-mat-docentes[data-materia-id="' + m.id + '"]')));
    const btnMatCrear = contentEl.querySelector('#nc-asis-mat-crear');
    btnMatCrear.onclick = withButtonLock(btnMatCrear, async () => {
      const nombre = contentEl.querySelector('#nc-asis-mat-nombre').value.trim();
      if (!nombre) { alert('Escriba el nombre de la materia.'); return; }
      try {
        await api('/materias', { method: 'POST', body: JSON.stringify({ nombre }) });
        contentEl.querySelector('#nc-asis-mat-nombre').value = '';
        renderMaterias();
      } catch (e) {
        alert('Error: ' + e.message);
      }
    }, { loadingText: 'Creando...' });
    contentEl.querySelectorAll('[data-add-doc]').forEach(btn => {
      btn.onclick = () => {
        const mid = Number(btn.dataset.addDoc);
        const td = contentEl.querySelector('.nc-asis-mat-docentes[data-materia-id="' + mid + '"]');
        const existing = td ? td.querySelectorAll('[data-docente-user-id]') : [];
        const existingIds = Array.from(existing).map(e => Number(e.dataset.docenteUserId));
        const disponibles = usuarios.filter(u => !existingIds.includes(Number(u.id)));
        if (!disponibles.length) { alert('No hay más usuarios para agregar o ya están todos asignados.'); return; }
        const sel = document.createElement('select');
        sel.innerHTML = '<option value="">Seleccione docente</option>' + disponibles.map(u => '<option value="' + u.id + '">' + escapeHtml(u.display_name) + '</option>').join('');
        const addBtn = document.createElement('button');
        addBtn.className = 'nc-btn';
        addBtn.textContent = 'Añadir';
        addBtn.onclick = () => {
          const uid = Number(sel.value);
          if (!uid) return;
          api('/materias/' + mid + '/docentes', { method: 'POST', body: JSON.stringify({ user_id: uid }) }).then(() => {
            loadDocentesMateria(mid, td);
            sel.remove();
            addBtn.remove();
          }).catch(e => alert('Error: ' + e.message));
        };
        td.appendChild(sel);
        td.appendChild(addBtn);
      };
    });
  }

  async function loadDocentesMateria(materiaId, td) {
    if (!td) return;
    try {
      const res = await api('/materias/' + materiaId + '/docentes');
      const items = (res && res.items) ? res.items : [];
      td.innerHTML = items.length ? items.map(d => `
        <span data-docente-user-id="${d.user_id}" style="display:inline-flex;align-items:center;margin:4px 6px 4px 0;padding:8px 12px;background:linear-gradient(135deg,#e3f2fd 0%,#bbdefb 100%);border:1px solid #90caf9;border-radius:20px;font-size:13px;font-weight:500;color:#1976d2;box-shadow:0 1px 3px rgba(0,0,0,0.1)">
          <a href="${escapeHtml(window.location.pathname + window.location.search)}#docente-${Number(d.user_id)}" target="_blank" rel="noopener" title="Ver perfil del docente" style="color:inherit;text-decoration:underline">👤 ${escapeHtml(d.display_name || ('Usuario ' + d.user_id))}</a>
          <button type="button" data-remove-doc="${materiaId}" data-user-id="${d.user_id}" 
                  style="margin-left:8px;cursor:pointer;background:transparent;border:none;color:#d32f2f;font-size:18px;font-weight:bold;padding:0;width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;border-radius:50%;transition:background 0.2s"
                  onmouseover="this.style.background='#ffebee'" onmouseout="this.style.background='transparent'"
                  title="Eliminar docente">×</button>
        </span>
      `).join('') : '<span style="color:#999;font-style:italic">Sin docentes asignados</span>';
      td.querySelectorAll('[data-remove-doc]').forEach(b => {
        b.onclick = () => {
          if (confirm('¿Eliminar este docente de la materia?')) {
            api('/materias/' + b.dataset.removeDoc + '/docentes/' + b.dataset.userId, { method: 'DELETE' }).then(() => loadDocentesMateria(materiaId, td)).catch(e => alert(e.message));
          }
        };
      });
    } catch (_) {
      td.innerHTML = '<span style="color:#999;font-style:italic">Error al cargar</span>';
    }
  }

  // ---------- Simulacro ----------
  function simulacroBackBtn(label) {
    const b = el('button', { type: 'button', class: 'nc-btn', style: 'margin-bottom:12px;background:#fff;color:#333;border:1px solid #ccc' }, '\u2190 ' + (label || 'Volver'));
    b.onclick = () => { renderSub('simulacro'); };
    return b;
  }

  function getAulasFisicasFromList(aulas) {
    const codigoAulaFisicaSet = new Set(['K', 'L', 'M', 'N', 'X', 'P', 'Z', 'S']);
    return (aulas || []).filter(a => {
      const raw = String(a.nombre || '').trim();
      const code = raw.split('->')[0].trim().toUpperCase();
      return codigoAulaFisicaSet.has(code);
    });
  }

  function aulaFisicaCode(aula) {
    return String(aula && aula.nombre ? aula.nombre : '').trim().split('->')[0].trim().toUpperCase();
  }

  function simAlumnoRowHtml(a, mode) {
    const nombre = escapeHtml(((a.nombres || '') + ' ' + (a.apellidos || '')).trim());
    const ci = escapeHtml(a.ci || '-');
    let action;
    if (mode === 'selected') {
      action = '<button type="button" class="nc-btn" data-sim-quitar="' + a.id + '" style="padding:2px 8px;font-size:12px;background:#fff;color:#c62828;border:1px solid #ef9a9a">Quitar</button>';
    } else if (mode === 'inList') {
      action = '<span style="font-size:12px;color:#999">En lista</span>';
    } else {
      action = '<button type="button" class="nc-btn" data-sim-add="' + a.id + '" style="padding:4px 10px;font-size:12px">Agregar</button>';
    }
    const border = mode === 'selected' ? '#e8f5e9' : '#eee';
    return '<div style="display:flex;align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid ' + border + '">'
      + '<div><div style="font-weight:500">' + nombre + '</div><div style="font-size:12px;color:#666">CI: ' + ci + '</div></div>'
      + action + '</div>';
  }

  const SIM_PUNT_CODES = ['GUA', 'CAS', 'EST', 'MAT', 'FIS', 'INO', 'ORG', 'BIO', 'ANA'];
  let simPuntajesFechaPref = '';

  function simPuntNorm(s) {
    return String(s || '').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ').trim();
  }

  function simPuntMateriaCode(nombre) {
    const n = simPuntNorm(nombre);
    const compact = n.replace(/ /g, '');
    const map = {
      gua: 'GUA', guarani: 'GUA',
      cas: 'CAS', castellano: 'CAS',
      est: 'EST', estudiosparaguayos: 'EST',
      mat: 'MAT', matematica: 'MAT',
      fis: 'FIS', fisica: 'FIS',
      ino: 'INO', ind: 'INO', quimicainorganica: 'INO',
      org: 'ORG', quimicaorganica: 'ORG',
      bio: 'BIO', biologia: 'BIO',
      ana: 'ANA', anatomia: 'ANA',
    };
    if (map[compact]) return map[compact];
    if (n.indexOf('guaran') >= 0) return 'GUA';
    if (n.indexOf('castell') >= 0) return 'CAS';
    if (n.indexOf('estudios') >= 0) return 'EST';
    if (n.indexOf('mate') >= 0) return 'MAT';
    if (n.indexOf('fis') >= 0) return 'FIS';
    if (n.indexOf('inorgan') >= 0) return 'INO';
    if (n.indexOf('organ') >= 0 && n.indexOf('quim') >= 0) return 'ORG';
    if (n.indexOf('bio') >= 0) return 'BIO';
    if (n.indexOf('anato') >= 0) return 'ANA';
    return '';
  }

  function simPuntBloqueFromNombre(nombre) {
    const m = String(nombre || '').match(/bloque\s*([12])/i);
    return m ? Number(m[1]) : 0;
  }

  function simPuntNombreExamen(fecha, bloque) {
    return 'Simulacro ' + fecha + ' \u00b7 Bloque ' + bloque;
  }

  function simPuntLabelExamen(e) {
    const fecha = (e && e.fecha) || '';
    const bloque = simPuntBloqueFromNombre(e && e.nombre);
    if (bloque) return 'Simulacro \u00b7 ' + fecha + ' \u00b7 Bloque ' + bloque;
    return 'Simulacro \u00b7 ' + fecha;
  }

  function isSimulacroExamenNombre(nombre) {
    const n = String(nombre || '').trim().toLowerCase();
    return n.indexOf('simulacro') === 0 || n === 'simulacro';
  }

  /** Pivot GET /puntajes → filas alumno×examen con columnas GUA…ANA + total. */
  function simPuntPivotRows(items) {
    const map = {};
    (items || []).forEach(p => {
      const eid = String(p.examen_id || '');
      const aid = String(p.alumno_id || '');
      if (!eid || !aid) return;
      const key = eid + '_' + aid;
      if (!map[key]) {
        const scores = {};
        SIM_PUNT_CODES.forEach(c => { scores[c] = null; });
        const examenNombre = p.examen_nombre || '';
        map[key] = {
          examen_id: Number(p.examen_id) || 0,
          examen_nombre: examenNombre,
          examen_fecha: p.examen_fecha || '',
          bloque: simPuntBloqueFromNombre(examenNombre),
          alumno_id: Number(p.alumno_id) || 0,
          alumno_nombre: ((p.alumno_apellidos || '') + ', ' + (p.alumno_nombres || '')).replace(/^,\s*|,\s*$/g, '').trim()
            || ((p.alumno_nombres || '') + ' ' + (p.alumno_apellidos || '')).trim(),
          alumno_ci: p.alumno_ci || '',
          scores: scores,
          total: 0,
          rank: 0,
          prevRank: null,
          cambio: '',
        };
      }
      const code = simPuntMateriaCode(p.materia_nombre || '');
      const val = parseFloat(p.puntaje);
      const num = Number.isFinite(val) ? val : 0;
      if (code && SIM_PUNT_CODES.indexOf(code) >= 0) {
        map[key].scores[code] = (map[key].scores[code] == null ? 0 : map[key].scores[code]) + num;
      }
      map[key].total += num;
    });
    return Object.values(map);
  }

  /**
   * Rank por examen (fecha+bloque) y Cambio ↑↓= vs el examen anterior
   * del mismo bloque (día anterior con Bloque 1 o 2).
   */
  function simPuntApplyRanking(rows) {
    const byExam = {};
    rows.forEach(r => {
      const eid = String(r.examen_id || '');
      if (!byExam[eid]) byExam[eid] = [];
      byExam[eid].push(r);
    });
    Object.keys(byExam).forEach(eid => {
      const list = byExam[eid].slice().sort((a, b) => {
        if (b.total !== a.total) return b.total - a.total;
        return String(a.alumno_nombre || '').localeCompare(String(b.alumno_nombre || ''));
      });
      let lastTotal = null;
      let lastRank = 0;
      list.forEach((r, i) => {
        const rank = (lastTotal !== null && r.total === lastTotal) ? lastRank : (i + 1);
        r.rank = rank;
        lastTotal = r.total;
        lastRank = rank;
      });
    });

    // Clave fecha|bloque → mapa alumno_id → rank (un examen por clave)
    const examsMeta = {};
    rows.forEach(r => {
      const f = String(r.examen_fecha || '');
      const b = Number(r.bloque) || 0;
      const key = f + '|' + b;
      if (!examsMeta[key]) {
        examsMeta[key] = { fecha: f, bloque: b, ranks: {} };
      }
      examsMeta[key].ranks[String(r.alumno_id)] = r.rank;
    });
    const keysByBloque = {};
    Object.keys(examsMeta).forEach(k => {
      const b = String(examsMeta[k].bloque || 0);
      if (!keysByBloque[b]) keysByBloque[b] = [];
      keysByBloque[b].push(k);
    });
    Object.keys(keysByBloque).forEach(b => {
      keysByBloque[b].sort((ka, kb) => String(examsMeta[ka].fecha).localeCompare(String(examsMeta[kb].fecha)));
    });

    rows.forEach(r => {
      r.prevRank = null;
      r.cambio = '';
      const b = Number(r.bloque) || 0;
      const key = String(r.examen_fecha || '') + '|' + b;
      const list = keysByBloque[String(b)] || [];
      const idx = list.indexOf(key);
      if (idx <= 0) return;
      const prevKey = list[idx - 1];
      const prev = examsMeta[prevKey] && examsMeta[prevKey].ranks[String(r.alumno_id)];
      if (prev == null) return;
      r.prevRank = prev;
      if (r.rank < prev) r.cambio = '\u2191';
      else if (r.rank > prev) r.cambio = '\u2193';
      else r.cambio = '=';
    });
    return rows;
  }

  function simPuntScoreCell(v) {
    if (v == null || v === '') return '—';
    const n = Number(v);
    if (!Number.isFinite(n)) return '—';
    return (Math.round(n * 100) / 100).toString();
  }

  async function renderSimulacroPuntajesImportar() {
    if (!contentEl) return;
    await getPermissions();
    if (!isActiveSub('simulacro-puntajes-importar')) return;
    if (!canManageSimulacroListas()) {
      setActiveSub('simulacro-puntajes');
      return renderSimulacroPuntajes();
    }
    const hoy = localDateYMD(new Date());
    let examenes = [];
    try {
      const res = await api('/examenes?tipo=medicina');
      if (!isActiveSub('simulacro-puntajes-importar')) return;
      examenes = (res && res.items) ? res.items : [];
    } catch (_) {
      examenes = [];
    }

    const simulacros = examenes.filter(e => isSimulacroExamenNombre(e && e.nombre));
    simulacros.sort((a, b) => {
      const fd = String(b.fecha || '').localeCompare(String(a.fecha || ''));
      if (fd) return fd;
      return simPuntBloqueFromNombre(a.nombre) - simPuntBloqueFromNombre(b.nombre);
    });

    function examOptionsHtml(list) {
      return (list || []).map(e => '<option value="' + e.id + '" data-fecha="' + escapeHtml(e.fecha || '') + '">'
        + escapeHtml(simPuntLabelExamen(e)) + '</option>').join('');
    }

    contentEl.innerHTML = '';
    contentEl.appendChild(simulacroBackBtn('Volver a Simulacro'));
    const card = el('div', { class: 'nc-card' });
    card.innerHTML = '<h3 style="margin:0 0 8px">Importar puntajes del d\u00eda</h3>'
      + '<p style="margin:0 0 16px;font-size:13px;color:#64748b;line-height:1.5;max-width:720px">'
      + 'Rinden <strong>2 ex\u00e1menes por d\u00eda</strong>: eleg\u00ed tipo, fecha y <strong>Bloque 1 o 2</strong>, '
      + 'y sub\u00ed el archivo (PDF/Excel/Word) con CI y materias '
      + '<code>GUA CAS EST MAT FIS INO ORG BIO ANA</code> + Total.</p>'
      + '<div style="border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;background:#f8fafc;margin-bottom:16px">'
      + '<div class="nc-row nc-row-wrap" style="gap:12px;align-items:flex-end">'
      + '<div class="nc-field"><label>Tipo de examen</label>'
      + '<select id="nc-sim-pt-tipo" style="padding:8px;min-width:160px;border:1px solid #cbd5e1;border-radius:8px;background:#fff">'
      + '<option value="simulacro" selected>Simulacro</option>'
      + '</select></div>'
      + '<div class="nc-field"><label>Fecha</label>'
      + '<input type="date" id="nc-sim-pt-fecha" value="' + hoy + '" style="padding:8px;border:1px solid #cbd5e1;border-radius:8px" /></div>'
      + '<div class="nc-field"><label>Bloque</label>'
      + '<select id="nc-sim-pt-bloque" style="padding:8px;min-width:120px;border:1px solid #cbd5e1;border-radius:8px;background:#fff">'
      + '<option value="1">Bloque 1</option>'
      + '<option value="2">Bloque 2</option>'
      + '</select></div>'
      + '</div>'
      + '<div class="nc-field" style="margin-top:12px"><label>Archivo de resultados</label><br/>'
      + '<input type="file" id="nc-sim-pt-file" accept=".pdf,.xlsx,.xls,.docx" style="margin-top:6px" /></div>'
      + '<button type="button" class="nc-btn" id="nc-sim-pt-btn" style="margin-top:14px;padding:10px 16px;background:#c2410c;color:#fff;border:none;border-radius:10px;font-weight:600">Importar puntajes</button>'
      + '<p id="nc-sim-pt-status" style="margin:10px 0 0;font-size:13px;color:#64748b"></p>'
      + '</div>'
      + '<div style="border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;margin-bottom:16px">'
      + '<h4 style="margin:0 0 8px;font-size:15px">Reimportar un bloque ya cargado</h4>'
      + '<p style="margin:0 0 10px;font-size:12px;color:#64748b">Eleg\u00ed fecha + bloque y volv\u00e9 a subir el archivo (reemplaza puntajes de ese bloque).</p>'
      + '<div class="nc-row nc-row-wrap" style="gap:12px;align-items:flex-end">'
      + '<div class="nc-field" style="flex:1;min-width:260px"><label>Simulacro</label>'
      + '<select id="nc-sim-pt-examen" style="padding:8px;width:100%;border:1px solid #cbd5e1;border-radius:8px;background:#fff">'
      + '<option value="">Seleccione\u2026</option>' + examOptionsHtml(simulacros)
      + '</select></div>'
      + '<div class="nc-field"><label>Archivo</label><br/>'
      + '<input type="file" id="nc-sim-pt-file2" accept=".pdf,.xlsx,.xls,.docx" style="margin-top:6px" /></div>'
      + '<button type="button" class="nc-btn" id="nc-sim-pt-btn2" style="padding:10px 16px;background:#334155;color:#fff;border:none;border-radius:10px;font-weight:600">Reimportar</button>'
      + '</div></div>'
      + '<div style="border:1px solid #fecaca;border-radius:12px;padding:14px 16px;background:#fff7f7">'
      + '<h4 style="margin:0 0 8px;font-size:15px;color:#991b1b">Eliminar puntajes cargados</h4>'
      + '<p style="margin:0 0 10px;font-size:12px;color:#7f1d1d">Borra por completo un bloque (examen + todos sus puntajes). No se puede deshacer.</p>'
      + '<div class="nc-row nc-row-wrap" style="gap:12px;align-items:flex-end">'
      + '<div class="nc-field" style="flex:1;min-width:260px"><label>Simulacro a eliminar</label>'
      + '<select id="nc-sim-pt-del" style="padding:8px;width:100%;border:1px solid #fca5a5;border-radius:8px;background:#fff">'
      + '<option value="">Seleccione\u2026</option>' + examOptionsHtml(simulacros)
      + '</select></div>'
      + '<button type="button" class="nc-btn" id="nc-sim-pt-btn-del" style="padding:10px 16px;background:#b91c1c;color:#fff;border:none;border-radius:10px;font-weight:600">Eliminar completo</button>'
      + '</div>'
      + '<p id="nc-sim-pt-del-status" style="margin:10px 0 0;font-size:13px;color:#7f1d1d"></p>'
      + '</div>';
    contentEl.appendChild(card);

    function formatImportMsg(data) {
      let msg = 'Alumnos importados: ' + (data.imported != null ? data.imported : 0);
      if (data.skipped) msg += '. Omitidos (sin alumno en sistema): ' + data.skipped;
      const ps = data.pdf_parseo;
      if (ps && typeof ps === 'object') {
        msg += '\n\nParseo: p\u00e1ginas ' + (ps.paginas_pdf != null ? ps.paginas_pdf : '?')
          + ', filas le\u00eddas ' + (ps.filas_parseadas != null ? ps.filas_parseadas : '?')
          + ', duplicados CI ' + (ps.ci_duplicado != null ? ps.ci_duplicado : 0)
          + ', l\u00edneas no interpretadas ' + (ps.lineas_sin_parsear != null ? ps.lineas_sin_parsear : '?') + '.';
      }
      if (data.errors && data.errors.length) msg += '\n\n' + data.errors.slice(0, 15).join('\n');
      return msg;
    }

    async function importIntoExamen(examenId, fileInput) {
      if (!examenId) { alert('Seleccione un simulacro.'); return null; }
      if (!fileInput.files || !fileInput.files[0]) { alert('Elija un archivo (PDF/Excel/Word).'); return null; }
      const fd = new FormData();
      fd.append('file', fileInput.files[0]);
      return api('/examenes/' + examenId + '/medicina/pdf/import', { method: 'POST', body: fd });
    }

    function findSimulacroByFechaBloque(fecha, bloque) {
      const b = Number(bloque) || 0;
      const pool = (simulacros && simulacros.length) ? simulacros : (examenes || []).filter(e => isSimulacroExamenNombre(e && e.nombre));
      return pool.find(e => {
        if (String(e.fecha || '') !== String(fecha || '')) return false;
        const eb = simPuntBloqueFromNombre(e.nombre);
        if (b && eb) return eb === b;
        // Exámenes viejos sin "Bloque N" en el nombre: solo coinciden si pedimos bloque 1
        if (b === 1 && !eb) return true;
        return false;
      }) || null;
    }

    const btn = contentEl.querySelector('#nc-sim-pt-btn');
    const btn2 = contentEl.querySelector('#nc-sim-pt-btn2');
    const btnDel = contentEl.querySelector('#nc-sim-pt-btn-del');
    const statusEl = contentEl.querySelector('#nc-sim-pt-status');
    const delStatus = contentEl.querySelector('#nc-sim-pt-del-status');

    if (btn) {
      btn.onclick = withButtonLock(btn, async () => {
        const tipo = (contentEl.querySelector('#nc-sim-pt-tipo').value || '').trim();
        if (tipo !== 'simulacro') { alert('Seleccion\u00e1 el tipo Simulacro.'); return; }
        const fecha = (contentEl.querySelector('#nc-sim-pt-fecha').value || '').trim();
        if (!fecha) { alert('Indic\u00e1 la fecha del d\u00eda.'); return; }
        const bloque = Number(contentEl.querySelector('#nc-sim-pt-bloque').value || 0);
        if (bloque !== 1 && bloque !== 2) { alert('Seleccion\u00e1 Bloque 1 o Bloque 2.'); return; }
        const fileInp = contentEl.querySelector('#nc-sim-pt-file');
        if (!fileInp.files || !fileInp.files[0]) { alert('Elija un archivo (PDF/Excel/Word).'); return; }

        let id = 0;
        const existing = findSimulacroByFechaBloque(fecha, bloque);
        if (existing && existing.id) {
          id = Number(existing.id);
          if (statusEl) statusEl.textContent = 'Ya hay Simulacro ' + fecha + ' Bloque ' + bloque + '. Reimportando\u2026';
        } else {
          if (statusEl) statusEl.textContent = 'Creando Simulacro Bloque ' + bloque + '\u2026';
          const fd = new FormData();
          fd.append('nombre', simPuntNombreExamen(fecha, bloque));
          fd.append('fecha', fecha);
          const created = await api('/examenes/medicina/auto-import', { method: 'POST', body: fd });
          id = created && created.id ? Number(created.id) : 0;
          if (!id) throw new Error('No se pudo crear el simulacro.');
          if (statusEl) statusEl.textContent = 'Importando puntajes\u2026';
        }

        const data = await importIntoExamen(id, fileInp);
        if (!data) return;
        if (statusEl) statusEl.textContent = 'Listo. ' + simPuntNombreExamen(fecha, bloque) + '.';
        alert(formatImportMsg(data));
        simPuntajesFechaPref = fecha;
        setActiveSub('simulacro-puntajes');
        renderSimulacroPuntajes(fecha);
      }, { loadingText: 'Importando\u2026' });
    }

    if (btn2) {
      btn2.onclick = withButtonLock(btn2, async () => {
        const sel = contentEl.querySelector('#nc-sim-pt-examen');
        const id = sel && sel.value;
        const opt = sel && sel.selectedOptions && sel.selectedOptions[0];
        const fecha = opt ? (opt.getAttribute('data-fecha') || '') : '';
        const data = await importIntoExamen(id, contentEl.querySelector('#nc-sim-pt-file2'));
        if (!data) return;
        alert(formatImportMsg(data));
        if (fecha) simPuntajesFechaPref = fecha;
        setActiveSub('simulacro-puntajes');
        renderSimulacroPuntajes(fecha || '');
      }, { loadingText: 'Importando\u2026' });
    }

    if (btnDel) {
      btnDel.onclick = withButtonLock(btnDel, async () => {
        const sel = contentEl.querySelector('#nc-sim-pt-del');
        const id = sel && sel.value;
        const opt = sel && sel.selectedOptions && sel.selectedOptions[0];
        if (!id) { alert('Seleccion\u00e1 el simulacro a eliminar.'); return; }
        const label = opt ? (opt.textContent || '').trim() : ('ID ' + id);
        if (!confirm('¿Eliminar por completo "' + label + '"?\nSe borran todos los puntajes de ese bloque. No se puede deshacer.')) return;
        if (delStatus) delStatus.textContent = 'Eliminando\u2026';
        await api('/examenes/' + id, { method: 'DELETE' });
        if (delStatus) delStatus.textContent = 'Eliminado: ' + label;
        alert('Se elimin\u00f3: ' + label);
        // Quitar de ambos selects
        [contentEl.querySelector('#nc-sim-pt-examen'), contentEl.querySelector('#nc-sim-pt-del')].forEach(s => {
          if (!s) return;
          const o = s.querySelector('option[value="' + id + '"]');
          if (o) o.remove();
          if (s.value === String(id)) s.value = '';
        });
        const idx = simulacros.findIndex(e => String(e.id) === String(id));
        if (idx >= 0) simulacros.splice(idx, 1);
      }, { loadingText: 'Eliminando\u2026' });
    }
  }

  async function renderSimulacroPuntajes(fechaPref) {
    if (!contentEl) return;
    setActiveSub('simulacro-puntajes');
    const hoy = localDateYMD(new Date());
    const hace30 = (() => {
      const d = new Date();
      d.setDate(d.getDate() - 29);
      return localDateYMD(d);
    })();
    const pref = (fechaPref || simPuntajesFechaPref || '').trim();
    simPuntajesFechaPref = pref;

    contentEl.innerHTML = '';
    contentEl.appendChild(simulacroBackBtn('Volver a Simulacro'));
    const card = el('div', { class: 'nc-card' });
    card.innerHTML = '<h3 style="margin:0 0 8px">Puntajes de simulacro</h3>'
      + '<p style="margin:0 0 14px;font-size:13px;color:#64748b">Resultados por d\u00eda/bloque y <strong>promedios</strong> para estimar el examen real '
      + '(solo rendidos vs incluyendo no rendidos como 0).</p>'
      + '<div class="nc-row nc-row-wrap" style="gap:10px;align-items:flex-end;margin-bottom:12px">'
      + '<div class="nc-field"><label>Desde</label>'
      + '<input type="date" id="nc-sim-pv-desde" value="' + (pref || hace30) + '" style="padding:8px;border:1px solid #cbd5e1;border-radius:8px" /></div>'
      + '<div class="nc-field"><label>Hasta</label>'
      + '<input type="date" id="nc-sim-pv-hasta" value="' + (pref || hoy) + '" style="padding:8px;border:1px solid #cbd5e1;border-radius:8px" /></div>'
      + '<div class="nc-field" style="flex:1;min-width:180px"><label>Buscar alumno</label>'
      + '<input type="text" id="nc-sim-pv-q" placeholder="CI, nombre o apellido" style="padding:8px;width:100%;border:1px solid #cbd5e1;border-radius:8px" /></div>'
      + '<div class="nc-field"><label>Orden</label>'
      + '<select id="nc-sim-pv-order" style="padding:8px;border:1px solid #cbd5e1;border-radius:8px;background:#fff"></select></div>'
      + '<button type="button" class="nc-btn primary" id="nc-sim-pv-buscar" style="padding:9px 14px">Buscar</button>'
      + '<button type="button" class="nc-btn" id="nc-sim-pv-export" style="padding:9px 14px;background:#fff;color:#0f172a;border:1px solid #cbd5e1">Exportar CSV</button>'
      + '</div>'
      + '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px" id="nc-sim-pv-modes">'
      + '<button type="button" class="nc-btn nc-sim-pv-mode" data-mode="general" style="padding:6px 12px;border-radius:999px">General</button>'
      + '<button type="button" class="nc-btn nc-sim-pv-mode" data-mode="dia" style="padding:6px 12px;border-radius:999px">Por d\u00eda</button>'
      + '<button type="button" class="nc-btn nc-sim-pv-mode" data-mode="materia" style="padding:6px 12px;border-radius:999px">Por materia</button>'
      + '<button type="button" class="nc-btn nc-sim-pv-mode" data-mode="promedios" style="padding:6px 12px;border-radius:999px">Promedios</button>'
      + '</div>'
      + '<div class="nc-row nc-row-wrap" style="gap:10px;align-items:flex-end;margin-bottom:14px">'
      + '<div class="nc-field" id="nc-sim-pv-dia-wrap" style="display:none"><label>D\u00eda / bloque</label>'
      + '<select id="nc-sim-pv-dia" style="padding:8px;min-width:260px;border:1px solid #cbd5e1;border-radius:8px;background:#fff"></select></div>'
      + '<div class="nc-field" id="nc-sim-pv-mat-wrap" style="display:none"><label>Materia</label>'
      + '<select id="nc-sim-pv-mat" style="padding:8px;min-width:120px;border:1px solid #cbd5e1;border-radius:8px;background:#fff">'
      + SIM_PUNT_CODES.map(c => '<option value="' + c + '">' + c + '</option>').join('')
      + '</select></div>'
      + '<div class="nc-field" id="nc-sim-pv-cols-wrap"><label>Mostrar materias</label>'
      + '<select id="nc-sim-pv-cols" style="padding:8px;min-width:140px;border:1px solid #cbd5e1;border-radius:8px;background:#fff">'
      + '<option value="">Todas</option>'
      + SIM_PUNT_CODES.map(c => '<option value="' + c + '">Solo ' + c + '</option>').join('')
      + '</select></div>'
      + '<p id="nc-sim-pv-prom-hint" style="display:none;margin:0;font-size:12px;color:#64748b;max-width:640px;line-height:1.45">'
      + '<strong>Prom. rendidos</strong> = suma de totales / ex\u00e1menes que rindi\u00f3. '
      + '<strong>Prom. c/ no rendidos</strong> = misma suma / todos los bloques del rango (los que faltan cuentan 0).</p>'
      + '</div>'
      + '<div id="nc-sim-pv-table" style="overflow:auto;max-height:70vh;border:1px solid #e2e8f0;border-radius:10px">'
      + '<p style="margin:14px;color:#94a3b8;font-size:13px">Cargando\u2026</p></div>';
    contentEl.appendChild(card);

    const state = {
      mode: pref ? 'dia' : 'general',
      rows: [],
      examenes: [], // { id, fecha, bloque, label }
    };

    function syncOrderOptions() {
      const sel = contentEl.querySelector('#nc-sim-pv-order');
      if (!sel) return;
      const prev = sel.value;
      if (state.mode === 'promedios') {
        sel.innerHTML = ''
          + '<option value="prom_t_desc">Prom. c/ no rendidos mayor a menor</option>'
          + '<option value="prom_t_asc">Prom. c/ no rendidos menor a mayor</option>'
          + '<option value="prom_r_desc">Prom. rendidos mayor a menor</option>'
          + '<option value="prom_r_asc">Prom. rendidos menor a mayor</option>'
          + '<option value="alumno_asc">Alumno A-Z</option>'
          + '<option value="alumno_desc">Alumno Z-A</option>';
        sel.value = (prev && sel.querySelector('option[value="' + prev + '"]')) ? prev : 'prom_t_desc';
      } else {
        sel.innerHTML = ''
          + '<option value="total_desc">Total mayor a menor</option>'
          + '<option value="total_asc">Total menor a mayor</option>'
          + '<option value="alumno_asc">Alumno A-Z</option>'
          + '<option value="alumno_desc">Alumno Z-A</option>';
        sel.value = (prev && sel.querySelector('option[value="' + prev + '"]')) ? prev : 'total_desc';
      }
    }

    function updateModeButtons() {
      contentEl.querySelectorAll('.nc-sim-pv-mode').forEach(btn => {
        const on = (btn.getAttribute('data-mode') || '') === state.mode;
        btn.style.background = on ? '#15803d' : '#fff';
        btn.style.color = on ? '#fff' : '#334155';
        btn.style.border = on ? '1px solid #15803d' : '1px solid #cbd5e1';
      });
      const diaWrap = contentEl.querySelector('#nc-sim-pv-dia-wrap');
      const matWrap = contentEl.querySelector('#nc-sim-pv-mat-wrap');
      const colsWrap = contentEl.querySelector('#nc-sim-pv-cols-wrap');
      const promHint = contentEl.querySelector('#nc-sim-pv-prom-hint');
      if (diaWrap) diaWrap.style.display = state.mode === 'dia' ? '' : 'none';
      if (matWrap) matWrap.style.display = state.mode === 'materia' ? '' : 'none';
      if (colsWrap) colsWrap.style.display = (state.mode === 'materia' || state.mode === 'promedios') ? 'none' : '';
      if (promHint) promHint.style.display = state.mode === 'promedios' ? '' : 'none';
      syncOrderOptions();
    }

    function applyAlumnoSearch(rows) {
      const q = (contentEl.querySelector('#nc-sim-pv-q').value || '').trim().toLowerCase();
      if (!q) return rows;
      const qDigits = q.replace(/\D+/g, '');
      return rows.filter(r => {
        const nom = String(r.alumno_nombre || '').toLowerCase();
        const ci = String(r.alumno_ci || '').toLowerCase();
        if (nom.indexOf(q) >= 0 || ci.indexOf(q) >= 0) return true;
        if (qDigits && String(r.alumno_ci || '').replace(/\D+/g, '').indexOf(qDigits) >= 0) return true;
        return false;
      });
    }

    function buildPromedioRows() {
      const totalExamenes = Math.max(state.examenes.length, 0);
      const byAlumno = {};
      state.rows.forEach(r => {
        const aid = String(r.alumno_id || '');
        if (!aid) return;
        if (!byAlumno[aid]) {
          byAlumno[aid] = {
            alumno_id: r.alumno_id,
            alumno_nombre: r.alumno_nombre || '',
            alumno_ci: r.alumno_ci || '',
            rendidos: 0,
            suma: 0,
            examIds: {},
            scoresSum: {},
          };
          SIM_PUNT_CODES.forEach(c => { byAlumno[aid].scoresSum[c] = 0; });
        }
        const row = byAlumno[aid];
        const eid = String(r.examen_id || '');
        if (eid && !row.examIds[eid]) {
          row.examIds[eid] = true;
          row.rendidos += 1;
          row.suma += Number(r.total) || 0;
          SIM_PUNT_CODES.forEach(c => {
            const v = r.scores[c];
            if (v != null) row.scoresSum[c] += Number(v) || 0;
          });
        }
      });
      return Object.values(byAlumno).map(r => {
        const rendidos = r.rendidos || 0;
        const noRendidos = Math.max(totalExamenes - rendidos, 0);
        return {
          alumno_id: r.alumno_id,
          alumno_nombre: r.alumno_nombre,
          alumno_ci: r.alumno_ci,
          rendidos: rendidos,
          no_rendidos: noRendidos,
          total_examenes: totalExamenes,
          suma: r.suma,
          prom_rendidos: rendidos > 0 ? (r.suma / rendidos) : 0,
          prom_total: totalExamenes > 0 ? (r.suma / totalExamenes) : 0,
          scoresAvgR: (() => {
            const o = {};
            SIM_PUNT_CODES.forEach(c => {
              o[c] = rendidos > 0 ? (r.scoresSum[c] / rendidos) : null;
            });
            return o;
          })(),
        };
      });
    }

    function filteredRows() {
      const order = contentEl.querySelector('#nc-sim-pv-order').value || 'total_desc';
      if (state.mode === 'promedios') {
        let rows = applyAlumnoSearch(buildPromedioRows());
        rows.sort((a, b) => {
          if (order === 'prom_t_asc') return a.prom_total - b.prom_total;
          if (order === 'prom_r_desc') return b.prom_rendidos - a.prom_rendidos;
          if (order === 'prom_r_asc') return a.prom_rendidos - b.prom_rendidos;
          if (order === 'alumno_asc') return String(a.alumno_nombre || '').localeCompare(String(b.alumno_nombre || ''));
          if (order === 'alumno_desc') return String(b.alumno_nombre || '').localeCompare(String(a.alumno_nombre || ''));
          return b.prom_total - a.prom_total; // prom_t_desc default
        });
        return { rows, matCode: '' };
      }

      let rows = state.rows.slice();
      if (state.mode === 'dia') {
        const dia = (contentEl.querySelector('#nc-sim-pv-dia').value || '');
        rows = rows.filter(r => String(r.examen_id) === String(dia));
      }
      rows = applyAlumnoSearch(rows);
      const matCode = state.mode === 'materia'
        ? (contentEl.querySelector('#nc-sim-pv-mat').value || 'GUA')
        : '';
      rows.sort((a, b) => {
        if (state.mode === 'materia') {
          const av = a.scores[matCode] == null ? -1 : a.scores[matCode];
          const bv = b.scores[matCode] == null ? -1 : b.scores[matCode];
          if (order === 'total_asc') return av - bv;
          if (order === 'alumno_asc') return String(a.alumno_nombre || '').localeCompare(String(b.alumno_nombre || ''));
          if (order === 'alumno_desc') return String(b.alumno_nombre || '').localeCompare(String(a.alumno_nombre || ''));
          return bv - av;
        }
        if (order === 'total_asc') return a.total - b.total;
        if (order === 'alumno_asc') return String(a.alumno_nombre || '').localeCompare(String(b.alumno_nombre || ''));
        if (order === 'alumno_desc') return String(b.alumno_nombre || '').localeCompare(String(a.alumno_nombre || ''));
        return b.total - a.total;
      });
      return { rows, matCode };
    }

    function fmtAvg(n) {
      if (n == null || !Number.isFinite(Number(n))) return '—';
      return (Math.round(Number(n) * 100) / 100).toFixed(2);
    }

    function csvEscape(v) {
      const s = String(v == null ? '' : v);
      return '"' + s.replace(/"/g, '""') + '"';
    }

    function downloadCsv(filename, header, rows) {
      const lines = [header.map(csvEscape).join(',')].concat(
        rows.map(r => r.map(csvEscape).join(','))
      );
      const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    }

    function exportCurrentCsv() {
      const { rows, matCode } = filteredRows();
      if (!rows.length) {
        alert('No hay datos para exportar con los filtros actuales.');
        return;
      }
      const desde = (contentEl.querySelector('#nc-sim-pv-desde').value || '').trim() || 'desde';
      const hasta = (contentEl.querySelector('#nc-sim-pv-hasta').value || '').trim() || 'hasta';
      const mode = state.mode || 'general';

      if (mode === 'promedios') {
        const header = ['#', 'CI', 'Nombre', 'Rendidos', 'Total examenes', 'No rendidos', 'Suma', 'Prom. rendidos', 'Prom. c/ no rendidos'];
        const data = rows.map((r, i) => [
          i + 1,
          r.alumno_ci || '',
          r.alumno_nombre || '',
          r.rendidos,
          r.total_examenes,
          r.no_rendidos,
          r.suma,
          fmtAvg(r.prom_rendidos),
          fmtAvg(r.prom_total),
        ]);
        downloadCsv('simulacro-promedios-' + desde + '-' + hasta + '.csv', header, data);
        return;
      }

      const colFilter = (contentEl.querySelector('#nc-sim-pv-cols').value || '').trim();
      let codes = SIM_PUNT_CODES.slice();
      if (mode === 'materia') codes = [matCode || 'GUA'];
      else if (colFilter) codes = [colFilter];
      const showFecha = mode === 'general' || mode === 'materia';
      let diaLabel = '';
      if (mode === 'dia') {
        const diaSel = contentEl.querySelector('#nc-sim-pv-dia');
        const opt = diaSel && diaSel.selectedOptions && diaSel.selectedOptions[0];
        diaLabel = opt ? (opt.textContent || '').trim() : '';
      }
      const header = ['#'];
      if (showFecha) header.push('Fecha', 'Bloque');
      else if (mode === 'dia') header.push('Examen');
      header.push('CI', 'Nombre');
      codes.forEach(c => header.push(c));
      if (mode !== 'materia') header.push('Total');
      header.push('Cambio');

      const data = rows.map((r, i) => {
        const row = [mode === 'dia' ? r.rank : (i + 1)];
        if (showFecha) {
          row.push(r.examen_fecha || '', r.bloque ? String(r.bloque) : '');
        } else if (mode === 'dia') {
          row.push(diaLabel || ((r.examen_fecha || '') + (r.bloque ? (' Bloque ' + r.bloque) : '')));
        }
        row.push(r.alumno_ci || '', r.alumno_nombre || '');
        codes.forEach(c => {
          const v = r.scores[c];
          row.push(v == null ? '' : v);
        });
        if (mode !== 'materia') row.push(r.total);
        row.push(r.cambio || '');
        return row;
      });

      const suffix = mode === 'dia'
        ? ('-bloque-' + (diaLabel || 'dia').replace(/\s+/g, '-').replace(/[^\w.\-]/g, ''))
        : (mode === 'materia' ? ('-materia-' + (matCode || 'GUA')) : '');
      downloadCsv('simulacro-puntajes-' + mode + suffix + '-' + desde + '-' + hasta + '.csv', header, data);
    }

    function renderTable() {
      const wrap = contentEl.querySelector('#nc-sim-pv-table');
      if (!wrap) return;
      const { rows, matCode } = filteredRows();
      if (!rows.length) {
        wrap.innerHTML = '<p style="margin:14px;color:#94a3b8;font-size:13px">Sin resultados para los filtros.</p>';
        return;
      }

      if (state.mode === 'promedios') {
        const nEx = state.examenes.length;
        let html = '<table style="width:100%;border-collapse:collapse;font-size:13px;min-width:780px">'
          + '<thead><tr style="background:#0f172a;color:#fff;position:sticky;top:0;z-index:1">'
          + '<th style="padding:8px 10px;text-align:left">#</th>'
          + '<th style="padding:8px 10px;text-align:left">CI</th>'
          + '<th style="padding:8px 10px;text-align:left">Nombre</th>'
          + '<th style="padding:8px 10px;text-align:center" title="Ex\u00e1menes del rango que rindi\u00f3">Rendidos</th>'
          + '<th style="padding:8px 10px;text-align:center" title="Bloques del rango sin puntaje">No rendidos</th>'
          + '<th style="padding:8px 10px;text-align:center" title="Suma de totales de los ex\u00e1menes que rindi\u00f3">Suma</th>'
          + '<th style="padding:8px 10px;text-align:center" title="Suma / solo ex\u00e1menes rendidos">Prom. rendidos</th>'
          + '<th style="padding:8px 10px;text-align:center" title="Suma / todos los ' + nEx + ' bloques del rango (faltantes = 0)">Prom. c/ no rendidos</th>'
          + '</tr></thead><tbody>';
        rows.forEach((r, i) => {
          const bg = i % 2 ? '#f8fafc' : '#fff';
          html += '<tr style="background:' + bg + ';border-bottom:1px solid #e2e8f0">'
            + '<td style="padding:7px 10px;color:#64748b">' + (i + 1) + '</td>'
            + '<td style="padding:7px 10px;white-space:nowrap">' + escapeHtml(r.alumno_ci || '') + '</td>'
            + '<td style="padding:7px 10px">' + escapeHtml(r.alumno_nombre || '') + '</td>'
            + '<td style="padding:7px 10px;text-align:center">' + r.rendidos + ' / ' + r.total_examenes + '</td>'
            + '<td style="padding:7px 10px;text-align:center">' + r.no_rendidos + '</td>'
            + '<td style="padding:7px 10px;text-align:center">' + simPuntScoreCell(r.suma) + '</td>'
            + '<td style="padding:7px 10px;text-align:center;font-weight:700;color:#15803d">' + fmtAvg(r.prom_rendidos) + '</td>'
            + '<td style="padding:7px 10px;text-align:center;font-weight:700;color:#1d4ed8">' + fmtAvg(r.prom_total) + '</td>'
            + '</tr>';
        });
        html += '</tbody></table>';
        wrap.innerHTML = html;
        return;
      }

      const colFilter = (contentEl.querySelector('#nc-sim-pv-cols').value || '').trim();
      let codes = SIM_PUNT_CODES.slice();
      if (state.mode === 'materia') codes = [matCode || 'GUA'];
      else if (colFilter) codes = [colFilter];

      const showFecha = state.mode === 'general' || state.mode === 'materia';
      let html = '<table style="width:100%;border-collapse:collapse;font-size:13px;min-width:720px">'
        + '<thead><tr style="background:#0f172a;color:#fff;position:sticky;top:0;z-index:1">'
        + '<th style="padding:8px 10px;text-align:left">#</th>'
        + (showFecha ? '<th style="padding:8px 10px;text-align:left">Fecha</th>' : '')
        + (showFecha ? '<th style="padding:8px 10px;text-align:center">Bloque</th>' : '')
        + '<th style="padding:8px 10px;text-align:left">CI</th>'
        + '<th style="padding:8px 10px;text-align:left">Nombre</th>'
        + codes.map(c => '<th style="padding:8px 6px;text-align:center" title="' + c + '">' + c + '</th>').join('')
        + (state.mode === 'materia' ? '' : '<th style="padding:8px 10px;text-align:center">Total</th>')
        + '<th style="padding:8px 10px;text-align:center">Cambio</th>'
        + '</tr></thead><tbody>';

      rows.forEach((r, i) => {
        const bg = i % 2 ? '#f8fafc' : '#fff';
        const cambioColor = r.cambio === '\u2191' ? '#15803d' : (r.cambio === '\u2193' ? '#b91c1c' : '#64748b');
        const bloqueLabel = r.bloque ? String(r.bloque) : '—';
        html += '<tr style="background:' + bg + ';border-bottom:1px solid #e2e8f0">'
          + '<td style="padding:7px 10px;color:#64748b">' + (state.mode === 'dia' ? r.rank : (i + 1)) + '</td>'
          + (showFecha ? '<td style="padding:7px 10px;white-space:nowrap">' + escapeHtml(r.examen_fecha || '') + '</td>' : '')
          + (showFecha ? '<td style="padding:7px 10px;text-align:center">' + escapeHtml(bloqueLabel) + '</td>' : '')
          + '<td style="padding:7px 10px;white-space:nowrap">' + escapeHtml(r.alumno_ci || '') + '</td>'
          + '<td style="padding:7px 10px">' + escapeHtml(r.alumno_nombre || '') + '</td>'
          + codes.map(c => '<td style="padding:7px 6px;text-align:center">' + simPuntScoreCell(r.scores[c]) + '</td>').join('')
          + (state.mode === 'materia' ? '' : '<td style="padding:7px 10px;text-align:center;font-weight:700">' + simPuntScoreCell(r.total) + '</td>')
          + '<td style="padding:7px 10px;text-align:center;font-weight:700;color:' + cambioColor + '">' + (r.cambio || '—') + '</td>'
          + '</tr>';
      });
      html += '</tbody></table>';
      wrap.innerHTML = html;
    }

    async function loadData() {
      if (!isActiveSub('simulacro-puntajes')) return;
      const desde = contentEl.querySelector('#nc-sim-pv-desde').value;
      const hasta = contentEl.querySelector('#nc-sim-pv-hasta').value;
      const wrap = contentEl.querySelector('#nc-sim-pv-table');
      if (wrap) wrap.innerHTML = '<p style="margin:14px;color:#94a3b8;font-size:13px">Cargando\u2026</p>';
      // Ampliar un poco el desde para poder calcular Cambio vs día anterior
      let qRank = 'tipo=medicina';
      if (desde) {
        const d = new Date(desde + 'T12:00:00');
        d.setDate(d.getDate() - 45);
        qRank += '&fecha_desde=' + encodeURIComponent(localDateYMD(d));
      }
      if (hasta) qRank += '&fecha_hasta=' + encodeURIComponent(hasta);
      const res = await api('/puntajes?' + qRank);
      if (!isActiveSub('simulacro-puntajes')) return;
      const items = ((res && res.items) ? res.items : []).filter(p => isSimulacroExamenNombre(p.examen_nombre));
      const allRows = simPuntApplyRanking(simPuntPivotRows(items));
      // Filtrar al rango pedido para mostrar (pero ranks ya usan histórico)
      state.rows = allRows.filter(r => {
        const f = String(r.examen_fecha || '');
        if (desde && f < desde) return false;
        if (hasta && f > hasta) return false;
        return true;
      });
      const examMap = {};
      state.rows.forEach(r => {
        const id = String(r.examen_id || '');
        if (!id || examMap[id]) return;
        const bloque = Number(r.bloque) || 0;
        const fecha = String(r.examen_fecha || '');
        examMap[id] = {
          id: r.examen_id,
          fecha: fecha,
          bloque: bloque,
          label: fecha + (bloque ? (' \u00b7 Bloque ' + bloque) : ''),
        };
      });
      state.examenes = Object.values(examMap).sort((a, b) => {
        const fd = String(b.fecha || '').localeCompare(String(a.fecha || ''));
        if (fd) return fd;
        return (a.bloque || 0) - (b.bloque || 0);
      });
      const diaSel = contentEl.querySelector('#nc-sim-pv-dia');
      if (diaSel) {
        const prev = diaSel.value || '';
        let preferredId = prev;
        if (!preferredId && pref) {
          const match = state.examenes.find(e => e.fecha === pref);
          if (match) preferredId = String(match.id);
        }
        diaSel.innerHTML = state.examenes.length
          ? state.examenes.map(e => '<option value="' + e.id + '">' + escapeHtml(e.label) + '</option>').join('')
          : '<option value="">Sin d\u00edas</option>';
        if (preferredId && state.examenes.some(e => String(e.id) === String(preferredId))) {
          diaSel.value = String(preferredId);
        } else if (state.examenes[0]) {
          diaSel.value = String(state.examenes[0].id);
        }
      }
      updateModeButtons();
      renderTable();
    }

    contentEl.querySelectorAll('.nc-sim-pv-mode').forEach(btn => {
      btn.onclick = () => {
        state.mode = btn.getAttribute('data-mode') || 'general';
        updateModeButtons();
        renderTable();
      };
    });
    const bindRerender = (sel) => {
      const node = contentEl.querySelector(sel);
      if (node) node.onchange = () => renderTable();
    };
    bindRerender('#nc-sim-pv-order');
    bindRerender('#nc-sim-pv-dia');
    bindRerender('#nc-sim-pv-mat');
    bindRerender('#nc-sim-pv-cols');
    const qInp = contentEl.querySelector('#nc-sim-pv-q');
    if (qInp) {
      let t = null;
      qInp.oninput = () => {
        clearTimeout(t);
        t = setTimeout(renderTable, 180);
      };
    }
    const buscar = contentEl.querySelector('#nc-sim-pv-buscar');
    if (buscar) {
      buscar.onclick = withButtonLock(buscar, loadData, { loadingText: 'Buscando\u2026' });
    }
    const btnExport = contentEl.querySelector('#nc-sim-pv-export');
    if (btnExport) {
      btnExport.onclick = withButtonLock(btnExport, async () => {
        exportCurrentCsv();
      }, { loadingText: 'Exportando\u2026' });
    }
    updateModeButtons();
    try {
      await loadData();
    } catch (e) {
      const wrap = contentEl.querySelector('#nc-sim-pv-table');
      if (wrap) wrap.innerHTML = '<p style="margin:14px;color:#b91c1c">Error: ' + escapeHtml(e && e.message ? e.message : String(e)) + '</p>';
    }
  }

  async function renderSimulacroHub() {
    if (!contentEl) return;
    await getPermissions();
    if (!isActiveSub('simulacro')) return;
    const canManage = canManageSimulacroListas();
    const cardStyle = 'flex:1;min-width:220px;max-width:320px;padding:18px 16px;border-radius:14px;border:1px solid #e2e8f0;background:#fff;box-shadow:0 8px 24px rgba(15,23,42,.06);display:flex;flex-direction:column;gap:10px';
    const titleStyle = 'margin:0;font-size:16px;font-weight:700;color:#0f172a';
    const descStyle = 'margin:0;font-size:13px;line-height:1.45;color:#64748b;flex:1';
    const btnBase = 'width:100%;padding:10px 14px;border:none;border-radius:10px;font-weight:600;cursor:pointer;font-size:14px';
    let actions = '';
    if (canManage) {
      actions += '<div style="' + cardStyle + '">'
        + '<div style="width:40px;height:40px;border-radius:12px;background:#eff6ff;color:#1d4ed8;display:flex;align-items:center;justify-content:center;font-size:18px;font-weight:700">+</div>'
        + '<h4 style="' + titleStyle + '">Crear simulacro</h4>'
        + '<p style="' + descStyle + '">Arm\u00e1 una lista manual por aula f\u00edsica y tipo de examen.</p>'
        + '<button type="button" class="nc-btn" id="nc-sim-go-crear" style="' + btnBase + 'background:#1d4ed8;color:#fff">Crear</button></div>';
      actions += '<div style="' + cardStyle + '">'
        + '<div style="width:40px;height:40px;border-radius:12px;background:#ecfdf5;color:#047857;display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:700">XL</div>'
        + '<h4 style="' + titleStyle + '">Importar Excel</h4>'
        + '<p style="' + descStyle + '">Sub\u00ed Excel o CSV con varias aulas (AULA K, L, M\u2026), asign\u00e1 fecha y cre\u00e1 las listas de una vez.</p>'
        + '<button type="button" class="nc-btn" id="nc-sim-go-importar" style="' + btnBase + 'background:#047857;color:#fff">Importar</button></div>';
      actions += '<div style="' + cardStyle + '">'
        + '<div style="width:40px;height:40px;border-radius:12px;background:#fff7ed;color:#c2410c;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:700">Pts</div>'
        + '<h4 style="' + titleStyle + '">Importar puntajes</h4>'
        + '<p style="' + descStyle + '">Carg\u00e1 el PDF/Excel del d\u00eda (GUA CAS EST\u2026 + Total) indicando a qu\u00e9 fecha corresponden.</p>'
        + '<button type="button" class="nc-btn" id="nc-sim-go-puntajes-imp" style="' + btnBase + 'background:#c2410c;color:#fff">Importar puntajes</button></div>';
    }
    actions += '<div style="' + cardStyle + '">'
      + '<div style="width:40px;height:40px;border-radius:12px;background:#f0fdf4;color:#15803d;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:700">#</div>'
      + '<h4 style="' + titleStyle + '">Ver puntajes</h4>'
      + '<p style="' + descStyle + '">Lista general, por d\u00eda o por materia. Busc\u00e1 alumnos y orden\u00e1 por mayores o menores puntajes.</p>'
      + '<button type="button" class="nc-btn" id="nc-sim-go-puntajes" style="' + btnBase + 'background:#15803d;color:#fff">Ver puntajes</button></div>';
    actions += '<div style="' + cardStyle + (canManage ? '' : ';max-width:420px') + '">'
      + '<div style="width:40px;height:40px;border-radius:12px;background:#eef2ff;color:#3730a3;display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:700">✓</div>'
      + '<h4 style="' + titleStyle + '">Lista simulacro</h4>'
      + '<p style="' + descStyle + '">Eleg\u00ed fecha, aula/lista y bloque (1 o 2) para llamar asistencia. Los alumnos entran como presentes.</p>'
      + '<button type="button" class="nc-btn" id="nc-sim-go-lista" style="' + btnBase + 'background:#3730a3;color:#fff">Tomar asistencia</button></div>';

    const hoyYmd = localDateYMD(new Date());
    const desdeDefault = (() => {
      const d = new Date();
      d.setDate(d.getDate() - 29);
      return localDateYMD(d);
    })();
    const fmtPct = (n) => Number(n || 0).toFixed(1);
    const dashState = {
      agrupacion: 'dia',
      fecha_desde: desdeDefault,
      fecha_hasta: hoyYmd,
      aula_id: '',
    };

    contentEl.innerHTML = '<div class="nc-card" style="overflow:hidden;padding:0">'
      + '<div style="padding:22px 22px 18px;background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 55%,#312e81 100%);color:#fff">'
      + '<div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;opacity:.75;margin-bottom:6px">Asistencia</div>'
      + '<h3 style="margin:0 0 8px;font-size:26px;font-weight:700;letter-spacing:-.02em">Simulacro</h3>'
      + '<p style="margin:0;max-width:560px;font-size:14px;line-height:1.5;opacity:.9">'
      + (canManage
        ? 'Prepar\u00e1 las listas por aula f\u00edsica (crear o importar) y despu\u00e9s llam\u00e1 asistencia por bloque el d\u00eda del examen.'
        : 'Ac\u00e1 solo pod\u00e9s tomar la lista del simulacro. Si falta una lista, pedile a administraci\u00f3n que la cree o importe.')
      + '</p></div>'
      + '<div style="padding:20px 22px 22px">'
      + '<div style="display:flex;flex-wrap:wrap;gap:14px;margin-bottom:22px">' + actions + '</div>'

      + '<div style="border-top:1px solid #e2e8f0;padding-top:18px;margin-bottom:22px">'
      + '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:14px">'
      + '<div><div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#64748b;margin-bottom:4px">Estad\u00edsticas</div>'
      + '<h4 style="margin:0;font-size:18px;color:#0f172a">Ex\u00e1menes simulacro</h4>'
      + '<p style="margin:4px 0 0;font-size:12px;color:#64748b">Solo asistencia de simulacro (no clases normales).</p></div>'
      + '<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end">'
      + '<div><label style="display:block;margin-bottom:4px;font-size:12px;color:#64748b">Ver por</label>'
      + '<div style="display:flex;gap:6px">'
      + '<button type="button" class="nc-btn nc-sim-agr" data-agr="dia" style="padding:6px 12px;border-radius:999px">D\u00eda</button>'
      + '<button type="button" class="nc-btn nc-sim-agr" data-agr="semana" style="padding:6px 12px;border-radius:999px">Semana</button>'
      + '<button type="button" class="nc-btn nc-sim-agr" data-agr="rango" style="padding:6px 12px;border-radius:999px">Rango</button>'
      + '</div></div>'
      + '<div><label style="display:block;margin-bottom:4px;font-size:12px;color:#64748b">Desde</label>'
      + '<input type="date" id="nc-sim-dash-desde" value="' + desdeDefault + '" style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px" /></div>'
      + '<div><label style="display:block;margin-bottom:4px;font-size:12px;color:#64748b">Hasta</label>'
      + '<input type="date" id="nc-sim-dash-hasta" value="' + hoyYmd + '" style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px" /></div>'
      + '<div><label style="display:block;margin-bottom:4px;font-size:12px;color:#64748b">Aula</label>'
      + '<select id="nc-sim-dash-aula" style="padding:7px 10px;min-width:120px;border:1px solid #cbd5e1;border-radius:8px;background:#fff">'
      + '<option value="">Todas</option></select></div>'
      + '</div></div>'
      + '<div id="nc-sim-dash-body"><p style="margin:0;color:#64748b;font-size:13px">Cargando estad\u00edsticas...</p></div>'
      + '</div>'

      + '<div style="border-top:1px solid #e2e8f0;padding-top:18px">'
      + '<div style="margin-bottom:12px"><div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#64748b;margin-bottom:4px">Alumnos</div>'
      + '<h4 style="margin:0;font-size:18px;color:#0f172a">Buscar en simulacro</h4>'
      + '<p style="margin:6px 0 0;font-size:13px;color:#64748b">Busc\u00e1 por CI, nombre o apellido y mir\u00e1 la asistencia por fecha.</p></div>'
      + '<div class="nc-row nc-row-wrap" style="gap:10px;align-items:flex-end;margin-bottom:12px">'
      + '<div class="nc-field" style="flex:1;min-width:200px"><label>Buscar</label>'
      + '<input type="text" id="nc-sim-alu-search" placeholder="CI, nombre o apellido (m\u00edn. 2 caracteres)" /></div>'
      + '<div class="nc-field"><label>Desde</label><input type="date" id="nc-sim-alu-desde" /></div>'
      + '<div class="nc-field"><label>Hasta</label><input type="date" id="nc-sim-alu-hasta" /></div>'
      + '</div>'
      + '<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.3fr);gap:14px;align-items:start" class="nc-sim-alu-grid">'
      + '<div id="nc-sim-alu-results" style="border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px;min-height:120px;max-height:360px;overflow:auto;background:#f8fafc">'
      + '<p style="margin:8px 0;color:#94a3b8;font-size:13px">Escrib\u00ed al menos 2 caracteres para buscar.</p></div>'
      + '<div id="nc-sim-alu-historial" style="border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;min-height:120px;background:#fff">'
      + '<p style="margin:8px 0;color:#94a3b8;font-size:13px">Seleccion\u00e1 un alumno para ver su historial.</p></div>'
      + '</div></div>'

      + '</div></div>'
      + '<style>@media (max-width:900px){.nc-sim-alu-grid{grid-template-columns:1fr!important}}</style>';

    const goCrear = contentEl.querySelector('#nc-sim-go-crear');
    const goImp = contentEl.querySelector('#nc-sim-go-importar');
    const goPuntImp = contentEl.querySelector('#nc-sim-go-puntajes-imp');
    const goPuntajes = contentEl.querySelector('#nc-sim-go-puntajes');
    const goLista = contentEl.querySelector('#nc-sim-go-lista');
    if (goCrear) goCrear.onclick = () => { renderSub('simulacro-crear'); };
    if (goImp) goImp.onclick = () => { renderSub('simulacro-importar'); };
    if (goPuntImp) goPuntImp.onclick = () => { renderSub('simulacro-puntajes-importar'); };
    if (goPuntajes) goPuntajes.onclick = () => { renderSub('simulacro-puntajes'); };
    if (goLista) goLista.onclick = () => { renderSub('simulacro-lista'); };

    function updateAgrButtons() {
      contentEl.querySelectorAll('.nc-sim-agr').forEach(btn => {
        const on = (btn.getAttribute('data-agr') || '') === dashState.agrupacion;
        btn.style.background = on ? '#1d4ed8' : '#fff';
        btn.style.color = on ? '#fff' : '#334155';
        btn.style.border = on ? '1px solid #1d4ed8' : '1px solid #cbd5e1';
      });
    }

    function formatSerieLabel(periodo, agrupacion) {
      const p = String(periodo || '');
      if (agrupacion === 'semana' && /S\d{2}/.test(p)) return p.replace(/^\d{4}-/, '');
      if (/^\d{4}-\d{2}-\d{2}$/.test(p)) return p.slice(5);
      return p;
    }

    function renderSimChart(serie, agrupacion) {
      const chartDiv = contentEl.querySelector('#nc-sim-dash-chart');
      if (!chartDiv) return;
      const data = serie || [];
      if (!data.length) {
        chartDiv.innerHTML = '<p style="margin:12px 0;color:#94a3b8;font-size:13px">Sin ex\u00e1menes simulacro en este periodo.</p>';
        return;
      }
      const width = Math.max(chartDiv.clientWidth || 400, 280);
      const height = 220;
      const padding = { top: 16, right: 20, bottom: 36, left: 44 };
      const chartWidth = width - padding.left - padding.right;
      const chartHeight = height - padding.top - padding.bottom;
      const maxPct = Math.max(100, ...data.map(d => Number(d.porcentaje) || 0));
      const stepX = chartWidth / Math.max(1, data.length - 1);
      let pathData = '';
      data.forEach((d, idx) => {
        const x = idx * stepX;
        const y = chartHeight - ((Number(d.porcentaje) || 0) / maxPct) * chartHeight;
        pathData += (idx === 0 ? 'M' : 'L') + ' ' + x + ' ' + y;
      });
      let svg = '<svg width="' + width + '" height="' + height + '" style="border:1px solid #e2e8f0;border-radius:10px;background:#fff;max-width:100%">'
        + '<defs><linearGradient id="ncSimGrad" x1="0%" y1="0%" x2="0%" y2="100%">'
        + '<stop offset="0%" style="stop-color:#1d4ed8;stop-opacity:0.28" />'
        + '<stop offset="100%" style="stop-color:#1d4ed8;stop-opacity:0.04" /></linearGradient></defs>'
        + '<g transform="translate(' + padding.left + ',' + padding.top + ')">';
      svg += '<line x1="0" y1="' + chartHeight + '" x2="' + chartWidth + '" y2="' + chartHeight + '" stroke="#94a3b8" stroke-width="1.5"/>';
      svg += '<line x1="0" y1="0" x2="0" y2="' + chartHeight + '" stroke="#94a3b8" stroke-width="1.5"/>';
      for (let i = 0; i <= 4; i++) {
        const y = (chartHeight / 4) * i;
        const val = maxPct - (maxPct / 4) * i;
        svg += '<line x1="0" y1="' + y + '" x2="' + chartWidth + '" y2="' + y + '" stroke="#e2e8f0" stroke-dasharray="3,3"/>';
        svg += '<text x="-8" y="' + (y + 4) + '" text-anchor="end" font-size="10" fill="#64748b">' + Math.round(val) + '%</text>';
      }
      svg += '<path d="' + pathData + ' L ' + chartWidth + ' ' + chartHeight + ' L 0 ' + chartHeight + ' Z" fill="url(#ncSimGrad)"/>';
      svg += '<path d="' + pathData + '" fill="none" stroke="#1d4ed8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>';
      data.forEach((d, idx) => {
        const x = idx * stepX;
        const y = chartHeight - ((Number(d.porcentaje) || 0) / maxPct) * chartHeight;
        const label = formatSerieLabel(d.periodo || d.fecha, agrupacion);
        svg += '<circle cx="' + x + '" cy="' + y + '" r="4" fill="#1d4ed8"/>';
        svg += '<text x="' + x + '" y="' + (chartHeight + 16) + '" text-anchor="middle" font-size="10" fill="#64748b">' + escapeHtml(label) + '</text>';
        svg += '<title>' + escapeHtml(d.periodo || d.fecha || '') + ': ' + (d.porcentaje || 0) + '%</title>';
      });
      svg += '</g></svg>';
      chartDiv.innerHTML = svg;
    }

    function fillAulaSelect(aulas) {
      const sel = contentEl.querySelector('#nc-sim-dash-aula');
      if (!sel) return;
      const current = dashState.aula_id || '';
      const opts = ['<option value="">Todas</option>'].concat(
        (aulas || []).map(a => '<option value="' + a.id + '"' + (String(a.id) === String(current) ? ' selected' : '') + '>'
          + escapeHtml(a.nombre || ('Aula ' + a.id)) + '</option>')
      );
      sel.innerHTML = opts.join('');
    }

    async function loadSimDashboard() {
      if (!isActiveSub('simulacro')) return;
      const body = contentEl.querySelector('#nc-sim-dash-body');
      if (!body) return;
      const desdeEl = contentEl.querySelector('#nc-sim-dash-desde');
      const hastaEl = contentEl.querySelector('#nc-sim-dash-hasta');
      const aulaEl = contentEl.querySelector('#nc-sim-dash-aula');
      if (desdeEl) dashState.fecha_desde = desdeEl.value || dashState.fecha_desde;
      if (hastaEl) dashState.fecha_hasta = hastaEl.value || dashState.fecha_hasta;
      if (aulaEl) dashState.aula_id = aulaEl.value || '';
      updateAgrButtons();
      body.innerHTML = '<p style="margin:0;color:#64748b;font-size:13px">Cargando estad\u00edsticas...</p>';
      try {
        let q = 'agrupacion=' + encodeURIComponent(dashState.agrupacion)
          + '&fecha_desde=' + encodeURIComponent(dashState.fecha_desde)
          + '&fecha_hasta=' + encodeURIComponent(dashState.fecha_hasta);
        if (dashState.aula_id) q += '&aula_id=' + encodeURIComponent(dashState.aula_id);
        const data = await api('/asistencia/simulacros/dashboard?' + q);
        if (!isActiveSub('simulacro')) return;
        fillAulaSelect(data.aulas || []);
        const pctActual = Number(data.promedio_actual ?? 0);
        const pctAnt = Number(data.promedio_anterior ?? 0);
        const diff = Math.round((pctActual - pctAnt) * 100) / 100;
        const porAula = data.por_aula || [];
        const serie = data.serie || data.por_fecha || [];
        const rangoLabel = escapeHtml((data.fecha_desde || '') + ' \u2192 ' + (data.fecha_hasta || ''));
        const antLabel = escapeHtml((data.periodo_anterior_desde || '') + ' \u2192 ' + (data.periodo_anterior_hasta || ''));
        const agrLabel = dashState.agrupacion === 'semana' ? 'por semana' : (dashState.agrupacion === 'rango' ? 'del rango' : 'por d\u00eda');
        const aulaFiltro = dashState.aula_id
          ? ('Aula ' + escapeHtml(((data.aulas || []).find(a => String(a.id) === String(dashState.aula_id)) || {}).nombre || dashState.aula_id))
          : 'Todas las aulas';
        body.innerHTML = ''
          + '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:16px">'
          + '<div style="padding:14px 16px;border-radius:14px;background:linear-gradient(135deg,#1d4ed8,#3730a3);color:#fff;box-shadow:0 8px 20px rgba(29,78,216,.22)">'
          + '<div style="font-size:12px;opacity:.9">Promedio del periodo</div>'
          + '<div style="font-size:24px;font-weight:700;margin-top:4px">' + fmtPct(pctActual) + '%</div>'
          + '<div style="font-size:11px;margin-top:6px;opacity:.9">' + (data.total_presentes || 0) + ' presentes / ' + (data.total_registros || 0) + ' · ' + rangoLabel + '</div></div>'
          + '<div style="padding:14px 16px;border-radius:14px;border:1px solid #e2e8f0;background:#fff">'
          + '<div style="font-size:12px;color:#64748b">Periodo anterior</div>'
          + '<div style="font-size:20px;font-weight:700;color:#0f172a;margin-top:4px">' + fmtPct(pctAnt) + '%</div>'
          + '<div style="font-size:11px;margin-top:6px;color:' + (diff >= 0 ? '#15803d' : '#b91c1c') + '">'
          + (diff >= 0 ? '\u25b2 +' : '\u25bc ') + fmtPct(Math.abs(diff)) + ' pts</div>'
          + '<div style="font-size:10px;margin-top:4px;color:#94a3b8">' + antLabel + '</div></div>'
          + '<div style="padding:14px 16px;border-radius:14px;border:1px solid #e2e8f0;background:#fff">'
          + '<div style="font-size:12px;color:#64748b">Sesiones</div>'
          + '<div style="font-size:20px;font-weight:700;color:#0f172a;margin-top:4px">' + (data.sesiones_actual ?? data.sesiones_mes_actual ?? 0) + '</div>'
          + '<div style="font-size:11px;margin-top:6px;color:#64748b">Listas de examen simulacro</div></div>'
          + '<div style="padding:14px 16px;border-radius:14px;border:1px solid #e2e8f0;background:#fff">'
          + '<div style="font-size:12px;color:#64748b">Alumnos en listas</div>'
          + '<div style="font-size:20px;font-weight:700;color:#0f172a;margin-top:4px">' + (data.alumnos_en_listas ?? 0) + '</div>'
          + '<div style="font-size:11px;margin-top:6px;color:#64748b">' + aulaFiltro + '</div></div>'
          + '</div>'
          + '<div style="display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:14px;align-items:start" class="nc-sim-alu-grid">'
          + '<div style="border:1px solid #e2e8f0;border-radius:14px;padding:14px 16px;background:#fff">'
          + '<div style="font-size:12px;color:#64748b;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">Tendencia ' + agrLabel + '</div>'
          + '<div style="font-size:13px;color:#64748b;margin-bottom:8px">% asistencia de ex\u00e1menes simulacro</div>'
          + '<div id="nc-sim-dash-chart" style="overflow-x:auto"></div></div>'
          + '<div style="border:1px solid #e2e8f0;border-radius:14px;padding:14px 16px;background:#fff">'
          + '<div style="font-size:12px;color:#64748b;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">Por aula f\u00edsica</div>'
          + '<div style="font-size:13px;color:#64748b;margin-bottom:8px">Desglose del periodo seleccionado</div>'
          + '<div id="nc-sim-dash-aulas" style="max-height:240px;overflow:auto"></div></div>'
          + '</div>';

        const aulasDiv = body.querySelector('#nc-sim-dash-aulas');
        if (aulasDiv) {
          if (!porAula.length) {
            aulasDiv.innerHTML = '<p style="margin:8px 0;color:#94a3b8;font-size:13px">Sin datos por aula.</p>';
          } else {
            aulasDiv.innerHTML = '<table class="nc-table" style="width:100%"><thead><tr><th>Aula</th><th>Sesiones</th><th>Pres/Tot</th><th>%</th></tr></thead><tbody>'
              + porAula.map(a => '<tr style="cursor:pointer" data-sim-aula-pick="' + (a.aula_id || '') + '">'
                + '<td>' + escapeHtml(a.aula_nombre || '-') + '</td>'
                + '<td>' + (a.sesiones ?? 0) + '</td>'
                + '<td>' + (a.total_presentes ?? 0) + '/' + (a.total_registros ?? 0) + '</td>'
                + '<td>' + (a.porcentaje ?? 0) + '%</td></tr>').join('')
              + '</tbody></table>';
            aulasDiv.querySelectorAll('[data-sim-aula-pick]').forEach(tr => {
              tr.onclick = () => {
                const id = tr.getAttribute('data-sim-aula-pick') || '';
                dashState.aula_id = id;
                const sel = contentEl.querySelector('#nc-sim-dash-aula');
                if (sel) sel.value = id;
                loadSimDashboard();
              };
            });
          }
        }
        renderSimChart(serie, dashState.agrupacion);
      } catch (e) {
        if (!isActiveSub('simulacro')) return;
        body.innerHTML = '<p style="margin:0;color:#b91c1c;font-size:13px">Error: ' + escapeHtml(e.message) + '</p>';
      }
    }

    contentEl.querySelectorAll('.nc-sim-agr').forEach(btn => {
      btn.onclick = () => {
        dashState.agrupacion = btn.getAttribute('data-agr') || 'dia';
        loadSimDashboard();
      };
    });
    const desdeDash = contentEl.querySelector('#nc-sim-dash-desde');
    const hastaDash = contentEl.querySelector('#nc-sim-dash-hasta');
    const aulaDash = contentEl.querySelector('#nc-sim-dash-aula');
    if (desdeDash) desdeDash.onchange = () => loadSimDashboard();
    if (hastaDash) hastaDash.onchange = () => loadSimDashboard();
    if (aulaDash) aulaDash.onchange = () => loadSimDashboard();
    updateAgrButtons();
    loadSimDashboard();

    let searchTimer = null;
    let selectedAlumnoId = null;

    function fechaQuery() {
      const desde = ((contentEl.querySelector('#nc-sim-alu-desde') || {}).value || '').trim();
      const hasta = ((contentEl.querySelector('#nc-sim-alu-hasta') || {}).value || '').trim();
      let q = '';
      if (desde) q += '&fecha_desde=' + encodeURIComponent(desde);
      if (hasta) q += '&fecha_hasta=' + encodeURIComponent(hasta);
      return q;
    }

    async function loadAlumnoHistorial(alumnoId) {
      if (!isActiveSub('simulacro')) return;
      selectedAlumnoId = alumnoId;
      const histEl = contentEl.querySelector('#nc-sim-alu-historial');
      if (!histEl) return;
      histEl.innerHTML = '<p style="margin:8px 0;color:#64748b;font-size:13px">Cargando historial...</p>';
      try {
        const data = await api('/asistencia/simulacros/alumno/' + alumnoId + '/historial?' + fechaQuery().replace(/^&/, ''));
        if (!isActiveSub('simulacro')) return;
        const alumno = data.alumno || {};
        const resumen = data.resumen || {};
        const items = data.items || [];
        const nombre = ((alumno.apellidos || '') + ', ' + (alumno.nombres || '')).replace(/^,\s*|,\s*$/g, '').trim();
        let html = '<div style="margin-bottom:10px">'
          + '<div style="font-weight:700;color:#0f172a">' + escapeHtml(nombre || 'Alumno') + '</div>'
          + '<div style="font-size:12px;color:#64748b">CI: ' + escapeHtml(alumno.ci || '-') + '</div>'
          + '<div style="margin-top:8px;font-size:13px;color:#334155">'
          + '<strong>' + (resumen.presentes ?? 0) + '/' + (resumen.total ?? 0) + '</strong> presentes'
          + ' · <strong>' + (resumen.porcentaje ?? 0) + '%</strong></div></div>';
        if (!items.length) {
          html += '<p style="margin:8px 0;color:#94a3b8;font-size:13px">Sin asistencias de simulacro en el rango.</p>';
        } else {
          html += '<div style="overflow:auto;max-height:280px"><table class="nc-table" style="width:100%"><thead><tr>'
            + '<th>Fecha</th><th>Examen</th><th>Bloque</th><th>Aula</th><th>Estado</th><th>Hora</th>'
            + '</tr></thead><tbody>'
            + items.map(it => {
              const presente = Number(it.asistio) === 1;
              const estado = presente
                ? '<span style="color:#15803d;font-weight:600">Presente</span>'
                : '<span style="color:#b91c1c;font-weight:600">Ausente</span>';
              const hora = String(it.hora_registro || '').trim();
              const horaTxt = hora ? (hora.length >= 5 ? hora.slice(0, 5) : hora) : '-';
              return '<tr>'
                + '<td>' + escapeHtml(it.fecha || '-') + '</td>'
                + '<td>' + escapeHtml(it.materia_nombre || '-') + '</td>'
                + '<td>' + (it.bloque || 1) + '</td>'
                + '<td>' + escapeHtml(it.aula_nombre || '-') + '</td>'
                + '<td>' + estado + '</td>'
                + '<td>' + escapeHtml(horaTxt) + '</td></tr>';
            }).join('')
            + '</tbody></table></div>';
        }
        histEl.innerHTML = html;
        contentEl.querySelectorAll('[data-sim-alu-id]').forEach(btn => {
          const active = Number(btn.getAttribute('data-sim-alu-id')) === Number(alumnoId);
          btn.style.background = active ? '#eff6ff' : 'transparent';
          btn.style.borderColor = active ? '#93c5fd' : '#e2e8f0';
        });
      } catch (e) {
        if (!isActiveSub('simulacro')) return;
        histEl.innerHTML = '<p style="margin:8px 0;color:#b91c1c;font-size:13px">Error: ' + escapeHtml(e.message) + '</p>';
      }
    }

    async function buscarAlumnosSim() {
      if (!isActiveSub('simulacro')) return;
      const resultsEl = contentEl.querySelector('#nc-sim-alu-results');
      const q = ((contentEl.querySelector('#nc-sim-alu-search') || {}).value || '').trim();
      if (!resultsEl) return;
      if (q.length < 2) {
        resultsEl.innerHTML = '<p style="margin:8px 0;color:#94a3b8;font-size:13px">Escrib\u00ed al menos 2 caracteres para buscar.</p>';
        return;
      }
      resultsEl.innerHTML = '<p style="margin:8px 0;color:#64748b;font-size:13px">Buscando...</p>';
      try {
        const data = await api('/asistencia/simulacros/alumnos?search=' + encodeURIComponent(q) + fechaQuery());
        if (!isActiveSub('simulacro')) return;
        const items = (data && data.items) ? data.items : [];
        if (!items.length) {
          resultsEl.innerHTML = '<p style="margin:8px 0;color:#94a3b8;font-size:13px">Sin resultados en simulacro.</p>';
          return;
        }
        resultsEl.innerHTML = items.map(a => {
          const nombre = escapeHtml(((a.apellidos || '') + ', ' + (a.nombres || '')).replace(/^,\s*|,\s*$/g, '').trim());
          return '<button type="button" data-sim-alu-id="' + a.id + '" style="display:block;width:100%;text-align:left;padding:10px 10px;margin:0 0 8px;border:1px solid #e2e8f0;border-radius:10px;background:#fff;cursor:pointer">'
            + '<div style="font-weight:600;color:#0f172a">' + nombre + '</div>'
            + '<div style="font-size:12px;color:#64748b;margin-top:2px">CI: ' + escapeHtml(a.ci || '-')
            + ' · ' + (a.presentes ?? 0) + '/' + (a.total ?? 0) + ' · ' + (a.porcentaje ?? 0) + '%</div></button>';
        }).join('');
        resultsEl.querySelectorAll('[data-sim-alu-id]').forEach(btn => {
          btn.onclick = () => loadAlumnoHistorial(Number(btn.getAttribute('data-sim-alu-id')));
        });
        if (selectedAlumnoId && items.some(a => Number(a.id) === Number(selectedAlumnoId))) {
          loadAlumnoHistorial(selectedAlumnoId);
        }
      } catch (e) {
        if (!isActiveSub('simulacro')) return;
        resultsEl.innerHTML = '<p style="margin:8px 0;color:#b91c1c;font-size:13px">Error: ' + escapeHtml(e.message) + '</p>';
      }
    }

    const searchInp = contentEl.querySelector('#nc-sim-alu-search');
    const desdeInp = contentEl.querySelector('#nc-sim-alu-desde');
    const hastaInp = contentEl.querySelector('#nc-sim-alu-hasta');
    if (searchInp) {
      searchInp.addEventListener('input', () => {
        if (searchTimer) clearTimeout(searchTimer);
        searchTimer = setTimeout(buscarAlumnosSim, 350);
      });
    }
    const onFechaChange = () => {
      buscarAlumnosSim();
      if (selectedAlumnoId) loadAlumnoHistorial(selectedAlumnoId);
    };
    if (desdeInp) desdeInp.addEventListener('change', onFechaChange);
    if (hastaInp) hastaInp.addEventListener('change', onFechaChange);
  }

  function codigoAulaFlexible(aula) {
    const raw = String(aula && aula.nombre ? aula.nombre : '').trim();
    const left = raw.split('->')[0].trim().replace(/^[\s"'(]+|[)"'\s]+$/g, '');
    const m = left.match(/^([A-Za-z0-9]{1,6})\b/);
    return m ? m[1].toUpperCase() : left.toUpperCase();
  }

  function etiquetaAulaImport(aula) {
    // En simulacro es aula física (salón K/L/M…), no el grupo académico (Kappa/Lambda…).
    const code = codigoAulaFlexible(aula);
    return code || String(aula && aula.nombre ? aula.nombre : '').trim();
  }

  function alumnoTxtImport(a) {
    if (!a) return '';
    const ape = String(a.apellidos || '').trim();
    const nom = String(a.nombres || '').trim();
    const base = ape && nom ? (ape + ', ' + nom) : (ape || nom);
    return base + (a.ci ? ' \u00b7 CI ' + a.ci : '');
  }

  let simMetaCache = null;
  async function loadSimMeta(force) {
    if (!force && simMetaCache) return simMetaCache;
    const [cfgRes, aulasRes] = await Promise.all([api('/asistencia/simulacros/config'), api('/aulas')]);
    simMetaCache = {
      config: cfgRes || { materias_examen: [], docente_examen_id: null, docente_examen_nombre: 'Examen' },
      aulas: Array.isArray(aulasRes) ? aulasRes : (aulasRes && aulasRes.items ? aulasRes.items : []),
    };
    return simMetaCache;
  }

  async function renderSimulacroImportar() {
    if (!contentEl) return;
    if (!simMetaCache) {
      contentEl.innerHTML = '<div class="nc-card"><p>Cargando...</p></div>';
    }
    let config = { materias_examen: [], docente_examen_id: null, docente_examen_nombre: 'Examen' };
    let aulas = [];
    try {
      const meta = await loadSimMeta(false);
      if (!isActiveSub('simulacro-importar')) return;
      config = meta.config || config;
      aulas = meta.aulas || [];
    } catch (e) {
      if (!isActiveSub('simulacro-importar')) return;
      contentEl.innerHTML = '<div class="nc-card"><p>Error: ' + escapeHtml(e.message) + '</p></div>';
      return;
    }
    const materias = Array.isArray(config.materias_examen) ? config.materias_examen : [];
    const today = localDateYMD(new Date());
    const importState = { listas: [], fecha: today };
    const searchCache = {};
    const searchTimers = {};
    contentEl.innerHTML = '';
    contentEl.appendChild(simulacroBackBtn('Simulacro'));
    const card = el('div', { class: 'nc-card' });
    contentEl.appendChild(card);
    card.innerHTML = '<h3 style="margin:0 0 8px">Importar listas desde Excel</h3>'
      + '<p style="margin:0 0 12px;font-size:13px;color:#555;line-height:1.45">El archivo puede ser <strong>Excel</strong> (.xlsx) o <strong>CSV</strong> (.csv) y traer varias aulas juntas. Cada lista empieza en una celda que dice <strong>AULA</strong> y el c\u00f3digo del aula f\u00edsica (AULA K, AULA I, AULA M). Debajo van los estudiantes, con el nombre completo. La <strong>fecha</strong> del examen se aplica a todas las listas creadas.</p>'
      + '<div class="nc-row nc-row-wrap" style="gap:12px;margin-bottom:12px;align-items:flex-end">'
      + '<div class="nc-field" style="min-width:220px;flex:1"><label>Tipo de examen</label>'
      + '<select id="nc-sim-imp-materia"><option value="">Seleccione examen</option>'
      + materias.map(m => '<option value="' + m.id + '">' + escapeHtml(m.nombre) + '</option>').join('')
      + '</select></div>'
      + '<div class="nc-field"><label>Fecha del examen <span style="color:#b91c1c">*</span></label>'
      + '<input type="date" id="nc-sim-imp-fecha" value="' + today + '" /></div>'
      + '<div class="nc-field" style="min-width:240px;flex:1"><label>Archivo Excel o CSV</label>'
      + '<input type="file" id="nc-sim-imp-file" accept=".xlsx,.xls,.xlsm,.csv,text/csv" /></div>'
      + '<button type="button" class="nc-btn" id="nc-sim-imp-leer">Leer archivo</button></div>'
      + '<p id="nc-sim-imp-msg" style="font-size:13px;color:#666;margin:0 0 8px">Los que coinciden quedan asignados. Si un nombre no coincide, lo vincul\u00e1s a un alumno existente o lo cre\u00e1s, solo si confirm\u00e1s que es nuevo.</p>'
      + '<div id="nc-sim-imp-preview"></div>'
      + '<div id="nc-sim-imp-actions" style="display:none;margin-top:16px"><button type="button" class="nc-btn" id="nc-sim-imp-commit" style="background:#2e7d32">Crear simulacros</button>'
      + '<span id="nc-sim-imp-resumen" style="margin-left:12px;font-size:13px;color:#444"></span></div>';
    const fechaImp = card.querySelector('#nc-sim-imp-fecha');
    if (fechaImp) fechaImp.addEventListener('change', () => { importState.fecha = fechaImp.value || ''; });

    function aulasDeLista(lista) {
      const byId = new Map();
      (aulas || []).forEach(a => {
        const code = codigoAulaFlexible(a);
        const esFisica = getAulasFisicasFromList([a]).length > 0;
        if (esFisica || code === String(lista.aula_codigo || '').toUpperCase()) byId.set(Number(a.id), a);
      });
      if (lista.aula_id && !byId.has(Number(lista.aula_id))) {
        byId.set(Number(lista.aula_id), { id: lista.aula_id, nombre: lista.aula_nombre || lista.aula_codigo || 'Aula' });
      }
      // Un código de aula física (K/L/M…) = una opción; preferir el registro “puro” sin grupo.
      const byCode = new Map();
      Array.from(byId.values()).forEach(a => {
        const code = codigoAulaFlexible(a) || String(a.id);
        const raw = String(a.nombre || '');
        const esPura = raw.indexOf('->') === -1;
        const prev = byCode.get(code);
        if (!prev) {
          byCode.set(code, a);
          return;
        }
        const prevPura = String(prev.nombre || '').indexOf('->') === -1;
        if (esPura && !prevPura) byCode.set(code, a);
      });
      return Array.from(byCode.values()).sort((a, b) =>
        String(codigoAulaFlexible(a)).localeCompare(String(codigoAulaFlexible(b)), 'es')
      );
    }

    function filaPendiente(row) {
      return !row.omitir && !Number(row.alumno_id);
    }

    function renderPreview() {
      const previewEl = card.querySelector('#nc-sim-imp-preview');
      const actionsEl = card.querySelector('#nc-sim-imp-actions');
      const resumenEl = card.querySelector('#nc-sim-imp-resumen');
      if (!previewEl) return;
      const listas = importState.listas || [];
      if (!listas.length) {
        previewEl.innerHTML = '';
        if (actionsEl) actionsEl.style.display = 'none';
        return;
      }
      let pendientes = 0;
      listas.forEach(lista => { pendientes += (lista.alumnos || []).filter(filaPendiente).length; });
      if (actionsEl) actionsEl.style.display = 'block';
      if (resumenEl) resumenEl.textContent = listas.length + ' lista' + (listas.length === 1 ? '' : 's') + ' \u00b7 ' + (pendientes ? (pendientes + ' sin resolver') : 'todas resueltas');
      previewEl.innerHTML = listas.map((lista, li) => {
        const alumnos = lista.alumnos || [];
        const ok = [];
        const pend = [];
        const omit = [];
        alumnos.forEach((row, ri) => {
          if (row.omitir) omit.push({ row: row, ri: ri });
          else if (Number(row.alumno_id) && row.estado === 'ok') ok.push({ row: row, ri: ri });
          else pend.push({ row: row, ri: ri });
        });
        const opts = aulasDeLista(lista);
        const aulaSel = '<select data-imp-aula="' + li + '" style="padding:6px 8px;border:1px solid #ddd;border-radius:6px">'
          + '<option value="">Eleg\u00ed el aula</option>'
          + opts.map(a => '<option value="' + a.id + '"' + (Number(lista.aula_id) === Number(a.id) ? ' selected' : '') + '>' + escapeHtml(etiquetaAulaImport(a)) + '</option>').join('')
          + '</select>';
        const avisoAula = lista.aula_id ? '' : '<div style="font-size:12px;color:#b26a00;margin-top:4px">No hay un aula \u00fanica con c\u00f3digo ' + escapeHtml(lista.aula_codigo || '') + '. Eleg\u00ed cu\u00e1l corresponde.</div>';
        const okHtml = ok.map(x => {
          return '<div style="display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid #e8f5e9;align-items:center">'
            + '<div><div>' + escapeHtml(x.row.nombre_archivo || '') + '</div><div style="font-size:12px;color:#2e7d32">Coincide con ' + escapeHtml(alumnoTxtImport(x.row.alumno)) + '</div></div>'
            + '<span style="white-space:nowrap"><button type="button" class="nc-btn" data-imp-clear="' + li + ':' + x.ri + '" style="padding:2px 8px;font-size:12px">Cambiar</button> '
            + '<button type="button" class="nc-btn" data-imp-omit="' + li + ':' + x.ri + '" style="padding:2px 8px;font-size:12px">Quitar</button></span></div>';
        }).join('');
        const pendHtml = pend.map(x => {
          const cands = (x.row.candidatos || []).map(c =>
            '<button type="button" class="nc-btn" data-imp-pick="' + li + ':' + x.ri + ':' + c.id + '" style="padding:3px 8px;font-size:12px;margin:0 6px 6px 0">' + escapeHtml(alumnoTxtImport(c)) + '</button>'
          ).join('');
          return '<div style="padding:8px;margin:8px 0;border:1px solid #f0d48a;border-radius:8px;background:#fffaf0">'
            + '<div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">'
            + '<div><strong>' + escapeHtml(x.row.nombre_archivo || '') + '</strong><div style="font-size:12px;color:#8a5a00;margin-top:2px">'
            + (cands ? 'No coincide exacto. Eleg\u00ed la persona correcta o busc\u00e1.' : 'No est\u00e1 en el sistema. Busc\u00e1 por si est\u00e1 escrito distinto, o crealo solo si confirm\u00e1s que es nuevo.')
            + '</div></div>'
            + '<button type="button" class="nc-btn" data-imp-omit="' + li + ':' + x.ri + '" style="padding:2px 8px;font-size:12px">Quitar</button></div>'
            + (cands ? '<div style="margin-top:8px">' + cands + '</div>' : '')
            + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;align-items:center">'
            + '<input type="text" data-imp-search="' + li + ':' + x.ri + '" placeholder="Buscar por CI, nombre o apellido" style="flex:1;min-width:180px;padding:6px 8px;border:1px solid #ddd;border-radius:6px" />'
            + '<button type="button" class="nc-btn" data-imp-crear="' + li + ':' + x.ri + '" style="background:#6a1b9a">Crear alumno</button></div>'
            + '<div data-imp-results="' + li + ':' + x.ri + '" style="margin-top:6px"></div></div>';
        }).join('');
        const omitHtml = omit.map(x => {
          const nota = x.row.estado === 'repetido' ? 'Repetido en el archivo: se toma una sola vez.' : 'Quitado de esta lista.';
          const undo = x.row.estado === 'repetido' ? '' : '<button type="button" class="nc-btn" data-imp-undo="' + li + ':' + x.ri + '" style="padding:2px 8px;font-size:12px">Incluir</button>';
          return '<div style="display:flex;justify-content:space-between;gap:8px;padding:4px 0;font-size:13px;color:#666"><span>' + escapeHtml(x.row.nombre_archivo || '') + ' \u2014 ' + nota + '</span>' + undo + '</div>';
        }).join('');
        return '<section style="margin-top:16px;padding:14px;border:1px solid #e0e0e0;border-radius:10px">'
          + '<div style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;justify-content:space-between">'
          + '<div><h4 style="margin:0 0 4px">Aula ' + escapeHtml(lista.aula_codigo || '') + '</h4>'
          + '<div style="font-size:13px;color:#555">' + (lista.fecha ? ('Fecha del archivo: ' + escapeHtml(lista.fecha) + ' \u00b7 ') : '')
          + ok.length + ' coinciden \u00b7 ' + pend.length + ' sin resolver' + (omit.length ? (' \u00b7 ' + omit.length + ' fuera') : '') + '</div>'
          + avisoAula + '</div>'
          + '<div class="nc-field" style="min-width:180px"><label>Aula f\u00edsica</label>' + aulaSel + '</div></div>'
          + (pendHtml ? '<div style="margin-top:12px">' + pendHtml + '</div>' : '<p style="margin:12px 0 0;color:#2e7d32;font-size:13px">Todos los nombres de esta aula coinciden.</p>')
          + '<div style="margin-top:10px"><button type="button" class="nc-btn" data-imp-toggle="' + li + '" style="background:#fff;color:#333;border:1px solid #ccc;padding:4px 10px;font-size:12px">'
          + (lista._ver ? 'Ocultar coincidencias' : ('Ver ' + ok.length + ' coincidencias')) + '</button>'
          + (lista._ver ? '<div style="margin-top:8px">' + (okHtml || '<p style="color:#888;font-size:13px">Sin coincidencias autom\u00e1ticas.</p>') + '</div>' : '')
          + '</div>'
          + (omitHtml ? '<div style="margin-top:8px">' + omitHtml + '</div>' : '')
          + '</section>';
      }).join('');
    }

    function findAlumnoEnFila(lista, id) {
      const n = Number(id);
      for (let i = 0; i < (lista.alumnos || []).length; i++) {
        const row = lista.alumnos[i];
        if (row.alumno && Number(row.alumno.id) === n) return row.alumno;
        const c = (row.candidatos || []).find(x => Number(x.id) === n);
        if (c) return c;
      }
      const cached = searchCache;
      const keys = Object.keys(cached);
      for (let k = 0; k < keys.length; k++) {
        const hit = (cached[keys[k]] || []).find(x => Number(x.id) === n);
        if (hit) return hit;
      }
      return null;
    }

    function assignRow(lista, row, alumno) {
      if (!alumno || !alumno.id) return;
      const id = Number(alumno.id);
      const other = (lista.alumnos || []).find(r => r !== row && !r.omitir && Number(r.alumno_id) === id);
      if (other) {
        alert('Ese alumno ya est\u00e1 en esta lista (' + alumnoTxtImport(other.alumno || alumno) + ').');
        return;
      }
      row.alumno_id = id;
      row.alumno = {
        id: id,
        nombres: alumno.nombres || '',
        apellidos: alumno.apellidos || '',
        ci: alumno.ci || '',
      };
      row.estado = 'ok';
      row.omitir = false;
      renderPreview();
    }

    function abrirCrear(lista, row) {
      const overlay = el('div', { class: 'nc-modal-overlay' });
      overlay.innerHTML = '<div class="nc-modal" style="max-width:480px;width:100%;background:#fff;border-radius:8px;padding:20px">'
        + '<h4 style="margin:0 0 8px">Crear alumno</h4>'
        + '<p style="margin:0 0 12px;font-size:13px;color:#555">Este nombre no qued\u00f3 asignado. Se da de alta en el sistema solo si confirm\u00e1s que no existe.</p>'
        + '<div class="nc-field" style="margin-bottom:8px"><label>Apellidos</label><input id="nc-sim-new-ape" style="width:100%;padding:8px;border:1px solid #ddd;border-radius:6px" value="' + escapeHtml(row.apellidos || '') + '" /></div>'
        + '<div class="nc-field" style="margin-bottom:8px"><label>Nombres</label><input id="nc-sim-new-nom" style="width:100%;padding:8px;border:1px solid #ddd;border-radius:6px" value="' + escapeHtml(row.nombres || '') + '" /></div>'
        + '<div class="nc-field" style="margin-bottom:12px"><label>CI</label><input id="nc-sim-new-ci" style="width:100%;padding:8px;border:1px solid #ddd;border-radius:6px" placeholder="Obligatorio" /></div>'
        + '<div style="display:flex;justify-content:flex-end;gap:8px"><button type="button" class="nc-btn" id="nc-sim-new-cancel" style="background:#fff;color:#333;border:1px solid #ccc">Cancelar</button>'
        + '<button type="button" class="nc-btn" id="nc-sim-new-ok" style="background:#6a1b9a">Crear alumno</button></div></div>';
      const close = () => overlay.remove();
      overlay.onclick = (e) => { if (e.target === overlay) close(); };
      overlay.querySelector('#nc-sim-new-cancel').onclick = close;
      const btnOk = overlay.querySelector('#nc-sim-new-ok');
      btnOk.onclick = withButtonLock(btnOk, async () => {
        const apellidos = overlay.querySelector('#nc-sim-new-ape').value.trim();
        const nombres = overlay.querySelector('#nc-sim-new-nom').value.trim();
        const ci = overlay.querySelector('#nc-sim-new-ci').value.trim();
        if (!apellidos || !nombres || !ci) {
          alert('Apellidos, nombres y CI son obligatorios.');
          return;
        }
        if (!confirm('\u00bfCrear a ' + apellidos + ', ' + nombres + ' (CI ' + ci + ') como alumno nuevo?')) return;
        try {
          const busq = await api('/alumnos?search=' + encodeURIComponent(ci) + '&order_by=apellidos&order=ASC');
          const items = (busq && busq.items) ? busq.items : (Array.isArray(busq) ? busq : []);
          const ya = items.find(a => String(a.ci || '').replace(/\s+/g, '') === ci.replace(/\s+/g, ''));
          if (ya) {
            if (confirm('Ese CI ya existe: ' + alumnoTxtImport(ya) + '. \u00bfUsar ese alumno en lugar de crear otro?')) {
              assignRow(lista, row, ya);
              close();
            }
            return;
          }
          const creado = await api('/alumnos', {
            method: 'POST',
            body: JSON.stringify({ nombres: nombres, apellidos: apellidos, ci: ci }),
          });
          assignRow(lista, row, creado);
          close();
        } catch (err) {
          alert('No se pudo crear: ' + (err && err.message ? err.message : err));
        }
      }, { loadingText: 'Creando...' });
      document.body.appendChild(overlay);
      const ciInp = overlay.querySelector('#nc-sim-new-ci');
      if (ciInp) ciInp.focus();
    }

    const previewEl = card.querySelector('#nc-sim-imp-preview');
    previewEl.addEventListener('click', (ev) => {
      const t = ev.target.closest('button');
      if (!t) return;
      const listas = importState.listas || [];
      if (t.hasAttribute('data-imp-toggle')) {
        const li = Number(t.getAttribute('data-imp-toggle'));
        if (listas[li]) listas[li]._ver = !listas[li]._ver;
        renderPreview();
        return;
      }
      const omit = t.getAttribute('data-imp-omit');
      const undo = t.getAttribute('data-imp-undo');
      const clear = t.getAttribute('data-imp-clear');
      const pick = t.getAttribute('data-imp-pick');
      const use = t.getAttribute('data-imp-use');
      const crear = t.getAttribute('data-imp-crear');
      function pair(attr) {
        const p = String(attr || '').split(':');
        return { li: Number(p[0]), ri: Number(p[1]), id: Number(p[2] || 0) };
      }
      if (omit) {
        const p = pair(omit);
        const row = listas[p.li] && listas[p.li].alumnos[p.ri];
        if (row) { row.omitir = true; renderPreview(); }
        return;
      }
      if (undo) {
        const p = pair(undo);
        const row = listas[p.li] && listas[p.li].alumnos[p.ri];
        if (row && row.estado !== 'repetido') { row.omitir = false; renderPreview(); }
        return;
      }
      if (clear) {
        const p = pair(clear);
        const row = listas[p.li] && listas[p.li].alumnos[p.ri];
        if (row) {
          row.alumno_id = 0;
          row.alumno = null;
          row.estado = (row.candidatos && row.candidatos.length) ? 'revisar' : 'nuevo';
          renderPreview();
        }
        return;
      }
      if (pick || use) {
        const p = pair(pick || use);
        const lista = listas[p.li];
        const row = lista && lista.alumnos[p.ri];
        const alumno = lista && row ? findAlumnoEnFila(lista, p.id) : null;
        if (row && alumno) assignRow(lista, row, alumno);
        return;
      }
      if (crear) {
        const p = pair(crear);
        const lista = listas[p.li];
        const row = lista && lista.alumnos[p.ri];
        if (lista && row) abrirCrear(lista, row);
      }
    });
    previewEl.addEventListener('input', (ev) => {
      const inp = ev.target;
      if (!inp || !inp.getAttribute || !inp.hasAttribute('data-imp-search')) return;
      const key = inp.getAttribute('data-imp-search');
      const box = previewEl.querySelector('[data-imp-results="' + key + '"]');
      if (!box) return;
      const q = inp.value.trim();
      if (searchTimers[key]) clearTimeout(searchTimers[key]);
      if (q.length < 2) {
        box.innerHTML = '';
        return;
      }
      box.innerHTML = '<p style="margin:4px 0;font-size:12px;color:#888">Buscando...</p>';
      searchTimers[key] = setTimeout(async () => {
        try {
          const res = await api('/alumnos?search=' + encodeURIComponent(q) + '&order_by=apellidos&order=ASC');
          const items = (res && res.items) ? res.items : (Array.isArray(res) ? res : []);
          searchCache[key] = items;
          if (!items.length) {
            box.innerHTML = '<p style="margin:4px 0;font-size:12px;color:#888">Sin resultados.</p>';
            return;
          }
          const parts = key.split(':');
          box.innerHTML = items.slice(0, 8).map(a =>
            '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;padding:4px 0;border-bottom:1px solid #eee">'
            + '<span style="font-size:13px">' + escapeHtml(alumnoTxtImport(a)) + '</span>'
            + '<button type="button" class="nc-btn" data-imp-use="' + parts[0] + ':' + parts[1] + ':' + a.id + '" style="padding:2px 8px;font-size:12px">Usar</button></div>'
          ).join('');
        } catch (err) {
          box.innerHTML = '<p style="margin:4px 0;font-size:12px;color:#b00">' + escapeHtml(err && err.message ? err.message : 'Error') + '</p>';
        }
      }, 350);
    });
    previewEl.addEventListener('change', (ev) => {
      const sel = ev.target;
      if (!sel || !sel.hasAttribute || !sel.hasAttribute('data-imp-aula')) return;
      const li = Number(sel.getAttribute('data-imp-aula'));
      const lista = importState.listas[li];
      if (!lista) return;
      lista.aula_id = Number(sel.value || 0);
      const elegida = aulasDeLista(lista).find(a => Number(a.id) === Number(lista.aula_id));
      if (elegida) lista.aula_nombre = elegida.nombre || '';
      renderPreview();
    });

    const btnLeer = card.querySelector('#nc-sim-imp-leer');
    if (btnLeer) {
      btnLeer.addEventListener('click', withButtonLock(btnLeer, async () => {
        const fileInp = card.querySelector('#nc-sim-imp-file');
        const file = fileInp && fileInp.files && fileInp.files[0];
        if (!file) { alert('Eleg\u00ed un archivo Excel (.xlsx) o CSV (.csv).'); return; }
        const nameLower = String(file.name || '').toLowerCase();
        if (!/\.(xlsx|xls|xlsm|csv)$/.test(nameLower)) {
          alert('Formato no soportado. Us\u00e1 .xlsx, .xls o .csv');
          return;
        }
        const fd = new FormData();
        fd.append('excel', file);
        const msg = card.querySelector('#nc-sim-imp-msg');
        if (msg) msg.textContent = 'Leyendo el archivo y comparando nombres...';
        try {
          const data = await api('/asistencia/simulacros/importar', { method: 'POST', body: fd });
          importState.listas = (data && data.listas) ? data.listas : [];
          importState.listas.forEach(lista => { lista._ver = false; });
          if (!importState.listas.length) {
            alert('El archivo no tiene listas con cabecera AULA.');
          }
          renderPreview();
          if (msg) msg.textContent = 'Revis\u00e1 las aulas y los nombres que no coincidieron antes de crear los simulacros.';
        } catch (err) {
          if (msg) msg.textContent = 'No se pudo leer el archivo.';
          alert('Error: ' + (err && err.message ? err.message : err));
        }
      }, { loadingText: 'Leyendo...' }));
    }

    const btnCommit = card.querySelector('#nc-sim-imp-commit');
    if (btnCommit) {
      btnCommit.addEventListener('click', withButtonLock(btnCommit, async () => {
        const materiaId = Number((card.querySelector('#nc-sim-imp-materia') || {}).value || 0);
        if (!materiaId) { alert('Seleccion\u00e1 el tipo de examen.'); return; }
        const fecha = (fechaImp && fechaImp.value) ? fechaImp.value : importState.fecha;
        if (!fecha) { alert('Indic\u00e1 la fecha del examen.'); return; }
        if (!config.docente_examen_id) { alert('No est\u00e1 configurado el docente Examen.'); return; }
        const listas = importState.listas || [];
        if (!listas.length) { alert('Primero le\u00e9 un archivo.'); return; }
        const materiaOpt = (card.querySelector('#nc-sim-imp-materia') || {}).selectedOptions;
        const materiaNombre = materiaOpt && materiaOpt[0] ? materiaOpt[0].textContent.trim() : 'Simulacro';
        for (let i = 0; i < listas.length; i++) {
          const lista = listas[i];
          const etiqueta = 'Aula ' + (lista.aula_codigo || (i + 1));
          if (!Number(lista.aula_id)) { alert(etiqueta + ': eleg\u00ed el aula f\u00edsica.'); return; }
          const pend = (lista.alumnos || []).filter(filaPendiente);
          if (pend.length) {
            alert(etiqueta + ': quedan ' + pend.length + ' nombres sin coincidencia. Asignalos, cre\u00e1 el alumno o quitalos de la lista.');
            return;
          }
          const ids = (lista.alumnos || []).filter(r => !r.omitir && Number(r.alumno_id)).map(r => Number(r.alumno_id));
          if (!ids.length) { alert(etiqueta + ' qued\u00f3 sin alumnos.'); return; }
        }
        if (!confirm('\u00bfCrear ' + listas.length + ' simulacro' + (listas.length === 1 ? '' : 's') + ' para el ' + fecha + '?')) return;
        const creados = [];
        try {
          for (let i = 0; i < listas.length; i++) {
            const lista = listas[i];
            const ids = Array.from(new Set((lista.alumnos || []).filter(r => !r.omitir && Number(r.alumno_id)).map(r => Number(r.alumno_id))));
            const nombre = [materiaNombre, 'Aula ' + (lista.aula_codigo || ''), fecha].filter(Boolean).join(' \u2014 ').slice(0, 180);
            const res = await api('/asistencia/simulacros', {
              method: 'POST',
              body: JSON.stringify({
                materia_id: materiaId,
                aula_id: Number(lista.aula_id),
                alumno_ids: ids,
                nombre: nombre,
                fecha: fecha,
              }),
            });
            creados.push((res && res.nombre) ? res.nombre : nombre);
          }
        } catch (err) {
          const hecho = creados.length ? (' Se alcanzaron a crear: ' + creados.join('; ') + '.') : '';
          alert('Error al crear: ' + (err && err.message ? err.message : err) + hecho);
          if (creados.length) {
            setActiveSub('simulacro-lista');
            renderSimulacroLista(null, fecha);
          }
          return;
        }
        alert('Listo. Se crearon ' + creados.length + ' simulacro' + (creados.length === 1 ? '' : 's') + ' para ' + fecha + ':\n' + creados.join('\n') + '\n\nAl llamar lista, todos entran como presentes.');
        setActiveSub('simulacro-lista');
        renderSimulacroLista(null, fecha);
      }, { loadingText: 'Creando...' }));
    }
  }

  async function renderSimulacroCrear() {
    if (!contentEl) return;
    if (!simMetaCache) contentEl.innerHTML = '<div class="nc-card"><p>Cargando...</p></div>';
    let config = { materias_examen: [], docente_examen_id: null, docente_examen_nombre: 'Examen' };
    let aulas = [];
    try {
      const meta = await loadSimMeta(false);
      if (!isActiveSub('simulacro-crear')) return;
      config = meta.config || config;
      aulas = meta.aulas || [];
    } catch (e) {
      if (!isActiveSub('simulacro-crear')) return;
      contentEl.innerHTML = '<div class="nc-card"><p>Error: ' + escapeHtml(e.message) + '</p></div>';
      return;
    }
    const materias = Array.isArray(config.materias_examen) ? config.materias_examen : [];
    const aulasFisicas = getAulasFisicasFromList(aulas);
    const today = localDateYMD(new Date());
    const selected = new Map();
    contentEl.innerHTML = '';
    contentEl.appendChild(simulacroBackBtn('Simulacro'));
    const card = el('div', { class: 'nc-card' });
    contentEl.appendChild(card);
    card.innerHTML = '<h3 style="margin:0 0 8px">Crear simulacro</h3>'
      + '<p style="margin:0 0 14px"><button type="button" class="nc-btn" id="nc-sim-ir-importar" style="background:#fff;color:#333;border:1px solid #ccc;padding:4px 10px;font-size:12px">Importar varias aulas desde Excel o CSV</button></p>'
      + '<div class="nc-row nc-row-wrap" style="gap:12px;margin-bottom:16px">'
      + '<div class="nc-field" style="min-width:240px;flex:1"><label>Tipo de examen</label>'
      + '<select id="nc-sim-materia"><option value="">Seleccione examen</option>'
      + materias.map(m => '<option value="' + m.id + '">' + escapeHtml(m.nombre) + '</option>').join('')
      + '</select></div>'
      + '<div class="nc-field" style="min-width:180px"><label>Docente</label>'
      + '<input type="text" id="nc-sim-docente" value="' + escapeHtml(config.docente_examen_nombre || 'Examen') + '" readonly style="background:#f5f5f5;cursor:not-allowed" /></div>'
      + '<div class="nc-field" style="min-width:120px"><label>Aula f\u00edsica</label>'
      + '<select id="nc-sim-aula"><option value="">Seleccione aula</option>'
      + aulasFisicas.map(a => '<option value="' + a.id + '">' + escapeHtml(aulaFisicaCode(a)) + '</option>').join('')
      + '</select></div>'
      + '<div class="nc-field"><label>Fecha del examen <span style="color:#b91c1c">*</span></label>'
      + '<input type="date" id="nc-sim-fecha" value="' + today + '" /></div></div>'
      + '<p id="nc-sim-crear-msg" style="font-size:13px;color:#666;margin:0 0 12px">Busque alumnos y agr\u00e9guelos a la lista personalizada. El docente para el registro es <strong>Examen</strong> (fijo).</p>'
      + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start">'
      + '<div><label style="display:block;margin-bottom:6px;font-weight:600;font-size:13px">Buscar alumnos</label>'
      + '<input type="text" id="nc-sim-buscar" placeholder="CI, nombre o apellido (m\u00edn. 2 caracteres)" style="width:100%;padding:8px 10px;border:1px solid #ddd;border-radius:6px;margin-bottom:8px" />'
      + '<div id="nc-sim-resultados" style="max-height:320px;overflow:auto;border:1px solid #eee;border-radius:6px;padding:4px 8px;min-height:80px"></div></div>'
      + '<div><label style="display:block;margin-bottom:6px;font-weight:600;font-size:13px">Lista personalizada (<span id="nc-sim-count">0</span>)</label>'
      + '<div id="nc-sim-seleccionados" style="max-height:360px;overflow:auto;border:1px solid #c8e6c9;border-radius:6px;padding:4px 8px;background:#f9fff9;min-height:80px"></div></div></div>'
      + '<div class="nc-row" style="margin-top:16px;gap:8px"><button type="button" class="nc-btn" id="nc-sim-crear-btn">Crear simulacro</button></div>';
    if (!config.docente_examen_id) {
      const msgEl = card.querySelector('#nc-sim-crear-msg');
      if (msgEl) msgEl.innerHTML = '<span style="color:#b00">No se encontr\u00f3 el docente "Examen". Contacte al administrador.</span>';
    }
    const irImportar = card.querySelector('#nc-sim-ir-importar');
    if (irImportar) irImportar.onclick = () => { renderSub('simulacro-importar'); };
    const resultadosEl = card.querySelector('#nc-sim-resultados');
    const seleccionadosEl = card.querySelector('#nc-sim-seleccionados');
    const countEl = card.querySelector('#nc-sim-count');
    let searchTimer = null;
    function renderSeleccionados() {
      const list = Array.from(selected.values());
      if (countEl) countEl.textContent = String(list.length);
      if (!seleccionadosEl) return;
      if (!list.length) {
        seleccionadosEl.innerHTML = '<p style="margin:8px 0;color:#888;font-size:13px">Sin alumnos en la lista.</p>';
        return;
      }
      list.sort((a, b) => String(a.apellidos || '').localeCompare(String(b.apellidos || ''), 'es'));
      seleccionadosEl.innerHTML = list.map(a => simAlumnoRowHtml(a, 'selected')).join('');
      seleccionadosEl.querySelectorAll('[data-sim-quitar]').forEach(btn => {
        btn.onclick = () => { selected.delete(Number(btn.getAttribute('data-sim-quitar'))); renderSeleccionados(); };
      });
    }
    async function buscarAlumnos(term) {
      const q = (term || '').trim();
      if (!resultadosEl) return;
      if (q.length < 2) {
        resultadosEl.innerHTML = '<p style="margin:8px 0;color:#888;font-size:13px">Escriba al menos 2 caracteres.</p>';
        return;
      }
      resultadosEl.innerHTML = '<p style="margin:8px 0;color:#888">Buscando...</p>';
      try {
        const res = await api('/alumnos?search=' + encodeURIComponent(q) + '&order_by=apellidos&order=ASC');
        const items = (res && res.items) ? res.items : (Array.isArray(res) ? res : []);
        if (!items.length) {
          resultadosEl.innerHTML = '<p style="margin:8px 0;color:#888">Sin resultados.</p>';
          return;
        }
        resultadosEl.innerHTML = items.slice(0, 50).map(a => simAlumnoRowHtml(a, selected.has(Number(a.id)) ? 'inList' : 'search')).join('');
        resultadosEl.querySelectorAll('[data-sim-add]').forEach(btn => {
          btn.onclick = () => {
            const id = Number(btn.getAttribute('data-sim-add'));
            const alumno = items.find(x => Number(x.id) === id);
            if (alumno) selected.set(id, alumno);
            renderSeleccionados();
            buscarAlumnos(card.querySelector('#nc-sim-buscar').value);
          };
        });
      } catch (e) {
        resultadosEl.innerHTML = '<p style="color:#b00">' + escapeHtml(e.message) + '</p>';
      }
    }
    const buscarInp = card.querySelector('#nc-sim-buscar');
    if (buscarInp) {
      buscarInp.addEventListener('input', () => {
        if (searchTimer) clearTimeout(searchTimer);
        searchTimer = setTimeout(() => buscarAlumnos(buscarInp.value), 350);
      });
    }
    renderSeleccionados();
    const btnCrear = card.querySelector('#nc-sim-crear-btn');
    if (btnCrear) {
      btnCrear.addEventListener('click', withButtonLock(btnCrear, async () => {
        const materiaId = Number((card.querySelector('#nc-sim-materia') || {}).value || 0);
        const aulaId = Number((card.querySelector('#nc-sim-aula') || {}).value || 0);
        const fecha = ((card.querySelector('#nc-sim-fecha') || {}).value || '').trim();
        const alumnoIds = Array.from(selected.keys());
        if (!materiaId) { alert('Seleccione el tipo de examen.'); return; }
        if (!aulaId) { alert('Seleccione el aula f\u00edsica.'); return; }
        if (!fecha) { alert('Indic\u00e1 la fecha del examen.'); return; }
        if (!alumnoIds.length) { alert('Agregue al menos un alumno a la lista.'); return; }
        if (!config.docente_examen_id) { alert('No est\u00e1 configurado el docente Examen.'); return; }
        if (!confirm('\u00bfCrear el simulacro con ' + alumnoIds.length + ' alumno(s) para el ' + fecha + '?')) return;
        try {
          const res = await api('/asistencia/simulacros', {
            method: 'POST',
            body: JSON.stringify({ materia_id: materiaId, aula_id: aulaId, alumno_ids: alumnoIds, fecha: fecha }),
          });
          alert('Simulacro creado: ' + (res.nombre || 'OK') + ' (' + (res.total_alumnos || alumnoIds.length) + ' alumnos). Todos figuran como presentes: quitá el presente a quienes no asistieron y guardá la asistencia.');
          setActiveSub('simulacro-lista');
          renderSimulacroLista(res && res.id ? res.id : '', fecha);
        } catch (e) { alert('Error: ' + e.message); }
      }, { loadingText: 'Creando...' }));
    }
  }

  /** Ítem de lista simulacro: por defecto desmarcado (ausente). */
  function simItemAusente(prev) {
    return {
      asistio: false,
      hora_registro: '',
      observacion: (prev && prev.observacion) ? prev.observacion : '',
    };
  }

  /** Hora actual en zona America/Asuncion (HH:MM:SS). */
  function paraguayNowTime() {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'America/Asuncion',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).formatToParts(new Date());
      const get = (t) => (parts.find(p => p.type === t) || {}).value || '00';
      return get('hour') + ':' + get('minute') + ':' + get('second');
    } catch (_) {
      const d = new Date();
      return String(d.getHours()).padStart(2, '0') + ':'
        + String(d.getMinutes()).padStart(2, '0') + ':'
        + String(d.getSeconds()).padStart(2, '0');
    }
  }

  function formatHoraCorta(h) {
    const s = String(h || '').trim();
    if (!s) return '';
    const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (!m) return s;
    return String(m[1]).padStart(2, '0') + ':' + m[2];
  }

  /** Normaliza texto/valor de hora a HH:MM:SS (o '' si inválida). */
  function normalizeHoraInput(value) {
    const s = String(value || '').trim();
    if (!s) return '';
    const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (!m) return '';
    const h = Number(m[1]);
    const min = Number(m[2]);
    const sec = m[3] != null ? Number(m[3]) : 0;
    if (h < 0 || h > 23 || min > 59 || sec > 59) return '';
    return String(h).padStart(2, '0') + ':'
      + String(min).padStart(2, '0') + ':'
      + String(sec).padStart(2, '0');
  }

  /** Valor para <input type="time"> (HH:MM). */
  function horaInputValue(h) {
    return formatHoraCorta(h) || '';
  }

  function simItemIsPresente(it) {
    return !!(it && it.asistio === true);
  }

  // Borrador local de lista simulacro (sobrevive recarga / desconexión temporal)
  const STORAGE_KEY_SIM_DRAFT = 'nc_asistencia_simulacro_draft';
  const SIM_DRAFT_MAX_AGE_MS = 48 * 60 * 60 * 1000;
  let simDraftSaveTimer = null;

  function serializeSimItems(itemsMap) {
    const out = {};
    Object.keys(itemsMap || {}).forEach(k => {
      const it = itemsMap[k] || {};
      const presente = !!it.asistio;
      out[String(k)] = {
        asistio: presente,
        hora_registro: presente ? String(it.hora_registro || '') : '',
        observacion: String(it.observacion || ''),
      };
    });
    return out;
  }

  function bloqueItemsHaveData(itemsMap) {
    const map = itemsMap || {};
    for (const k of Object.keys(map)) {
      const it = map[k];
      if (!it) continue;
      if (it.asistio === true || it.asistio === 1 || it.asistio === '1') return true;
      if (String(it.hora_registro || '').trim()) return true;
      if (String(it.observacion || '').trim()) return true;
    }
    return false;
  }

  function loadSimDraft() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_SIM_DRAFT);
      if (!raw) return null;
      const d = JSON.parse(raw);
      if (!d || typeof d !== 'object') return null;
      if (Number(d.userId) !== getNcUserId()) return null;
      if (d.savedAt && Date.now() - Number(d.savedAt) > SIM_DRAFT_MAX_AGE_MS) {
        localStorage.removeItem(STORAGE_KEY_SIM_DRAFT);
        return null;
      }
      if (!d.bloques || typeof d.bloques !== 'object') d.bloques = {};
      return d;
    } catch (_) {
      return null;
    }
  }

  function clearSimDraft() {
    if (simDraftSaveTimer) {
      clearTimeout(simDraftSaveTimer);
      simDraftSaveTimer = null;
    }
    try { localStorage.removeItem(STORAGE_KEY_SIM_DRAFT); } catch (_) { /* ignore */ }
  }

  function serializeSimInvitados(list) {
    return (list || []).map(a => ({
      id: Number(a.id),
      nombres: a.nombres || '',
      apellidos: a.apellidos || '',
      ci: a.ci || '',
      aula_id: a.aula_id || null,
      aula_nombre: a.aula_nombre || '',
      invitado: true,
    })).filter(a => a.id > 0);
  }

  function clearSimDraftBloque(simulacroId, fecha, bloque) {
    const d = loadSimDraft();
    if (!d) return;
    if (String(d.simulacro_id) !== String(simulacroId) || String(d.fecha || '') !== String(fecha || '')) return;
    const b = String(bloque);
    if (d.bloques && d.bloques[b]) delete d.bloques[b];
    const invitados = Array.isArray(d.invitados) ? d.invitados : [];
    const still = bloqueItemsHaveData((d.bloques && d.bloques['1']) || {})
      || bloqueItemsHaveData((d.bloques && d.bloques['2']) || {})
      || invitados.length > 0;
    if (!still) {
      clearSimDraft();
      return;
    }
    d.savedAt = Date.now();
    try { localStorage.setItem(STORAGE_KEY_SIM_DRAFT, JSON.stringify(d)); } catch (_) { /* ignore */ }
  }

  function saveSimDraftPayload(payload) {
    if (!payload || !payload.simulacro_id || !payload.fecha) return;
    const bloques = payload.bloques || {};
    const has1 = bloqueItemsHaveData(bloques['1']);
    const has2 = bloqueItemsHaveData(bloques['2']);
    const invitados = serializeSimInvitados(payload.invitados || []);
    if (!has1 && !has2 && !invitados.length) {
      clearSimDraft();
      return;
    }
    const clean = {
      userId: getNcUserId(),
      savedAt: Date.now(),
      simulacro_id: Number(payload.simulacro_id) || payload.simulacro_id,
      fecha: String(payload.fecha || ''),
      sortBy: payload.sortBy || 'apellido',
      activeBloque: payload.activeBloque === 1 || payload.activeBloque === 2 ? payload.activeBloque : '',
      invitados,
      bloques: {
        '1': has1 ? serializeSimItems(bloques['1']) : {},
        '2': has2 ? serializeSimItems(bloques['2']) : {},
      },
    };
    try { localStorage.setItem(STORAGE_KEY_SIM_DRAFT, JSON.stringify(clean)); } catch (_) { /* ignore */ }
  }

  function applySimDraftItemsToState(itemsMap, alumnos) {
    const out = {};
    (alumnos || []).forEach(a => {
      const raw = (itemsMap && (itemsMap[a.id] || itemsMap[String(a.id)])) || null;
      if (!raw) {
        out[a.id] = simItemAusente();
        return;
      }
      const presente = !!(raw.asistio === true || raw.asistio === 1 || raw.asistio === '1');
      out[a.id] = {
        asistio: presente,
        hora_registro: presente ? String(raw.hora_registro || '') : '',
        observacion: String(raw.observacion || ''),
      };
    });
    return out;
  }

  async function renderSimulacroLista(preselectId, fechaPref) {
    if (!contentEl) return;
    contentEl.innerHTML = '<div class="nc-card"><p>Cargando...</p></div>';
    const today = localDateYMD(new Date());
    const fechaInicial = fechaPref || today;
    let simulacros = [];
    try {
      const res = await api('/asistencia/simulacros?fecha=' + encodeURIComponent(fechaInicial));
      if (!isActiveSub('simulacro-lista')) return;
      simulacros = (res && res.items) ? res.items : [];
    } catch (e) {
      if (!isActiveSub('simulacro-lista')) return;
      contentEl.innerHTML = '<div class="nc-card"><p>Error: ' + escapeHtml(e.message) + '</p></div>';
      return;
    }
    const simState = {
      simulacro_id: '',
      fecha: fechaInicial,
      bloque: '',
      bloquesTomados: { 1: false, 2: false },
      alumnos: [],
      baseAlumnoIds: {},
      items: {},
      draftBloques: { 1: {}, 2: {} },
      sortBy: 'apellido',
      simulacro: null,
      draftRestored: false,
    };
    contentEl.innerHTML = '';
    contentEl.appendChild(simulacroBackBtn('Simulacro'));
    const card = el('div', { class: 'nc-card' });
    card.className = 'nc-card';
    contentEl.appendChild(card);
    card.innerHTML = '<h3 style="margin:0 0 14px">Lista simulacro</h3>'
      + '<div class="nc-row nc-row-wrap" style="gap:12px;margin-bottom:16px;align-items:flex-end">'
      + '<div class="nc-field"><label>Fecha del examen</label><input type="date" id="nc-sim-lista-fecha" value="' + fechaInicial + '" /></div>'
      + '<div class="nc-field" style="min-width:280px;flex:1"><label>Simulacro / aula</label>'
      + '<select id="nc-sim-lista-sel"><option value="">Seleccione un simulacro</option>'
      + simulacros.map(s => '<option value="' + s.id + '">' + escapeHtml(s.nombre) + ' (' + (s.total_alumnos || 0) + ' alumnos)</option>').join('')
      + '</select></div>'
      + '<div class="nc-field"><label>Bloque <span style="color:#b91c1c">*</span></label>'
      + '<select id="nc-sim-lista-bloque" required>'
      + '<option value="" selected>Seleccione el bloque</option>'
      + '<option value="1">Bloque 1</option>'
      + '<option value="2">Bloque 2</option></select></div></div>'
      + '<div id="nc-sim-lista-bloque-hint" style="display:none;margin:-4px 0 12px;font-size:13px;color:#9a3412"></div>'
      + '<p id="nc-sim-lista-draft-hint" style="display:none;margin:0 0 12px;padding:10px 12px;font-size:13px;color:#555;background:#fff8e1;border:1px solid #ffe082;border-radius:6px;line-height:1.45"></p>'
      + '<div id="nc-sim-lista-meta" style="display:none;margin-bottom:12px;padding:12px;background:#f5f7ff;border-radius:8px;font-size:14px"></div>'
      + '<div id="nc-sim-lista-wrap" style="display:none">'
      + '<div class="nc-row" style="margin-bottom:12px;flex-wrap:wrap;gap:8px;align-items:center">'
      + '<input type="text" id="nc-sim-lista-buscar" placeholder="Buscar en la lista" style="max-width:280px;padding:8px" />'
      + '<select id="nc-sim-lista-orden" style="padding:6px 8px;border:1px solid #ddd;border-radius:4px;font-size:13px">'
      + '<option value="apellido" selected>Ordenar por apellido</option><option value="nombre">Ordenar por nombre</option></select>'
      + '<button type="button" class="nc-btn" id="nc-sim-lista-invitado" style="background:#fff;color:#333;border:1px solid #ccc">Agregar alumno invitado</button>'
      + '<span id="nc-sim-lista-contador" style="font-weight:600;margin-left:auto"></span></div>'
      + '<div style="overflow:auto"><table class="nc-table"><thead><tr><th>Nombre</th><th>Apellido</th><th>Asisti\u00f3</th><th title="Editable: se puede corregir o cargar al final">Hora entrega</th><th>Observaci\u00f3n</th></tr></thead>'
      + '<tbody id="nc-sim-lista-tbody"></tbody></table></div>'
      + '<div class="nc-row" style="margin-top:16px;gap:8px;flex-wrap:wrap;align-items:center">'
      + '<button type="button" class="nc-btn" id="nc-sim-lista-guardar">Guardar asistencia (llamar lista)</button>'
      + '<button type="button" class="nc-btn" id="nc-sim-lista-ir-mias" style="display:none;background:#fff;color:#333;border:1px solid #ccc">Ir a Mis asistencias</button></div></div>'
      + '<p id="nc-sim-lista-msg" style="opacity:.8">Eleg\u00ed la fecha del examen: solo se listan los simulacros de ese d\u00eda. Despu\u00e9s seleccion\u00e1 la lista/aula y el bloque.</p>';
    const sel = card.querySelector('#nc-sim-lista-sel');
    const meta = card.querySelector('#nc-sim-lista-meta');
    const wrap = card.querySelector('#nc-sim-lista-wrap');
    const msg = card.querySelector('#nc-sim-lista-msg');
    const draftHint = card.querySelector('#nc-sim-lista-draft-hint');
    const tbody = card.querySelector('#nc-sim-lista-tbody');
    const fechaInp = card.querySelector('#nc-sim-lista-fecha');
    const bloqueSel = card.querySelector('#nc-sim-lista-bloque');
    const bloqueHint = card.querySelector('#nc-sim-lista-bloque-hint');
    const btnIrMias = card.querySelector('#nc-sim-lista-ir-mias');

    function snapshotCurrentBloqueToDraft() {
      const b = Number(simState.bloque);
      if (b !== 1 && b !== 2) return;
      simState.draftBloques[b] = serializeSimItems(simState.items);
    }

    function getSimInvitadosActuales() {
      return (simState.alumnos || []).filter(a => {
        const id = Number(a.id);
        return id > 0 && !simState.baseAlumnoIds[id];
      });
    }

    function buildCurrentSimDraftPayload() {
      snapshotCurrentBloqueToDraft();
      return {
        simulacro_id: simState.simulacro_id,
        fecha: (fechaInp && fechaInp.value) || simState.fecha || '',
        sortBy: simState.sortBy || 'apellido',
        activeBloque: simState.bloque === 1 || simState.bloque === 2 ? simState.bloque : '',
        invitados: getSimInvitadosActuales(),
        bloques: {
          '1': simState.draftBloques[1] || {},
          '2': simState.draftBloques[2] || {},
        },
      };
    }

    function saveSimDraftImmediate() {
      if (!isActiveSub('simulacro-lista')) return;
      if (!simState.simulacro_id) return;
      if (!simState.alumnos.length && !getSimInvitadosActuales().length) return;
      saveSimDraftPayload(buildCurrentSimDraftPayload());
      updateSimDraftHint();
    }

    function mergeInvitadosFromDraft(draft) {
      const invitados = (draft && Array.isArray(draft.invitados)) ? draft.invitados : [];
      if (!invitados.length) return;
      const existing = new Set(simState.alumnos.map(a => Number(a.id)));
      invitados.forEach(a => {
        const id = Number(a.id);
        if (!id || existing.has(id)) return;
        simState.alumnos.push({
          id,
          nombres: a.nombres || '',
          apellidos: a.apellidos || '',
          ci: a.ci || '',
          aula_id: a.aula_id || null,
          aula_nombre: a.aula_nombre || '',
          invitado: true,
        });
        existing.add(id);
        if (!simState.items[id]) simState.items[id] = simItemAusente();
      });
    }

    function openSimAgregarInvitadoModal() {
      if (!simState.simulacro_id || !simState.alumnos) {
        alert('Seleccioná un simulacro primero.');
        return;
      }
      const modal = el('div', { class: 'nc-modal-overlay' });
      modal.innerHTML = `
        <div class="nc-modal nc-modal-scroll" style="max-width:600px;width:100%;background:#fff;border-radius:8px;box-shadow:0 4px 20px rgba(0,0,0,0.12)">
          <div class="nc-modal-header" style="padding:16px 20px;border-bottom:1px solid #e0e0e0;background:#fff;border-radius:8px 8px 0 0;display:flex;align-items:center;justify-content:space-between">
            <h3 style="margin:0;font-size:18px;font-weight:600;color:#333">Agregar alumno invitado</h3>
            <button type="button" class="nc-modal-close" style="color:#555;font-size:24px;font-weight:bold;background:transparent;border:none;cursor:pointer;padding:0;width:32px;height:32px;display:flex;align-items:center;justify-content:center;line-height:1">&times;</button>
          </div>
          <div class="nc-modal-body" style="padding:20px;max-height:calc(90vh - 160px);overflow-y:auto">
            <p style="margin:0 0 8px;color:#555;font-size:14px">Buscá por CI, nombre o apellido para agregar un alumno que no está en esta lista de simulacro.</p>
            <input type="text" id="nc-sim-extra-search" placeholder="Buscar por CI, nombre o apellido" style="width:100%;padding:8px 10px;border:1px solid #ddd;border-radius:6px;font-size:14px;margin-bottom:12px" />
            <div id="nc-sim-extra-results" style="min-height:40px;font-size:14px;color:#555"></div>
          </div>
          <div class="nc-modal-footer" style="padding:12px 20px;border-top:1px solid #e0e0e0;background:#fafafa;border-radius:0 0 8px 8px;display:flex;justify-content:flex-end;gap:10px">
            <button type="button" class="nc-btn nc-modal-close-btn" style="background:#fff;color:#333;padding:8px 18px;border:1px solid #333;border-radius:6px;cursor:pointer">Cerrar</button>
          </div>
        </div>
      `;
      const close = () => modal.remove();
      modal.onclick = (e) => { if (e.target === modal) close(); };
      const btnClose = modal.querySelector('.nc-modal-close-btn');
      const btnX = modal.querySelector('.nc-modal-close');
      if (btnClose) btnClose.onclick = close;
      if (btnX) btnX.onclick = close;
      document.body.appendChild(modal);

      const searchInput = modal.querySelector('#nc-sim-extra-search');
      const resultsEl = modal.querySelector('#nc-sim-extra-results');
      let timer = null;

      async function doSearch(term) {
        const q = (term || '').trim();
        if (q.length < 3) {
          resultsEl.innerHTML = '<p style="margin:8px 0;color:#777">Escribí al menos 3 caracteres para buscar.</p>';
          return;
        }
        resultsEl.innerHTML = '<p style="margin:8px 0;color:#777">Buscando...</p>';
        try {
          const res = await api('/alumnos?search=' + encodeURIComponent(q) + '&order_by=apellidos&order=ASC');
          const items = (res && res.items) ? res.items : (Array.isArray(res) ? res : []);
          if (!items.length) {
            resultsEl.innerHTML = '<p style="margin:8px 0;color:#777">No se encontraron alumnos con ese criterio.</p>';
            return;
          }
          resultsEl.innerHTML = items.map(a => {
            const ya = simState.alumnos.some(x => Number(x.id) === Number(a.id));
            const esBase = !!simState.baseAlumnoIds[Number(a.id)];
            const extraLabel = ya
              ? (esBase ? ' • Ya en la lista' : ' • Ya agregado (invitado)')
              : '';
            return `
              <div data-alumno-id="${a.id}" style="display:flex;align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid #eee">
                <div>
                  <div style="font-weight:500">${escapeHtml(((a.nombres || '') + ' ' + (a.apellidos || '')).trim() || '-')}</div>
                  <div style="font-size:12px;color:#666">CI: ${escapeHtml(a.ci || '-')}<span style="color:#999">${extraLabel}</span></div>
                </div>
                ${ya ? '<span style="font-size:12px;color:#999">Ya en lista</span>' : '<button type="button" class="nc-btn" data-add-sim-invitado="' + a.id + '" style="padding:4px 10px;font-size:12px">Agregar</button>'}
              </div>
            `;
          }).join('');
          resultsEl.querySelectorAll('[data-add-sim-invitado]').forEach(btn => {
            btn.onclick = () => {
              const id = Number(btn.getAttribute('data-add-sim-invitado'));
              const alumno = items.find(x => Number(x.id) === id);
              if (!alumno) return;
              if (simState.alumnos.some(x => Number(x.id) === id)) {
                close();
                return;
              }
              simState.alumnos.push({
                id: Number(alumno.id),
                nombres: alumno.nombres || '',
                apellidos: alumno.apellidos || '',
                ci: alumno.ci || '',
                aula_id: alumno.aula_id || null,
                aula_nombre: alumno.aula_nombre || '',
                invitado: true,
              });
              // Entra desmarcado; si lo marcan, se registra la hora.
              simState.items[id] = simItemAusente();
              // También dejarlo disponible en el otro bloque (como ausente si no hay draft).
              [1, 2].forEach(b => {
                const map = simState.draftBloques[b] || {};
                if (!map[id] && !map[String(id)]) {
                  map[String(id)] = { asistio: false, hora_registro: '', observacion: '' };
                  simState.draftBloques[b] = map;
                }
              });
              simState.draftRestored = false;
              renderSimListaTable();
              scheduleSimDraftSave();
              close();
            };
          });
        } catch (e) {
          resultsEl.innerHTML = '<p style="margin:8px 0;color:#b00">Error al buscar: ' + escapeHtml(e && e.message ? e.message : String(e)) + '</p>';
        }
      }

      if (searchInput) {
        searchInput.addEventListener('input', () => {
          const value = searchInput.value || '';
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => doSearch(value), 350);
        });
        searchInput.focus();
      }
      doSearch('');
    }

    function scheduleSimDraftSave() {
      if (simDraftSaveTimer) clearTimeout(simDraftSaveTimer);
      simDraftSaveTimer = setTimeout(() => {
        simDraftSaveTimer = null;
        saveSimDraftImmediate();
      }, 300);
    }

    function updateSimDraftHint(restored) {
      if (!draftHint) return;
      const d = loadSimDraft();
      const same = d
        && String(d.simulacro_id) === String(simState.simulacro_id)
        && String(d.fecha || '') === String((fechaInp && fechaInp.value) || simState.fecha || '');
      const hasInv = same && Array.isArray(d.invitados) && d.invitados.length > 0;
      const hasData = same && (
        bloqueItemsHaveData((d.bloques && d.bloques['1']) || {})
        || bloqueItemsHaveData((d.bloques && d.bloques['2']) || {})
        || hasInv
        || getSimInvitadosActuales().length > 0
      );
      if (!hasData && !restored) {
        draftHint.style.display = 'none';
        draftHint.textContent = '';
        return;
      }
      draftHint.style.display = 'block';
      if (restored || simState.draftRestored) {
        draftHint.style.background = '#e8f5e9';
        draftHint.style.borderColor = '#a5d6a7';
        draftHint.textContent = 'Borrador recuperado en este dispositivo (horas de Bloque 1/2 e invitados). Revisá y pulsá «Guardar asistencia» para registrar en el servidor.';
        return;
      }
      draftHint.style.background = '#fff8e1';
      draftHint.style.borderColor = '#ffe082';
      draftHint.textContent = 'Los cambios (presentes, hora e invitados) se guardan solos en este dispositivo por Bloque 1 y 2. Si se corta la conexión o recargás, no se pierden hasta pulsar «Guardar asistencia».';
    }

    function loadItemsForBloque(bloque) {
      const b = Number(bloque);
      if (b !== 1 && b !== 2) {
        simState.items = {};
        simState.alumnos.forEach(a => { simState.items[a.id] = simItemAusente(); });
        return;
      }
      const fromDraft = simState.draftBloques[b] || {};
      simState.items = applySimDraftItemsToState(fromDraft, simState.alumnos);
    }

    function hydrateDraftForCurrentSim() {
      simState.draftBloques = { 1: {}, 2: {} };
      simState.draftRestored = false;
      const d = loadSimDraft();
      const fecha = (fechaInp && fechaInp.value) || simState.fecha || '';
      if (!d || String(d.simulacro_id) !== String(simState.simulacro_id) || String(d.fecha || '') !== String(fecha)) {
        updateSimDraftHint();
        return null;
      }
      simState.draftBloques[1] = serializeSimItems((d.bloques && d.bloques['1']) || {});
      simState.draftBloques[2] = serializeSimItems((d.bloques && d.bloques['2']) || {});
      if (d.sortBy === 'nombre' || d.sortBy === 'apellido') simState.sortBy = d.sortBy;
      const hasInv = Array.isArray(d.invitados) && d.invitados.length > 0;
      const hasAny = bloqueItemsHaveData(simState.draftBloques[1])
        || bloqueItemsHaveData(simState.draftBloques[2])
        || hasInv;
      if (hasAny) simState.draftRestored = true;
      updateSimDraftHint(!!hasAny);
      return d;
    }
    function fillSimulacroOptions(items) {
      if (!sel) return;
      const cur = sel.value;
      sel.innerHTML = '<option value="">Seleccione un simulacro</option>'
        + (items || []).map(s => '<option value="' + s.id + '">' + escapeHtml(s.nombre) + ' (' + (s.total_alumnos || 0) + ' alumnos)</option>').join('');
      if (cur && (items || []).some(s => String(s.id) === String(cur))) sel.value = cur;
      else sel.value = '';
    }
    async function reloadSimulacrosPorFecha(fecha) {
      simState.fecha = fecha || '';
      fillSimulacroOptions([]);
      simState.simulacro = null;
      simState.simulacro_id = '';
      simState.alumnos = [];
      simState.items = {};
      simState.draftBloques = { 1: {}, 2: {} };
      simState.draftRestored = false;
      setBloque('', { skipDraftSwap: true });
      if (wrap) wrap.style.display = 'none';
      if (meta) meta.style.display = 'none';
      if (!fecha) {
        if (msg) { msg.style.display = 'block'; msg.textContent = 'Seleccion\u00e1 la fecha del examen para ver las listas.'; }
        updateSimDraftHint();
        return;
      }
      if (msg) { msg.style.display = 'block'; msg.textContent = 'Cargando listas del ' + fecha + '...'; }
      try {
        const res = await api('/asistencia/simulacros?fecha=' + encodeURIComponent(fecha));
        const items = (res && res.items) ? res.items : [];
        fillSimulacroOptions(items);
        if (!items.length) {
          if (msg) msg.textContent = 'No hay simulacros para el ' + fecha + '. Pedile a administraci\u00f3n que cree o importe las listas con esa fecha.';
        } else if (msg) {
          msg.textContent = items.length + ' lista' + (items.length === 1 ? '' : 's') + ' para el ' + fecha + '. Eleg\u00ed el simulacro/aula y el bloque.';
        }
      } catch (e) {
        if (msg) msg.textContent = 'Error al cargar: ' + e.message;
      }
    }
    function bloqueTomadoMsg(bloque) {
      return 'El Bloque ' + bloque + ' de este simulacro ya est\u00e1 registrado para esa fecha. No se puede volver a cargar. '
        + 'And\u00e1 a Mis asistencias registradas para editarlo, o pedile a un administrador que lo modifique.';
    }
    function refreshBloqueSelectOptions() {
      if (!bloqueSel) return;
      const cur = String(simState.bloque || '');
      const opt1 = bloqueSel.querySelector('option[value="1"]');
      const opt2 = bloqueSel.querySelector('option[value="2"]');
      if (opt1) {
        opt1.disabled = !!simState.bloquesTomados[1];
        opt1.textContent = simState.bloquesTomados[1] ? 'Bloque 1 (ya registrado)' : 'Bloque 1';
      }
      if (opt2) {
        opt2.disabled = !!simState.bloquesTomados[2];
        opt2.textContent = simState.bloquesTomados[2] ? 'Bloque 2 (ya registrado)' : 'Bloque 2';
      }
      if (cur === '1' && simState.bloquesTomados[1]) simState.bloque = '';
      if (cur === '2' && simState.bloquesTomados[2]) simState.bloque = '';
      bloqueSel.value = String(simState.bloque || '');
      let hint = '';
      if (simState.bloquesTomados[1] || simState.bloquesTomados[2]) {
        const tomados = [];
        if (simState.bloquesTomados[1]) tomados.push('Bloque 1');
        if (simState.bloquesTomados[2]) tomados.push('Bloque 2');
        hint = tomados.join(' y ') + ' ya registrado'
          + (tomados.length > 1 ? 's' : '')
          + ' para esta fecha. Para corregir, us\u00e1 Mis asistencias registradas o pedile a un administrador.';
      }
      if (bloqueHint) {
        bloqueHint.style.display = hint ? 'block' : 'none';
        bloqueHint.textContent = hint;
      }
      if (btnIrMias) {
        btnIrMias.style.display = (simState.bloquesTomados[1] || simState.bloquesTomados[2]) ? 'inline-flex' : 'none';
      }
      updateSimListaMeta();
    }
    async function loadBloquesTomados() {
      const sid = Number(simState.simulacro_id || 0);
      const fecha = (fechaInp && fechaInp.value) ? fechaInp.value : simState.fecha;
      simState.bloquesTomados = { 1: false, 2: false };
      if (!sid || !fecha) {
        refreshBloqueSelectOptions();
        return;
      }
      try {
        const res = await api('/asistencia/sesiones?fecha_desde=' + encodeURIComponent(fecha)
          + '&fecha_hasta=' + encodeURIComponent(fecha));
        const items = (res && res.items) ? res.items : [];
        items.forEach(it => {
          if (Number(it.simulacro_id || 0) !== sid) return;
          let b = Number(it.bloque || 0);
          if (b !== 1 && b !== 2) {
            const obs = String(it.observacion_general || '');
            const m = obs.match(/(?:^|\n)\s*Bloque\s*([12])\b/i) || obs.match(/\[NC_SIM_BLOQUE:([12])\]/i);
            b = m ? Number(m[1]) : 1;
          }
          if (b === 1 || b === 2) simState.bloquesTomados[b] = true;
        });
      } catch (_) { /* si falla, el backend igual bloquea duplicados */ }
      refreshBloqueSelectOptions();
    }
    function updateSimListaMeta() {
      const data = simState.simulacro;
      if (!meta || !data) return;
      const bloque = Number(simState.bloque);
      const bloqueLabel = (bloque === 1 || bloque === 2)
        ? ('Bloque ' + bloque)
        : 'Sin bloque seleccionado';
      meta.style.display = 'block';
      meta.innerHTML = '<strong>' + escapeHtml(data.nombre || '') + '</strong>'
        + ' <span style="display:inline-block;margin-left:8px;padding:2px 8px;border-radius:999px;background:'
        + ((bloque === 1 || bloque === 2) ? '#1e3a8a' : '#92400e')
        + ';color:#fff;font-size:12px;font-weight:600">' + bloqueLabel + '</span>'
        + '<br/><span style="color:#555">Examen: '
        + escapeHtml(data.materia_nombre || '') + ' \u00b7 Aula: ' + escapeHtml(aulaFisicaCode({ nombre: data.aula_nombre }))
        + ' \u00b7 Docente: ' + escapeHtml(data.docente_nombre || 'Examen')
        + ((bloque === 1 || bloque === 2) ? (' \u00b7 Registrando ' + bloqueLabel) : ' \u00b7 Elegí el bloque obligatorio') + '</span>';
    }
    function resetListaAusentes() {
      const b = Number(simState.bloque);
      simState.alumnos.forEach(a => { simState.items[a.id] = simItemAusente(); });
      if (b === 1 || b === 2) simState.draftBloques[b] = {};
      renderSimListaTable();
    }
    function setBloque(n, opts) {
      const allowTaken = !!(opts && opts.allowTaken);
      const skipDraftSwap = !!(opts && opts.skipDraftSwap);
      if (n === '' || n == null) {
        if (!skipDraftSwap) snapshotCurrentBloqueToDraft();
        simState.bloque = '';
        if (bloqueSel) bloqueSel.value = '';
        updateSimListaMeta();
        scheduleSimDraftSave();
        return true;
      }
      const bloque = Number(n) === 2 ? 2 : (Number(n) === 1 ? 1 : 0);
      if (bloque !== 1 && bloque !== 2) {
        if (!skipDraftSwap) snapshotCurrentBloqueToDraft();
        simState.bloque = '';
        if (bloqueSel) bloqueSel.value = '';
        updateSimListaMeta();
        return false;
      }
      if (!allowTaken && simState.bloquesTomados[bloque]) {
        alert(bloqueTomadoMsg(bloque));
        if (bloqueSel) bloqueSel.value = String(simState.bloque || '');
        return false;
      }
      if (!skipDraftSwap && Number(simState.bloque) !== bloque) {
        const prev = Number(simState.bloque);
        // Si ya había un bloque activo, guardar ese borrador. Si venía vacío,
        // conservar las marcas actuales como inicio del bloque elegido.
        if (prev === 1 || prev === 2) {
          snapshotCurrentBloqueToDraft();
          simState.bloque = bloque;
          if (bloqueSel) bloqueSel.value = String(bloque);
          loadItemsForBloque(bloque);
        } else {
          simState.bloque = bloque;
          if (bloqueSel) bloqueSel.value = String(bloque);
          // Si el borrador del bloque destino tiene datos, usarlo; si no, dejar marcas actuales.
          if (bloqueItemsHaveData(simState.draftBloques[bloque] || {})) {
            loadItemsForBloque(bloque);
          } else {
            simState.draftBloques[bloque] = serializeSimItems(simState.items);
          }
        }
        renderSimListaTable();
        updateSimListaMeta();
        scheduleSimDraftSave();
        return true;
      }
      simState.bloque = bloque;
      if (bloqueSel) bloqueSel.value = String(bloque);
      updateSimListaMeta();
      scheduleSimDraftSave();
      return true;
    }
    function renderSimListaTable() {
      if (!tbody) return;
      const search = ((card.querySelector('#nc-sim-lista-buscar') || {}).value || '').toLowerCase().trim();
      let filtered = simState.alumnos.slice();
      if (search) {
        filtered = filtered.filter(a => ((a.nombres || '') + ' ' + (a.apellidos || '') + ' ' + (a.ci || '')).toLowerCase().indexOf(search) !== -1);
      }
      const sortBy = simState.sortBy || 'apellido';
      filtered.sort((a, b) => sortBy === 'nombre'
        ? String(a.nombres || '').localeCompare(String(b.nombres || ''), 'es')
        : String(a.apellidos || '').localeCompare(String(b.apellidos || ''), 'es'));
      const cont = card.querySelector('#nc-sim-lista-contador');
      const countPresentes = () => filtered.filter(a => simItemIsPresente(simState.items[a.id])).length;
      if (cont) cont.textContent = countPresentes() + '/' + filtered.length + ' presentes';
      tbody.innerHTML = filtered.map(a => {
        const st = simState.items[a.id] || simItemAusente();
        const activo = simItemIsPresente(st);
        const horaVal = activo ? horaInputValue(st.hora_registro) : '';
        const esInvitado = !simState.baseAlumnoIds[Number(a.id)];
        const toggleId = 'nc-sim-toggle-' + a.id;
        const nombreCell = escapeHtml(a.nombres || '')
          + (esInvitado
            ? ' <span style="display:inline-block;margin-left:6px;padding:1px 6px;border-radius:999px;background:#eef2ff;color:#3730a3;font-size:11px;font-weight:600">Invitado</span>'
            : '');
        return '<tr data-alumno-id="' + a.id + '"><td>' + nombreCell + '</td><td>' + escapeHtml(a.apellidos || '') + '</td>'
          + '<td class="nc-asis-acciones" style="text-align:center">'
          + '<label class="nc-toggle-switch" title="' + (activo ? 'Presente' : 'Ausente') + '">'
          + '<input type="checkbox" id="' + toggleId + '" data-sim-asistio="' + a.id + '"' + (activo ? ' checked' : '') + ' />'
          + '<span class="nc-toggle-slider"></span></label></td>'
          + '<td class="nc-sim-hora-cell" style="text-align:center;white-space:nowrap">'
          + (activo
            ? '<input type="time" data-sim-hora="' + a.id + '" value="' + escapeHtml(horaVal) + '" title="Editable: corregí o cargá la hora de entrega" style="width:118px;padding:4px 6px;border:1px solid #ddd;border-radius:4px;font-variant-numeric:tabular-nums" />'
            : '<span style="color:#aaa">—</span>')
          + '</td>'
          + '<td><input type="text" data-obs="' + a.id + '" value="' + escapeHtml(st.observacion || '') + '" style="width:100%;padding:4px 8px;border:1px solid #ddd;border-radius:4px" placeholder="Observaci\u00f3n" /></td></tr>';
      }).join('');
      tbody.querySelectorAll('input[type="checkbox"][data-sim-asistio]').forEach(toggle => {
        toggle.onchange = function () {
          const aid = Number(toggle.getAttribute('data-sim-asistio'));
          if (!simState.items[aid]) simState.items[aid] = simItemAusente();
          const checked = !!toggle.checked;
          simState.items[aid].asistio = checked;
          // Desmarcar: borra hora. Remarcar: propone hora actual (editable después).
          if (checked) {
            simState.items[aid].hora_registro = paraguayNowTime();
          } else {
            simState.items[aid].hora_registro = '';
          }
          const label = toggle.closest('label');
          if (label) label.title = checked ? 'Presente' : 'Ausente';
          const row = toggle.closest('tr');
          const horaCell = row && row.querySelector('.nc-sim-hora-cell');
          if (horaCell) {
            if (checked) {
              const hv = horaInputValue(simState.items[aid].hora_registro);
              horaCell.innerHTML = '<input type="time" data-sim-hora="' + aid + '" value="' + escapeHtml(hv) + '" title="Editable: corregí o cargá la hora de entrega" style="width:118px;padding:4px 6px;border:1px solid #ddd;border-radius:4px;font-variant-numeric:tabular-nums" />';
              const horaInp = horaCell.querySelector('input[data-sim-hora]');
              if (horaInp) bindSimHoraInput(horaInp);
            } else {
              horaCell.innerHTML = '<span style="color:#aaa">—</span>';
            }
          }
          if (cont) cont.textContent = countPresentes() + '/' + filtered.length + ' presentes';
          simState.draftRestored = false;
          scheduleSimDraftSave();
        };
      });
      function bindSimHoraInput(inp) {
        const applyHora = () => {
          const aid = Number(inp.getAttribute('data-sim-hora'));
          if (!simState.items[aid]) simState.items[aid] = simItemAusente();
          if (!simItemIsPresente(simState.items[aid])) return;
          const norm = normalizeHoraInput(inp.value);
          if (!norm) {
            // Si borran la hora estando presente, volver a proponer la actual.
            const fallback = paraguayNowTime();
            simState.items[aid].hora_registro = fallback;
            inp.value = horaInputValue(fallback);
          } else {
            simState.items[aid].hora_registro = norm;
            inp.value = horaInputValue(norm);
          }
          simState.draftRestored = false;
          scheduleSimDraftSave();
        };
        inp.onchange = applyHora;
        inp.onblur = applyHora;
      }
      tbody.querySelectorAll('input[data-sim-hora]').forEach(bindSimHoraInput);
      tbody.querySelectorAll('[data-obs]').forEach(inp => {
        inp.onchange = inp.oninput = () => {
          const aid = Number(inp.getAttribute('data-obs'));
          if (!simState.items[aid]) simState.items[aid] = simItemAusente();
          simState.items[aid].observacion = inp.value.trim();
          simState.draftRestored = false;
          scheduleSimDraftSave();
        };
      });
    }
    async function loadSimulacro(id) {
      if (!id) {
        if (wrap) wrap.style.display = 'none';
        if (meta) meta.style.display = 'none';
        simState.simulacro = null;
        simState.simulacro_id = '';
        simState.alumnos = [];
        simState.baseAlumnoIds = {};
        simState.bloquesTomados = { 1: false, 2: false };
        simState.draftBloques = { 1: {}, 2: {} };
        simState.draftRestored = false;
        setBloque('', { skipDraftSwap: true });
        refreshBloqueSelectOptions();
        updateSimDraftHint();
        if (msg) { msg.style.display = 'block'; msg.textContent = 'Seleccione un simulacro y el bloque (1 o 2). La lista arranca desmarcada: marcá presente a quienes asistan (se registra la hora de Paraguay) y guardá.'; }
        return;
      }
      if (msg) msg.style.display = 'none';
      try {
        const data = await api('/asistencia/simulacros/' + encodeURIComponent(id));
        simState.simulacro = data;
        simState.simulacro_id = id;
        simState.fecha = (fechaInp && fechaInp.value) || simState.fecha;
        const baseAlumnos = Array.isArray(data.alumnos) ? data.alumnos : [];
        simState.baseAlumnoIds = {};
        baseAlumnos.forEach(a => { simState.baseAlumnoIds[Number(a.id)] = true; });
        simState.alumnos = baseAlumnos.slice();
        const draft = hydrateDraftForCurrentSim();
        simState.items = {};
        simState.alumnos.forEach(a => { simState.items[a.id] = simItemAusente(); });
        mergeInvitadosFromDraft(draft);
        setBloque('', { skipDraftSwap: true });
        await loadBloquesTomados();
        if (wrap) wrap.style.display = 'block';
        const ordenListaEl = card.querySelector('#nc-sim-lista-orden');
        if (ordenListaEl) ordenListaEl.value = simState.sortBy === 'nombre' ? 'nombre' : 'apellido';
        // Restaurar bloque activo del borrador si sigue disponible.
        let restoredBloque = '';
        if (draft && (draft.activeBloque === 1 || draft.activeBloque === 2)
          && !simState.bloquesTomados[draft.activeBloque]
          && (bloqueItemsHaveData(simState.draftBloques[draft.activeBloque] || {})
            || (Array.isArray(draft.invitados) && draft.invitados.length > 0))) {
          restoredBloque = draft.activeBloque;
        } else if (bloqueItemsHaveData(simState.draftBloques[1]) && !simState.bloquesTomados[1]) {
          restoredBloque = 1;
        } else if (bloqueItemsHaveData(simState.draftBloques[2]) && !simState.bloquesTomados[2]) {
          restoredBloque = 2;
        }
        if (restoredBloque) {
          setBloque(restoredBloque, { skipDraftSwap: true });
          loadItemsForBloque(restoredBloque);
        }
        renderSimListaTable();
        updateSimDraftHint(!!simState.draftRestored);
      } catch (e) {
        if (msg) { msg.style.display = 'block'; msg.textContent = 'Error: ' + e.message; }
        if (wrap) wrap.style.display = 'none';
      }
    }
    if (sel) sel.addEventListener('change', () => loadSimulacro(sel.value));
    if (fechaInp) fechaInp.addEventListener('change', async () => {
      saveSimDraftImmediate();
      await reloadSimulacrosPorFecha(fechaInp.value);
      const dFecha = loadSimDraft();
      if (dFecha && String(dFecha.fecha || '') === String(fechaInp.value || '')
        && dFecha.simulacro_id && sel
        && Array.from(sel.options).some(o => String(o.value) === String(dFecha.simulacro_id))) {
        sel.value = String(dFecha.simulacro_id);
        await loadSimulacro(sel.value);
        return;
      }
      updateSimDraftHint();
    });
    if (bloqueSel) bloqueSel.addEventListener('change', () => {
      if (!setBloque(bloqueSel.value)) return;
    });
    if (btnIrMias) {
      btnIrMias.addEventListener('click', () => {
        saveSimDraftImmediate();
        setActiveSub('mis-asistencias');
        renderSub('mis-asistencias');
      });
    }
    const buscarLista = card.querySelector('#nc-sim-lista-buscar');
    if (buscarLista) buscarLista.addEventListener('input', renderSimListaTable);
    const ordenLista = card.querySelector('#nc-sim-lista-orden');
    if (ordenLista) ordenLista.addEventListener('change', () => {
      simState.sortBy = ordenLista.value === 'nombre' ? 'nombre' : 'apellido';
      renderSimListaTable();
      scheduleSimDraftSave();
    });
    const btnInvitado = card.querySelector('#nc-sim-lista-invitado');
    if (btnInvitado) btnInvitado.addEventListener('click', openSimAgregarInvitadoModal);
    const onSimDraftFlush = () => {
      if (!isActiveSub('simulacro-lista')) return;
      if (!simState.simulacro_id) return;
      saveSimDraftImmediate();
    };
    window.addEventListener('beforeunload', onSimDraftFlush);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') onSimDraftFlush();
    });
    const btnGuardar = card.querySelector('#nc-sim-lista-guardar');
    if (btnGuardar) {
      btnGuardar.addEventListener('click', withButtonLock(btnGuardar, async () => {
        const sim = simState.simulacro;
        if (!sim || !simState.alumnos.length) { alert('Seleccione un simulacro con alumnos.'); return; }
        const fecha = (fechaInp && fechaInp.value) ? fechaInp.value : simState.fecha;
        if (!fecha) { alert('Seleccione la fecha.'); return; }
        const bloque = Number(simState.bloque);
        if (bloque !== 1 && bloque !== 2) {
          alert('Seleccioná el bloque (1 o 2). Es obligatorio.');
          if (bloqueSel) bloqueSel.focus();
          return;
        }
        if (simState.bloquesTomados[bloque]) {
          alert(bloqueTomadoMsg(bloque));
          return;
        }
        if (!confirm('\u00bfGuardar la asistencia del Bloque ' + bloque + '?')) return;
        // Asegurar borrador actualizado por si falla la red al guardar.
        saveSimDraftImmediate();
        const items = simState.alumnos.map(a => {
          const st = simState.items[a.id] || {};
          const presente = simItemIsPresente(st);
          return {
            alumno_id: a.id,
            asistio: presente ? 1 : 0,
            hora_registro: presente ? (st.hora_registro || paraguayNowTime()) : null,
            observacion: st.observacion || '',
          };
        });
        try {
          await api('/asistencia/sesiones', {
            method: 'POST',
            body: JSON.stringify({
              fecha,
              materia_id: Number(sim.materia_id),
              aula_id: Number(sim.aula_id),
              docente_encargado_id: Number(sim.docente_encargado_id),
              simulacro_id: Number(sim.id || simState.simulacro_id || 0),
              bloque,
              items,
            }),
          });
          simState.bloquesTomados[bloque] = true;
          simState.draftBloques[bloque] = {};
          clearSimDraftBloque(simState.simulacro_id, fecha, bloque);
          // Si el otro bloque también ya está registrado, limpiar borrador completo (incl. invitados).
          const otro = bloque === 1 ? 2 : 1;
          if (simState.bloquesTomados[otro]) {
            clearSimDraft();
          }
          resetListaAusentes();
          simState.draftRestored = false;
          updateSimDraftHint();
          if (bloque === 1 && !simState.bloquesTomados[2]) {
            const pasar = confirm('Bloque 1 guardado. \u00bfPasar a Bloque 2 ahora? (misma lista; perillas de nuevo desmarcadas; los invitados se mantienen)');
            if (pasar) {
              // Cargar borrador de Bloque 2 si existía, o lista vacía (invitados siguen en alumnos).
              setBloque(2, { skipDraftSwap: true });
              loadItemsForBloque(2);
              renderSimListaTable();
              refreshBloqueSelectOptions();
              scheduleSimDraftSave();
              alert('Listo para Bloque 2. Marcá presentes al llegar (se registra la hora) y guardá de nuevo.');
            } else {
              setBloque('', { skipDraftSwap: true });
              refreshBloqueSelectOptions();
              alert('Asistencia del Bloque 1 guardada. Para corregirla us\u00e1 Mis asistencias registradas.');
            }
          } else {
            setBloque('', { skipDraftSwap: true });
            refreshBloqueSelectOptions();
            alert('Asistencia del Bloque ' + bloque + ' guardada. Para corregirla us\u00e1 Mis asistencias registradas o pedile a un administrador.');
          }
        } catch (e) {
          // Si falla (p. ej. desconexión), el borrador local queda intacto con las horas.
          saveSimDraftImmediate();
          alert('Error al guardar: ' + e.message + '\n\nTus marcas y horas quedaron guardadas en este dispositivo. Cuando vuelva la conexión, abrí de nuevo esta lista y guardá.');
          await loadBloquesTomados();
          updateSimDraftHint();
        }
      }, { loadingText: 'Guardando...' }));
    }
    if (!simulacros.length && msg) {
      msg.textContent = 'No hay simulacros para el ' + fechaInicial
        + '. Pedile a administraci\u00f3n que cree o importe las listas con esa fecha.';
    }
    // Si hay borrador de esta fecha, preseleccionar simulacro.
    const existingDraft = loadSimDraft();
    if (!preselectId && existingDraft && String(existingDraft.fecha || '') === String(fechaInicial)
      && existingDraft.simulacro_id && sel
      && Array.from(sel.options).some(o => String(o.value) === String(existingDraft.simulacro_id))) {
      sel.value = String(existingDraft.simulacro_id);
      loadSimulacro(sel.value);
    } else if (preselectId && sel) {
      sel.value = String(preselectId);
      if (sel.value) loadSimulacro(sel.value);
    }
  }


  window.NC_ModalRestoreHandlers = Object.assign(window.NC_ModalRestoreHandlers || {}, {
    editar_sesion: async (m) => {
      if (m && m.sesionId) openEditarSesionModal(Number(m.sesionId));
    },
    alumno_asistencia: async (m) => {
      if (!m || !m.alumnoId) return;
      const list = (m.listIds && m.listIds.length)
        ? m.listIds.map(id => ({ id: Number(id) }))
        : [];
      openModalAlumno(Number(m.alumnoId), !!m.editMode, list);
    },
  });

  window.NC_Asistencia = { render, renderMaterias: renderMateriasAdmin, switchSub, openEditarSesionModal, openModalAlumno, createMultiCheckSelect };
})();