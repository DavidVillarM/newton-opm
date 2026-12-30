(async function () {
  const root = document.getElementById('opm-root');
  if (!root) return;

  // Soporta apiUrl relativo o absoluto
  const API = (String(NC_APP.apiUrl || '').startsWith('http'))
    ? String(NC_APP.apiUrl).replace(/\/$/, '')
    : (window.location.origin + String(NC_APP.apiUrl || '')).replace(/\/$/, '');

  // WP REST root (para subir fotos a la Media Library)
  const WP_API = window.location.origin + '/wp-json';

  async function api(path, opts = {}) {
    // Cache-buster para evitar respuestas viejas (caches de hosting/CDN)
    const method = (opts.method || 'GET').toUpperCase();
    let url = `${API}${path}`;
    if (method === 'GET') {
      url += (url.includes('?') ? '&' : '?') + `nc_ts=${Date.now()}`;
    }
    const headers = { ...(opts.headers || {}) };
    // Solo setear Content-Type cuando corresponde (no en GET ni en FormData)
    if (!('Content-Type' in headers) && opts.body && !(opts.body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
    }
    if (NC_APP && NC_APP.nonce) {
      headers['X-WP-Nonce'] = NC_APP.nonce;
    }

    const res = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...opts,
      headers
    });

    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
      ? await res.json().catch(() => ({}))
      : await res.text();

    if (!res.ok) {
      const msg = (data && data.message) ? data.message : (typeof data === 'string' ? data : res.statusText);
      throw new Error(msg);
    }
    if (method === 'GET' && /^\/cursos(\?|$)/.test(path) && Array.isArray(data)) {
      data.forEach(c => nombresCurso.set(String(c.id), { sigla: String(c.nombre || '').trim(), completo: c.nombre_completo || '' }));
    }
    return data;
  }

  // Nombre completo al pasar el mouse por un curso, en cualquier desplegable (lista común o con casillas).
  // Reconoce el curso por id y sigla juntos, así no toca desplegables de otras cosas.
  const nombresCurso = new Map();
  function ponerNombreCurso(elem, id, texto) {
    const c = nombresCurso.get(String(id));
    if (c && c.sigla && texto.trim().replace(/ \(inactivo\)$/, '') === c.sigla) elem.title = c.completo;
  }
  document.addEventListener('mouseover', (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    const sel = t.closest('select');
    if (sel) {
      for (const o of sel.options) ponerNombreCurso(o, o.value, o.textContent);
      return;
    }
    const fila = t.closest('.nc-multi-check-panel label');
    const casilla = fila && fila.querySelector('.nc-multi-check-item');
    if (casilla) ponerNombreCurso(fila, casilla.value, fila.textContent);
  });

  /**
   * Evita doble envío: deshabilita el botón mientras se ejecuta la acción asíncrona.
   * @param {HTMLButtonElement} button - Botón a bloquear
   * @param {() => Promise<void>} asyncFn - Función async a ejecutar (p. ej. guardar, buscar)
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

  /** Grupo Nu / N (Ingeniería): mismo criterio que en backend (token nu o n). */
  function isNuGrupoFromAulaSelect(selectEl) {
    if (!selectEl || !selectEl.value) return false;
    const opt = selectEl.options[selectEl.selectedIndex];
    const label = (opt && opt.textContent) ? String(opt.textContent) : '';
    const s = label
      .toLowerCase()
      .replace(/[áéíóúñ]/g, (c) => ({ á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ñ: 'n' }[c] || c));
    const tokens = s.split(/[^a-z0-9]+/).filter(Boolean);
    return tokens.includes('nu') || tokens.includes('n');
  }

    // ==================== SISTEMA DE PAGINACIÓN ====================
  class Paginator {
    constructor(options = {}) {
      this.itemsPerPage = options.itemsPerPage || 20;
      this.currentPage = 1;
      this.items = [];
      this.filteredItems = [];
      this.onPageChange = options.onPageChange || (() => {});
    }

    setItems(items) {
      this.items = items;
      this.filteredItems = items;
      this.currentPage = 1;
    }

    setFilteredItems(items) {
      this.filteredItems = items;
      this.currentPage = 1;
    }

    getTotalPages() {
      return Math.ceil(this.filteredItems.length / this.itemsPerPage);
    }

    getCurrentPageItems() {
      const start = (this.currentPage - 1) * this.itemsPerPage;
      const end = start + this.itemsPerPage;
      return this.filteredItems.slice(start, end);
    }

    goToPage(page) {
      const totalPages = this.getTotalPages();
      if (page < 1) page = 1;
      if (page > totalPages) page = totalPages;
      this.currentPage = page;
      this.onPageChange(page);
    }

    nextPage() {
      this.goToPage(this.currentPage + 1);
    }

    prevPage() {
      this.goToPage(this.currentPage - 1);
    }

    getPageInfo() {
      const totalPages = this.getTotalPages();
      const start = (this.currentPage - 1) * this.itemsPerPage + 1;
      const end = Math.min(start + this.itemsPerPage - 1, this.filteredItems.length);
      return {
        currentPage: this.currentPage,
        totalPages,
        totalItems: this.filteredItems.length,
        start,
        end,
        hasNext: this.currentPage < totalPages,
        hasPrev: this.currentPage > 1
      };
    }

    renderControls(containerId) {
      const container = document.getElementById(containerId);
      if (!container) return;

      const info = this.getPageInfo();
      
      if (info.totalPages <= 1) {
        container.innerHTML = '';
        return;
      }

      container.innerHTML = `
        <div class="nc-pagination">
          <div class="nc-pagination-info">
            Mostrando ${info.start} - ${info.end} de ${info.totalItems} registros
          </div>
          <div class="nc-pagination-controls">
            <button class="nc-btn secondary small" id="${containerId}_first" ${!info.hasPrev ? 'disabled' : ''}>
              « Primera
            </button>
            <button class="nc-btn secondary small" id="${containerId}_prev" ${!info.hasPrev ? 'disabled' : ''}>
              ‹ Anterior
            </button>
            <span class="nc-pagination-page">
              Página ${info.currentPage} de ${info.totalPages}
            </span>
            <button class="nc-btn secondary small" id="${containerId}_next" ${!info.hasNext ? 'disabled' : ''}>
              Siguiente ›
            </button>
            <button class="nc-btn secondary small" id="${containerId}_last" ${!info.hasNext ? 'disabled' : ''}>
              Última »
            </button>
          </div>
          <div class="nc-pagination-jump">
            <label>Ir a página:</label>
            <input type="number" id="${containerId}_jump" min="1" max="${info.totalPages}" value="${info.currentPage}" style="width:60px;padding:6px">
            <button class="nc-btn secondary small" id="${containerId}_go">Ir</button>
          </div>
        </div>
      `;

      const btnFirst = document.getElementById(`${containerId}_first`);
      const btnPrev = document.getElementById(`${containerId}_prev`);
      const btnNext = document.getElementById(`${containerId}_next`);
      const btnLast = document.getElementById(`${containerId}_last`);
      const btnGo = document.getElementById(`${containerId}_go`);
      const inputJump = document.getElementById(`${containerId}_jump`);

      if (btnFirst) btnFirst.onclick = () => this.goToPage(1);
      if (btnPrev) btnPrev.onclick = () => this.prevPage();
      if (btnNext) btnNext.onclick = () => this.nextPage();
      if (btnLast) btnLast.onclick = () => this.goToPage(info.totalPages);
      if (btnGo) btnGo.onclick = () => {
        const page = parseInt(inputJump.value);
        if (!isNaN(page)) this.goToPage(page);
      };
      if (inputJump) {
        inputJump.onkeypress = (e) => {
          if (e.key === 'Enter') {
            const page = parseInt(inputJump.value);
            if (!isNaN(page)) this.goToPage(page);
          }
        };
      }
    }
  }
  
  
    // ==================== SISTEMA DE SELECCIÓN MÚLTIPLE ====================
  class BulkSelector {
    constructor(options = {}) {
      this.selectedIds = new Set();
      this.onSelectionChange = options.onSelectionChange || (() => {});
    }

    toggleItem(id) {
      if (this.selectedIds.has(id)) {
        this.selectedIds.delete(id);
      } else {
        this.selectedIds.add(id);
      }
      this.onSelectionChange(this.getSelectedIds());
    }

    selectAll(ids) {
      ids.forEach(id => this.selectedIds.add(id));
      this.onSelectionChange(this.getSelectedIds());
    }

    deselectAll() {
      this.selectedIds.clear();
      this.onSelectionChange(this.getSelectedIds());
    }

    toggleAll(ids) {
      // Verificar si todos los IDs de la página actual están seleccionados
      const allCurrentSelected = ids.every(id => this.selectedIds.has(id));
      
      if (allCurrentSelected) {
        // Si todos están seleccionados, deseleccionar solo los de esta página
        ids.forEach(id => this.selectedIds.delete(id));
      } else {
        // Si no todos están seleccionados, seleccionar solo los de esta página
        // Primero deseleccionar todos los que no están en esta página
        const idsSet = new Set(ids);
        const toRemove = [];
        this.selectedIds.forEach(id => {
          if (!idsSet.has(id)) {
            toRemove.push(id);
          }
        });
        toRemove.forEach(id => this.selectedIds.delete(id));
        // Luego seleccionar todos los de esta página
        ids.forEach(id => this.selectedIds.add(id));
      }
      this.onSelectionChange(this.getSelectedIds());
    }

    isSelected(id) {
      return this.selectedIds.has(id);
    }

    isAllSelected(ids) {
      return ids.every(id => this.selectedIds.has(id));
    }

    getSelectedIds() {
      return Array.from(this.selectedIds);
    }

    getCount() {
      return this.selectedIds.size;
    }

    clear() {
      this.selectedIds.clear();
      this.onSelectionChange([]);
    }

    renderActionBar(containerId, actions = []) {
      const container = document.getElementById(containerId);
      if (!container) return;

      const count = this.getCount();
      
      if (count === 0) {
        container.innerHTML = '';
        container.style.display = 'none';
        return;
      }

      container.style.display = 'block';
      container.innerHTML = `
        <div class="nc-bulk-actions">
          <div class="nc-bulk-info">
            <strong>${count}</strong> ${count === 1 ? 'elemento seleccionado' : 'elementos seleccionados'}
          </div>
          <div class="nc-bulk-buttons" id="${containerId}_buttons"></div>
          <button class="nc-btn secondary small" id="${containerId}_deselect">Deseleccionar todo</button>
        </div>
      `;

      const buttonsContainer = document.getElementById(`${containerId}_buttons`);
      actions.forEach(action => {
        const btn = document.createElement('button');
        btn.className = action.className || 'nc-btn small';
        btn.textContent = action.label;
        btn.onclick = () => action.onClick(this.getSelectedIds());
        buttonsContainer.appendChild(btn);
      });

      const btnDeselect = document.getElementById(`${containerId}_deselect`);
      if (btnDeselect) {
        btnDeselect.onclick = () => this.deselectAll();
      }
    }
  }

  // ==================== SISTEMA DE PERMISOS ====================
  class UserPermissions {
    constructor() {
      this.permissions = null;
      this.loaded = false;
    }

    async load() {
      if (this.loaded) return this.permissions;
      
      try {
        this.permissions = await api('/user/permissions');
        this.loaded = true;
        return this.permissions;
      } catch (error) {
        console.error('Error loading permissions:', error);
        this.permissions = {
          is_admin: false,
          can_view_evaluator: false,
          can_manage_students: false,
          can_manage_courses: false,
          can_manage_aulas: false,
          can_manage_facultades: false,
          can_view_reports: false
        };
        this.loaded = true;
        return this.permissions;
      }
    }

    isAdmin() {
      return this.permissions?.is_admin || false;
    }

    canViewEvaluator() {
      return this.permissions?.can_view_evaluator || false;
    }

    canManageStudents() {
      return this.permissions?.can_manage_students || false;
    }

    canManageCourses() {
      return this.permissions?.can_manage_courses || false;
    }

    canManageAulas() {
      return this.permissions?.can_manage_aulas || false;
    }

    canManageFacultades() {
      return this.permissions?.can_manage_facultades || false;
    }

    canViewReports() {
      return this.permissions?.can_view_reports || false;
    }

    /** Docentes con materias y administradores: Exámenes > Revisar exámenes. */
    canReviewExamenes() {
      return this.permissions?.can_review_examenes || false;
    }
  }

  // Función auxiliar para eliminación masiva
  async function bulkDeleteAlumnos(ids) {
    if (!ids || ids.length === 0) {
      throw new Error('No hay alumnos seleccionados');
    }

    if (!confirm(`¿Estás seguro de que deseas eliminar ${ids.length} alumno(s)? Esta acción no se puede deshacer.`)) {
      return null;
    }

    try {
      const result = await api('/alumnos/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids })
      });
      return result;
    } catch (error) {
      throw new Error('Error al eliminar alumnos: ' + error.message);
    }
  }

  // Inicializar sistema de permisos
  const userPermissions = new UserPermissions();

  // Subir foto a Media Library (requiere capacidad upload_files)
  async function uploadToMediaLibrary(file) {
    const fd = new FormData();
    fd.append('file', file, file.name);
    const upHeaders = {
      ...(NC_APP && NC_APP.nonce ? { 'X-WP-Nonce': NC_APP.nonce } : {}),
      // Opcional pero ayuda a WP a nombrar el archivo
      'Content-Disposition': `attachment; filename="${file.name}"`
    };

    const res = await fetch(`${WP_API}/wp/v2/media?nc_ts=${Date.now()}`, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: upHeaders,
      body: fd
    });
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json().catch(() => ({})) : await res.text();
    if (!res.ok) {
      const msg = (data && data.message) ? data.message : (typeof data === 'string' ? data : res.statusText);
      throw new Error(msg);
    }
    if (!data || typeof data !== 'object') return '';
    const url = data.source_url || data.url || (data.guid && data.guid.rendered) || data.link || '';
    return url ? String(url).trim() : '';
  }
  
  /**
     * Convierte HEIC/HEIF a JPEG en el navegador (fotos de iPhone). Si no es HEIC, devuelve el mismo archivo.
     */
    async function ensureFotoFileForUpload(file) {
      if (!file) return file;
      const isHeic = file.type === 'image/heic' || file.type === 'image/heif' ||
        /\.(heic|heif)$/i.test(file.name || '');
      if (!isHeic || typeof window.heic2any !== 'function') return file;
      try {
        const result = await window.heic2any({ blob: file, toType: 'image/jpeg', quality: 0.92 });
        const blob = Array.isArray(result) ? result[0] : result;
        const name = (file.name || 'foto.jpg').replace(/\.(heic|heif)$/i, '.jpg');
        return new File([blob], name, { type: 'image/jpeg', lastModified: Date.now() });
      } catch (e) {
        console.warn('Conversión HEIC fallida:', e);
        return file;
      }
    }

    /**
     * Sube una foto de alumno (acepta JPG, PNG, GIF, WEBP o HEIC; HEIC se convierte a JPEG antes de subir).
     */
    async function uploadAlumnoFoto(alumnoId, file) {
      if (!alumnoId || !file) {
        throw new Error('ID de alumno y archivo son requeridos');
      }
      file = await ensureFotoFileForUpload(file);
      const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'];
      if (!allowedTypes.includes(file.type)) {
        throw new Error('Tipo de archivo no permitido. Usa JPG, PNG, GIF, WEBP o HEIC.');
      }
    
      const maxSize = 5 * 1024 * 1024; // 5MB
      if (file.size > maxSize) {
        throw new Error('El archivo es demasiado grande. Máximo 5MB.');
      }
    
      // Crear FormData con el campo correcto
      const formData = new FormData();
      formData.append('foto', file); // ⚠️ IMPORTANTE: campo 'foto', no 'file'
    
      const url = `${API}/alumnos/${alumnoId}/foto`;
      
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'X-WP-Nonce': NC_APP.nonce
          // NO incluir Content-Type, el browser lo configura automáticamente
        },
        body: formData
      });
    
      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json')
        ? await res.json().catch(() => ({}))
        : await res.text();
    
      if (!res.ok) {
        const msg = (data && data.message) 
          ? data.message 
          : (typeof data === 'string' ? data : res.statusText);
        throw new Error(msg);
      }
    
      // Retornar la URL de la foto
      return data.foto_url || '';
    }
    
    
    // Helpers UI
      let loadingOverlay = null;
      function ensureLoadingOverlay() {
        if (loadingOverlay) return;
        if (!document.getElementById('nc-loader-styles')) {
          const style = document.createElement('style');
          style.id = 'nc-loader-styles';
          style.textContent = `
            #opm-root.nc-loading .nc-wrap { visibility: hidden; }
            .nc-loading-overlay { position: fixed; inset: 0; background: var(--opm-bg, #F6F8FC); display: flex; align-items: center; justify-content: center; z-index: 99998; }
            body.opm-theme-dark .nc-loading-overlay .typewriter { --paper: #1E293B; --text: #64748B; --key: #F8FAFC; }
            .nc-loading-overlay .typewriter { --blue: #5C86FF; --blue-dark: #275EFE; --key: #fff; --paper: #EEF0FD; --text: #D3D4EC; --tool: #FBC56C; --duration: 3s; position: relative; animation: nc-bounce05 var(--duration) linear infinite; }
            .nc-loading-overlay .typewriter .slide { width: 92px; height: 20px; border-radius: 3px; margin-left: 14px; transform: translateX(14px); background: linear-gradient(var(--blue), var(--blue-dark)); animation: nc-slide05 var(--duration) ease infinite; }
            .nc-loading-overlay .typewriter .slide:before, .nc-loading-overlay .typewriter .slide:after, .nc-loading-overlay .typewriter .slide i:before { content: ""; position: absolute; background: var(--tool); }
            .nc-loading-overlay .typewriter .slide:before { width: 2px; height: 8px; top: 6px; left: 100%; }
            .nc-loading-overlay .typewriter .slide:after { left: 94px; top: 3px; height: 14px; width: 6px; border-radius: 3px; }
            .nc-loading-overlay .typewriter .slide i { display: block; position: absolute; right: 100%; width: 6px; height: 4px; top: 4px; background: var(--tool); }
            .nc-loading-overlay .typewriter .slide i:before { right: 100%; top: -2px; width: 4px; border-radius: 2px; height: 14px; }
            .nc-loading-overlay .typewriter .paper { position: absolute; left: 24px; top: -26px; width: 40px; height: 46px; border-radius: 5px; background: var(--paper); transform: translateY(46px); animation: nc-paper05 var(--duration) linear infinite; }
            .nc-loading-overlay .typewriter .paper:before { content: ""; position: absolute; left: 6px; right: 6px; top: 7px; border-radius: 2px; height: 4px; transform: scaleY(0.8); background: var(--text); box-shadow: 0 12px 0 var(--text), 0 24px 0 var(--text), 0 36px 0 var(--text); }
            .nc-loading-overlay .typewriter .keyboard { width: 120px; height: 56px; margin-top: -10px; z-index: 1; position: relative; }
            .nc-loading-overlay .typewriter .keyboard:before, .nc-loading-overlay .typewriter .keyboard:after { content: ""; position: absolute; }
            .nc-loading-overlay .typewriter .keyboard:before { top: 0; left: 0; right: 0; bottom: 0; border-radius: 7px; background: linear-gradient(135deg, var(--blue), var(--blue-dark)); transform: perspective(10px) rotateX(2deg); transform-origin: 50% 100%; }
            .nc-loading-overlay .typewriter .keyboard:after { left: 2px; top: 25px; width: 11px; height: 4px; border-radius: 2px; box-shadow: 15px 0 0 var(--key), 30px 0 0 var(--key), 45px 0 0 var(--key), 60px 0 0 var(--key), 75px 0 0 var(--key), 90px 0 0 var(--key), 22px 10px 0 var(--key), 37px 10px 0 var(--key), 52px 10px 0 var(--key), 60px 10px 0 var(--key), 68px 10px 0 var(--key), 83px 10px 0 var(--key); animation: nc-keyboard05 var(--duration) linear infinite; }
            @keyframes nc-bounce05 { 85%, 92%, 100% { transform: translateY(0); } 89% { transform: translateY(-4px); } 95% { transform: translateY(2px); } }
            @keyframes nc-slide05 { 5% { transform: translateX(14px); } 15%, 30% { transform: translateX(6px); } 40%, 55% { transform: translateX(0); } 65%, 70% { transform: translateX(-4px); } 80%, 89% { transform: translateX(-12px); } 100% { transform: translateX(14px); } }
            @keyframes nc-paper05 { 5% { transform: translateY(46px); } 20%, 30% { transform: translateY(34px); } 40%, 55% { transform: translateY(22px); } 65%, 70% { transform: translateY(10px); } 80%, 85% { transform: translateY(0); } 92%, 100% { transform: translateY(46px); } }
            @keyframes nc-keyboard05 { 5%, 12%, 21%, 30%, 39%, 48%, 57%, 66%, 75%, 84% { box-shadow: 15px 0 0 var(--key), 30px 0 0 var(--key), 45px 0 0 var(--key), 60px 0 0 var(--key), 75px 0 0 var(--key), 90px 0 0 var(--key), 22px 10px 0 var(--key), 37px 10px 0 var(--key), 52px 10px 0 var(--key), 60px 10px 0 var(--key), 68px 10px 0 var(--key), 83px 10px 0 var(--key); } 9% { box-shadow: 15px 2px 0 var(--key), 30px 0 0 var(--key), 45px 0 0 var(--key), 60px 0 0 var(--key), 75px 0 0 var(--key), 90px 0 0 var(--key), 22px 10px 0 var(--key), 37px 10px 0 var(--key), 52px 10px 0 var(--key), 60px 10px 0 var(--key), 68px 10px 0 var(--key), 83px 10px 0 var(--key); } 18% { box-shadow: 15px 0 0 var(--key), 30px 0 0 var(--key), 45px 0 0 var(--key), 60px 2px 0 var(--key), 75px 0 0 var(--key), 90px 0 0 var(--key), 22px 10px 0 var(--key), 37px 10px 0 var(--key), 52px 10px 0 var(--key), 60px 10px 0 var(--key), 68px 10px 0 var(--key), 83px 10px 0 var(--key); } 27% { box-shadow: 15px 0 0 var(--key), 30px 0 0 var(--key), 45px 0 0 var(--key), 60px 0 0 var(--key), 75px 0 0 var(--key), 90px 0 0 var(--key), 22px 12px 0 var(--key), 37px 10px 0 var(--key), 52px 10px 0 var(--key), 60px 10px 0 var(--key), 68px 10px 0 var(--key), 83px 10px 0 var(--key); } 36% { box-shadow: 15px 0 0 var(--key), 30px 0 0 var(--key), 45px 0 0 var(--key), 60px 0 0 var(--key), 75px 0 0 var(--key), 90px 0 0 var(--key), 22px 10px 0 var(--key), 37px 10px 0 var(--key), 52px 12px 0 var(--key), 60px 12px 0 var(--key), 68px 12px 0 var(--key), 83px 10px 0 var(--key); } 45% { box-shadow: 15px 0 0 var(--key), 30px 0 0 var(--key), 45px 0 0 var(--key), 60px 0 0 var(--key), 75px 0 0 var(--key), 90px 2px 0 var(--key), 22px 10px 0 var(--key), 37px 10px 0 var(--key), 52px 10px 0 var(--key), 60px 10px 0 var(--key), 68px 10px 0 var(--key), 83px 10px 0 var(--key); } 54% { box-shadow: 15px 0 0 var(--key), 30px 2px 0 var(--key), 45px 0 0 var(--key), 60px 0 0 var(--key), 75px 0 0 var(--key), 90px 0 0 var(--key), 22px 10px 0 var(--key), 37px 10px 0 var(--key), 52px 10px 0 var(--key), 60px 10px 0 var(--key), 68px 10px 0 var(--key), 83px 10px 0 var(--key); } 63% { box-shadow: 15px 0 0 var(--key), 30px 0 0 var(--key), 45px 0 0 var(--key), 60px 0 0 var(--key), 75px 0 0 var(--key), 90px 0 0 var(--key), 22px 10px 0 var(--key), 37px 10px 0 var(--key), 52px 10px 0 var(--key), 60px 10px 0 var(--key), 68px 10px 0 var(--key), 83px 12px 0 var(--key); } 72% { box-shadow: 15px 0 0 var(--key), 30px 0 0 var(--key), 45px 2px 0 var(--key), 60px 0 0 var(--key), 75px 0 0 var(--key), 90px 0 0 var(--key), 22px 10px 0 var(--key), 37px 10px 0 var(--key), 52px 10px 0 var(--key), 60px 10px 0 var(--key), 68px 10px 0 var(--key), 83px 10px 0 var(--key); } 81% { box-shadow: 15px 0 0 var(--key), 30px 0 0 var(--key), 45px 0 0 var(--key), 60px 0 0 var(--key), 75px 0 0 var(--key), 90px 0 0 var(--key), 22px 10px 0 var(--key), 37px 12px 0 var(--key), 52px 10px 0 var(--key), 60px 10px 0 var(--key), 68px 10px 0 var(--key), 83px 10px 0 var(--key); } }
          `;
          document.head.appendChild(style);
        }
        loadingOverlay = document.createElement('div');
        loadingOverlay.className = 'nc-loading-overlay';
        loadingOverlay.setAttribute('aria-hidden', 'true');
        loadingOverlay.innerHTML = '<div class="typewriter"><div class="slide"><i></i></div><div class="paper"></div><div class="keyboard"></div></div>';
        document.body.appendChild(loadingOverlay);
      }
      function setLoading(state) {
        if (state) {
          ensureLoadingOverlay();
          if (loadingOverlay) loadingOverlay.style.display = 'flex';
          root.classList.add('nc-loading');
        } else {
          if (loadingOverlay) loadingOverlay.style.display = 'none';
          root.classList.remove('nc-loading');
        }
      }
    
      function toast(msg, type = 'ok') {
        let t = document.getElementById('nc-toast');
        if (!t) {
          t = document.createElement('div');
          t.id = 'nc-toast';
          t.style.cssText = 'position:fixed;top:20px;right:20px;background:#2c3e50;color:#fff;padding:12px 16px;border-radius:6px;box-shadow:0 4px 6px rgba(0,0,0,0.3);z-index:9999;min-width:200px;transition:opacity 0.3s;';
          document.body.appendChild(t);
        }
        t.style.background = type === 'err' ? '#e74c3c' : '#27ae60';
        t.textContent = msg;
        t.style.display = 'block';
        t.style.opacity = '1';
        setTimeout(() => { t.style.opacity = '0'; t.style.display = 'none'; }, 3000);
      }
    
      function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text || '';
        return div.innerHTML;
      }
    
    /**
     * Abre modal para recortar imagen
     * @param {File} file - Archivo de imagen original
     * @param {Function} onCropped - Callback que recibe el archivo recortado
     */
    
    

  // Helpers UI
  function el(tag, attrs = {}, html = '') {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') n.className = v;
      else if (k === 'style') n.setAttribute('style', v);
      else n.setAttribute(k, v);
    }
    if (html) n.innerHTML = html;
    return n;
  }


  // Escape values intended for HTML attributes (src/href/value).
  // A previous build referenced `escapeAttr` but it was missing, causing runtime errors.
  function escapeAttr(s) {
    return escapeHtml(s).replaceAll('"', '&quot;').replaceAll('`', '&#096;');
  }

  // Normaliza URLs de imagen (acepta absoluta, //, o relativa /...)
  function normalizeFotoUrl(url) {
    const u = String(url || '').trim();
    if (!u) return '';
    if (u.startsWith('//')) return window.location.protocol + u;
    if (u.startsWith('/')) return window.location.origin + u;
    return u;
  }


  // Modal simple (sin dependencias)
  function openModal(title, bodyNode, actions = []) {
    const back = el('div', { class: 'nc-modal-backdrop', role: 'dialog', 'aria-modal': 'true' });
    const modal = el('div', { class: 'nc-modal' });
    const header = el('div', { class: 'nc-modal-h' }, `
      <strong>${escapeHtml(title)}</strong>
    `);
    const closeBtn = el('button', { class: 'nc-modal-x', 'aria-label': 'Cerrar' }, '×');
    header.appendChild(closeBtn);

    const body = el('div', { class: 'nc-modal-b' });
    body.appendChild(bodyNode);

    const footer = el('div', { class: 'nc-modal-f' });
    const modalApi = {
      close: () => {
        if (window.NC_AppState) window.NC_AppState.clearModal();
        back.remove();
      },
    };
    closeBtn.onclick = () => modalApi.close();
    actions.forEach((a) => {
      if (!a) return;
      // Accept either DOM Nodes or simple config objects.
      if (a instanceof Node) {
        footer.appendChild(a);
        return;
      }
      if (typeof a === 'object') {
        const baseClass = 'nc-btn';
        const additionalClass = a.className || '';
        const fullClass = additionalClass ? `${baseClass} ${additionalClass}` : baseClass;
        const btn = el('button', { class: fullClass }, a.label || 'OK');
        if (a.type) btn.type = a.type;
        if (a.disabled) btn.disabled = true;
        if (typeof a.onClick === 'function') {
          const fn = a.onClick;
          const opts = a.loadingText != null ? { loadingText: a.loadingText } : {};
          btn.onclick = withButtonLock(btn, () => fn(modalApi), opts);
        }
        footer.appendChild(btn);
      }
    });

    modal.appendChild(header);
    modal.appendChild(body);
    if (actions.length) modal.appendChild(footer);
    back.appendChild(modal);
    document.body.appendChild(back);
    back.addEventListener('click', (ev) => {
      if (ev.target === back) modalApi.close();
    });
    return modalApi;
  }

  function trackModal(payload) {
    if (window.NC_AppState && payload) window.NC_AppState.setModal(payload);
  }

  function alumnoDisplay(r) {
    const n = (r && (r.nombres || r.nombre)) || '';
    const a = (r && r.apellidos) || '';
    return `${n}${a ? ' ' + a : ''}`.trim();
  }

  async function openAlumnoEditModal(alumno, onSaved) {
    trackModal({ type: 'alumno_edit', alumnoId: Number(alumno.id) });
    await loadBase(true);

    setLoading(true);
    let data = alumno;
    try {
      data = await api('/alumnos/' + alumno.id);
    } catch (e) {
      toast('No se pudo cargar los datos del alumno.', 'err');
      setLoading(false);
      return;
    }
    setLoading(false);

    const body = el('div', {});
    body.innerHTML = `
      <div class="nc-row">
        <div class="nc-field"><label>Nombres *</label><input id="m_nombres" /></div>
        <div class="nc-field"><label>Apellidos *</label><input id="m_apellidos" /></div>
        <div class="nc-field"><label>CI *</label><input id="m_ci" /></div>
      </div>
      <div class="nc-row" style="margin-top:10px;align-items:flex-start">
        <div class="nc-field" style="flex:2">
          <label>Foto (opcional)</label>
          <input id="m_foto_url" placeholder="Pegá una URL o subí una foto" />
          <div style="margin-top:8px">
            <input id="m_foto_file" type="file" accept="image/*,.heic,.heif" />
          </div>
        </div>
        <div class="nc-field" style="flex:1;min-width:180px">
          <label>Vista previa</label>
          <div id="m_foto_box" class="nc-photo">
            <span class="nc-badge">SIN FOTO</span>
          </div>
        </div>
      </div>
      <div class="nc-row" style="margin-top:10px">
        <div class="nc-field"><label>Curso</label><select id="m_curso">${cursosOptions(true)}</select></div>
        <div class="nc-field"><label>Grupo</label><select id="m_aula">${aulasOptions(true)}</select></div>
        <div class="nc-field"><label>Subgrupo (opcional)</label><input id="m_subgrupo" placeholder="Ej: 1, 2, 3, A, B, C" /></div>
      </div>
      <div class="nc-row" style="margin-top:10px">
        <div class="nc-field"><label>Facultad</label><select id="m_facultad">${facultadesOptions(true)}</select></div>
        <div class="nc-field"><label>Carrera</label><select id="m_carrera"><option value="">(Sin carrera)</option></select></div>
      </div>
      <div class="nc-row" style="margin-top:10px" id="m_materias_cass_row">
        <div class="nc-field" style="flex:1;min-width:100%">
          <label>Materias inscritas (CASS)</label>
          <div id="m_materias_cass" style="display:flex;flex-wrap:wrap;gap:8px;margin-top:4px"></div>
        </div>
      </div>
    `;

    // Prefill con datos frescos de la API (incl. foto_url)
    body.querySelector('#m_nombres').value = data.nombres || data.nombre || '';
    body.querySelector('#m_apellidos').value = data.apellidos || '';
    body.querySelector('#m_ci').value = data.ci || '';
    body.querySelector('#m_foto_url').value = data.foto_url || '';
    body.querySelector('#m_curso').value = String(data.curso_id || '');
    body.querySelector('#m_aula').value = String(data.aula_id || '');
    const mSubgrupo = body.querySelector('#m_subgrupo');
    if (mSubgrupo) mSubgrupo.value = data.subgrupo != null ? String(data.subgrupo) : '';
    body.querySelector('#m_facultad').value = String(data.facultad_id || '');

    function renderFotoPreview(url) {
      const box = body.querySelector('#m_foto_box');
      if (!box) return;
      const nurl = normalizeFotoUrl(url || '');
      if (!nurl) {
        box.innerHTML = `<span class="nc-badge">SIN FOTO</span>`;
        return;
      }
      box.innerHTML = `<img src="${escapeAttr(nurl)}" alt="Foto" />`;
    }
    renderFotoPreview(data.foto_url || '');

    body.querySelector('#m_foto_url').addEventListener('input', (e) => {
      renderFotoPreview(e.target.value.trim());
    });
      
      // ✅ Abrir cropper antes de subir
      /*openImageCropper(file, async (croppedFile) => {
        *setLoading(true);
        *try {
         * const url = await uploadAlumnoFoto(data.id, croppedFile);
          *body.querySelector('#m_foto_url').value = url;
        *  renderFotoPreview(url);
        *  toast('Foto recortada y actualizada correctamente.');
        *} catch (err) {
        *  toast('ERROR al subir foto: ' + err.message, 'err');
        *  e.target.value = '';
        *} finally {
        *  setLoading(false);
        *}
      *});*/

    async function refreshCarrerasSel() {
      const fid = body.querySelector('#m_facultad').value;
      const cid = data.carrera_id || '';
      let opts = `<option value="">(Sin carrera)</option>`;
      if (fid) {
        const carreras = await loadCarreras(fid);
        opts += carreras.map(c => `<option value="${c.id}">${escapeHtml(c.nombre)}</option>`).join('');
      }
      body.querySelector('#m_carrera').innerHTML = opts;
      body.querySelector('#m_carrera').value = String(cid || '');
    }
    body.querySelector('#m_facultad').addEventListener('change', async () => {
      data.carrera_id = null;
      await refreshCarrerasSel();
    });
    await refreshCarrerasSel();

    const alumnoId = data.id;
    let materiasCassIds = [];
    try {
      const matRes = await api('/materias?activo=1');
      const materiasList = (matRes && matRes.items) ? matRes.items : [];
      let inscritasRes = { materia_ids: [] };
      try {
        inscritasRes = await api('/asistencia/alumnos/' + alumnoId + '/materias');
      } catch (_) {}
      materiasCassIds = inscritasRes.materia_ids || [];
      const cassDiv = body.querySelector('#m_materias_cass');
      if (cassDiv && materiasList.length) {
        cassDiv.innerHTML = materiasList.map(m => {
          const checked = (materiasCassIds || []).indexOf(m.id) !== -1;
          return `<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer"><input type="checkbox" data-materia-id="${m.id}" ${checked ? 'checked' : ''} />${escapeHtml(m.nombre)}</label>`;
        }).join('');
      }
    } catch (_) {}

    // Guardar el ID del alumno para usarlo en el event listener

    const btnCancel = el('button', { class: 'nc-btn secondary' }, 'Cancelar');
    const btnSave = el('button', { class: 'nc-btn primary' }, 'Guardar');

    const modal = openModal('Editar alumno', body, [btnCancel, btnSave]);
    
    // Asegurar que el event listener del file input esté activo después de abrir el modal
    setTimeout(() => {
      const fotoFileInput = body.querySelector('#m_foto_file');
      if (fotoFileInput && !fotoFileInput.hasAttribute('data-listener-added')) {
        fotoFileInput.setAttribute('data-listener-added', 'true');
        fotoFileInput.addEventListener('change', async (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) {
            e.target.value = '';
            return;
          }

          setLoading(true);
          try {
            const url = await uploadAlumnoFoto(alumnoId, file);
            const fotoUrlInput = body.querySelector('#m_foto_url');
            if (fotoUrlInput) {
              fotoUrlInput.value = url;
            }
            renderFotoPreview(url);
            toast('Foto actualizada correctamente.');
          } catch (err) {
            console.error('Error al subir foto:', err);
            toast('ERROR al subir foto: ' + err.message, 'err');
            e.target.value = '';
          } finally {
            setLoading(false);
          }
        });
      }
    }, 100);
    btnCancel.onclick = () => modal.close();
    btnSave.onclick = withButtonLock(btnSave, async () => {
      const fotoInput = body.querySelector('#m_foto_url');
      const fotoVal = (fotoInput && fotoInput.value) ? String(fotoInput.value).trim() : '';
      const subgrupoVal = body.querySelector('#m_subgrupo') ? body.querySelector('#m_subgrupo').value.trim() : '';
      const payload = {
        nombres: body.querySelector('#m_nombres').value.trim(),
        apellidos: body.querySelector('#m_apellidos').value.trim(),
        ci: body.querySelector('#m_ci').value.trim(),
        foto_url: fotoVal || null,
        curso_id: Number(body.querySelector('#m_curso').value || 0) || null,
        aula_id: Number(body.querySelector('#m_aula').value || 0) || null,
        facultad_id: Number(body.querySelector('#m_facultad').value || 0) || null,
        carrera_id: Number(body.querySelector('#m_carrera').value || 0) || null,
      };
      if (subgrupoVal !== '' || body.querySelector('#m_subgrupo')) payload.subgrupo = subgrupoVal || null;

      if (!payload.nombres || !payload.apellidos || !payload.ci) {
        toast('Nombres, apellidos y CI son obligatorios.', 'err');
        return;
      }

      setLoading(true);
      try {
        await api('/alumnos/' + data.id, { method: 'PUT', body: JSON.stringify(payload) });
        const cassCheckboxes = body.querySelectorAll('#m_materias_cass input[type="checkbox"][data-materia-id]');
        const materiaIdsFromForm = cassCheckboxes
          ? Array.from(cassCheckboxes).filter(cb => cb.checked).map(cb => Number(cb.getAttribute('data-materia-id')))
          : [];
        let materiaIds = materiaIdsFromForm;
        // El PUT ya autoinscribe (p. ej. grupo Nu/N). Si volvemos a POST solo lo del formulario,
        // pisamos la DB con checkboxes viejos. Unimos con lo que devolvió el servidor solo para Nu/N.
        const aulaSel = body.querySelector('#m_aula');
        if (isNuGrupoFromAulaSelect(aulaSel)) {
          try {
            const after = await api('/asistencia/alumnos/' + data.id + '/materias');
            const serverIds = (after && Array.isArray(after.materia_ids)) ? after.materia_ids.map(Number) : [];
            materiaIds = [...new Set([...materiaIdsFromForm, ...serverIds].filter((id) => Number.isFinite(id) && id > 0))];
          } catch (_) {}
        }
        try {
          await api('/asistencia/alumnos/' + data.id + '/materias', { method: 'POST', body: JSON.stringify({ materia_ids: materiaIds }) });
        } catch (_) {}
        toast('Alumno actualizado.');
        modal.close();
        if (onSaved) onSaved();
      } catch (e) {
        toast('ERROR: ' + e.message, 'err');
      } finally {
        setLoading(false);
      }
    });
  }

  async function openAlumnoViewModal(alumno, navOptions) {
      trackModal({
        type: 'alumno_view',
        alumnoId: Number(alumno.id),
        index: navOptions && typeof navOptions.index === 'number' ? navOptions.index : -1,
        listIds: (navOptions && navOptions.list) ? navOptions.list.map(r => Number(r.id)).filter(Boolean) : [],
      });
      setLoading(true);
      let data = alumno;
      try {
        data = await api('/alumnos/' + alumno.id);
      } catch (e) {
        toast('No se pudo cargar el alumno.', 'err');
        setLoading(false);
        return;
      }
      setLoading(false);
      const body = el('div');
      const fotoUrl = normalizeFotoUrl(data.foto_url || '');
      const list = (navOptions && navOptions.list) || [];
      const idx = (navOptions && typeof navOptions.index === 'number') ? navOptions.index : -1;
      const hasNav = list.length > 1 && idx >= 0 && idx < list.length;
      const navHtml = hasNav ? `
        <div class="nc-row" style="align-items:center;justify-content:space-between;margin-bottom:14px;padding:10px;background:#f5f5f5;border-radius:8px;flex-wrap:wrap;gap:8px">
          <button type="button" class="nc-btn secondary small" id="nc_nav_prev" ${idx <= 0 ? 'disabled' : ''}>‹ Anterior</button>
          <span style="font-size:13px;font-weight:600">Estudiante ${idx + 1} de ${list.length}</span>
          <button type="button" class="nc-btn secondary small" id="nc_nav_next" ${idx >= list.length - 1 ? 'disabled' : ''}>Siguiente ›</button>
        </div>
      ` : '';
      body.innerHTML = `
        ${navHtml}
        <div class="nc-row" style="align-items:flex-start;gap:14px">
          <div style="min-width:140px">
            <div style="font-size:12px;color:#555;margin-bottom:6px">Foto</div>
            ${fotoUrl ? `<img class="nc-photo" src="${escapeAttr(fotoUrl)}" alt="Foto" />` : '<div class="nc-photo-missing">SIN FOTO</div>'}
          </div>
          <div style="flex:1;min-width:280px">
            <div style="font-size:18px;font-weight:700;margin-bottom:6px">${escapeHtml(alumnoDisplay(data) || 'Alumno')}</div>
            <div class="nc-mini">CI: <b>${escapeHtml(data.ci || '')}</b></div>
            <div class="nc-mini">Curso: <b>${escapeHtml(data.curso_nombre || '')}</b></div>
            <div class="nc-mini">Grupo: <b>${escapeHtml(data.grupo_nombre || data.aula_nombre || '')}</b></div>
            <div class="nc-mini">Facultad: <b>${escapeHtml(data.facultad_nombre || '')}</b></div>
            <div class="nc-mini">Carrera: <b>${escapeHtml(data.carrera_nombre || '')}</b></div>
          </div>
        </div>
    
        <hr style="margin:16px 0;">
    
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <h4 style="margin:0;">Historial de conductas</h4>
          <div style="font-size:12px;opacity:.7;">(más reciente arriba)</div>
        </div>

        <div class="nc-row" style="margin-top:10px;align-items:flex-end;flex-wrap:wrap;">
          <div class="nc-field">
            <label>Desde</label>
            <input id="nc_h_from" type="date" />
          </div>
          <div class="nc-field">
            <label>Hasta</label>
            <input id="nc_h_to" type="date" />
          </div>
          <div class="nc-field">
            <label>Tipo</label>
            <select id="nc_h_tipo">
              <option value="" selected>Todos</option>
              <option value="individual">Individual</option>
              <option value="grupal">Grupal</option>
            </select>
          </div>
          ${userPermissions.isAdmin() ? `
          <div class="nc-field" style="flex:2;min-width:220px">
            <label>Registró (usuario)</label>
            <input id="nc_h_eval" placeholder="Ej: David" />
          </div>
          ` : ''}
          <button class="nc-btn" id="nc_h_btn">Buscar</button>
          <button class="nc-btn secondary" id="nc_h_clear">Limpiar</button>
          ${userPermissions.isAdmin() ? `<button class="nc-btn secondary" id="nc_h_csv">Exportar CSV</button>
          <button class="nc-btn secondary" id="nc_h_pdf">Exportar PDF</button>` : ''}
        </div>

        <div id="nc_historial_conducta" style="margin-top:10px;max-height:220px;overflow:auto;">
          <div style="opacity:.7;">Cargando historial...</div>
        </div>
        <div style="margin-top:14px">
          <h4 style="margin:0 0 8px">Progreso de conducta</h4>
          <div id="nc_chart_conducta" style="height:180px;background:#fafafa;border-radius:10px;padding:8px"></div>
        </div>
      `;
    
      const modalActions = [];
      if (userPermissions.canManageStudents()) {
        modalActions.push(
          { label: 'Editar', className: 'nc-btn', onClick: (m) => { m.close(); openAlumnoEditModal(data); } },
          { label: 'Eliminar', className: 'nc-btn danger', onClick: async (m) => {
            if (!confirm('¿Eliminar a ' + (alumnoDisplay(data) || 'este alumno') + '? Esta acción no se puede deshacer.')) return;
            setLoading(true);
            try {
              await api('/alumnos/' + data.id, { method: 'DELETE' });
              toast('Alumno eliminado.');
              m.close();
              openTab('alumnos');
            } catch (e) {
              toast('ERROR: ' + e.message, 'err');
            } finally {
              setLoading(false);
            }
          }}
        );
      }
      modalActions.push(
        { label: 'Registrar conducta', className: 'nc-btn', onClick: () => { openConductaAlumnoModal(data); } },
        { label: 'Cerrar', className: 'secondary', onClick: (m) => m.close() }
      );
      const modal = openModal('Alumno', body, modalActions);
      if (hasNav) {
        const prevBtn = body.querySelector('#nc_nav_prev');
        const nextBtn = body.querySelector('#nc_nav_next');
        if (prevBtn) prevBtn.onclick = () => { modal.close(); openAlumnoViewModal(list[idx - 1], { list, index: idx - 1 }); };
        if (nextBtn) nextBtn.onclick = () => { modal.close(); openAlumnoViewModal(list[idx + 1], { list, index: idx + 1 }); };
      }
      const alumnoIdForHistorial = data.id;
      // cargar historial dentro del modal
      (function(){
      const run = () => {
        const from = document.getElementById('nc_h_from')?.value || '';
        const to = document.getElementById('nc_h_to')?.value || '';
        const tipo = document.getElementById('nc_h_tipo')?.value || '';
        const evaluador = document.getElementById('nc_h_eval')?.value?.trim() || '';
        loadConductaHistorial(alumnoIdForHistorial, { from, to, tipo, evaluador }, (rows) => {
          renderConductaLineChart(document.getElementById('nc_chart_conducta'), rows);
        });
      };
      const btn = document.getElementById('nc_h_btn');
      const clr = document.getElementById('nc_h_clear');
      if (btn) btn.onclick = run;
      if (clr) clr.onclick = () => {
        const f = document.getElementById('nc_h_from'); if (f) f.value = '';
        const t = document.getElementById('nc_h_to'); if (t) t.value = '';
        const tp = document.getElementById('nc_h_tipo'); if (tp) tp.value = '';
        const e = document.getElementById('nc_h_eval'); if (e) e.value = '';
        run();
      };
      const csvBtn = document.getElementById('nc_h_csv');
      const pdfBtn = document.getElementById('nc_h_pdf');

      async function doExport(fmt) {
        const from = document.getElementById('nc_h_from')?.value || '';
        const to = document.getElementById('nc_h_to')?.value || '';
        const tipo = document.getElementById('nc_h_tipo')?.value || '';
        const evaluador = (document.getElementById('nc_h_eval')?.value || '').trim();

        const qs = new URLSearchParams();
        if (from) qs.set('from', from);
        if (to) qs.set('to', to);
        if (tipo && tipo !== 'todos') qs.set('tipo', tipo);
        if (evaluador) qs.set('evaluador', evaluador);
        qs.set('format', fmt === 'csv' ? 'csv' : 'html');

        setLoading(true);
        try {
          const url = `${API}/alumnos/${alumnoIdForHistorial}/conducta/export?${qs.toString()}&nc_ts=${Date.now()}`;
          const res = await fetch(url, { credentials: 'same-origin', headers: NC_APP.nonce ? { 'X-WP-Nonce': NC_APP.nonce } : {} });
          if (!res.ok) throw new Error(res.statusText || 'Error al exportar');
          const ct = res.headers.get('content-type') || '';
          const raw = await res.text();
          if (fmt === 'csv') {
            const blob = new Blob([raw], { type: 'text/csv;charset=utf-8' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            const stamp = new Date().toISOString().slice(0,19).replace(/[:T]/g,'-');
            a.download = `conducta_${stamp}.csv`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 5000);
          } else {
            const w = window.open('', '_blank');
            if (!w) throw new Error('Bloqueado por el navegador. Permití popups para exportar PDF.');
            w.document.open();
            w.document.write(ct.includes('html') ? raw : '<pre>' + escapeHtml(raw) + '</pre>');
            w.document.close();
            w.focus();
          }
        } catch (e) {
          toast('ERROR: ' + e.message, 'err');
        } finally {
          setLoading(false);
        }
      }

      if (csvBtn) csvBtn.onclick = () => doExport('csv');
      if (pdfBtn) pdfBtn.onclick = () => doExport('html');

      const ev = document.getElementById('nc_h_eval');
      if (ev) ev.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
      run();
    })();
    
      return modal;
    }
    
  async function loadConductaHistorial(alumnoId, filters = {}, onData) {
      const cont = document.getElementById('nc_historial_conducta');
      if (!cont) return;
    
      cont.innerHTML = `<div style="opacity:.7;">Cargando...</div>`;
    
      try {
        const qs = new URLSearchParams();
        if (filters.from) qs.set('from', filters.from);
        if (filters.to) qs.set('to', filters.to);
        if (filters.tipo) qs.set('tipo', filters.tipo);
        if (filters.evaluador) qs.set('evaluador', filters.evaluador);
        const url = `/alumnos/${alumnoId}/conducta` + (qs.toString() ? `?${qs}` : '');
        const data = await api(url);
    
        if (!Array.isArray(data) || data.length === 0) {
          cont.innerHTML = `<div style="opacity:.7;">Sin registros.</div>`;
          if (typeof onData === 'function') onData([]);
          return;
        }
        if (typeof onData === 'function') onData(data);
    
        const currentUserId = (NC_APP && NC_APP.currentUserId != null) ? Number(NC_APP.currentUserId) : null;
        cont.innerHTML = data.map(r => {
          const evalName = r.evaluador_nombre
            ? r.evaluador_nombre
            : (r.evaluador_user_id ? `ID ${r.evaluador_user_id}` : '—');
          const canEdit = currentUserId != null && Number(r.evaluador_user_id) === currentUserId;
          const obsG = r.observacion_general ? `<div><b>Obs. general:</b> ${escapeHtml(r.observacion_general)}</div>` : '';
          const obsI = r.observacion_item ? `<div><b>Obs. alumno:</b> ${escapeHtml(r.observacion_item)}</div>` : '';
          const editBtn = canEdit ? `<button type="button" class="nc-btn secondary nc-edit-conducta" style="margin-left:auto;font-size:12px;padding:4px 10px;" 
            data-item-id="${r.item_id != null ? r.item_id : ''}" 
            data-legacy-id="${r.item_id == null ? (r.evaluacion_id || '') : ''}" 
            data-fecha="${escapeHtml(r.fecha || '')}" 
            data-obs="${escapeHtml((r.observacion_item || '').replace(/"/g, '&quot;'))}" 
            data-score-resp-acad="${r.responsabilidad_academica ?? 0}"
            data-score-resp-conv="${r.respeto_convivencia ?? 0}"
            data-score-part-act="${r.participacion_actitud ?? 0}"
            data-score-autocont="${r.autocontrol_disciplina ?? 0}"
            data-score-auton-comp="${r.autonomia_compromiso ?? 0}"
            data-score-pres-ord="${r.presentacion_orden ?? 0}">Editar</button>` : '';
          return `
            <div class="nc-conducta-card" style="padding:10px;border:1px solid #eee;border-radius:10px;margin-bottom:10px;">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <div>
                    <b>${escapeHtml(r.fecha || '')}</b> 
                    ${userPermissions.canViewEvaluator() ? `<span style="opacity:.7;"> — ${escapeHtml(evalName)}</span>` : ''}
                  </div>
                ${(() => {
                  const t = (r.tipo || '').toUpperCase();
                  const badge = t ? t : ((Number(r.items_count||0) > 1) ? 'GRUPAL' : 'INDIVIDUAL');
                  return `<span class="nc-pill" style="padding:2px 8px;font-size:11px">${escapeHtml(badge)}</span>`;
                })()}
                ${editBtn}
              </div>
              ${obsG}
              ${obsI}
              <div style="margin-top:6px;opacity:.85;font-size:12px;">
                Resp.Acad.: <b>${r.responsabilidad_academica ?? 0}</b> · Respeto/Conv.: <b>${r.respeto_convivencia ?? 0}</b> · Part.Act.: <b>${r.participacion_actitud ?? 0}</b>
                · Autocont.: <b>${r.autocontrol_disciplina ?? 0}</b> · Auton.Comp.: <b>${r.autonomia_compromiso ?? 0}</b> · Pres.Orden: <b>${r.presentacion_orden ?? 0}</b>
              </div>
            </div>
          `;
        }).join('');
        cont.querySelectorAll('.nc-edit-conducta').forEach(btn => {
          btn.onclick = () => {
            const itemId = btn.getAttribute('data-item-id');
            const legacyId = btn.getAttribute('data-legacy-id');
            const fecha = btn.getAttribute('data-fecha') || '';
            const obs = (btn.getAttribute('data-obs') || '').replace(/&quot;/g, '"');
            const scores = {
              responsabilidad_academica: Number(btn.getAttribute('data-score-resp-acad') || 0),
              respeto_convivencia: Number(btn.getAttribute('data-score-resp-conv') || 0),
              participacion_actitud: Number(btn.getAttribute('data-score-part-act') || 0),
              autocontrol_disciplina: Number(btn.getAttribute('data-score-autocont') || 0),
              autonomia_compromiso: Number(btn.getAttribute('data-score-auton-comp') || 0),
              presentacion_orden: Number(btn.getAttribute('data-score-pres-ord') || 0)
            };
            openEditConductaModal({ itemId: itemId || null, legacyId: legacyId || null, fecha, observacion_item: obs, scores }, () => loadConductaHistorial(alumnoId));
          };
        });
      } catch (e) {
        console.error(e);
        cont.innerHTML = `<div style="color:#b00;">Error al cargar historial.</div>`;
      }
    }


    
    
  function openEditConductaModal(recordData, onSuccess) {
      const body = el('div');
      const fechaVal = recordData.fecha || new Date().toISOString().slice(0, 10);
      body.innerHTML = `
        <div class="nc-row">
          <div class="nc-field">
            <label>Fecha</label>
            <input id="nc_edit_fecha" type="date" value="${escapeHtml(fechaVal)}" />
          </div>
          <div class="nc-field" style="flex:2;">
            <label>Observación (opcional)</label>
            <input id="nc_edit_obs" type="text" placeholder="Ej: Interrumpió varias veces..." />
          </div>
        </div>
        <div class="nc-row" style="margin-top:10px;flex-wrap:wrap;">
          ${scoreSelect('responsabilidad_academica','Responsabilidad Académica')}
          ${scoreSelect('respeto_convivencia','Respeto y Convivencia')}
          ${scoreSelect('participacion_actitud','Participación y Actitud en Clase')}
          ${scoreSelect('autocontrol_disciplina','Autocontrol y Disciplina')}
          ${scoreSelect('autonomia_compromiso','Autonomía y Compromiso Personal')}
          ${scoreSelect('presentacion_orden','Presentación y Orden')}
        </div>
        <div style="margin-top:8px;font-size:12px;opacity:.7;">0 = Inaceptable, 5 = Excelente</div>
      `;
      const modal = openModal('Editar registro de conducta', body, [
        { label: 'Cancelar', className: 'secondary', onClick: (m) => m.close() },
        {
          label: 'Guardar',
          className: 'primary',
          onClick: async (m) => {
            const scores = {
              responsabilidad_academica: +document.getElementById('nc_s_responsabilidad_academica').value,
              respeto_convivencia: +document.getElementById('nc_s_respeto_convivencia').value,
              participacion_actitud: +document.getElementById('nc_s_participacion_actitud').value,
              autocontrol_disciplina: +document.getElementById('nc_s_autocontrol_disciplina').value,
              autonomia_compromiso: +document.getElementById('nc_s_autonomia_compromiso').value,
              presentacion_orden: +document.getElementById('nc_s_presentacion_orden').value,
            };
            const payload = { fecha: document.getElementById('nc_edit_fecha').value, observacion_item: document.getElementById('nc_edit_obs').value || '', scores };
            const url = recordData.itemId ? `/conducta-items/${recordData.itemId}` : `/conducta-legacy/${recordData.legacyId}`;
            setLoading(true);
            try {
              await api(url, { method: 'PATCH', body: JSON.stringify(payload) });
              toast('Registro actualizado.');
              m.close();
              if (typeof onSuccess === 'function') onSuccess();
            } catch (e) {
              toast('Error: ' + e.message, 'err');
            } finally {
              setLoading(false);
            }
          },
        },
      ]);
      // Establecer valores después de que el modal esté completamente renderizado
      setTimeout(() => {
        const obsEl = document.getElementById('nc_edit_obs');
        if (obsEl) {
          obsEl.value = recordData.observacion_item || '';
        }
        const scores = recordData.scores || {};
        ['responsabilidad_academica','respeto_convivencia','participacion_actitud','autocontrol_disciplina','autonomia_compromiso','presentacion_orden'].forEach(k => {
          const sel = document.getElementById('nc_s_' + k);
          if (sel) {
            const val = scores[k];
            if (val !== undefined && val !== null) {
              const numVal = Number(val);
              if (!isNaN(numVal) && numVal >= 0 && numVal <= 5) {
                sel.value = String(numVal);
              }
            }
          }
        });
      }, 100);
    }

  function openConductaAlumnoModal(alumno) {
      const body = el('div');
      const today = new Date().toISOString().slice(0, 10);
    
      body.innerHTML = `
        <div style="opacity:.85;margin-bottom:10px;">
          Alumno: <b>${escapeHtml(alumnoDisplay(alumno))}</b>
        </div>
    
        <div class="nc-row">
          <div class="nc-field">
            <label>Fecha</label>
            <input id="nc_c_fecha" type="date" value="${today}" />
          </div>
          <div class="nc-field" style="flex:2;">
            <label>Observación (opcional)</label>
            <input id="nc_c_obs" type="text" placeholder="Ej: Interrumpió varias veces..." />
          </div>
        </div>
    
        <div class="nc-row" style="margin-top:10px;flex-wrap:wrap;">
          ${scoreSelect('responsabilidad_academica','Responsabilidad Académica')}
          ${scoreSelect('respeto_convivencia','Respeto y Convivencia')}
          ${scoreSelect('participacion_actitud','Participación y Actitud en Clase')}
          ${scoreSelect('autocontrol_disciplina','Autocontrol y Disciplina')}
          ${scoreSelect('autonomia_compromiso','Autonomía y Compromiso Personal')}
          ${scoreSelect('presentacion_orden','Presentación y Orden')}
        </div>
    
        <div style="margin-top:8px;font-size:12px;opacity:.7;">
          0 = Inaceptable, 5 = Excelente
        </div>
      `;
    
      const modal = openModal('Registrar conducta', body, [
        { label: 'Cancelar', className: 'secondary', onClick: (m) => m.close() },
        {
          label: 'Guardar',
          className: 'primary',
          loadingText: 'Guardando...',
          onClick: async (m) => {
            const payload = {
              fecha: document.getElementById('nc_c_fecha').value,
              observacion_item: document.getElementById('nc_c_obs').value || '',
              curso_id: alumno.curso_id || null,
              aula_id: alumno.aula_id || null,
              scores: {
                responsabilidad_academica: +document.getElementById('nc_s_responsabilidad_academica').value,
                respeto_convivencia: +document.getElementById('nc_s_respeto_convivencia').value,
                participacion_actitud: +document.getElementById('nc_s_participacion_actitud').value,
                autocontrol_disciplina: +document.getElementById('nc_s_autocontrol_disciplina').value,
                autonomia_compromiso: +document.getElementById('nc_s_autonomia_compromiso').value,
                presentacion_orden: +document.getElementById('nc_s_presentacion_orden').value,
              }
            };
    
            setLoading(true);
                try {
                  await api(`/alumnos/${alumno.id}/conducta`, {
                    method: 'POST',
                    body: JSON.stringify(payload)
                  });
                  toast('Conducta registrada.');
                  m.close();
                  (function(){
      const run = () => {
        const from = document.getElementById('nc_h_from')?.value || '';
        const to = document.getElementById('nc_h_to')?.value || '';
        const tipo = document.getElementById('nc_h_tipo')?.value || '';
        const evaluador = document.getElementById('nc_h_eval')?.value?.trim() || '';
        loadConductaHistorial(alumno.id, { from, to, tipo, evaluador });
      };
      const btn = document.getElementById('nc_h_btn');
      const clr = document.getElementById('nc_h_clear');
      if (btn) btn.onclick = run;
      if (clr) clr.onclick = () => {
        const f = document.getElementById('nc_h_from'); if (f) f.value = '';
        const t = document.getElementById('nc_h_to'); if (t) t.value = '';
        const tp = document.getElementById('nc_h_tipo'); if (tp) tp.value = '';
        const e = document.getElementById('nc_h_eval'); if (e) e.value = '';
        run();
      };
      const ev = document.getElementById('nc_h_eval');
      if (ev) ev.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
      run();
    })();
                } catch (e) {
                  console.error(e);
                  alert(e.message || 'Error al registrar conducta.');
                } finally {
                  setLoading(false);
                }

          }
        }
      ]);
    
      return modal;
    }
    
  // Opciones de conducta: 5 = excelente, 0 = inaceptable
  const CONDUCTA_OPCIONES = [
    { value: 0, label: '0 - Inaceptable' },
    { value: 1, label: '1' },
    { value: 2, label: '2' },
    { value: 3, label: '3' },
    { value: 4, label: '4' },
    { value: 5, label: '5 - Excelente' },
  ];

  function scoreSelect(key, label) {
      const opts = CONDUCTA_OPCIONES.map(o => `<option value="${o.value}" ${o.value === 0 ? 'selected' : ''}>${escapeHtml(o.label)}</option>`).join('');
      return `
        <div class="nc-field" style="min-width:180px;flex:1;">
          <label>${label}</label>
          <select id="nc_s_${key}">
            ${opts}
          </select>
        </div>
      `;
    }

  function renderConductaLineChart(container, rows) {
    if (!container || !Array.isArray(rows) || rows.length === 0) {
      if (container) container.innerHTML = '<div class="opm-empty" style="padding:20px;text-align:center">Sin datos para graficar</div>';
      return;
    }
    const pad = { top: 10, right: 10, bottom: 28, left: 32 };
    const w = Math.max(200, (container.offsetWidth || 280) - pad.left - pad.right);
    const h = Math.max(120, (container.offsetHeight || 180) - pad.top - pad.bottom);
    const sorted = [...rows].sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
    const dates = sorted.map(r => r.fecha || '');
    const avg = (r) => {
      const h = Number(r.responsabilidad_academica ?? 0), i = Number(r.respeto_convivencia ?? 0), m = Number(r.participacion_actitud ?? 0);
      const v = Number(r.autocontrol_disciplina ?? 0), d = Number(r.autonomia_compromiso ?? 0), p = Number(r.presentacion_orden ?? 0);
      return (h + i + m + v + d + p) / 6;
    };
    const values = sorted.map(avg);
    const minY = 0, maxY = 5;
    const xScale = (i) => pad.left + (dates.length > 1 ? (i / (dates.length - 1)) * w : 0);
    const yScale = (v) => pad.top + h - (Number(v) / (maxY - minY)) * h;
    const pathD = values.map((v, i) => (i === 0 ? 'M' : 'L') + xScale(i).toFixed(1) + ',' + yScale(v).toFixed(1)).join(' ');
    const labels = dates.map((d, i) => `<text x="${xScale(i)}" y="${h + pad.bottom - 6}" font-size="10" fill="var(--opm-muted)" text-anchor="middle">${(d || '').slice(5)}</text>`).join('');
    const yTicks = [0, 1, 2, 3, 4, 5].map(v => `<line x1="${pad.left}" y1="${yScale(v)}" x2="${pad.left + w}" y2="${yScale(v)}" stroke="var(--opm-border)" stroke-width="1"/>`);
    container.innerHTML = `<svg width="100%" height="100%" viewBox="0 0 ${pad.left + w + pad.right} ${pad.top + h + pad.bottom}" preserveAspectRatio="xMidYMid meet">
      ${yTicks.join('')}
      <path d="${pathD}" fill="none" stroke="var(--opm-blue)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      ${labels}
      <text x="${pad.left - 8}" y="${pad.top + h/2}" font-size="10" fill="var(--opm-muted)" text-anchor="middle" transform="rotate(-90 ${pad.left - 8} ${pad.top + h/2})">Promedio 0-5</text>
    </svg>`;
  }

  // State
  let cursos = [];
  let aulas = [];
  let facultades = [];
  // carreras cacheadas: { [facultad_id]: carreras[] }
  let carrerasByFac = {};
  let baseLoaded = false;

  // -------- Layout base (OPM shell)
  document.body.classList.add('opm-app-page');

  function applyWpHeaderOffset() {
    const candidates = [
      '.elementor-location-header',
      '#masthead',
      '.site-header',
      'header.site-header',
      '.main-header-bar',
      '#header',
      'header[role="banner"]',
    ];
    let h = 70;
    for (const sel of candidates) {
      const node = document.querySelector(sel);
      if (!node) continue;
      const r = node.getBoundingClientRect();
      if (r.height > 20 && r.bottom > 0) {
        h = Math.max(48, Math.round(r.bottom));
        break;
      }
    }
    const adminbar = document.getElementById('wpadminbar');
    if (adminbar) {
      const ab = adminbar.getBoundingClientRect();
      if (ab.height > 0 && h < ab.bottom) h = Math.round(ab.bottom);
    }
    document.documentElement.style.setProperty('--opm-wp-header-h', h + 'px');
  }
  applyWpHeaderOffset();
  window.addEventListener('resize', applyWpHeaderOffset);
  window.addEventListener('scroll', applyWpHeaderOffset, { passive: true });

  const opmIcons = {
    dashboard: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="5" rx="1.5"/><rect x="13" y="10" width="8" height="11" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/></svg>',
    conducta: '<svg viewBox="0 0 24 24"><path d="M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4Z"/><path d="M4 20a8 8 0 0 1 16 0"/></svg>',
    asistencia: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/><path d="m8 15 2 2 5-5"/></svg>',
    puntajes: '<svg viewBox="0 0 24 24"><path d="M4 19V5"/><path d="M4 19h16"/><path d="M8 16v-6"/><path d="M12 16V8"/><path d="M16 16v-9"/></svg>',
    reportes: '<svg viewBox="0 0 24 24"><path d="M7 3h8l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M15 3v5h5"/><path d="M9 13h6M9 17h6"/></svg>',
    pdp: '<svg viewBox="0 0 24 24"><path d="M12 3 5 6.5V12c0 4 2.8 7 7 8.5 4.2-1.5 7-4.5 7-8.5V6.5Z"/><path d="m8.5 12 2.2 2.2 4.8-5"/></svg>',
    admin: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a7.7 7.7 0 0 0 .1-1.9l2-1.2-2-3.4-2.3.5a7.4 7.4 0 0 0-1.6-1L15 4h-4l-.6 2.5a7.4 7.4 0 0 0-1.6 1L6.5 7l-2 3.4 2 1.2a7.7 7.7 0 0 0 .1 1.9l-2 1.2 2 3.4 2.3-.5a7.4 7.4 0 0 0 1.6 1L11 22h4l.6-2.5a7.4 7.4 0 0 0 1.6-1l2.3.5 2-3.4Z"/></svg>',
    search: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    bell: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12 3a6 6 0 00-6 6v2.7L4 16h16l-2-4.3V9a6 6 0 00-6-6zm0 18a2.2 2.2 0 01-2.2-2h4.4A2.2 2.2 0 0112 21z"/></svg>',
    menu: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><rect x="4" y="6" width="16" height="2" rx="1"/><rect x="4" y="11" width="16" height="2" rx="1"/><rect x="4" y="16" width="16" height="2" rx="1"/></svg>',
    chevron: '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>',
  };

  let headerSearchPending = '';
  const opmUser = (typeof NC_APP !== 'undefined' && NC_APP) ? NC_APP : {};
  const opmDisplayName = String(opmUser.displayName || '').trim();
  const opmHelloName = opmDisplayName.split(/\s+/)[0] || 'usuario';
  const opmRoleLabel = String(opmUser.roleLabel || '').trim() || '';
  const opmAvatarUrl = String(opmUser.avatarUrl || '').trim();
  const opmInitial = (opmHelloName.charAt(0) || 'U').toUpperCase();

  function setOpmSidebarOpen(open) {
    document.body.classList.toggle('opm-sidebar-open', !!open);
  }

  const OPM_THEME_KEY = 'opm-theme';
  function getOpmTheme() {
    try {
      const stored = localStorage.getItem(OPM_THEME_KEY);
      if (stored === 'dark' || stored === 'light') return stored;
    } catch (e) {}
    return 'light';
  }
  function applyOpmTheme(theme) {
    const dark = theme === 'dark';
    document.body.classList.toggle('opm-theme-dark', dark);
    const app = document.querySelector('.opm-app');
    if (app) app.setAttribute('data-theme', dark ? 'dark' : 'light');
    const btn = document.getElementById('opm-theme-btn');
    if (btn) {
      btn.setAttribute('aria-label', dark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro');
      btn.setAttribute('title', dark ? 'Modo claro' : 'Modo oscuro');
    }
  }
  function setOpmTheme(theme) {
    try { localStorage.setItem(OPM_THEME_KEY, theme); } catch (e) {}
    applyOpmTheme(theme);
  }
  applyOpmTheme(getOpmTheme());

  root.innerHTML = '';
  const wrap = el('div', { class: 'opm-app nc-wrap' });
  wrap.appendChild(el('div', { class: 'opm-sidebar-backdrop', id: 'opm-sidebar-backdrop' }));

  const sidebar = el('aside', { class: 'opm-sidebar', id: 'opm-sidebar' }, `
    <div class="opm-brand">
      <p class="opm-brand-title">Newton OPM</p>
      <p class="opm-brand-sub">Panel académico</p>
      <div id="nc-status"></div>
    </div>
    <nav class="opm-nav" id="opm-nav"></nav>
  `);

  const nav = sidebar.querySelector('#opm-nav');
  const tabDefs = [
    { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
    {
      id: 'conducta-main', label: 'Conducta', icon: 'conducta',
      children: [
        { label: 'Ver grupos', screen: 'grupos' },
        { label: 'Conducta individual', screen: 'listado' },
        { label: 'Conducta grupal', screen: 'conducta' },
        { label: 'Mis registros', screen: 'mis-registros' },
      ],
    },
    {
      id: 'asistencia-main', label: 'Asistencia', icon: 'asistencia',
      children: [
        { label: 'Resumen', asistenciaSub: 'dashboard' },
        { label: 'Marcar asistencia', asistenciaSub: 'marcar' },
        { label: 'Simulacro', asistenciaSub: 'simulacro' },
        { label: 'Mis asistencias', asistenciaSub: 'mis-asistencias' },
        { label: 'Reportes', asistenciaSub: 'reportes', perm: 'reportesAsis' },
        { label: 'Reporte de periodo', asistenciaSub: 'reporte-periodo', perm: 'reportesAsis' },
        { label: 'Lista de alumnos', asistenciaSub: 'lista-alumnos' },
      ],
    },
    {
      id: 'puntajes-main', label: 'Exámenes', icon: 'puntajes',
      children: [
        { label: 'Crear examen', examenesSub: 'crear', perm: 'admin' },
        { label: 'Medicina (importar)', examenesSub: 'medicina', perm: 'admin' },
        { label: 'Cargar puntajes', examenesSub: 'cargar', perm: 'admin' },
        { label: 'Ver puntajes', examenesSub: 'ver', perm: 'admin' },
        { label: 'Revisar exámenes', examenesSub: 'revisar', perm: 'revision' },
        { label: 'Borrar exámenes', examenesSub: 'borrar', perm: 'webAdmin' },
      ],
    },
    { id: 'resultados-main', label: 'Resultados', icon: 'puntajes' },
    { id: 'calendario-main', label: 'Calendario', icon: 'asistencia' },
    { id: 'perfil-main', label: 'Mi perfil', icon: 'conducta' },
    {
      id: 'reportes-main', label: 'Reportes', icon: 'reportes',
      children: [
        { label: 'Reportes por fecha', screen: 'reportes-fecha' },
        { label: 'Listado por grupo', screen: 'lista-grupos' },
        { label: 'Reporte general', screen: 'reportes' },
      ],
    },
    {
      id: 'pdp-main', label: 'Becas PDP', icon: 'pdp',
      children: [
        { label: 'Seguimiento', pdpSub: 'seguimiento', perm: 'admin' },
        { label: 'Alertas', pdpSub: 'alertas', perm: 'admin' },
        { label: 'Cortes', pdpSub: 'cortes', perm: 'admin' },
        { label: 'Planes', pdpSub: 'planes', perm: 'admin' },
        { label: 'Cuentas Google', pdpSub: 'cuentas', perm: 'admin' },
      ],
    },
    {
      id: 'admin-main', label: 'Administrador', icon: 'admin',
      children: [
        { label: 'Asignación masiva', screen: 'asignacion-masiva', perm: 'students' },
        { label: 'Nuevo alumno', screen: 'nuevo', perm: 'students' },
        { label: 'Importar alumnos', screen: 'importar', perm: 'students' },
        { label: 'Año de cursada', screen: 'cursadas', perm: 'admin' },
        { label: 'Cursos', screen: 'cursos', perm: 'courses' },
        { label: 'Grupos', screen: 'aulas', perm: 'aulas' },
        { label: 'Facultades / Carreras', screen: 'facultades', perm: 'facultades' },
        { label: 'Materias', screen: 'materias', perm: 'admin' },
        { label: 'Docentes', screen: 'docentes', perm: 'students' },
      ],
    },
  ];

  function childNavOpts(parentId, child) {
    const opts = {};
    if (child.screen) opts.screen = child.screen;
    if (child.asistenciaSub) opts.asistenciaSub = child.asistenciaSub;
    if (child.examenesSub) opts.examenesSub = child.examenesSub;
    if (child.pdpSub) opts.pdpSub = child.pdpSub;
    return opts;
  }

  function firstVisibleChild(groupEl) {
    if (!groupEl) return null;
    return [...groupEl.querySelectorAll('.opm-nav-subitem')].find(x => x.style.display !== 'none') || null;
  }

  const tabBtns = [];
  tabDefs.forEach(t => {
    const group = el('div', { class: 'opm-nav-group', 'data-tab': t.id });
    const hasChildren = Array.isArray(t.children) && t.children.length > 0;
    const b = el('button', { class: 'opm-nav-item', 'data-tab': t.id, type: 'button' },
      `<span class="opm-nav-icon">${opmIcons[t.icon] || ''}</span><span>${t.label}</span>${hasChildren ? '<span class="opm-nav-caret"></span>' : ''}`);
    b.onclick = () => {
      const mobile = window.matchMedia('(max-width: 980px)').matches;
      if (hasChildren) {
        const alreadyOpen = group.dataset.open === '1';
        if (alreadyOpen) {
          if (mobile) setOpmSidebarOpen(false);
          return;
        }
        document.querySelectorAll('.opm-nav-group').forEach(g => {
          g.dataset.open = (g === group) ? '1' : '0';
        });
        const childBtn = firstVisibleChild(group);
        const child = t.children.find(c => {
          if (!childBtn) return false;
          if (c.screen && childBtn.dataset.screen === c.screen) return true;
          if (c.asistenciaSub && childBtn.dataset.asisSub === c.asistenciaSub) return true;
          if (c.examenesSub && childBtn.dataset.examSub === c.examenesSub) return true;
          if (c.pdpSub && childBtn.dataset.pdpSub === c.pdpSub) return true;
          return false;
        }) || t.children[0];
        openTab(t.id, child ? childNavOpts(t.id, child) : {});
        return;
      }
      openTab(t.id);
      if (mobile) setOpmSidebarOpen(false);
    };
    group.appendChild(b);
    tabBtns.push(b);

    if (hasChildren) {
      const sub = el('div', { class: 'opm-nav-sub' });
      t.children.forEach(child => {
        const sb = el('button', {
          class: 'opm-nav-subitem',
          type: 'button',
          'data-parent': t.id,
        }, child.label);
        if (child.screen) sb.dataset.screen = child.screen;
        if (child.asistenciaSub) sb.dataset.asisSub = child.asistenciaSub;
        if (child.examenesSub) sb.dataset.examSub = child.examenesSub;
        if (child.pdpSub) sb.dataset.pdpSub = child.pdpSub;
        if (child.perm) sb.dataset.perm = child.perm;
        sb.onclick = (ev) => {
          ev.stopPropagation();
          openTab(t.id, childNavOpts(t.id, child));
          if (window.matchMedia('(max-width: 980px)').matches) setOpmSidebarOpen(false);
        };
        sub.appendChild(sb);
      });
      group.appendChild(sub);
    }
    nav.appendChild(group);
  });

  const main = el('main', { class: 'opm-main' });
  const header = el('header', { class: 'opm-header' }, `
    <button type="button" class="opm-burger" id="opm-burger" aria-label="Abrir menú"><span class="opm-burger-bars" aria-hidden="true"></span></button>
    <form class="opm-search" id="opm-search-form" role="search">
      ${opmIcons.search}
      <input type="search" id="opm-global-search" placeholder="Buscar estudiantes, materias, grupos o reportes..." autocomplete="off" />
    </form>
    <div class="opm-header-actions">
      <button type="button" class="opm-icon-btn" id="opm-theme-btn" aria-label="Cambiar a modo oscuro" title="Modo oscuro"><span class="opm-theme-icon" aria-hidden="true"></span></button>
      <div class="opm-notif-wrap" id="opm-notif-wrap">
        <button type="button" class="opm-icon-btn" id="opm-notif-btn" aria-label="Notificaciones"><span class="opm-bell-icon" aria-hidden="true"></span></button>
        <div class="opm-notif-panel">No hay notificaciones nuevas.</div>
      </div>
      <a class="opm-user" id="opm-user-link" href="#" title="Mi perfil">
        ${opmAvatarUrl
          ? `<img src="${escapeAttr(opmAvatarUrl)}" alt="" />`
          : `<span class="opm-avatar-fallback">${escapeHtml(opmInitial)}</span>`}
        <div class="opm-user-meta">
          <span class="opm-user-hello">Hola, ${escapeHtml(opmHelloName)}</span>
          ${opmRoleLabel ? `<span class="opm-user-role">${escapeHtml(opmRoleLabel)}</span>` : ''}
        </div>
      </a>
    </div>
  `);

  const content = el('section', { class: 'opm-content' });
  const view = el('div', { id: 'nc-view' });
  content.appendChild(el('div', { id: 'nc-toast' }));
  content.appendChild(view);
  main.appendChild(header);
  main.appendChild(content);
  wrap.appendChild(sidebar);
  wrap.appendChild(main);
  root.appendChild(wrap);
  applyOpmTheme(getOpmTheme());

  const themeBtn = header.querySelector('#opm-theme-btn');
  if (themeBtn) {
    themeBtn.onclick = (e) => {
      e.stopPropagation();
      setOpmTheme(getOpmTheme() === 'dark' ? 'light' : 'dark');
    };
  }

  const burger = header.querySelector('#opm-burger');
  const backdrop = wrap.querySelector('#opm-sidebar-backdrop');
  if (burger) burger.onclick = () => {
    if (window.matchMedia('(max-width: 980px)').matches) {
      setOpmSidebarOpen(!document.body.classList.contains('opm-sidebar-open'));
    } else {
      document.body.classList.toggle('opm-sidebar-collapsed');
    }
  };
  if (backdrop) backdrop.onclick = () => setOpmSidebarOpen(false);

  const notifWrap = header.querySelector('#opm-notif-wrap');
  const notifBtn = header.querySelector('#opm-notif-btn');
  if (notifBtn && notifWrap) {
    notifBtn.onclick = (e) => {
      e.stopPropagation();
      notifWrap.classList.toggle('is-open');
    };
    document.addEventListener('click', () => notifWrap.classList.remove('is-open'));
  }

  const userLink = header.querySelector('#opm-user-link');
  if (userLink) userLink.onclick = (e) => { e.preventDefault(); openTab('perfil-main'); };

  const searchForm = header.querySelector('#opm-search-form');
  if (searchForm) {
    searchForm.onsubmit = (e) => {
      e.preventDefault();
      const q = (header.querySelector('#opm-global-search') || {}).value || '';
      headerSearchPending = q.trim();
      navigateScreen('listado');
    };
  }

  (async function() {
    await userPermissions.load();
    const tabsToHide = [];
    if (!userPermissions.canViewReports()) tabsToHide.push('reportes-main');
    if (!userPermissions.isAdmin() && !userPermissions.canReviewExamenes()) tabsToHide.push('puntajes-main');
    if (!userPermissions.isAdmin()) tabsToHide.push('pdp-main');
    if (!userPermissions.isAdmin() && !(userPermissions.permissions && userPermissions.permissions.is_docente_or_oficina)) tabsToHide.push('resultados-main');
    // Administradores: entran a su perfil desde su nombre, arriba a la derecha.
    if (userPermissions.isAdmin()) tabsToHide.push('perfil-main');
    if (!userPermissions.canManageStudents() && !userPermissions.canManageCourses() && !userPermissions.canManageAulas() && !userPermissions.canManageFacultades()) {
      tabsToHide.push('admin-main');
    }
    document.querySelectorAll('.opm-nav-group').forEach(g => {
      if (tabsToHide.includes(g.dataset.tab)) g.style.display = 'none';
    });
    document.querySelectorAll('.opm-nav-subitem').forEach(item => {
      const perm = item.dataset.perm;
      if (!perm) return;
      let hide = false;
      if (perm === 'admin') hide = !userPermissions.isAdmin();
      if (perm === 'webAdmin') hide = !(userPermissions.permissions && userPermissions.permissions.is_web_admin);
      if (perm === 'reportesAsis') hide = !(userPermissions.permissions && userPermissions.permissions.can_view_reportes_asistencia);
      if (perm === 'students') hide = !userPermissions.canManageStudents();
      if (perm === 'courses') hide = !userPermissions.canManageCourses();
      if (perm === 'aulas') hide = !userPermissions.canManageAulas();
      if (perm === 'facultades') hide = !userPermissions.canManageFacultades();
      if (perm === 'revision') hide = !userPermissions.canReviewExamenes();
      if (hide) item.style.display = 'none';
    });
    actualizarPendientesRevision();
  })();

  /** Cantidad de pedidos de cambio pendientes junto a "Revisar exámenes" (menú y acción rápida). */
  async function actualizarPendientesRevision() {
    if (!userPermissions.canReviewExamenes()) return;
    let n = 0;
    try {
      const r = await api('/revision/resumen');
      n = Number(r && r.pendientes) || 0;
    } catch (e) { return; }
    const txt = 'Revisar exámenes' + (n > 0 ? ' (' + n + ')' : '');
    document.querySelectorAll('.opm-nav-subitem[data-exam-sub="revisar"]').forEach(b => { b.textContent = txt; });
    const q = document.querySelector('#nc_dash_go_revisar span');
    if (q) q.textContent = txt;
  }
  window.NC_actualizarPendientesRevision = actualizarPendientesRevision;

  /** Perfil de un docente por enlace (.../opm/#docente-12), p. ej. desde la tabla de Materias. */
  function docenteIdFromHash() {
    const m = /^#docente-(\d+)$/.exec(window.location.hash);
    return m ? Number(m[1]) : 0;
  }

  function setActiveTab(id, extras = {}) {
    extras = extras || {};
    // Al salir del perfil abierto por enlace, quitar el # para que recargar no vuelva a él.
    if (!extras.docenteId && docenteIdFromHash()) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    document.querySelectorAll('.opm-nav-group').forEach(g => {
      const isCurrent = g.dataset.tab === id;
      const hasSub = !!g.querySelector('.opm-nav-sub');
      g.dataset.open = (isCurrent && hasSub) ? '1' : '0';
    });
    tabBtns.forEach(b => {
      const group = b.closest('.opm-nav-group');
      const hasSub = group && group.querySelector('.opm-nav-sub');
      b.dataset.active = (!hasSub && b.dataset.tab === id) ? '1' : '0';
    });
    const asisSub = extras.asistenciaSub || null;
    const examSub = extras.examenesSub || null;
    const pdpSub = extras.pdpSub || null;
    const screen = extras.screen || null;
    document.querySelectorAll('.opm-nav-subitem').forEach(s => {
      let on = false;
      if (s.dataset.parent !== id) {
        s.dataset.active = '0';
        return;
      }
      if (s.dataset.screen && screen && s.dataset.screen === screen) on = true;
      if (s.dataset.asisSub && asisSub) {
        if (s.dataset.asisSub === asisSub) on = true;
        // Crear / importar / lista viven bajo Simulacro.
        if (s.dataset.asisSub === 'simulacro' && String(asisSub).indexOf('simulacro') === 0) on = true;
      }
      if (s.dataset.examSub && examSub && s.dataset.examSub === examSub) on = true;
      if (s.dataset.pdpSub && pdpSub && s.dataset.pdpSub === pdpSub) on = true;
      s.dataset.active = on ? '1' : '0';
    });
    const group = document.querySelector(`.opm-nav-group[data-tab="${id}"]`);
    if (group && group.dataset.open === '1') {
      const anyOn = [...group.querySelectorAll('.opm-nav-subitem')].some(s => s.dataset.active === '1');
      if (!anyOn) {
        const first = firstVisibleChild(group);
        if (first) first.dataset.active = '1';
      }
    }
  }

  function renderSectionHub(title, desc, actions) {
    view.innerHTML = '';
    const card = el('div', { class: 'nc-card' }, `
      <h3 style="margin:0 0 8px">${escapeHtml(title)}</h3>
      <p style="margin:0 0 14px;color:#666;font-size:13px">${escapeHtml(desc || '')}</p>
      <div id="nc-section-actions" class="nc-row nc-row-wrap" style="gap:10px"></div>
    `);
    view.appendChild(card);
    const wrapActions = card.querySelector('#nc-section-actions');
    (actions || []).forEach(a => {
      if (a && a.visible === false) return;
      const btn = el('button', { class: 'nc-btn secondary' }, a.label || 'Abrir');
      btn.onclick = () => {
        if (typeof a.onClick === 'function') a.onClick();
      };
      wrapActions.appendChild(btn);
    });
  }

  // ---------- Loaders
  async function loadBase(force = false) {
    if (baseLoaded && !force) return;
    setLoading(true);
    try {
      cursos = await api('/cursos');
      aulas = await api('/aulas');
      // facultades/carreras solo para pantallas que lo necesiten, pero lo precargamos
      facultades = await api('/facultades');
      carrerasByFac = {};
      baseLoaded = true;
    } finally {
      setLoading(false);
    }
  }

  async function loadCarreras(facultad_id) {
    const fid = Number(facultad_id || 0);
    if (!fid) return [];
    if (carrerasByFac[fid]) return carrerasByFac[fid];
    const rows = await api(`/carreras?facultad_id=${encodeURIComponent(fid)}`);
    carrerasByFac[fid] = rows || [];
    return carrerasByFac[fid];
  }

  function cursosOptions(includeAll = false, selected = '', lista = cursos) {
    const opts = [];
    if (includeAll) opts.push(`<option value="">Todos</option>`);
    if (!includeAll) opts.push(`<option value="">(Sin curso)</option>`);
    for (const c of lista) {
      const sel = String(c.id) === String(selected) ? 'selected' : '';
      opts.push(`<option value="${c.id}" ${sel}>${escapeHtml(c.nombre)}</option>`);
    }
    return opts.join('');
  }

  function aulasOptions(includeAll = false, selected = '') {
    const opts = [];
    if (includeAll) opts.push(`<option value="">Todos</option>`);
    if (!includeAll) opts.push(`<option value="">(Sin grupo)</option>`);
    for (const a of aulas) {
      const sel = String(a.id) === String(selected) ? 'selected' : '';
      opts.push(`<option value="${a.id}" ${sel}>${escapeHtml(a.nombre)}</option>`);
    }
    return opts.join('');
  }

  function facultadesOptions(includeAll = false, selected = '') {
    const opts = [];
    if (includeAll) opts.push(`<option value="">Todas</option>`);
    if (!includeAll) opts.push(`<option value="">(Sin facultad)</option>`);
    for (const f of facultades) {
      const sel = String(f.id) === String(selected) ? 'selected' : '';
      opts.push(`<option value="${f.id}" ${sel}>${escapeHtml(f.nombre)}</option>`);
    }
    return opts.join('');
  }

  // ---------- Navegación persistente (sessionStorage vía NC_AppState)
  const SCREEN_TO_MAIN = {
    grupos: 'conducta-main',
    listado: 'conducta-main',
    alumnos: 'conducta-main',
    conducta: 'conducta-main',
    'mis-registros': 'conducta-main',
    'asignacion-masiva': 'admin-main',
    nuevo: 'admin-main',
    importar: 'admin-main',
    cursadas: 'admin-main',
    cursos: 'admin-main',
    aulas: 'admin-main',
    facultades: 'admin-main',
    materias: 'admin-main',
    docentes: 'admin-main',
    'reportes-fecha': 'reportes-main',
    'lista-grupos': 'reportes-main',
    reportes: 'reportes-main',
    asistencia: 'asistencia-main',
    puntajes: 'puntajes-main',
  };

  function runScreen(screenId) {
    const map = {
      grupos: renderGrupos,
      listado: renderListado,
      alumnos: renderListado,
      conducta: renderConducta,
      'mis-registros': renderMisRegistros,
      'asignacion-masiva': renderAsignacionMasiva,
      nuevo: renderNuevoAlumno,
      importar: renderImportarAlumnos,
      cursos: renderCursosCrud,
      cursadas: renderCursadas,
      aulas: renderAulasCrud,
      facultades: renderFacultadesCarrerasCrud,
      materias: renderMateriasAdmin,
      docentes: renderDocentes,
      'reportes-fecha': renderReportesFecha,
      'lista-grupos': renderListaGrupos,
      reportes: renderReportesFecha,
    };
    const fn = map[screenId];
    if (fn) fn();
  }

  function navigateScreen(screenId) {
    if (window.NC_AppState) window.NC_AppState.persistRoute({ screen: screenId });
    runScreen(screenId);
    const main = SCREEN_TO_MAIN[screenId];
    if (main) {
      setActiveTab(main, {
        screen: screenId,
        asistenciaSub: window.NC_AppState ? window.NC_AppState.load().asistenciaSub : null,
        examenesSub: window.NC_AppState ? window.NC_AppState.load().examenesSub : null,
      });
    }
  }

  function resolveOpenTabRoute(id, opts) {
    const legacyScreen = SCREEN_TO_MAIN[id] ? id : null;
    const mainTab = legacyScreen ? SCREEN_TO_MAIN[id] : id;
    let screen = opts.screen;
    if (screen === undefined) {
      if (legacyScreen) screen = legacyScreen;
      else if (window.NC_AppState) {
        const st = window.NC_AppState.load();
        screen = st.mainTab === mainTab ? st.screen : null;
      } else {
        screen = null;
      }
    }
    return { mainTab, screen, legacyScreen };
  }

  // ---------- Tabs router
  async function openTab(id, opts = {}) {
    opts = opts || {};
    const route = resolveOpenTabRoute(id, opts);
    const asisSub = opts.asistenciaSub !== undefined
      ? opts.asistenciaSub
      : (window.NC_AppState ? window.NC_AppState.load().asistenciaSub : null);
    const examSub = opts.examenesSub !== undefined
      ? opts.examenesSub
      : (window.NC_AppState ? window.NC_AppState.load().examenesSub : null);
    const pdpSub = opts.pdpSub !== undefined
      ? opts.pdpSub
      : (window.NC_AppState ? window.NC_AppState.load().pdpSub : null);
    setActiveTab(route.mainTab, {
      screen: route.screen,
      asistenciaSub: asisSub,
      examenesSub: examSub,
      pdpSub: pdpSub,
      docenteId: opts.docenteId,
    });
    await loadBase(false);

    if (!opts.skipPersist && window.NC_AppState) {
      const patch = { mainTab: route.mainTab, screen: route.screen };
      if (route.mainTab === 'dashboard') patch.screen = null;
      if (opts.asistenciaSub !== undefined) patch.asistenciaSub = opts.asistenciaSub;
      if (opts.examenesSub !== undefined) patch.examenesSub = opts.examenesSub;
      if (opts.pdpSub !== undefined) patch.pdpSub = opts.pdpSub;
      window.NC_AppState.persistRoute(patch);
    }

    if (id === 'dashboard' || route.mainTab === 'dashboard') renderDashboard();

    if (id === 'conducta-main' || route.mainTab === 'conducta-main') {
      const conductaScreens = ['grupos', 'listado', 'alumnos', 'conducta', 'mis-registros'];
      const screen = (route.screen && conductaScreens.includes(route.screen)) ? route.screen : 'grupos';
      runScreen(screen);
      setActiveTab('conducta-main', { screen });
    }

    if (id === 'asistencia-main' || id === 'asistencia') {
      const sub = asisSub;
      if (window.NC_Asistencia && typeof window.NC_Asistencia.render === 'function') {
        const alreadyMounted = !!(view && view.querySelector && view.querySelector('#nc-asistencia-content'));
        if (alreadyMounted && typeof window.NC_Asistencia.switchSub === 'function' && sub) {
          window.NC_Asistencia.switchSub(sub);
        } else {
          await window.NC_Asistencia.render(view, { initialSub: sub });
        }
      } else {
        view.innerHTML = '<div class="nc-card"><p>Módulo de asistencia no disponible. Compruebe que asistencia.js esté cargado.</p></div>';
      }
      const usedAsis = (window.NC_AppState && window.NC_AppState.load().asistenciaSub) || sub || 'dashboard';
      const navAsis = String(usedAsis || '').indexOf('simulacro') === 0 ? 'simulacro' : usedAsis;
      setActiveTab('asistencia-main', { asistenciaSub: navAsis });
    }

    if ((id === 'puntajes-main' || id === 'puntajes') && !userPermissions.isAdmin()) {
      // Docentes: en Exámenes solo ven Revisar exámenes.
      if (window.NC_Revision && typeof window.NC_Revision.render === 'function') {
        await window.NC_Revision.render(view);
      } else {
        view.innerHTML = '<div class="nc-card"><p>Módulo de revisión no disponible. Compruebe que revision.js esté cargado.</p></div>';
      }
      setActiveTab('puntajes-main', { examenesSub: 'revisar' });
    } else if (id === 'puntajes-main' || id === 'puntajes') {
      const sub = examSub;
      if (window.NC_Examenes && typeof window.NC_Examenes.render === 'function') {
        await window.NC_Examenes.render(view, { initialSub: sub });
      } else {
        view.innerHTML = '<div class="nc-card"><p>Módulo de puntajes/exámenes no disponible. Compruebe que examenes.js esté cargado.</p></div>';
      }
      const usedExam = (window.NC_AppState && window.NC_AppState.load().examenesSub) || sub || 'crear';
      setActiveTab('puntajes-main', { examenesSub: usedExam });
    }

    if (id === 'resultados-main') {
      if (window.NC_Resultados && typeof window.NC_Resultados.render === 'function') {
        await window.NC_Resultados.render(view);
      } else {
        view.innerHTML = '<div class="nc-card"><p>Módulo de resultados no disponible. Compruebe que resultados.js esté cargado.</p></div>';
      }
      setActiveTab('resultados-main', {});
    }

    if (id === 'perfil-main') await renderPerfilDocente(opts.docenteId || Number(NC_APP.currentUserId));

    if (id === 'calendario-main') {
      if (window.NC_Calendario && typeof window.NC_Calendario.render === 'function') {
        await window.NC_Calendario.render(view);
      } else {
        view.innerHTML = '<div class="nc-card"><p>Módulo de calendario no disponible. Compruebe que calendario.js esté cargado.</p></div>';
      }
      setActiveTab('calendario-main', {});
    }

    if (id === 'pdp-main') {
      const sub = pdpSub || 'alertas';
      if (window.NC_Pdp && typeof window.NC_Pdp.render === 'function') {
        const alreadyMounted = !!(view && view.querySelector && view.querySelector('#nc-pdp-content'));
        if (alreadyMounted && typeof window.NC_Pdp.switchSub === 'function') {
          await window.NC_Pdp.switchSub(sub);
        } else {
          await window.NC_Pdp.render(view, { initialSub: sub });
        }
      } else {
        view.innerHTML = '<div class="nc-card"><p>Módulo de becas no disponible. Compruebe que pdp.js esté cargado.</p></div>';
      }
      setActiveTab('pdp-main', { pdpSub: sub });
    }

    if (id === 'reportes-main' || route.mainTab === 'reportes-main') {
      const reportesScreens = ['reportes', 'reportes-fecha', 'lista-grupos'];
      const screen = (route.screen && reportesScreens.includes(route.screen)) ? route.screen : 'reportes-fecha';
      runScreen(screen);
      setActiveTab('reportes-main', { screen });
    }

    if (id === 'admin-main' || route.mainTab === 'admin-main') {
      const adminScreens = ['asignacion-masiva', 'nuevo', 'importar', 'cursadas', 'cursos', 'aulas', 'facultades', 'materias', 'docentes'];
      let screen = (route.screen && adminScreens.includes(route.screen)) ? route.screen : null;
      if (!screen) {
        const group = document.querySelector('.opm-nav-group[data-tab="admin-main"]');
        const first = firstVisibleChild(group);
        screen = (first && first.dataset.screen) ? first.dataset.screen : 'asignacion-masiva';
      }
      runScreen(screen);
      setActiveTab('admin-main', { screen });
    }

    // Compatibilidad: rutas antiguas (ya cubiertas por route.screen vía resolveOpenTabRoute)
    if (route.legacyScreen && route.mainTab !== 'conducta-main' && route.mainTab !== 'admin-main' && route.mainTab !== 'reportes-main') {
      runScreen(route.legacyScreen);
    }
  }

  function renderOpmTrendChart(container, rows) {
    if (!container) return;
    const pad = { top: 16, right: 12, bottom: 28, left: 36 };
    const w = 640, h = 170;
    const sorted = [...(rows || [])].sort((a, b) => String(a.mes || '').localeCompare(String(b.mes || '')));
    if (!sorted.length) {
      container.innerHTML = '<div class="opm-empty">No hay datos de tendencia de asistencia.</div>';
      return;
    }
    const values = sorted.map(r => Number(r.porcentaje || 0));
    const minY = 0, maxY = 100;
    const xScale = (i) => pad.left + (sorted.length > 1 ? (i / (sorted.length - 1)) * w : w / 2);
    const yScale = (v) => pad.top + h - ((Number(v) - minY) / (maxY - minY)) * h;
    const pathD = values.map((v, i) => (i === 0 ? 'M' : 'L') + xScale(i).toFixed(1) + ',' + yScale(v).toFixed(1)).join(' ');
    const areaD = pathD + ` L ${xScale(values.length - 1).toFixed(1)},${yScale(0)} L ${xScale(0).toFixed(1)},${yScale(0)} Z`;
    const monthLabel = (m) => {
      const s = String(m || '');
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        const d = new Date(s + 'T00:00:00');
        return d.toLocaleDateString('es-PY', { day: '2-digit', month: 'short' });
      }
      if (/^\d{4}-\d{2}$/.test(s)) {
        const [y, mo] = s.split('-');
        const d = new Date(Number(y), Number(mo) - 1, 1);
        return d.toLocaleDateString('es-PY', { month: 'short', year: '2-digit' });
      }
      return s;
    };
    const labels = sorted.map((r, i) => {
      const show = sorted.length <= 8 || i === 0 || i === sorted.length - 1 || i % Math.ceil(sorted.length / 6) === 0;
      if (!show) return '';
      return `<text x="${xScale(i)}" y="${pad.top + h + 20}" font-size="10" fill="var(--opm-muted)" text-anchor="middle">${escapeHtml(monthLabel(r.mes))}</text>`;
    }).join('');
    const last = values[values.length - 1];
    container.innerHTML = `<svg width="100%" height="100%" viewBox="0 0 ${pad.left + w + pad.right} ${pad.top + h + pad.bottom}" preserveAspectRatio="xMidYMid meet">
      <defs>
        <linearGradient id="opmTrendFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0D6EFD" stop-opacity="0.18"/>
          <stop offset="100%" stop-color="#0D6EFD" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <line x1="${pad.left}" y1="${yScale(50)}" x2="${pad.left + w}" y2="${yScale(50)}" stroke="var(--opm-border)" stroke-dasharray="4 4"/>
      <path d="${areaD}" fill="url(#opmTrendFill)"/>
      <path d="${pathD}" fill="none" stroke="var(--opm-blue)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="${xScale(values.length - 1)}" cy="${yScale(last)}" r="4" fill="var(--opm-blue)"/>
      ${labels}
      <text x="${pad.left - 8}" y="${yScale(100)}" font-size="10" fill="var(--opm-muted)" text-anchor="end">100</text>
      <text x="${pad.left - 8}" y="${yScale(0)}" font-size="10" fill="var(--opm-muted)" text-anchor="end">0</text>
    </svg>`;
  }

  function fmtPct(n) {
    const v = Number(n);
    return Number.isFinite(v) ? v.toFixed(1) + '%' : '0.0%';
  }

  function localIso(d) {
    const dt = d || new Date();
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const day = String(dt.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function localYm(d) {
    return localIso(d).slice(0, 7);
  }

  function monthBounds(ym) {
    const parts = String(ym || '').split('-');
    const y = Number(parts[0]);
    const m = Number(parts[1]);
    if (!y || !m) {
      const now = localYm(new Date());
      return monthBounds(now);
    }
    return {
      from: localIso(new Date(y, m - 1, 1)),
      to: localIso(new Date(y, m, 0)),
    };
  }

  function monthLabelEs(ym) {
    const parts = String(ym || '').split('-');
    const y = Number(parts[0]);
    const m = Number(parts[1]);
    if (!y || !m) return '';
    const s = new Date(y, m - 1, 1).toLocaleDateString('es-PY', { month: 'long', year: 'numeric' });
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function trendHasta(ym) {
    const bounds = monthBounds(ym);
    const today = localIso(new Date());
    return bounds.to < today ? bounds.to : today;
  }

  const OPM_MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

  // ===================== DASHBOARD =====================
  function renderDashboard() {
    let dashMes = localYm(new Date());
    window.NC_DASH_MES = dashMes;
    const bounds0 = monthBounds(dashMes);
    const today = bounds0.to;
    const from30 = bounds0.from;
    const periodLabelCap = monthLabelEs(dashMes);
    view.innerHTML = '';
    const card = el('div', { class: 'opm-dash' }, `
      <div class="opm-dash-hero">
        <div>
          <h1>¡Bienvenido a Newton OPM!</h1>
          <p>Aquí tienes un resumen general de la actividad académica de tu institución.</p>
        </div>
        <div class="opm-period" id="opm_period">
          <button type="button" class="opm-period-chip" id="opm_period_btn" aria-haspopup="dialog" aria-expanded="false" aria-controls="opm_period_pop">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>
            <span id="opm_period_label">${escapeHtml(periodLabelCap)}</span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
          </button>
          <div class="opm-period-pop" id="opm_period_pop" role="dialog" aria-label="Seleccionar mes" hidden>
            <div class="opm-period-year">
              <button type="button" id="opm_period_prev" aria-label="Año anterior">‹</button>
              <strong id="opm_period_year"></strong>
              <button type="button" id="opm_period_next" aria-label="Año siguiente">›</button>
            </div>
            <div class="opm-period-months" id="opm_period_months"></div>
            <button type="button" class="opm-period-today" id="opm_period_today">Mes actual</button>
          </div>
        </div>
      </div>

      <div class="opm-kpi-grid">
        <div class="opm-kpi is-clickable" id="nc_dash_alumnos_evaluados">
          <div class="opm-kpi-top">
            <span class="opm-kpi-label">Total de estudiantes</span>
            <span class="opm-kpi-ico blue">${opmIcons.conducta}</span>
          </div>
          <div class="opm-kpi-value" id="opm_kpi_alumnos">—</div>
          <div class="opm-kpi-delta flat" id="opm_kpi_alumnos_sub">Cargando...</div>
        </div>
        <div class="opm-kpi">
          <div class="opm-kpi-top">
            <span class="opm-kpi-label">Asistencia promedio</span>
            <span class="opm-kpi-ico green">${opmIcons.asistencia}</span>
          </div>
          <div class="opm-kpi-value" id="opm_kpi_asistencia">—</div>
          <div id="opm_kpi_asistencia_delta" class="opm-kpi-delta flat">Cargando...</div>
        </div>
        <div class="opm-kpi" id="opm_kpi_examenes_card">
          <div class="opm-kpi-top">
            <span class="opm-kpi-label">Exámenes registrados</span>
            <span class="opm-kpi-ico violet">${opmIcons.puntajes}</span>
          </div>
          <div class="opm-kpi-value" id="opm_kpi_examenes">—</div>
          <div class="opm-kpi-delta flat" id="opm_kpi_examenes_sub">Este periodo</div>
        </div>
        <div class="opm-kpi">
          <div class="opm-kpi-top">
            <span class="opm-kpi-label">Registros de conducta</span>
            <span class="opm-kpi-ico gold">${opmIcons.reportes}</span>
          </div>
          <div class="opm-kpi-value" id="opm_kpi_conducta">—</div>
          <div class="opm-kpi-delta flat" id="opm_kpi_conducta_sub">Cargando...</div>
        </div>
      </div>

      <div class="opm-dash-grid">
        <div class="opm-panel">
          <div class="opm-panel-h">
            <div>
              <h3>Tendencia de asistencia</h3>
              <p>Porcentaje de asistencia global por mes.</p>
            </div>
            <div class="opm-seg" id="opm_trend_seg">
              <button type="button" data-agr="mes" data-active="1">Mes</button>
              <button type="button" data-agr="semanas">Semanas</button>
              <button type="button" data-agr="dias">Días</button>
            </div>
          </div>
          <div class="opm-trend" id="opm_dash_trend"><div class="opm-empty">Cargando tendencia...</div></div>
        </div>
        <div class="opm-panel">
          <div class="opm-panel-h">
            <div>
              <h3>Acciones rápidas</h3>
              <p>Accede a las tareas más comunes.</p>
            </div>
          </div>
          <div class="opm-quick">
            <button type="button" class="opm-quick-btn" id="nc_dash_go_asistencia"><span>Marcar asistencia</span><span class="ico blue">${opmIcons.asistencia}</span></button>
            <button type="button" class="opm-quick-btn" id="nc_dash_go_puntajes"><span>Crear examen</span><span class="ico green">${opmIcons.puntajes}</span></button>
            <button type="button" class="opm-quick-btn" id="nc_dash_go_conducta"><span>Ver conducta</span><span class="ico violet">${opmIcons.conducta}</span></button>
            <button type="button" class="opm-quick-btn" id="nc_dash_go_admin"><span>Cargar puntajes</span><span class="ico gold">${opmIcons.admin}</span></button>
            <button type="button" class="opm-quick-btn" id="nc_dash_go_revisar"><span>Revisar exámenes</span><span class="ico violet">${opmIcons.puntajes}</span></button>
            <button type="button" class="opm-quick-btn" id="nc_dash_go_reportes"><span>Generar reportes</span><span class="ico">${opmIcons.reportes}</span></button>
            <button type="button" class="opm-quick-btn" id="opm_dash_go_materias"><span>Gestionar materias</span><span class="ico">${opmIcons.admin}</span></button>
          </div>
        </div>
      </div>

      <div class="opm-dash-grid">
        <div class="opm-panel">
          <div class="opm-panel-h">
            <div>
              <h3>Últimas asistencias registradas</h3>
              <p id="opm_dash_sesiones_sub">Registros de ${escapeHtml(periodLabelCap)}.</p>
            </div>
            <button type="button" class="opm-link-btn" id="nc_dash_asistencia_ver_mas">Ver todas</button>
          </div>
          <div class="opm-table-wrap" id="opm_dash_sesiones"><div class="opm-empty">Cargando...</div></div>
        </div>
        <div class="opm-panel">
          <div class="opm-panel-h">
            <div>
              <h3>Módulos del sistema</h3>
              <p>Gestiona las principales funcionalidades de Newton OPM.</p>
            </div>
          </div>
          <div class="opm-modules">
            <button type="button" class="opm-mod" data-goto="conducta-main"><span class="opm-mod-ico blue">${opmIcons.conducta}</span><span><b>Conducta</b><small>Registro y seguimiento individual y grupal.</small></span></button>
            <button type="button" class="opm-mod" data-goto="asistencia-main"><span class="opm-mod-ico green">${opmIcons.asistencia}</span><span><b>Asistencia</b><small>Control, reportes y análisis de asistencia.</small></span></button>
            <button type="button" class="opm-mod" data-goto="puntajes-main"><span class="opm-mod-ico violet">${opmIcons.puntajes}</span><span><b>Exámenes</b><small>Carga, gestión y revisión de exámenes.</small></span></button>
            <button type="button" class="opm-mod" data-goto="reportes-main"><span class="opm-mod-ico gold">${opmIcons.reportes}</span><span><b>Reportes</b><small>Reportes de asistencia, rendimiento y más.</small></span></button>
            <button type="button" class="opm-mod" data-goto="admin-main"><span class="opm-mod-ico navy">${opmIcons.admin}</span><span><b>Administrador</b><small>Gestión de materias, grupos y asignación masiva.</small></span></button>
          </div>
        </div>
      </div>

      <div id="nc_dash_asistencia_loading" style="display:none"></div>
      <div id="nc_dash_asistencia_content" style="display:none">
        <div id="nc_dash_asistencia_stats"></div>
        <div id="nc_dash_asistencia_aulas"></div>
      </div>
      <div id="nc_dash_asistencia_error" style="display:none"></div>

      <h3 class="opm-section-title">Resumen de conducta</h3>
      <div id="nc_dash_stats" class="opm-kpi-grid" style="margin-bottom:14px"><div class="opm-empty">Cargando...</div></div>
      <div class="opm-panel" style="margin-bottom:14px">
        <div class="opm-panel-h"><div><h3>Por grupo</h3></div></div>
        <div class="opm-table-wrap" id="nc_dash_aulas"><div class="opm-empty">Cargando...</div></div>
      </div>
      <details class="opm-panel opm-disclose" id="opm_dash_conducta_dist">
        <summary class="opm-disclose-h">
          <div>
            <h3>Distribución de conducta por grupo</h3>
            <p>0 = inaceptable, 5 = excelente</p>
          </div>
          <span class="opm-disclose-chevron" aria-hidden="true"></span>
        </summary>
        <div class="opm-disclose-body">
          <div class="nc-row" style="margin-bottom:12px">
            <div class="nc-field"><label>Desde</label><input id="nc_dash_from" type="date" value="${from30}" /></div>
            <div class="nc-field"><label>Hasta</label><input id="nc_dash_to" type="date" value="${today}" /></div>
            <button class="nc-btn" id="nc_dash_btn_chart">Actualizar gráficos</button>
          </div>
          <div id="nc_dash_charts"></div>
        </div>
      </details>
    `);
    view.appendChild(card);

    const distPanel = document.getElementById('opm_dash_conducta_dist');
    if (distPanel) {
      distPanel.addEventListener('toggle', () => {
        if (distPanel.open) loadDashboardCharts();
      });
    }

    const dashGoConducta = document.getElementById('nc_dash_go_conducta');
    const dashGoAsistencia = document.getElementById('nc_dash_go_asistencia');
    const dashGoPuntajes = document.getElementById('nc_dash_go_puntajes');
    const dashGoReportes = document.getElementById('nc_dash_go_reportes');
    const dashGoAdmin = document.getElementById('nc_dash_go_admin');
    const dashGoMaterias = document.getElementById('opm_dash_go_materias');
    if (dashGoConducta) dashGoConducta.onclick = () => openTab('conducta-main');
    if (dashGoAsistencia) dashGoAsistencia.onclick = () => openTab('asistencia-main', { asistenciaSub: 'marcar' });
    if (dashGoPuntajes) dashGoPuntajes.onclick = () => openTab('puntajes-main');
    if (dashGoReportes) dashGoReportes.onclick = () => openTab('reportes-main');
    if (dashGoAdmin) dashGoAdmin.onclick = () => openTab('puntajes-main', { examenesSub: 'cargar' });
    if (dashGoMaterias) dashGoMaterias.onclick = () => openTab('admin-main', { screen: 'materias' });
    const dashGoRevisar = document.getElementById('nc_dash_go_revisar');
    if (dashGoRevisar) {
      dashGoRevisar.onclick = () => openTab('puntajes-main', { examenesSub: 'revisar' });
      if (!userPermissions.canReviewExamenes()) dashGoRevisar.style.display = 'none';
      else actualizarPendientesRevision();
    }
    if (!userPermissions.isAdmin() && dashGoPuntajes) dashGoPuntajes.style.display = 'none';
    if (!userPermissions.isAdmin() && dashGoAdmin) dashGoAdmin.style.display = 'none';
    if (!userPermissions.canViewReports() && dashGoReportes) dashGoReportes.style.display = 'none';
    if (!userPermissions.isAdmin() && dashGoMaterias) dashGoMaterias.style.display = 'none';
    if (!userPermissions.isAdmin()) {
      const examCard = document.getElementById('opm_kpi_examenes_card');
      if (examCard) examCard.style.display = 'none';
    }

    card.querySelectorAll('.opm-mod[data-goto]').forEach(btn => {
      if (btn.dataset.goto === 'puntajes-main' && !userPermissions.isAdmin() && !userPermissions.canReviewExamenes()) btn.style.display = 'none';
      if (btn.dataset.goto === 'reportes-main' && !userPermissions.canViewReports()) btn.style.display = 'none';
      if (btn.dataset.goto === 'admin-main' && !userPermissions.canManageStudents() && !userPermissions.canManageCourses() && !userPermissions.canManageAulas() && !userPermissions.canManageFacultades()) btn.style.display = 'none';
      btn.onclick = () => openTab(btn.dataset.goto);
    });

    const kpiAlumnosCard = document.getElementById('nc_dash_alumnos_evaluados');
    if (kpiAlumnosCard) kpiAlumnosCard.onclick = () => { if (window.openAlumnosEvaluadosModal) window.openAlumnosEvaluadosModal(); };

    // ---------- Config. subgrupos: manejos básicos de UI ----------
    const tipoSel = document.getElementById('am_sgc_tipo');
    const cursoWrap = document.getElementById('am_sgc_curso_wrap');
    const carreraWrap = document.getElementById('am_sgc_carrera_wrap');
    const carreraSel = document.getElementById('am_sgc_carrera');

    if (tipoSel && cursoWrap && carreraWrap && carreraSel) {
      tipoSel.addEventListener('change', () => {
        const v = tipoSel.value || 'curso';
        if (v === 'curso') {
          cursoWrap.style.display = '';
          carreraWrap.style.display = 'none';
        } else {
          cursoWrap.style.display = 'none';
          carreraWrap.style.display = '';
          if (!carreraSel.dataset.loaded) {
            (async () => {
              try {
                const rows = await api('/carreras');
                let opts = '<option value="">Seleccione carrera</option>';
                if (Array.isArray(rows)) {
                  opts += rows.map(c => `<option value="${c.id}">${escapeHtml(c.nombre)}</option>`).join('');
                } else if (rows && Array.isArray(rows.items)) {
                  opts += rows.items.map(c => `<option value="${c.id}">${escapeHtml(c.nombre)}</option>`).join('');
                }
                carreraSel.innerHTML = opts;
                carreraSel.dataset.loaded = '1';
              } catch (e) {
                toast('No se pudieron cargar las carreras.', 'err');
              }
            })();
          }
        }
      });
    }

    let dashLoadGen = 0;
    let trendGen = 0;
    let pickerYear = Number(dashMes.slice(0, 4));
    const minPickerYear = new Date().getFullYear() - 8;

    function closePeriodPop() {
      const pop = document.getElementById('opm_period_pop');
      const btn = document.getElementById('opm_period_btn');
      if (pop) pop.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }

    function renderPeriodMonths(year) {
      const box = document.getElementById('opm_period_months');
      const yearEl = document.getElementById('opm_period_year');
      const prev = document.getElementById('opm_period_prev');
      const next = document.getElementById('opm_period_next');
      if (yearEl) yearEl.textContent = String(year);
      const now = new Date();
      const nowY = now.getFullYear();
      const nowM = now.getMonth() + 1;
      if (prev) prev.disabled = year <= minPickerYear;
      if (next) next.disabled = year >= nowY;
      if (!box) return;
      const sel = dashMes.split('-').map(Number);
      box.innerHTML = OPM_MESES_CORTOS.map((name, i) => {
        const m = i + 1;
        const ym = year + '-' + String(m).padStart(2, '0');
        const future = year > nowY || (year === nowY && m > nowM);
        const selected = year === sel[0] && m === sel[1];
        const current = year === nowY && m === nowM;
        const cls = 'opm-period-month' + (selected ? ' is-selected' : '') + (current && !selected ? ' is-current' : '');
        return `<button type="button" class="${cls}" data-ym="${ym}"${future ? ' disabled' : ''}>${name}</button>`;
      }).join('');
    }

    function placePeriodPop() {
      const pop = document.getElementById('opm_period_pop');
      if (!pop) return;
      pop.style.left = '';
      pop.style.right = '0';
      const rect = pop.getBoundingClientRect();
      if (rect.left < 8) {
        pop.style.right = 'auto';
        pop.style.left = '0';
      }
    }

    function openPeriodPop() {
      const pop = document.getElementById('opm_period_pop');
      const btn = document.getElementById('opm_period_btn');
      if (!pop || !btn) return;
      if (!pop.hidden) {
        closePeriodPop();
        return;
      }
      pickerYear = Number(String(dashMes).slice(0, 4)) || new Date().getFullYear();
      renderPeriodMonths(pickerYear);
      pop.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      placePeriodPop();
    }

    const periodBtn = document.getElementById('opm_period_btn');
    if (periodBtn) periodBtn.onclick = (e) => { e.stopPropagation(); openPeriodPop(); };
    const periodPrev = document.getElementById('opm_period_prev');
    const periodNext = document.getElementById('opm_period_next');
    if (periodPrev) periodPrev.onclick = () => { if (pickerYear > minPickerYear) renderPeriodMonths(--pickerYear); };
    if (periodNext) periodNext.onclick = () => { if (pickerYear < new Date().getFullYear()) renderPeriodMonths(++pickerYear); };
    const periodMonths = document.getElementById('opm_period_months');
    if (periodMonths) {
      periodMonths.onclick = (e) => {
        const btn = e.target.closest('[data-ym]');
        if (!btn || btn.disabled) return;
        closePeriodPop();
        applyDashMonth(btn.dataset.ym);
      };
    }
    const periodToday = document.getElementById('opm_period_today');
    if (periodToday) {
      periodToday.onclick = () => {
        closePeriodPop();
        applyDashMonth(localYm(new Date()));
      };
    }
    if (window._ncPeriodOutside) document.removeEventListener('click', window._ncPeriodOutside);
    window._ncPeriodOutside = (ev) => {
      const wrap = document.getElementById('opm_period');
      if (!wrap || wrap.contains(ev.target)) return;
      closePeriodPop();
    };
    document.addEventListener('click', window._ncPeriodOutside);
    if (window._ncPeriodEsc) document.removeEventListener('keydown', window._ncPeriodEsc);
    window._ncPeriodEsc = (ev) => { if (ev.key === 'Escape') closePeriodPop(); };
    document.addEventListener('keydown', window._ncPeriodEsc);

    function setAsisDelta(current, previous) {
      const el = document.getElementById('opm_kpi_asistencia_delta');
      if (!el) return;
      const cur = Number(current || 0);
      const prev = Number(previous || 0);
      const diff = Math.round((cur - prev) * 10) / 10;
      const cls = diff > 0 ? 'up' : (diff < 0 ? 'down' : 'flat');
      const sign = diff > 0 ? '+' : '';
      el.className = 'opm-kpi-delta ' + cls;
      el.textContent = sign + diff + ' pp vs. mes anterior';
    }

    function renderPorGrupoTable(aulasDiv, porAula) {
      if (!aulasDiv) return;
      if (!porAula.length) {
        aulasDiv.innerHTML = '<div class="opm-empty">No hay datos por grupo.</div>';
        return;
      }
      const showAlumnosCol = userPermissions.isAdmin();
      aulasDiv.innerHTML = `
        <table>
          <thead><tr><th>Grupo</th>${showAlumnosCol ? '<th>Alumnos</th>' : ''}<th>Evaluaciones</th></tr></thead>
          <tbody>
            ${porAula.map(a => `
              <tr>
                <td>${escapeHtml(a.aula_nombre || '')}</td>${showAlumnosCol ? `<td>${a.alumnos ?? 0}</td>` : ''}<td>${a.evaluaciones ?? 0}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    }

    async function loadConductaStats(ym, alive) {
      try {
        const b = monthBounds(ym);
        const data = await api('/dashboard/stats?mes=' + encodeURIComponent(ym) + '&from=' + encodeURIComponent(b.from) + '&to=' + encodeURIComponent(b.to));
        if (!alive()) return;
        const stats = document.getElementById('nc_dash_stats');
        const alumnosEvaluados = data.alumnos_evaluados_mes ?? 0;
        const totalAlumnos = data.total_alumnos ?? 0;
        const registrosPeriodo = data.registros_conducta_periodo ?? data.total_registros_conducta ?? data.total_evaluaciones ?? 0;
        const mesTxt = monthLabelEs(ym);
        const evalPhrase = ym === localYm(new Date()) ? 'este mes' : ('en ' + mesTxt);
        const kpiAl = document.getElementById('opm_kpi_alumnos');
        const kpiAlSub = document.getElementById('opm_kpi_alumnos_sub');
        if (kpiAl) kpiAl.textContent = String(totalAlumnos);
        if (kpiAlSub) kpiAlSub.textContent = alumnosEvaluados + ' evaluados ' + evalPhrase + ' · click para ver';
        const kpiCond = document.getElementById('opm_kpi_conducta');
        const kpiCondSub = document.getElementById('opm_kpi_conducta_sub');
        if (kpiCond) kpiCond.textContent = String(registrosPeriodo);
        if (kpiCondSub) kpiCondSub.textContent = (data.total_aulas ?? 0) + ' grupos activos';
        if (stats) {
          stats.innerHTML = `
            <div class="opm-kpi is-clickable" id="nc_dash_alumnos_evaluados_copy">
              <div class="opm-kpi-label">Alumnos evaluados (${escapeHtml(mesTxt)})</div>
              <div class="opm-kpi-value">${alumnosEvaluados}</div>
              <div class="opm-kpi-delta flat">Click para ver detalles</div>
            </div>
            <div class="opm-kpi">
              <div class="opm-kpi-label">Total aulas</div>
              <div class="opm-kpi-value">${data.total_aulas ?? 0}</div>
            </div>
            <div class="opm-kpi">
              <div class="opm-kpi-label">Registros conducta</div>
              <div class="opm-kpi-value">${registrosPeriodo}</div>
            </div>
          `;
          const copyCard = document.getElementById('nc_dash_alumnos_evaluados_copy');
          if (copyCard) copyCard.onclick = () => { if (window.openAlumnosEvaluadosModal) window.openAlumnosEvaluadosModal(); };
        }
        renderPorGrupoTable(document.getElementById('nc_dash_aulas'), data.por_aula || []);
      } catch (e) {
        if (!alive()) return;
        const statsEl = document.getElementById('nc_dash_stats');
        const aulasEl = document.getElementById('nc_dash_aulas');
        if (statsEl) statsEl.innerHTML = '<div style="color:#b00">Error al cargar estadísticas.</div>';
        if (aulasEl) aulasEl.innerHTML = '';
      }
    }

    async function loadTrend(agrupacion) {
      const gen = ++trendGen;
      const cont = document.getElementById('opm_dash_trend');
      if (!cont) return;
      try {
        const historial = await api('/asistencia/dashboard/historial?agrupacion=' + encodeURIComponent(agrupacion || 'mes') + '&hasta=' + encodeURIComponent(trendHasta(dashMes)));
        if (gen !== trendGen) return;
        renderOpmTrendChart(cont, historial.meses || []);
      } catch (e) {
        if (gen !== trendGen) return;
        cont.innerHTML = '<div class="opm-empty">No se pudo cargar la tendencia.</div>';
      }
    }

    async function loadDashboardAsistencia(ym, alive) {
      const loading = document.getElementById('nc_dash_asistencia_loading');
      const content = document.getElementById('nc_dash_asistencia_content');
      const error = document.getElementById('nc_dash_asistencia_error');
      try {
        const data = await api('/asistencia/dashboard?mes=' + encodeURIComponent(ym));
        if (!alive()) return;
        if (loading) loading.style.display = 'none';
        if (error) error.style.display = 'none';
        if (content) content.style.display = 'none';
        const pctActual = Number(data.promedio_actual ?? 0);
        const pctAnt = Number(data.promedio_anterior ?? 0);
        const kpiAsis = document.getElementById('opm_kpi_asistencia');
        if (kpiAsis) kpiAsis.textContent = fmtPct(pctActual);
        setAsisDelta(pctActual, pctAnt);
        const fmt = (n) => Number(n).toFixed(2);
        const statsBox = document.getElementById('nc_dash_asistencia_stats');
        if (statsBox) {
          const diff = Math.round((pctActual - pctAnt) * 100) / 100;
          const mesTxt = monthLabelEs(ym);
          statsBox.innerHTML = `
            <div class="opm-kpi"><div class="opm-kpi-label">Promedio ${escapeHtml(mesTxt)}</div><div class="opm-kpi-value">${fmt(pctActual)}%</div></div>
            <div class="opm-kpi"><div class="opm-kpi-label">Promedio mes anterior</div><div class="opm-kpi-value">${fmt(pctAnt)}%</div></div>
            <div class="opm-kpi"><div class="opm-kpi-label">Variación</div><div class="opm-kpi-value">${diff >= 0 ? '+' : ''}${fmt(diff)}%</div></div>
            <div class="opm-kpi"><div class="opm-kpi-label">Sesiones del mes</div><div class="opm-kpi-value">${data.sesiones_mes_actual ?? 0}</div></div>
          `;
        }
        const porAula = data.por_aula || [];
        const aulasDiv = document.getElementById('nc_dash_asistencia_aulas');
        const showPresentesCol = userPermissions.isAdmin();
        if (aulasDiv) {
          if (!porAula.length) {
            aulasDiv.innerHTML = '<p class="opm-empty">No hay datos por grupo aula este mes.</p>';
          } else {
            aulasDiv.innerHTML = `
              <table>
                <thead><tr><th>Grupo Aula</th><th>Sesiones</th>${showPresentesCol ? '<th>Presentes / Total</th>' : ''}<th>Porcentaje</th></tr></thead>
                <tbody>
                  ${porAula.map(a => {
                    const pct = Number(a.porcentaje ?? 0);
                    const pctStr = Number.isFinite(pct) ? Number(pct).toFixed(2) : '0.00';
                    return `
                    <tr>
                      <td>${escapeHtml(a.aula_nombre || '')}</td>
                      <td>${a.sesiones ?? 0}</td>
                      ${showPresentesCol ? `<td>${a.total_presentes ?? 0} / ${a.total_registros ?? 0}</td>` : ''}
                      <td>${pctStr}%</td>
                    </tr>
                  `;}).join('')}
                </tbody>
              </table>
            `;
          }
        }
      } catch (e) {
        if (!alive()) return;
        if (loading) loading.style.display = 'none';
        if (content) content.style.display = 'none';
        if (error) error.style.display = 'block';
        const kpiAsis = document.getElementById('opm_kpi_asistencia');
        const kpiAsisD = document.getElementById('opm_kpi_asistencia_delta');
        if (kpiAsis) kpiAsis.textContent = '—';
        if (kpiAsisD) {
          kpiAsisD.className = 'opm-kpi-delta flat';
          kpiAsisD.textContent = 'Módulo no disponible';
        }
      }
    }

    async function loadSesionesRecientes(ym, alive) {
      const box = document.getElementById('opm_dash_sesiones');
      if (!box) return;
      const b = monthBounds(ym);
      try {
        const res = await api('/asistencia/sesiones?fecha_desde=' + encodeURIComponent(b.from) + '&fecha_hasta=' + encodeURIComponent(b.to));
        if (!alive()) return;
        const items = Array.isArray(res) ? res : (res.items || []);
        const latest = items.slice(0, 6);
        if (!latest.length) {
          box.innerHTML = '<div class="opm-empty">No hay asistencias registradas en este mes.</div>';
          return;
        }
        box.innerHTML = `
          <table>
            <thead><tr><th>Fecha</th><th>Materia</th><th>Grupo</th><th>Presente</th><th>Registrado por</th></tr></thead>
            <tbody>
              ${latest.map(s => {
                const pt = String(s.presentes_total || '0/0');
                const [p, t] = pt.split('/').map(n => Number(n) || 0);
                const ok = t > 0 && p >= t / 2;
                return `<tr>
                  <td>${escapeHtml(s.fecha || '')}</td>
                  <td>${escapeHtml(s.materia_nombre || '')}</td>
                  <td>${escapeHtml((Number(s.es_simulacro) === 1 || Number(s.simulacro_id) > 0 || String(s.subgrupo || '').toLowerCase() === 'simulacro' || String(s.grupo_nombre || '').trim().toLowerCase() === 'simulacro') ? 'Simulacro' : (s.grupo_nombre || s.aula_nombre || ''))}</td>
                  <td><span class="${ok ? 'opm-badge-si' : 'opm-badge-no'}">${escapeHtml(pt)}</span></td>
                  <td>${escapeHtml(s.creado_por_nombre || '')}</td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        `;
      } catch (e) {
        if (!alive()) return;
        box.innerHTML = '<div class="opm-empty">No se pudieron cargar las asistencias recientes.</div>';
      }
    }

    async function loadExamenesKpi(ym, alive) {
      const eln = document.getElementById('opm_kpi_examenes');
      if (!userPermissions.isAdmin() || !eln) return;
      const b = monthBounds(ym);
      try {
        const res = await api('/examenes?fecha_desde=' + encodeURIComponent(b.from) + '&fecha_hasta=' + encodeURIComponent(b.to));
        if (!alive()) return;
        const items = res && Array.isArray(res.items) ? res.items : (Array.isArray(res) ? res : []);
        eln.textContent = String(items.length);
      } catch (e) {
        if (!alive()) return;
        eln.textContent = '—';
      }
    }

    async function applyDashMonth(ym) {
      if (!/^\d{4}-\d{2}$/.test(String(ym || ''))) return;
      if (ym > localYm(new Date())) return;
      dashMes = ym;
      window.NC_DASH_MES = ym;
      const label = document.getElementById('opm_period_label');
      if (label) label.textContent = monthLabelEs(ym);
      const b = monthBounds(ym);
      const fromEl = document.getElementById('nc_dash_from');
      const toEl = document.getElementById('nc_dash_to');
      if (fromEl) fromEl.value = b.from;
      if (toEl) toEl.value = b.to;
      const sesSub = document.getElementById('opm_dash_sesiones_sub');
      if (sesSub) sesSub.textContent = 'Registros de ' + monthLabelEs(ym) + '.';
      const gen = ++dashLoadGen;
      const alive = () => gen === dashLoadGen;
      const agrBtn = document.querySelector('#opm_trend_seg button[data-active="1"]');
      await Promise.all([
        loadConductaStats(ym, alive),
        loadDashboardAsistencia(ym, alive),
        loadSesionesRecientes(ym, alive),
        loadExamenesKpi(ym, alive),
        loadTrend(agrBtn ? agrBtn.dataset.agr : 'mes'),
      ]);
      const dist = document.getElementById('opm_dash_conducta_dist');
      if (dist && dist.open && alive()) await loadDashboardCharts();
    }

    const verMas = document.getElementById('nc_dash_asistencia_ver_mas');
    if (verMas) {
      verMas.onclick = (e) => { e.preventDefault(); if (typeof openTab === 'function') openTab('asistencia'); };
    }
    const trendSeg = document.getElementById('opm_trend_seg');
    if (trendSeg) {
      trendSeg.querySelectorAll('button').forEach(b => {
        b.onclick = () => {
          trendSeg.querySelectorAll('button').forEach(x => x.dataset.active = x === b ? '1' : '0');
          loadTrend(b.dataset.agr);
        };
      });
    }
    const chartBtn = document.getElementById('nc_dash_btn_chart');
    if (chartBtn) chartBtn.onclick = withButtonLock(chartBtn, async () => {
      await loadDashboardCharts();
      const fromVal = document.getElementById('nc_dash_from')?.value || from30;
      const toVal = document.getElementById('nc_dash_to')?.value || today;
      const data2 = await api('/dashboard/stats?mes=' + encodeURIComponent(dashMes) + '&from=' + encodeURIComponent(fromVal) + '&to=' + encodeURIComponent(toVal));
      renderPorGrupoTable(document.getElementById('nc_dash_aulas'), data2.por_aula || []);
    }, { loadingText: 'Cargando...' });
    applyDashMonth(dashMes);

    async function loadDashboardCharts() {
      const from = document.getElementById('nc_dash_from')?.value || from30;
      const to = document.getElementById('nc_dash_to')?.value || today;
      const cont = document.getElementById('nc_dash_charts');
      if (!cont) return;
      try {
        const res = await api('/dashboard/conducta-por-aula?from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to));
        const porAula = res.por_aula || [];
        if (!porAula.length) {
          cont.innerHTML = '<div class="opm-empty">No hay datos de conducta en el rango.</div>';
          return;
        }
        const colors = ['#b71c1c', '#f44336', '#ff9800', '#ffc107', '#66bb6a', '#2e7d32'];
        cont.innerHTML = porAula.map(a => {
          const dist = a.distribucion || { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
          const total = [0, 1, 2, 3, 4, 5].reduce((s, i) => s + (dist[i] || 0), 0);
          const maxVal = Math.max(1, ...Object.values(dist));
          const bars = [0, 1, 2, 3, 4, 5].map(i => {
            const n = dist[i] || 0;
            const pct = total ? (n / maxVal) * 100 : 0;
            return `<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
              <span style="width:24px;font-size:12px;font-weight:700">${i}</span>
              <div style="flex:1;height:24px;background:var(--opm-track);border-radius:6px;overflow:hidden">
                <div style="width:${pct}%;height:100%;background:${colors[i]};transition:width .3s"></div>
              </div>
              <span style="font-size:12px;min-width:32px">${n}</span>
            </div>`;
          }).join('');
          return `<div class="nc-card" style="margin-bottom:14px;padding:14px">
            <h5 style="margin:0 0 10px">${escapeHtml(a.aula_nombre || 'Grupo ' + a.aula_id)}</h5>
            ${bars}
            <div style="font-size:11px;color:var(--opm-muted);margin-top:6px">Total registros: ${total}</div>
          </div>`;
        }).join('');
      } catch (e) {
        cont.innerHTML = '<div style="color:#b00">Error al cargar gráficos.</div>';
      }
    }
  }

  // ===================== MODAL ALUMNOS EVALUADOS =====================
  let alumnosEvaluadosModalInstance = null;
  let alumnosEvaluadosLoadFn = null;

  window.openAlumnosEvaluadosModal = async function() {
    if (window._ncOpenAlumnosEvaluadosPending || alumnosEvaluadosModalInstance) return;
    window._ncOpenAlumnosEvaluadosPending = true;
    try {
    const mesSel = (window.NC_DASH_MES && /^\d{4}-\d{2}$/.test(window.NC_DASH_MES)) ? window.NC_DASH_MES : localYm(new Date());
    const mesTxt = monthLabelEs(mesSel);
    const body = el('div');
    body.innerHTML = `
      <div style="margin-bottom:16px">
        <div class="nc-row" style="margin-bottom:12px;flex-wrap:wrap;gap:10px">
          <div class="nc-field" style="min-width:200px">
            <label>Buscar (nombre, apellido o CI)</label>
            <input type="text" id="nc_ae_search" placeholder="Ej: García, 1234567" style="padding:8px;width:100%" />
          </div>
          <div class="nc-field">
            <label>Filtro</label>
            <select id="nc_ae_filter" style="min-width:150px">
              <option value="evaluados" selected>Solo evaluados</option>
              <option value="no_evaluados">Solo no evaluados</option>
              <option value="todos">Todos</option>
            </select>
          </div>
          <div class="nc-field">
            <label>Curso</label>
            <select id="nc_ae_curso">${cursosOptions(true)}</select>
          </div>
          <div class="nc-field">
            <label>Grupo</label>
            <select id="nc_ae_aula">${aulasOptions(true)}</select>
          </div>
          <button class="nc-btn" id="nc_ae_btn_buscar" style="align-self:flex-end">Buscar</button>
        </div>
        <div style="font-size:12px;color:#666;margin-top:8px">
          Mes: <b>${escapeHtml(mesTxt)}</b>
        </div>
      </div>
      <div id="nc_ae_list" style="max-height:500px;overflow:auto;border:1px solid #ddd;border-radius:8px;padding:8px">
        <div style="opacity:.7;text-align:center;padding:20px">Cargando...</div>
      </div>
    `;

    const modal = openModal('Alumnos evaluados — ' + mesTxt, body, [
      { label: 'Cerrar', className: 'secondary', onClick: (m) => { alumnosEvaluadosModalInstance = null; alumnosEvaluadosLoadFn = null; m.close(); } }
    ]);
    
    alumnosEvaluadosModalInstance = modal;

    const loadAlumnos = async () => {
      const filter = document.getElementById('nc_ae_filter').value;
      const search = (document.getElementById('nc_ae_search') || {}).value || '';
      const curso_id = document.getElementById('nc_ae_curso').value || null;
      const aula_id = document.getElementById('nc_ae_aula').value || null;
      const qs = new URLSearchParams({ filter, mes: mesSel });
      if (search.trim()) qs.set('search', search.trim());
      if (curso_id) qs.set('curso_id', curso_id);
      if (aula_id) qs.set('aula_id', aula_id);
      
      const listEl = document.getElementById('nc_ae_list');
      listEl.innerHTML = '<div style="opacity:.7;text-align:center;padding:20px">Cargando...</div>';
      
      try {
        const res = await api('/dashboard/alumnos-evaluados?' + qs.toString());
        const alumnos = res.alumnos || [];
        
        if (alumnos.length === 0) {
          listEl.innerHTML = '<div style="opacity:.7;text-align:center;padding:20px">No hay alumnos que coincidan con los filtros.</div>';
          return;
        }

        const showTotalLine = userPermissions.isAdmin();
        listEl.innerHTML = `
          ${showTotalLine ? `<div style="margin-bottom:12px;padding:8px;background:#f5f5f5;border-radius:6px;font-size:12px">
            <strong>Total:</strong> ${alumnos.length} alumnos | 
            <span style="color:#2e7d32"><strong>Evaluados:</strong> ${res.total_evaluados ?? 0}</span> | 
            <span style="color:#d32f2f"><strong>No evaluados:</strong> ${res.total_no_evaluados ?? 0}</span>
          </div>` : ''}
          <table style="width:100%;border-collapse:collapse">
            <thead>
              <tr style="background:#f9f9f9;border-bottom:2px solid #ddd">
                <th style="padding:8px;text-align:left;font-size:12px">Estado</th>
                <th style="padding:8px;text-align:left;font-size:12px">Alumno</th>
                <th style="padding:8px;text-align:left;font-size:12px">CI</th>
                <th style="padding:8px;text-align:left;font-size:12px">Curso</th>
                <th style="padding:8px;text-align:left;font-size:12px">Grupo</th>
                <th style="padding:8px;text-align:center;font-size:12px">Acción</th>
              </tr>
            </thead>
            <tbody>
              ${alumnos.map(a => {
                const evaluado = a.evaluado_mes;
                const nombreCompleto = `${escapeHtml((a.apellidos || '') + ', ' + (a.nombres || ''))}`;
                return `
                  <tr style="border-bottom:1px solid #eee;${evaluado ? 'background:#e8f5e9;' : 'background:#fff3e0;'}" class="nc-ae-row" data-alumno-id="${a.id}">
                    <td style="padding:8px">
                      <span class="nc-pill" style="padding:4px 8px;font-size:11px;background:${evaluado ? '#4caf50' : '#ff9800'};color:#fff">
                        ${evaluado ? '✓ Evaluado' : '○ No evaluado'}
                      </span>
                    </td>
                    <td style="padding:8px;font-weight:${evaluado ? 'normal' : '600'}">${nombreCompleto}</td>
                    <td style="padding:8px">${escapeHtml(a.ci || '')}</td>
                    <td style="padding:8px">${escapeHtml(a.curso_nombre || '')}</td>
                    <td style="padding:8px">${escapeHtml(a.aula_nombre || '')}</td>
                    <td style="padding:8px;text-align:center">
                      ${!evaluado ? `<button class="nc-btn" style="padding:4px 12px;font-size:12px" onclick="registrarConductaDesdeModal(${a.id}, '${escapeHtml(nombreCompleto)}', ${a.curso_id || 'null'}, ${a.aula_id || 'null'})">Registrar</button>` : '<span style="color:#666;font-size:11px">Ya evaluado</span>'}
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        `;
      } catch (e) {
        listEl.innerHTML = `<div style="color:#b00;text-align:center;padding:20px">Error: ${escapeHtml(e.message)}</div>`;
      }
    };

    (function () {
      const btn = document.getElementById('nc_ae_btn_buscar');
      if (btn) btn.onclick = withButtonLock(btn, loadAlumnos, { loadingText: 'Buscando...' });
    })();
    const ncAeSearch = document.getElementById('nc_ae_search');
    if (ncAeSearch) ncAeSearch.addEventListener('keypress', (e) => { if (e.key === 'Enter') loadAlumnos(); });
    document.getElementById('nc_ae_filter').onchange = loadAlumnos;
    document.getElementById('nc_ae_curso').onchange = loadAlumnos;
    document.getElementById('nc_ae_aula').onchange = loadAlumnos;
    
    alumnosEvaluadosLoadFn = loadAlumnos;
    await loadAlumnos();
    } finally {
      window._ncOpenAlumnosEvaluadosPending = false;
    }
  }

  // Función auxiliar para registrar conducta desde el modal (protegida contra doble clic)
  window.registrarConductaDesdeModal = async function(alumnoId, nombreCompleto, cursoId, aulaId) {
    if (window._ncRegistrarConductaPending) return;
    window._ncRegistrarConductaPending = true;
    try {
    // Parsear nombre completo
    const partes = nombreCompleto.split(', ');
    const apellidos = partes[0] || '';
    const nombres = partes[1] || '';
    
    // Crear objeto alumno con los datos disponibles
    const alumno = {
      id: alumnoId,
      nombres: nombres,
      apellidos: apellidos,
      nombre: nombres,
      apellido: apellidos,
      curso_id: cursoId || null,
      aula_id: aulaId || null
    };
    
    // Guardar referencia al modal de alumnos evaluados antes de cerrarlo
    const modalAE = alumnosEvaluadosModalInstance;
    const reloadAE = alumnosEvaluadosLoadFn;
    
    // Cerrar el modal de alumnos evaluados temporalmente
    if (modalAE) {
      modalAE.close();
      alumnosEvaluadosModalInstance = null;
      alumnosEvaluadosLoadFn = null;
    }
    
    // Abrir el modal de registrar conducta
    const conductaModal = openConductaAlumnoModal(alumno);
    
    // Interceptar el cierre del modal de conducta para recargar el de alumnos evaluados
    const originalClose = conductaModal?.close;
    if (conductaModal && reloadAE) {
      conductaModal.close = function() {
        if (originalClose) originalClose.call(this);
        // Después de cerrar, reabrir y recargar el modal de alumnos evaluados
        setTimeout(() => {
          if (window.openAlumnosEvaluadosModal) {
            window.openAlumnosEvaluadosModal().then(() => {
              setTimeout(() => {
                if (alumnosEvaluadosLoadFn) alumnosEvaluadosLoadFn();
              }, 100);
            });
          }
        }, 300);
      };
    }
    } finally {
      window._ncRegistrarConductaPending = false;
    }
  };

  // Filtros Curso y Grupo de Conducta (Ver grupos y Conducta individual): varias opciones; Grupo se habilita al elegir un curso.
  let filtrosConducta = [];

  function montarFiltrosCursoGrupo(cursoId, aulaId) {
    filtrosConducta.forEach(c => c.el._ncMultiDestroy());
    const montar = (id, cfg) => {
      const ctrl = window.NC_Asistencia.createMultiCheckSelect({ id, allLabel: 'Todos', options: [], ...cfg });
      ctrl.el.style.flex = '0 0 200px';
      ctrl.el.querySelector('label').style.marginBottom = '0';
      document.getElementById(id).replaceWith(ctrl.el);
      return ctrl;
    };
    const curso = montar(cursoId, { label: 'Curso', options: cursos, onChange: () => syncGrupos() });
    const grupo = montar(aulaId, { label: 'Grupo' });
    filtrosConducta = [curso, grupo];
    const btn = grupo.el.querySelector('.nc-multi-check-btn');
    let pedido = 0;

    /** Deja solo los grupos de los cursos elegidos (los que ya estaban marcados y siguen valiendo quedan marcados). */
    async function syncGrupos() {
      const n = ++pedido;
      const ids = curso.getValues();
      let grupos = [];
      if (ids.length) {
        try {
          grupos = await api('/aulas?curso_ids=' + encodeURIComponent(ids.join(',')));
        } catch (e) {
          toast('ERROR: ' + e.message, 'err');
        }
        if (n !== pedido) return;
      }
      grupo.setOptions(grupos);
      btn.disabled = !ids.length;
      btn.style.opacity = ids.length ? '' : '.55';
      btn.style.cursor = ids.length ? 'pointer' : 'not-allowed';
      if (!ids.length) grupo.el.querySelector('.nc-multi-check-label').textContent = 'Seleccione un curso';
    }
    syncGrupos();

    return {
      agregarA(qs) {
        const c = curso.getValues(), g = grupo.getValues();
        if (c.length) qs.set('curso_ids', c.join(','));
        if (g.length) qs.set('aula_ids', g.join(','));
      },
      limpiar() {
        curso.setValues([]);
        syncGrupos();
      },
    };
  }

  // ===================== VER GRUPOS (listado con filtros por aula, facultad, carrera) =====================
  // ===================== VER GRUPOS (con paginación y selección múltiple) =====================
  function renderGrupos() {
    if (window.NC_AppState) window.NC_AppState.persistRoute({ mainTab: 'conducta-main', screen: 'grupos' });
    view.innerHTML = '';
    const card = el('div', { class: 'nc-card' });
    card.innerHTML = `
      <h3 style="margin:0 0 10px">Ver grupos — estudiantes por grupo o búsqueda general</h3>
      <div class="nc-row">
        <div class="nc-field">
          <label>Buscar (nombre o CI)</label>
          <input id="g_search" placeholder="Ej: Juan / 1234567" />
        </div>
        <div id="g_curso"></div>
        <div id="g_aula"></div>
        <div class="nc-field">
          <label>Facultad</label>
          <select id="g_facultad">${facultadesOptions(true)}</select>
        </div>
        <div class="nc-field">
          <label>Carrera</label>
          <select id="g_carrera"><option value="">Todas</option></select>
        </div>
        <div class="nc-field">
          <label>Ordenar</label>
          <select id="g_sortby">
            <option value="apellidos" selected>Apellido</option>
            <option value="nombres">Nombre</option>
            <option value="ci">CI</option>
          </select>
        </div>
        <button class="nc-btn" id="g_btn_buscar">Buscar</button>
        <button class="nc-btn secondary" id="g_btn_limpiar">Limpiar</button>
      </div>
      
      <div id="g_bulk_actions" style="display:none"></div>
      
      <div style="overflow:auto;margin-top:14px">
        <table>
          <thead>
            <tr id="g_thead_row">
              <th>Nombre</th><th>CI</th><th>Grupo</th><th>Curso</th><th>Carrera</th><th>Facultad</th><th>Acciones</th>
            </tr>
          </thead>
          <tbody id="g_tbody">
            <tr><td colspan="7" style="color:#666">Usá filtros y presioná Buscar.</td></tr>
          </tbody>
        </table>
      </div>
      
      <div id="g_pagination"></div>
    `;
    view.appendChild(card);

    const filtros = montarFiltrosCursoGrupo('g_curso', 'g_aula');

    // Sin paginación: mostrar todos los registros
    const gruposPaginator = new Paginator({
      itemsPerPage: 99999,
      onPageChange: () => renderGruposTable()
    });

    const gruposSelector = new BulkSelector({
      onSelectionChange: () => {
        gruposSelector.renderActionBar('g_bulk_actions', [
          {
            label: 'Eliminar seleccionados',
            className: 'nc-btn danger small',
            onClick: async (ids) => {
              try {
                setLoading(true);
                await bulkDeleteAlumnos(ids);
                toast('Alumnos eliminados correctamente.');
                gruposSelector.clear();
                runGruposSearch();
              } catch (error) {
                toast(error.message, 'err');
              } finally {
                setLoading(false);
              }
            }
          }
        ]);
      }
    });

    let currentRows = [];

    const selFac = document.getElementById('g_facultad');
    const selCar = document.getElementById('g_carrera');
    selFac.onchange = async () => {
      const fid = selFac.value;
      selCar.innerHTML = '<option value="">Todas</option>';
      if (!fid) return;
      const cars = await loadCarreras(fid);
      selCar.innerHTML = '<option value="">Todas</option>' + (cars.map(c => `<option value="${c.id}">${escapeHtml(c.nombre)}</option>`).join(''));
    };

    function renderGruposTable() {
      const tbody = document.getElementById('g_tbody');
      const theadRow = document.getElementById('g_thead_row');
      
      if (!currentRows || currentRows.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="color:#666">No hay alumnos con esos filtros.</td></tr>';
        gruposPaginator.renderControls('g_pagination');
        return;
      }

      const pageItems = gruposPaginator.getCurrentPageItems();
      const allPageIds = pageItems.map(r => r.id);
      const byId = {};
      pageItems.forEach(r => { byId[String(r.id)] = r; });

      // Encabezado de la tabla
      theadRow.innerHTML = `
        <th>Nombre</th><th>CI</th><th>Grupo</th><th>Curso</th><th>Carrera</th><th>Facultad</th><th>Acciones</th>
      `;

      tbody.innerHTML = pageItems.map(r => {
        return `
          <tr>
            <td>
              <button class="nc-link" data-act="view" data-id="${r.id}">${escapeHtml((r.nombres || r.nombre || '') + ' ' + (r.apellidos || r.apellido || ''))}</button>
            </td>
            <td>${escapeHtml(r.ci || '')}</td>
            <td>${escapeHtml(r.aula_nombre || '')}</td>
            <td>${escapeHtml(r.curso_nombre || '')}</td>
            <td>${escapeHtml(r.carrera_nombre || '')}</td>
            <td>${escapeHtml(r.facultad_nombre || '')}</td>
            <td>
              ${userPermissions.canManageStudents() ? `
                <button class="nc-btn secondary" data-act="edit" data-id="${r.id}" style="padding:6px 8px">Editar</button>
                <button class="nc-btn danger" data-act="del" data-id="${r.id}" style="padding:6px 8px;margin-left:4px">Eliminar</button>
              ` : ''}
            </td>
          </tr>
        `;
      }).join('');


      // Event listeners para acciones
      tbody.onclick = async (ev) => {
        const btn = ev.target.closest('button[data-act]');
        if (!btn) return;
        const id = btn.getAttribute('data-id');
        const act = btn.getAttribute('data-act');
        const row = byId[String(id)];
        if (!row) return;
        if (act === 'view') {
          const idx = currentRows.findIndex(r => String(r.id) === String(id));
          openAlumnoViewModal(row, (currentRows.length > 1 && idx >= 0) ? { list: currentRows, index: idx } : null);
          return;
        }
        if (act === 'edit') { openAlumnoEditModal(row, runGruposSearch); return; }
        if (act === 'del') {
          if (!confirm('¿Eliminar a ' + (row.nombres || '') + ' ' + (row.apellidos || '') + '?')) return;
          setLoading(true);
          try {
            await api('/alumnos/' + id, { method: 'DELETE' });
            toast('Alumno eliminado.');
            runGruposSearch();
          } catch (e) { toast('ERROR: ' + e.message, 'err'); }
          finally { setLoading(false); }
        }
      };

      gruposPaginator.renderControls('g_pagination');
    }

    async function runGruposSearch() {
      const search = document.getElementById('g_search').value.trim();
      const facultad_id = document.getElementById('g_facultad').value;
      const carrera_id = document.getElementById('g_carrera').value;
      const sort_by = document.getElementById('g_sortby').value;
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      filtros.agregarA(qs);
      if (facultad_id) qs.set('facultad_id', facultad_id);
      if (carrera_id) qs.set('carrera_id', carrera_id);
      qs.set('order_by', sort_by);
      qs.set('order', 'ASC');
      setLoading(true);
      try {
        const rows = await api('/alumnos' + (qs.toString() ? '?' + qs.toString() : ''));
        currentRows = rows;
        // Limpiar selección antes de establecer nuevos items
        gruposSelector.clear();
        gruposPaginator.setItems(rows);
        // Asegurar que el renderizado refleje el estado limpio
        renderGruposTable();
      } catch (e) {
        toast('ERROR: ' + e.message, 'err');
      } finally {
        setLoading(false);
      }
    }

    (function () {
      const btn = document.getElementById('g_btn_buscar');
      if (btn) btn.onclick = withButtonLock(btn, runGruposSearch, { loadingText: 'Buscando...' });
    })();
    document.getElementById('g_search').addEventListener('keypress', (e) => {
      if (e.key === 'Enter') runGruposSearch();
    });
    document.getElementById('g_btn_limpiar').onclick = () => {
      document.getElementById('g_search').value = '';
      filtros.limpiar();
      document.getElementById('g_facultad').value = '';
      document.getElementById('g_carrera').innerHTML = '<option value="">Todas</option>';
      runGruposSearch();
    };
  }

  // ===================== ASIGNACIÓN MASIVA (subgrupos y materias CASS) =====================
  function renderAsignacionMasiva() {
    view.innerHTML = '';
    const card = el('div', { class: 'nc-card' });
    card.innerHTML = `
      <h3 style="margin:0 0 6px">Asignación masiva</h3>
      <p style="margin:0 0 20px;color:#666;font-size:14px">Configurar materias por curso (auto-inscripción) e inscribir estudiantes en materias (casos especiales). También podés agregar, desvincular o mover alumnos entre grupos.</p>
      <div class="nc-tabs" style="margin-bottom:16px">
        <button type="button" class="nc-tab" data-am-sub="curso-materias" data-active="1">Materias por curso</button>
        <button type="button" class="nc-tab" data-am-sub="subgrupos" data-active="0">Agregar a grupos</button>
        <button type="button" class="nc-tab" data-am-sub="desvincular-grupos" data-active="0">Desvincular / mover</button>
        ${''}
        <button type="button" class="nc-tab" data-am-sub="materias" data-active="0">Inscribir en Materias</button>
        <button type="button" class="nc-tab" data-am-sub="materias-grupo" data-active="0">Materias por grupo</button>
        ${userPermissions.isAdmin() ? '<button type="button" class="nc-tab" data-am-sub="cursos" data-active="0">Cursos</button>' : ''}
      </div>
      <div id="am_curso_materias_panel" class="nc-card" style="margin-top:0;padding:16px">
        <h4 style="margin:0 0 12px">Materias por curso</h4>
        <p style="margin:0 0 16px;color:#666;font-size:13px">Asigná las materias que corresponden a cada curso. Los alumnos que registres o edites con ese curso quedarán inscritos automáticamente en esas materias.</p>
        <div class="nc-row" style="flex-wrap:wrap;gap:12px;margin-bottom:16px">
          <div class="nc-field"><label>Curso</label><select id="am_cm_curso">${cursosOptions(true)}</select></div>
          <button class="nc-btn" id="am_cm_cargar" style="align-self:flex-end">Cargar materias</button>
        </div>
        <div id="am_cm_materias_wrap" style="display:none;margin-bottom:16px">
          <div style="display:flex;flex-wrap:wrap;gap:12px;margin-bottom:12px">
            <span style="font-weight:600;width:100%">Materias del curso:</span>
            <div id="am_cm_materias" style="display:flex;flex-wrap:wrap;gap:8px"></div>
          </div>
          <div class="nc-row" style="gap:8px;flex-wrap:wrap">
            <button class="nc-btn" id="am_cm_guardar">Guardar materias</button>
            <button class="nc-btn secondary" id="am_cm_aplicar">Aplicar a alumnos existentes</button>
          </div>
        </div>
        <p id="am_cm_msg" style="margin:12px 0 0;color:#666;font-size:13px">Seleccioná un curso y presioná Cargar materias para ver o editar las materias asignadas.</p>
      </div>
      <div id="am_subgrupos_panel" class="nc-card" style="margin-top:0;padding:16px;display:none">
        <h4 style="margin:0 0 12px">Agregar alumnos a un grupo (sin quitar otros)</h4>
        <div class="nc-row" style="flex-wrap:wrap;gap:12px;margin-bottom:12px">
          <div class="nc-field"><label>Grupo destino</label><select id="am_sg_aula">${aulasOptions(true)}</select></div>
          <button class="nc-btn" id="am_sg_cargar" style="align-self:flex-end">Cargar alumnos</button>
        </div>
        <div class="nc-row" style="flex-wrap:wrap;gap:12px;margin-bottom:8px">
          <div class="nc-field" style="flex:1;min-width:220px">
            <label>Buscar (nombre o CI)</label>
            <input id="am_sg_search" placeholder="Ej: Juan / 1234567" />
          </div>
        </div>
        <div id="am_sg_bulk" style="display:none;margin-bottom:12px"></div>
        <div style="overflow:auto;max-height:320px">
          <table><thead><tr><th><input type="checkbox" id="am_sg_select_all" title="Seleccionar todos" /></th><th>Nombre</th><th>CI</th><th>Grupo (actual)</th><th>Curso</th><th>Carrera</th><th>Facultad</th></tr></thead><tbody id="am_sg_tbody"></tbody></table>
        </div>
        <p id="am_sg_msg" style="margin:12px 0 0;color:#666;font-size:13px">Elegí el grupo destino, escribí el criterio de búsqueda y presioná Cargar alumnos.</p>
      </div>
      <div id="am_desvincular_panel" class="nc-card" style="margin-top:0;padding:16px;display:none">
        <h4 style="margin:0 0 12px">Desvincular alumnos de un grupo o moverlos a otro</h4>
        <p style="margin:0 0 16px;color:#666;font-size:13px">Seleccioná el grupo del que querés quitar alumnos. Podés desvincularlos únicamente o, opcionalmente, asignarlos de inmediato a otro grupo existente.</p>
        <div class="nc-row" style="flex-wrap:wrap;gap:12px;margin-bottom:12px">
          <div class="nc-field"><label>Grupo origen</label><select id="am_dv_aula_origen">${aulasOptions(false)}</select></div>
          <div class="nc-field"><label>Grupo destino (opcional)</label><select id="am_dv_aula_destino">${aulasOptions(true)}</select></div>
          <button class="nc-btn" id="am_dv_cargar" style="align-self:flex-end">Cargar alumnos</button>
        </div>
        <div class="nc-row" style="flex-wrap:wrap;gap:12px;margin-bottom:8px">
          <div class="nc-field" style="flex:1;min-width:220px">
            <label>Buscar (nombre o CI)</label>
            <input id="am_dv_search" placeholder="Ej: Juan / 1234567" />
          </div>
          <div class="nc-field">
            <label>Ordenar por</label>
            <select id="am_dv_order_by">
              <option value="apellidos" selected>Apellido</option>
              <option value="nombres">Nombre</option>
            </select>
          </div>
        </div>
        <div id="am_dv_bulk" style="display:none;margin-bottom:12px"></div>
        <div style="overflow:auto;max-height:320px">
          <table><thead><tr><th><input type="checkbox" id="am_dv_select_all" title="Seleccionar todos" /></th><th>Nombre</th><th>CI</th><th>Grupos actuales</th><th>Curso</th><th>Carrera</th><th>Facultad</th></tr></thead><tbody id="am_dv_tbody"></tbody></table>
        </div>
        <p id="am_dv_msg" style="margin:12px 0 0;color:#666;font-size:13px">Elegí el grupo origen y presioná Cargar alumnos para ver quiénes pertenecen a ese grupo.</p>
      </div>
      ${userPermissions.isAdmin() ? `
      <div id="am_subgrupos_config_panel" class="nc-card" style="margin-top:0;padding:16px;display:none">
        <h4 style="margin:0 0 12px">Configuración de subgrupos (por curso o por carrera)</h4>
        <p style="margin:0 0 16px;color:#666;font-size:13px">Definí los subgrupos que se usarán en Marcar asistencia. Podés crear una configuración para un curso entero o para una carrera. Ej: 1,2,3 o A,B,C.</p>
        <div class="nc-row" style="flex-wrap:wrap;gap:12px;margin-bottom:16px">
          <div class="nc-field"><label>Tipo</label><select id="am_sgc_tipo"><option value="curso">Por curso</option><option value="carrera">Por carrera</option></select></div>
          <div class="nc-field" id="am_sgc_facultad_wrap"><label>Facultad</label><select id="am_sgc_facultad">${facultadesOptions(true)}</select></div>
          <div class="nc-field" id="am_sgc_curso_wrap"><label>Curso</label><select id="am_sgc_curso"><option value="">Seleccione curso</option></select></div>
          <div class="nc-field" id="am_sgc_carrera_wrap" style="display:none"><label>Carrera</label><select id="am_sgc_carrera"><option value="">Seleccione carrera</option></select></div>
          <div class="nc-field"><label>Subgrupos (ej: 1,2,3 o A,B,C)</label><input type="text" id="am_sgc_subgrupos" placeholder="1,2,3" /></div>
          <button class="nc-btn" id="am_sgc_crear" style="align-self:flex-end">Crear</button>
        </div>
        <div style="overflow:auto;max-height:280px">
          <table><thead><tr><th>Tipo</th><th>Curso / Carrera</th><th>Subgrupos</th><th></th></tr></thead><tbody id="am_sgc_tbody"></tbody></table>
        </div>
      </div>
      ` : ''}
      ${userPermissions.isAdmin() ? `
      <div id="am_cursos_panel" class="nc-card" style="margin-top:0;padding:16px;display:none">
        <h4 style="margin:0 0 12px">Asignar o desvincular cursos</h4>
        <p style="margin:0 0 12px;color:#666;font-size:13px">Seleccioná un curso y alumnos para asignarlo o desvincularlo. Si necesitás cambiar facultad o carrera, usá las opciones de destino y el botón separado.</p>
        <div class="nc-row" style="flex-wrap:wrap;gap:12px;margin-bottom:12px">
          <div class="nc-field">
            <label>Curso</label>
            <select id="am_cur_curso">${cursosOptions(false)}</select>
          </div>
          <div class="nc-field">
            <label>Grupo (opcional)</label>
            <select id="am_cur_grupo">${aulasOptions(true)}</select>
          </div>
          <div class="nc-field">
            <label>Facultad (opcional)</label>
            <select id="am_cur_facultad">${facultadesOptions(true)}</select>
          </div>
          <button class="nc-btn" id="am_cur_cargar" style="align-self:flex-end">Cargar alumnos</button>
        </div>
        <div class="nc-row" style="flex-wrap:wrap;gap:12px;margin-bottom:12px">
          <div class="nc-field">
            <label>Facultad destino (opcional)</label>
            <select id="am_cur_facultad_dest">${facultadesOptions(true)}</select>
          </div>
          <div class="nc-field">
            <label>Carrera destino (opcional)</label>
            <select id="am_cur_carrera_dest"><option value="">Seleccione carrera</option></select>
          </div>
        </div>
        <div class="nc-row" style="flex-wrap:wrap;gap:12px;margin-bottom:8px">
          <div class="nc-field" style="flex:1;min-width:220px">
            <label>Buscar (nombre o CI)</label>
            <input id="am_cur_search" placeholder="Ej: Juan / 1234567" />
          </div>
        </div>
        <div id="am_cur_bulk" style="display:none;margin-bottom:12px"></div>
        <div style="overflow:auto;max-height:320px">
          <table><thead><tr><th><input type="checkbox" id="am_cur_select_all" title="Seleccionar todos" /></th><th>Nombre</th><th>CI</th><th>Grupo</th><th>Curso actual</th><th>Carrera</th><th>Facultad</th></tr></thead><tbody id="am_cur_tbody"></tbody></table>
        </div>
        <p id="am_cur_msg" style="margin:12px 0 0;color:#666;font-size:13px">Seleccioná un curso y filtros, luego Cargar alumnos.</p>
      </div>
      ` : ''}
      <div id="am_materias_panel" class="nc-card" style="margin-top:0;padding:16px;display:none">
        <h4 style="margin:0 0 12px">Inscribir o quitar estudiantes de una materia</h4>
        <div class="nc-row" style="flex-wrap:wrap;gap:12px;margin-bottom:12px">
          <div class="nc-field"><label>Materia</label><select id="am_mat_materia"><option value="">Seleccione materia</option></select></div>
          <div class="nc-field"><label>Grupo (opcional)</label><select id="am_mat_aula">${aulasOptions(true)}</select></div>
          <button class="nc-btn" id="am_mat_cargar" style="align-self:flex-end">Cargar alumnos</button>
        </div>
        <div class="nc-row" style="flex-wrap:wrap;gap:12px;margin-bottom:8px">
          <div class="nc-field" style="flex:1;min-width:220px">
            <label>Buscar (nombre o CI)</label>
            <input id="am_mat_search" placeholder="Ej: Juan / 1234567" />
          </div>
        </div>
        <div id="am_mat_bulk" style="display:none;margin-bottom:12px"></div>
        <div style="overflow:auto;max-height:320px">
          <table><thead><tr><th><input type="checkbox" id="am_mat_select_all" title="Seleccionar todos" /></th><th>Nombre</th><th>CI</th><th>Grupo</th><th>Curso</th><th>Carrera</th><th>Facultad</th><th>Inscrito en esta materia</th></tr></thead><tbody id="am_mat_tbody"></tbody></table>
        </div>
        <p id="am_mat_msg" style="margin:12px 0 0;color:#666;font-size:13px">Seleccioná materia y presioná Cargar alumnos. Marcá a quienes querés inscribir o quitar.</p>
      </div>

      <div id="am_materias_grupo_panel" class="nc-card" style="margin-top:0;padding:16px;display:none">
        <h4 style="margin:0 0 12px">Materias por grupo</h4>
        <p style="margin:0 0 16px;color:#666;font-size:13px">
          Configurá las materias de un grupo completo. Podés ver qué materias ya tiene ese grupo y guardar cambios.
        </p>
        <div class="nc-row" style="flex-wrap:wrap;gap:12px;margin-bottom:16px">
          <div class="nc-field"><label>Grupo</label><select id="am_mg_aula">${aulasOptions(true)}</select></div>
          <button class="nc-btn" id="am_mg_cargar" style="align-self:flex-end" type="button">Cargar materias</button>
        </div>
        <div id="am_mg_materias_wrap" style="display:none;margin-bottom:16px">
          <div style="display:flex;flex-wrap:wrap;gap:12px;margin-bottom:12px">
            <span style="font-weight:600;width:100%">Materias del grupo:</span>
            <div id="am_mg_materias" style="display:flex;flex-wrap:wrap;gap:8px"></div>
          </div>
          <div class="nc-row" style="gap:8px;flex-wrap:wrap">
            <button class="nc-btn" id="am_mg_guardar" type="button">Guardar materias</button>
          </div>
        </div>
        <p id="am_mg_msg" style="margin:12px 0 0;color:#666;font-size:13px">Seleccioná un grupo y presioná Cargar materias para ver o editar sus materias inscritas.</p>
      </div>
    `;
    view.appendChild(card);

    // ---------- Config. subgrupos: manejos básicos de UI ----------
    const tipoSel = document.getElementById('am_sgc_tipo');
    const cursoWrap = document.getElementById('am_sgc_curso_wrap');
    const carreraWrap = document.getElementById('am_sgc_carrera_wrap');
    const carreraSel = document.getElementById('am_sgc_carrera');
    const facWrap = document.getElementById('am_sgc_facultad_wrap');
    const facSel = document.getElementById('am_sgc_facultad');

    async function loadAllCarrerasIntoSelect(selectEl) {
      try {
        const rows = await api('/carreras');
        let opts = '<option value="">Seleccione carrera</option>';
        if (Array.isArray(rows)) {
          opts += rows.map(c => `<option value="${c.id}">${escapeHtml(c.nombre)}</option>`).join('');
        } else if (rows && Array.isArray(rows.items)) {
          opts += rows.items.map(c => `<option value="${c.id}">${escapeHtml(c.nombre)}</option>`).join('');
        }
        selectEl.innerHTML = opts;
        selectEl.dataset.loaded = '1';
      } catch (e) {
        toast('No se pudieron cargar las carreras.', 'err');
      }
    }

    function rebuildAmSgcCursoOptions() {
      if (!facSel) return;
      const fid = Number(facSel.value || 0);
      const sel = document.getElementById('am_sgc_curso');
      if (!sel) return;
      let opts = '<option value="">Seleccione curso</option>';
      for (const c of cursos) {
        const cFac = c.facultad_id != null ? Number(c.facultad_id) : 0;
        // Si la facultad está seleccionada, filtramos SOLO cuando el curso ya tiene facultad asignada diferente.
        // Los cursos sin facultad quedan visibles para poder configurarlos.
        if (fid && cFac && cFac !== fid) continue;
        opts += `<option value="${c.id}">${escapeHtml(c.nombre)}</option>`;
      }
      sel.innerHTML = opts;
    }

    if (facSel) {
      facSel.addEventListener('change', () => {
        rebuildAmSgcCursoOptions();
      });
    }

    if (tipoSel && cursoWrap && carreraWrap && carreraSel && facWrap && facSel) {
      tipoSel.addEventListener('change', () => {
        const v = tipoSel.value || 'curso';
        if (v === 'curso') {
          facWrap.style.display = '';
          cursoWrap.style.display = '';
          carreraWrap.style.display = 'none';
          rebuildAmSgcCursoOptions();
        } else {
          facWrap.style.display = 'none';
          cursoWrap.style.display = 'none';
          carreraWrap.style.display = '';
          if (!carreraSel.dataset.loaded) {
            loadAllCarrerasIntoSelect(carreraSel);
          }
        }
      });
      // estado inicial
      if (tipoSel.value === 'carrera') {
        facWrap.style.display = 'none';
        cursoWrap.style.display = 'none';
        carreraWrap.style.display = '';
        if (!carreraSel.dataset.loaded) {
          loadAllCarrerasIntoSelect(carreraSel);
        }
      } else {
        facWrap.style.display = '';
        cursoWrap.style.display = '';
        carreraWrap.style.display = 'none';
        rebuildAmSgcCursoOptions();
      }
    }

    // --------- Config. subgrupos: CRUD básico ----------
    const amSgcTbody = document.getElementById('am_sgc_tbody');
    const amSgcCrearBtn = document.getElementById('am_sgc_crear');
    const amSgcSubInput = document.getElementById('am_sgc_subgrupos');
    const amSgcCursoSel = document.getElementById('am_sgc_curso');

    async function loadSubgruposConfigTable() {
      if (!amSgcTbody) return;
      try {
        const rows = await api('/subgrupos-config');
        const list = Array.isArray(rows) ? rows : (rows && Array.isArray(rows.items) ? rows.items : []);
        if (!list.length) {
          amSgcTbody.innerHTML = '<tr><td colspan="3" style="color:#666">Todavía no hay configuraciones de subgrupos.</td></tr>';
          return;
        }
        amSgcTbody.innerHTML = list.map(r => {
          const tipoLabel = r.tipo === 'carrera' ? 'Por carrera' : 'Por curso';
          const nombreConf = r.tipo === 'carrera'
            ? (r.carrera_nombre || `Carrera #${r.carrera_id}`)
            : (r.curso_nombre || `Curso #${r.curso_id}`);
          const safeId = Number(r.id);
          return `<tr>
            <td>${escapeHtml(tipoLabel)}</td>
            <td>${escapeHtml(nombreConf || '')}</td>
            <td>${escapeHtml(r.subgrupos || '')}</td>
            <td><button class="nc-btn secondary" data-sg-del="${safeId}">Eliminar</button></td>
          </tr>`;
        }).join('');

        amSgcTbody.querySelectorAll('[data-sg-del]').forEach(btn => {
          btn.addEventListener('click', async () => {
            const id = Number(btn.getAttribute('data-sg-del'));
            if (!id) return;
            if (!confirm('¿Eliminar esta configuración de subgrupos?')) return;
            try {
              await api(`/subgrupos-config/${id}`, { method: 'DELETE' });
              toast('Configuración eliminada.');
              await loadSubgruposConfigTable();
            } catch (e) {
              toast('No se pudo eliminar la configuración.', 'err');
            }
          });
        });
      } catch (e) {
        amSgcTbody.innerHTML = '<tr><td colspan="3" style="color:#a00">Error al cargar las configuraciones.</td></tr>';
      }
    }

    if (amSgcCrearBtn && tipoSel && amSgcSubInput && amSgcCursoSel && carreraSel && facSel) {
      amSgcCrearBtn.addEventListener('click', async () => {
        const tipo = tipoSel.value || 'curso';
        const sub = (amSgcSubInput.value || '').trim();
        if (!sub) {
          toast('Ingresá la lista de subgrupos (ej: 1,2,3 o A,B,C).', 'err');
          return;
        }
        let payload = { tipo, subgrupos: sub };
        if (tipo === 'curso') {
          const fid = facSel.value;
          const cid = amSgcCursoSel.value;
          if (!fid) {
            toast('Seleccioná una facultad.', 'err');
            return;
          }
          if (!cid) {
            toast('Seleccioná un curso.', 'err');
            return;
          }
          payload.curso_id = Number(cid);
        } else {
          const carid = carreraSel.value;
          if (!carid) {
            toast('Seleccioná una carrera.', 'err');
            return;
          }
          payload.carrera_id = Number(carid);
        }
        try {
          await api('/subgrupos-config', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          toast('Configuración de subgrupos creada.');
          amSgcSubInput.value = '';
          await loadSubgruposConfigTable();
        } catch (e) {
          toast('No se pudo crear la configuración.', 'err');
        }
      });
      // cargar tabla al entrar si el panel existe
      loadSubgruposConfigTable();
    }

    let amMateriasList = [];
    (async () => {
      try {
        const res = await api('/materias?activo=1');
        amMateriasList = (res && res.items) ? res.items : [];
        const sel = document.getElementById('am_mat_materia');
        if (sel) sel.innerHTML = '<option value="">Seleccione materia</option>' + (amMateriasList.map(m => `<option value="${m.id}">${escapeHtml(m.nombre)}</option>`).join(''));
      } catch (_) {}
    })();

    card.querySelectorAll('[data-am-sub]').forEach(btn => {
      btn.onclick = () => {
        const sub = btn.getAttribute('data-am-sub');
        card.querySelectorAll('[data-am-sub]').forEach(b => b.dataset.active = (b.getAttribute('data-am-sub') === sub ? '1' : '0'));
        document.getElementById('am_curso_materias_panel').style.display = sub === 'curso-materias' ? 'block' : 'none';
        document.getElementById('am_subgrupos_panel').style.display = sub === 'subgrupos' ? 'block' : 'none';
        const dvPanel = document.getElementById('am_desvincular_panel');
        if (dvPanel) dvPanel.style.display = sub === 'desvincular-grupos' ? 'block' : 'none';
        const cfgPanel = document.getElementById('am_subgrupos_config_panel');
        if (cfgPanel) cfgPanel.style.display = sub === 'subgrupos-config' ? 'block' : 'none';
        document.getElementById('am_materias_panel').style.display = sub === 'materias' ? 'block' : 'none';
        const mgPanel = document.getElementById('am_materias_grupo_panel');
        if (mgPanel) mgPanel.style.display = sub === 'materias-grupo' ? 'block' : 'none';
        const curPanel = document.getElementById('am_cursos_panel');
        if (curPanel) curPanel.style.display = sub === 'cursos' ? 'block' : 'none';
      };
    });

    let amCmMateriasList = [];
    let amCmMateriaIds = [];
    async function loadAmCmMaterias() {
      const cursoId = document.getElementById('am_cm_curso').value;
      if (!cursoId) return;
      try {
        const [matRes, curRes] = await Promise.all([
          api('/materias?activo=1'),
          api('/asistencia/cursos/' + cursoId + '/materias')
        ]);
        amCmMateriasList = (matRes && matRes.items) ? matRes.items : [];
        amCmMateriaIds = (curRes && curRes.materia_ids) ? curRes.materia_ids : [];
        const wrap = document.getElementById('am_cm_materias_wrap');
        const div = document.getElementById('am_cm_materias');
        if (!div) return;
        div.innerHTML = amCmMateriasList.map(m => {
          const checked = amCmMateriaIds.indexOf(m.id) !== -1;
          return `<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer"><input type="checkbox" class="am_cm_cb" data-materia-id="${m.id}" ${checked ? 'checked' : ''} />${escapeHtml(m.nombre)}</label>`;
        }).join('');
        wrap.style.display = 'block';
      } catch (e) {
        toast('Error: ' + (e.message || 'No se pudo cargar'), 'err');
      }
    }
    document.getElementById('am_cm_cargar').onclick = () => loadAmCmMaterias();
    document.getElementById('am_cm_guardar').onclick = async () => {
      const cursoId = document.getElementById('am_cm_curso').value;
      if (!cursoId) { toast('Seleccioná un curso.', 'err'); return; }
      const cbs = document.querySelectorAll('#am_cm_materias .am_cm_cb:checked');
      const materiaIds = Array.from(cbs).map(cb => Number(cb.getAttribute('data-materia-id')));
      try {
        setLoading(true);
        await api('/asistencia/cursos/' + cursoId + '/materias', { method: 'POST', body: JSON.stringify({ materia_ids: materiaIds }) });
        toast('Materias guardadas. Los nuevos alumnos de este curso se inscribirán automáticamente.');
      } catch (e) {
        toast('Error: ' + (e.message || 'No se pudo guardar'), 'err');
      } finally {
        setLoading(false);
      }
    };
    document.getElementById('am_cm_aplicar').onclick = async () => {
      const cursoId = document.getElementById('am_cm_curso').value;
      if (!cursoId) { toast('Seleccioná un curso.', 'err'); return; }
      if (!confirm('¿Inscribir a todos los alumnos existentes de este curso en las materias configuradas?')) return;
      try {
        setLoading(true);
        const res = await api('/asistencia/cursos/' + cursoId + '/materias/aplicar', { method: 'POST' });
        toast('Inscripciones aplicadas: ' + (res.inscritos ?? 0) + ' para ' + (res.alumnos ?? 0) + ' alumnos.');
      } catch (e) {
        toast('Error: ' + (e.message || 'No se pudo aplicar'), 'err');
      } finally {
        setLoading(false);
      }
    };

    let amSgRows = [];
    let amDvRows = [];
    let amMatRows = [];
    let amCurRows = [];
    let amMatInscritos = {};
    let amSgSelected = new Set();
    let amDvSelected = new Set();
    let amCurSelected = new Set();
    let amMatSelected = new Set();
    let amMatMateriaSet = new Set();

    function renderAmSgTable() {
      const tbody = document.getElementById('am_sg_tbody');
      if (!tbody) return;
      const searchEl = document.getElementById('am_sg_search');
      const msgEl = document.getElementById('am_sg_msg');
      const wrapDiv = tbody.closest('div');
      const term = (searchEl && searchEl.value ? searchEl.value : '').toLowerCase().trim();
      let rows = amSgRows || [];
      if (term) {
        rows = rows.filter(a => {
          const nombre = ((a.nombres || '') + ' ' + (a.apellidos || '')).toLowerCase();
          const ci = String(a.ci || '').toLowerCase();
          return nombre.includes(term) || ci.includes(term);
        });
      }
      tbody.innerHTML = rows.length ? rows.map(a => {
        const id = Number(a.id);
        const checked = amSgSelected.has(id) ? ' checked' : '';
        return `<tr><td class="nc-checkbox-cell"><input type="checkbox" class="am_sg_cb" data-id="${id}"${checked} /></td>
        <td>${escapeHtml((a.nombres || '') + ' ' + (a.apellidos || ''))}</td><td>${escapeHtml(a.ci || '')}</td>
        <td>${escapeHtml(a.aula_nombre || '')}</td><td>${escapeHtml(a.curso_nombre || '')}</td><td>${escapeHtml(a.carrera_nombre || '')}</td><td>${escapeHtml(a.facultad_nombre || '')}</td></tr>`;
      }).join('') : '<tr><td colspan="7" style="color:#666">No hay alumnos que coincidan con la búsqueda.</td></tr>';
      if (msgEl) msgEl.style.display = amSgRows.length ? 'none' : 'block';
      const bulk = document.getElementById('am_sg_bulk');
      if (bulk) { bulk.style.display = amSgSelected.size ? 'block' : 'none'; }
      const selAll = document.getElementById('am_sg_select_all');
      if (selAll && rows.length) {
        const allIds = rows.map(a => Number(a.id));
        selAll.checked = allIds.length > 0 && allIds.every(id => amSgSelected.has(id));
      }
      if (wrapDiv) wrapDiv.style.display = amSgRows.length ? 'block' : 'none';
    }

    function renderAmMatTable() {
      const tbody = document.getElementById('am_mat_tbody');
      if (!tbody) return;
      const searchEl = document.getElementById('am_mat_search');
      const msgEl = document.getElementById('am_mat_msg');
      const wrapDiv = tbody.closest('div');
      const term = (searchEl && searchEl.value ? searchEl.value : '').toLowerCase().trim();
      let rows = amMatRows || [];
      if (term) {
        rows = rows.filter(a => {
          const nombre = ((a.nombres || '') + ' ' + (a.apellidos || '')).toLowerCase();
          const ci = String(a.ci || '').toLowerCase();
          return nombre.includes(term) || ci.includes(term);
        });
      }
      tbody.innerHTML = rows.length ? rows.map(a => {
        const id = Number(a.id);
        const inscrito = amMatMateriaSet.has(id);
        const checked = amMatSelected.has(id) ? ' checked' : '';
        return `<tr><td class="nc-checkbox-cell"><input type="checkbox" class="am_mat_cb" data-id="${id}" data-inscrito="${inscrito ? '1' : '0'}"${checked} /></td>
        <td>${escapeHtml((a.nombres || '') + ' ' + (a.apellidos || ''))}</td><td>${escapeHtml(a.ci || '')}</td>
        <td>${escapeHtml(a.aula_nombre || '')}</td><td>${escapeHtml(a.curso_nombre || '')}</td><td>${escapeHtml(a.carrera_nombre || '')}</td><td>${escapeHtml(a.facultad_nombre || '')}</td>
        <td>${inscrito ? 'Sí' : 'No'}</td></tr>`;
      }).join('') : '<tr><td colspan="8" style="color:#666">No hay alumnos que coincidan con la búsqueda.</td></tr>';
      if (msgEl) msgEl.style.display = amMatRows.length ? 'none' : 'block';
      const bulk = document.getElementById('am_mat_bulk');
      if (bulk) { bulk.style.display = amMatSelected.size ? 'block' : 'none'; }
      const selAll = document.getElementById('am_mat_select_all');
      if (selAll && rows.length) {
        const allIds = rows.map(a => Number(a.id));
        selAll.checked = allIds.length > 0 && allIds.every(id => amMatSelected.has(id));
      }
      if (wrapDiv) wrapDiv.style.display = amMatRows.length ? 'block' : 'none';
    }

    function renderAmCurTable() {
      const tbody = document.getElementById('am_cur_tbody');
      if (!tbody) return;
      const searchEl = document.getElementById('am_cur_search');
      const msgEl = document.getElementById('am_cur_msg');
      const wrapDiv = tbody.closest('div');
      const term = (searchEl && searchEl.value ? searchEl.value : '').toLowerCase().trim();
      let rows = amCurRows || [];
      if (term) {
        rows = rows.filter(a => {
          const nombre = ((a.nombres || '') + ' ' + (a.apellidos || '')).toLowerCase();
          const ci = String(a.ci || '').toLowerCase();
          return nombre.includes(term) || ci.includes(term);
        });
      }
      tbody.innerHTML = rows.length ? rows.map(a => {
        const id = Number(a.id);
        const checked = amCurSelected.has(id) ? ' checked' : '';
        return `<tr><td class="nc-checkbox-cell"><input type="checkbox" class="am_cur_cb" data-id="${id}"${checked} /></td>
        <td>${escapeHtml((a.nombres || '') + ' ' + (a.apellidos || ''))}</td><td>${escapeHtml(a.ci || '')}</td>
        <td>${escapeHtml(a.aula_nombre || '')}</td><td>${escapeHtml(a.curso_nombre || '')}</td><td>${escapeHtml(a.carrera_nombre || '')}</td><td>${escapeHtml(a.facultad_nombre || '')}</td></tr>`;
      }).join('') : '<tr><td colspan="7" style="color:#666">No hay alumnos que coincidan con la búsqueda.</td></tr>';
      if (msgEl) msgEl.style.display = amCurRows.length ? 'none' : 'block';
      const bulk = document.getElementById('am_cur_bulk');
      if (bulk) {
        bulk.style.display = amCurSelected.size ? 'block' : 'none';
        const countEl = bulk.querySelector('#am_cur_count');
        if (countEl) countEl.textContent = String(amCurSelected.size);
      }
      const selAll = document.getElementById('am_cur_select_all');
      if (selAll && rows.length) {
        const allIds = rows.map(a => Number(a.id));
        selAll.checked = allIds.length > 0 && allIds.every(id => amCurSelected.has(id));
      }
      if (wrapDiv) wrapDiv.style.display = amCurRows.length ? 'block' : 'none';
    }

    const amSgSearch = document.getElementById('am_sg_search');
    if (amSgSearch) amSgSearch.addEventListener('input', () => renderAmSgTable());
    const amMatSearch = document.getElementById('am_mat_search');
    if (amMatSearch) amMatSearch.addEventListener('input', () => renderAmMatTable());

    document.getElementById('am_sg_cargar').onclick = withButtonLock(document.getElementById('am_sg_cargar'), async () => {
      const aula_id = document.getElementById('am_sg_aula').value;
      const term = document.getElementById('am_sg_search').value.trim();
      if (!aula_id) { toast('Seleccioná el grupo destino.', 'err'); return; }
      setLoading(true);
      try {
        let url = '/alumnos?order_by=apellidos&order=ASC';
        if (term.length >= 2) {
          url += '&search=' + encodeURIComponent(term);
        }
        const rows = await api(url);
        amSgRows = Array.isArray(rows) ? rows : (rows && rows.items ? rows.items : []);
        amSgSelected = new Set();
        renderAmSgTable();
        if (!amSgRows.length) {
          toast('No se encontraron alumnos con ese criterio.', 'err');
        }
      } catch (e) {
        toast('Error: ' + e.message, 'err');
      } finally {
        setLoading(false);
      }
    });

    document.getElementById('am_sg_select_all').onchange = function() {
      card.querySelectorAll('.am_sg_cb').forEach(cb => {
        cb.checked = this.checked;
        const id = Number(cb.getAttribute('data-id'));
        if (this.checked) amSgSelected.add(id); else amSgSelected.delete(id);
      });
      toggleAmSgBulk();
    };
    function toggleAmSgBulk() {
      const n = amSgSelected.size;
      const bulk = document.getElementById('am_sg_bulk');
      bulk.style.display = n ? 'block' : 'none';
      bulk.innerHTML = n ? `<button type="button" class="nc-btn" id="am_sg_aplicar">Agregar al grupo a ${n} seleccionado(s)</button>` : '';
      const aplic = document.getElementById('am_sg_aplicar');
      if (aplic) aplic.onclick = withButtonLock(aplic, async () => {
        const aula_id = document.getElementById('am_sg_aula').value;
        const ids = Array.from(amSgSelected);
        if (!ids.length) return;
        if (!aula_id) { toast('Seleccioná el grupo destino.', 'err'); return; }
        setLoading(true);
        try {
          await api('/alumnos/bulk-aula-add', {
            method: 'POST',
            body: JSON.stringify({ aula_id: Number(aula_id), alumno_ids: ids }),
          });
          toast(ids.length + ' alumno(s) agregados al grupo.');
        } catch (e) {
          toast('Error al agregar al grupo: ' + (e.message || e), 'err');
        } finally {
          setLoading(false);
        }
        document.getElementById('am_sg_cargar').click();
      }, { loadingText: 'Guardando...' });
    }

    // --------- Desvincular / mover alumnos de grupo ----------
    function sortAmDvRows(rows) {
      const sortSel = document.getElementById('am_dv_order_by');
      const sortBy = (sortSel && sortSel.value) ? sortSel.value : 'apellidos';
      const primary = sortBy === 'nombres' ? 'nombres' : 'apellidos';
      const secondary = sortBy === 'nombres' ? 'apellidos' : 'nombres';
      return rows.slice().sort((a, b) => {
        const va = String(a[primary] || '').toLocaleLowerCase('es');
        const vb = String(b[primary] || '').toLocaleLowerCase('es');
        const cmp = va.localeCompare(vb, 'es', { sensitivity: 'base' });
        if (cmp !== 0) return cmp;
        const va2 = String(a[secondary] || '').toLocaleLowerCase('es');
        const vb2 = String(b[secondary] || '').toLocaleLowerCase('es');
        return va2.localeCompare(vb2, 'es', { sensitivity: 'base' });
      });
    }

    function renderAmDvTable() {
      const tbody = document.getElementById('am_dv_tbody');
      if (!tbody) return;
      const searchEl = document.getElementById('am_dv_search');
      const msgEl = document.getElementById('am_dv_msg');
      const wrapDiv = tbody.closest('div');
      const term = (searchEl && searchEl.value ? searchEl.value : '').toLowerCase().trim();
      let rows = amDvRows || [];
      if (term) {
        rows = rows.filter(a => {
          const nombre = ((a.nombres || '') + ' ' + (a.apellidos || '')).toLowerCase();
          const ci = String(a.ci || '').toLowerCase();
          return nombre.includes(term) || ci.includes(term);
        });
      }
      rows = sortAmDvRows(rows);
      tbody.innerHTML = rows.length ? rows.map(a => {
        const id = Number(a.id);
        const checked = amDvSelected.has(id) ? ' checked' : '';
        return `<tr><td class="nc-checkbox-cell"><input type="checkbox" class="am_dv_cb" data-id="${id}"${checked} /></td>
        <td>${escapeHtml((a.nombres || '') + ' ' + (a.apellidos || ''))}</td><td>${escapeHtml(a.ci || '')}</td>
        <td>${escapeHtml(a.aula_nombre || '')}</td><td>${escapeHtml(a.curso_nombre || '')}</td><td>${escapeHtml(a.carrera_nombre || '')}</td><td>${escapeHtml(a.facultad_nombre || '')}</td></tr>`;
      }).join('') : '<tr><td colspan="7" style="color:#666">No hay alumnos que coincidan con la búsqueda.</td></tr>';
      if (msgEl) msgEl.style.display = amDvRows.length ? 'none' : 'block';
      toggleAmDvBulk();
      const selAll = document.getElementById('am_dv_select_all');
      if (selAll && rows.length) {
        const allIds = rows.map(a => Number(a.id));
        selAll.checked = allIds.length > 0 && allIds.every(id => amDvSelected.has(id));
      }
      if (wrapDiv) wrapDiv.style.display = amDvRows.length ? 'block' : 'none';
    }

    function toggleAmDvBulk() {
      const n = amDvSelected.size;
      const bulk = document.getElementById('am_dv_bulk');
      if (!bulk) return;
      bulk.style.display = n ? 'block' : 'none';
      const destSel = document.getElementById('am_dv_aula_destino');
      const destId = destSel && destSel.value ? destSel.value : '';
      let html = `<button type="button" class="nc-btn secondary" id="am_dv_desvincular">Desvincular ${n} seleccionado(s) del grupo</button>`;
      if (destId) {
        html += ` <button type="button" class="nc-btn" id="am_dv_mover">Mover ${n} seleccionado(s) al grupo destino</button>`;
      }
      bulk.innerHTML = html;

      const btnDesv = document.getElementById('am_dv_desvincular');
      if (btnDesv) btnDesv.onclick = withButtonLock(btnDesv, () => runAmDvAction(false), { loadingText: 'Desvinculando...' });

      const btnMover = document.getElementById('am_dv_mover');
      if (btnMover) btnMover.onclick = withButtonLock(btnMover, () => runAmDvAction(true), { loadingText: 'Moviendo...' });
    }

    async function runAmDvAction(withMove) {
      const origenId = document.getElementById('am_dv_aula_origen').value;
      const destId = document.getElementById('am_dv_aula_destino').value;
      const ids = Array.from(amDvSelected);
      if (!ids.length) return;
      if (!origenId) { toast('Seleccioná el grupo origen.', 'err'); return; }
      if (withMove) {
        if (!destId) { toast('Seleccioná el grupo destino para mover alumnos.', 'err'); return; }
        if (String(destId) === String(origenId)) { toast('El grupo destino debe ser distinto al origen.', 'err'); return; }
      }
      const origenNombre = (document.getElementById('am_dv_aula_origen').selectedOptions[0] || {}).text || 'grupo origen';
      const destNombre = withMove ? ((document.getElementById('am_dv_aula_destino').selectedOptions[0] || {}).text || 'grupo destino') : '';
      const msg = withMove
        ? `¿Mover ${ids.length} alumno(s) de "${origenNombre}" a "${destNombre}"?`
        : `¿Desvincular ${ids.length} alumno(s) del grupo "${origenNombre}"?`;
      if (!confirm(msg)) return;

      setLoading(true);
      try {
        await api('/alumnos/bulk-aula-remove', {
          method: 'POST',
          body: JSON.stringify({ aula_id: Number(origenId), alumno_ids: ids }),
        });
        if (withMove) {
          await api('/alumnos/bulk-aula-add', {
            method: 'POST',
            body: JSON.stringify({ aula_id: Number(destId), alumno_ids: ids }),
          });
          toast(ids.length + ' alumno(s) movidos al grupo destino.');
        } else {
          toast(ids.length + ' alumno(s) desvinculados del grupo.');
        }
        amDvSelected = new Set();
        document.getElementById('am_dv_cargar').click();
      } catch (e) {
        toast('Error: ' + (e.message || e), 'err');
      } finally {
        setLoading(false);
      }
    }

    const amDvSearch = document.getElementById('am_dv_search');
    if (amDvSearch) amDvSearch.addEventListener('input', () => renderAmDvTable());
    const amDvOrderSel = document.getElementById('am_dv_order_by');
    if (amDvOrderSel) amDvOrderSel.addEventListener('change', () => renderAmDvTable());
    const amDvDestSel = document.getElementById('am_dv_aula_destino');
    if (amDvDestSel) amDvDestSel.addEventListener('change', () => toggleAmDvBulk());

    const amDvCargarBtn = document.getElementById('am_dv_cargar');
    if (amDvCargarBtn) {
      amDvCargarBtn.onclick = withButtonLock(amDvCargarBtn, async () => {
        const aula_id = document.getElementById('am_dv_aula_origen').value;
        if (!aula_id) { toast('Seleccioná el grupo origen.', 'err'); return; }
        setLoading(true);
        try {
          const orderBy = (document.getElementById('am_dv_order_by') || {}).value || 'apellidos';
          const rows = await api('/alumnos?aula_id=' + encodeURIComponent(aula_id) + '&order_by=' + encodeURIComponent(orderBy) + '&order=ASC');
          amDvRows = Array.isArray(rows) ? rows : (rows && rows.items ? rows.items : []);
          amDvSelected = new Set();
          renderAmDvTable();
          if (!amDvRows.length) {
            toast('No hay alumnos en ese grupo.', 'err');
          }
        } catch (e) {
          toast('Error: ' + e.message, 'err');
        } finally {
          setLoading(false);
        }
      });
    }

    const amDvSelectAll = document.getElementById('am_dv_select_all');
    if (amDvSelectAll) {
      amDvSelectAll.onchange = function() {
        card.querySelectorAll('.am_dv_cb').forEach(cb => {
          cb.checked = this.checked;
          const id = Number(cb.getAttribute('data-id'));
          if (this.checked) amDvSelected.add(id); else amDvSelected.delete(id);
        });
        toggleAmDvBulk();
      };
    }

    // --------- Asignar cursos masivamente ----------
    const amCurSearch = document.getElementById('am_cur_search');
    if (amCurSearch) amCurSearch.addEventListener('input', () => renderAmCurTable());
    const facDestSel = document.getElementById('am_cur_facultad_dest');
    const carDestSel = document.getElementById('am_cur_carrera_dest');
    if (facDestSel && carDestSel) {
      facDestSel.addEventListener('change', async () => {
        const fid = facDestSel.value;
        if (!fid) {
          carDestSel.innerHTML = '<option value="">Seleccione carrera</option>';
          return;
        }
        try {
          const rows = await api('/carreras?facultad_id=' + encodeURIComponent(fid));
          const list = Array.isArray(rows) ? rows : (rows && Array.isArray(rows.items) ? rows.items : []);
          carDestSel.innerHTML = '<option value="">Seleccione carrera</option>' + list.map(c => `<option value="${c.id}">${escapeHtml(c.nombre)}</option>`).join('');
        } catch (_) {
          carDestSel.innerHTML = '<option value="">Error al cargar</option>';
        }
      });
    }
    const amCurCargarBtn = document.getElementById('am_cur_cargar');
    if (amCurCargarBtn) {
      amCurCargarBtn.addEventListener('click', async () => {
        const cursoSel = document.getElementById('am_cur_curso');
        const grupoSel = document.getElementById('am_cur_grupo');
        const facSel2 = document.getElementById('am_cur_facultad');
        const msgEl = document.getElementById('am_cur_msg');
        const tbody = document.getElementById('am_cur_tbody');
        amCurRows = [];
        amCurSelected = new Set();
        if (tbody) tbody.innerHTML = '<tr><td colspan="7" style="color:#666">Cargando alumnos...</td></tr>';
        let q = '/alumnos?';
        const params = [];
        if (grupoSel && grupoSel.value) params.push('aula_id=' + encodeURIComponent(grupoSel.value));
        if (facSel2 && facSel2.value) params.push('facultad_id=' + encodeURIComponent(facSel2.value));
        if (params.length) q += params.join('&');
        try {
          const res = await api(q);
          amCurRows = (res && res.items) ? res.items : (Array.isArray(res) ? res : []);
          renderAmCurTable();
        } catch (e) {
          if (msgEl) msgEl.textContent = 'Error al cargar alumnos: ' + (e.message || e);
        }
      });
    }
    const amCurSelectAll = document.getElementById('am_cur_select_all');
    if (amCurSelectAll) {
      amCurSelectAll.addEventListener('change', () => {
        const tbody = document.getElementById('am_cur_tbody');
        if (!tbody) return;
        const checks = tbody.querySelectorAll('.am_cur_cb');
        amCurSelected = new Set();
        checks.forEach(cb => {
          cb.checked = amCurSelectAll.checked;
          if (amCurSelectAll.checked) {
            const id = Number(cb.getAttribute('data-id'));
            if (id) amCurSelected.add(id);
          }
        });
        renderAmCurTable();
      });
    }
    const amCurTbody = document.getElementById('am_cur_tbody');
    if (amCurTbody) {
      amCurTbody.addEventListener('change', (e) => {
        const t = e.target;
        if (t && t.classList.contains('am_cur_cb')) {
          const id = Number(t.getAttribute('data-id'));
          if (!id) return;
          if (t.checked) amCurSelected.add(id); else amCurSelected.delete(id);
          renderAmCurTable();
        }
      });
    }
    const amCurBulk = document.getElementById('am_cur_bulk');
    if (amCurBulk) {
      amCurBulk.innerHTML = '<div class="nc-bulk-actions"><div class="nc-bulk-info">Alumnos seleccionados: <strong id="am_cur_count">0</strong></div><div class="nc-bulk-buttons"><button type="button" class="nc-btn primary" id="am_cur_aplicar">Asignar curso</button><button type="button" class="nc-btn danger" id="am_cur_desvincular">Desvincular curso</button><button type="button" class="nc-btn secondary" id="am_cur_aplicar_fac">Asignar facultad/carrera</button></div></div>';
      const countEl = amCurBulk.querySelector('#am_cur_count');
      function updateAmCurCount() {
        if (countEl) countEl.textContent = String(amCurSelected.size);
      }
      updateAmCurCount();
      const btnAplicar = amCurBulk.querySelector('#am_cur_aplicar');
      if (btnAplicar) {
        btnAplicar.addEventListener('click', async () => {
          const cursoSel = document.getElementById('am_cur_curso');
          if (!cursoSel || !cursoSel.value) {
            toast('Seleccioná un curso.', 'err');
            return;
          }
          if (!amCurSelected.size) {
            toast('Seleccioná al menos un alumno.', 'err');
            return;
          }
          if (!confirm('¿Asignar el curso seleccionado a los alumnos marcados?')) return;
          try {
            setLoading(true);
            await api('/alumnos/bulk-curso', {
              method: 'POST',
              body: JSON.stringify({
                curso_id: Number(cursoSel.value),
                alumno_ids: Array.from(amCurSelected),
              }),
            });
            toast('Curso asignado correctamente a los alumnos seleccionados.');
            const cargar = document.getElementById('am_cur_cargar');
            if (cargar) cargar.click();
          } catch (e) {
            toast('Error al asignar curso: ' + (e.message || e), 'err');
          } finally {
            setLoading(false);
          }
        });
      }
      const btnDesvincular = amCurBulk.querySelector('#am_cur_desvincular');
      if (btnDesvincular) {
        btnDesvincular.addEventListener('click', async () => {
          const cursoSel = document.getElementById('am_cur_curso');
          if (!cursoSel || !cursoSel.value) {
            toast('Seleccioná el curso a desvincular.', 'err');
            return;
          }
          if (!amCurSelected.size) {
            toast('Seleccioná al menos un alumno.', 'err');
            return;
          }
          const cursoNombre = cursoSel.options[cursoSel.selectedIndex]
            ? cursoSel.options[cursoSel.selectedIndex].text
            : 'el curso seleccionado';
          if (!confirm('¿Desvincular a los alumnos marcados de ' + cursoNombre + '?')) return;
          try {
            setLoading(true);
            await api('/alumnos/bulk-curso-remove', {
              method: 'POST',
              body: JSON.stringify({
                curso_id: Number(cursoSel.value),
                alumno_ids: Array.from(amCurSelected),
              }),
            });
            toast('Alumnos desvinculados del curso correctamente.');
            amCurSelected = new Set();
            const cargar = document.getElementById('am_cur_cargar');
            if (cargar) cargar.click();
          } catch (e) {
            toast('Error al desvincular curso: ' + (e.message || e), 'err');
          } finally {
            setLoading(false);
          }
        });
      }
      const btnAplicarFac = amCurBulk.querySelector('#am_cur_aplicar_fac');
      if (btnAplicarFac) {
        btnAplicarFac.addEventListener('click', async () => {
          const facDestSel = document.getElementById('am_cur_facultad_dest');
          const carDestSel = document.getElementById('am_cur_carrera_dest');
          const facultadId = facDestSel && facDestSel.value ? Number(facDestSel.value) : null;
          const carreraId  = carDestSel && carDestSel.value ? Number(carDestSel.value) : null;
          if (!facultadId && !carreraId) {
            toast('Seleccioná al menos una facultad destino o una carrera destino.', 'err');
            return;
          }
          if (!amCurSelected.size) {
            toast('Seleccioná al menos un alumno.', 'err');
            return;
          }
          if (!confirm('¿Asignar la facultad/carrera seleccionada a los alumnos marcados?')) return;
          try {
            setLoading(true);
            await api('/alumnos/bulk-facultad-carrera', {
              method: 'POST',
              body: JSON.stringify({
                facultad_id: facultadId,
                carrera_id: carreraId,
                alumno_ids: Array.from(amCurSelected),
              }),
            });
            toast('Facultad/carrera asignadas correctamente a los alumnos seleccionados.');
          } catch (e) {
            toast('Error al asignar facultad/carrera: ' + (e.message || e), 'err');
          } finally {
            setLoading(false);
          }
        });
      }
      // Actualizar contador cuando cambie la selección
      const origRenderAmCurTable = renderAmCurTable;
      renderAmCurTable = function() {
        origRenderAmCurTable();
        updateAmCurCount();
      };
    }
    card.addEventListener('change', (e) => {
      if (e.target && e.target.classList.contains('am_sg_cb')) {
        const id = Number(e.target.getAttribute('data-id'));
        if (e.target.checked) amSgSelected.add(id); else amSgSelected.delete(id);
        toggleAmSgBulk();
      }
      if (e.target && e.target.classList.contains('am_dv_cb')) {
        const id = Number(e.target.getAttribute('data-id'));
        if (e.target.checked) amDvSelected.add(id); else amDvSelected.delete(id);
        toggleAmDvBulk();
      }
    });

    document.getElementById('am_mat_cargar').onclick = withButtonLock(document.getElementById('am_mat_cargar'), async () => {
      const materia_id = document.getElementById('am_mat_materia').value;
      if (!materia_id) { toast('Seleccioná una materia.', 'err'); return; }
      const aula_id = document.getElementById('am_mat_aula').value;
      setLoading(true);
      try {
        let url = '/alumnos';
        if (aula_id) url += '?aula_id=' + encodeURIComponent(aula_id);
        const rows = await api(url);
        amMatRows = Array.isArray(rows) ? rows : (rows && rows.items ? rows.items : []);
        amMatSelected = new Set();
        amMatMateriaSet = new Set();
        try {
          const resIds = await api('/asistencia/materias/' + encodeURIComponent(materia_id) + '/alumnos');
          const idsArr = (resIds && resIds.alumno_ids) ? resIds.alumno_ids : [];
          idsArr.forEach(id => { amMatMateriaSet.add(Number(id)); });
        } catch (_) {}
        renderAmMatTable();
      } catch (e) {
        toast('Error: ' + e.message, 'err');
      } finally {
        setLoading(false);
      }
    });

    document.getElementById('am_mat_select_all').onchange = function() {
      card.querySelectorAll('.am_mat_cb').forEach(cb => {
        cb.checked = this.checked;
        const id = Number(cb.getAttribute('data-id'));
        if (this.checked) amMatSelected.add(id); else amMatSelected.delete(id);
      });
      toggleAmMatBulk();
    };
    function toggleAmMatBulk() {
      const n = amMatSelected.size;
      const bulk = document.getElementById('am_mat_bulk');
      bulk.style.display = n ? 'block' : 'none';
      bulk.innerHTML = n ? `<button type="button" class="nc-btn" id="am_mat_inscribir">Inscribir ${n} en esta materia</button> <button type="button" class="nc-btn secondary" id="am_mat_quitar">Quitar ${n} de esta materia</button>` : '';
      const inscribir = document.getElementById('am_mat_inscribir');
      const quitar = document.getElementById('am_mat_quitar');
      if (inscribir) inscribir.onclick = withButtonLock(inscribir, applyAmMatBulk.bind(null, true), { loadingText: 'Guardando...' });
      if (quitar) quitar.onclick = withButtonLock(quitar, applyAmMatBulk.bind(null, false), { loadingText: 'Guardando...' });
    }
    async function applyAmMatBulk(inscribir) {
      const materia_id = Number(document.getElementById('am_mat_materia').value);
      if (!materia_id) return;
      const ids = Array.from(amMatSelected);
      if (!ids.length) return;
      setLoading(true);
      try {
        const path = inscribir ? '/asistencia/materias/' + materia_id + '/inscribir' : '/asistencia/materias/' + materia_id + '/quitar';
        const res = await api(path, { method: 'POST', body: JSON.stringify({ alumno_ids: ids }) });
        const n = inscribir ? (res.inscritos ?? 0) : (res.quitados ?? 0);
        toast((inscribir ? 'Inscritos' : 'Quitados') + ': ' + n);
      } catch (e) {
        toast('Error: ' + (e.message || 'No se pudo completar'), 'err');
      }
      setLoading(false);
      document.getElementById('am_mat_cargar').click();
    }
    card.addEventListener('change', (e) => {
      if (e.target && e.target.classList.contains('am_mat_cb')) {
        const id = Number(e.target.getAttribute('data-id'));
        if (e.target.checked) amMatSelected.add(id); else amMatSelected.delete(id);
        toggleAmMatBulk();
      }
    });

    // --------- Materias por grupo (estilo materias por curso) ----------
    let amMgMateriasList = [];
    let amMgMateriaIds = [];

    async function getAlumnoIdsByAula(aulaId) {
      const rows = await api('/alumnos?aula_id=' + encodeURIComponent(aulaId) + '&order_by=apellidos&order=ASC');
      const list = (rows && rows.items) ? rows.items : (Array.isArray(rows) ? rows : []);
      return list.map(x => Number(x.id)).filter(id => id > 0);
    }

    async function loadAmMgMaterias() {
      const aulaEl = document.getElementById('am_mg_aula');
      const aulaId = aulaEl ? Number(aulaEl.value || 0) : 0;
      if (!aulaId) { toast('Seleccioná un grupo.', 'err'); return; }
      setLoading(true);
      try {
        const matRes = await api('/materias?activo=1');
        amMgMateriasList = (matRes && matRes.items) ? matRes.items : [];
        const checks = await Promise.all(amMgMateriasList.map(async (m) => {
          try {
            const res = await api('/asistencia/materias/' + encodeURIComponent(m.id) + '/grupos');
            const groups = (res && res.items) ? res.items : [];
            return groups.some(g => Number(g.id) === aulaId) ? Number(m.id) : null;
          } catch (_) {
            return null;
          }
        }));
        amMgMateriaIds = checks.filter(v => v !== null);
        const wrap = document.getElementById('am_mg_materias_wrap');
        const div = document.getElementById('am_mg_materias');
        if (!div || !wrap) return;
        div.innerHTML = amMgMateriasList.map(m => {
          const checked = amMgMateriaIds.indexOf(Number(m.id)) !== -1;
          return `<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer"><input type="checkbox" class="am_mg_cb" data-materia-id="${m.id}" ${checked ? 'checked' : ''} />${escapeHtml(m.nombre)}</label>`;
        }).join('');
        wrap.style.display = 'block';
        const msg = document.getElementById('am_mg_msg');
        if (msg) msg.textContent = 'Materias cargadas. Podés ajustar checks y guardar.';
      } catch (e) {
        toast('Error: ' + (e.message || 'No se pudo cargar'), 'err');
      } finally {
        setLoading(false);
      }
    }

    const amMgCargar = document.getElementById('am_mg_cargar');
    if (amMgCargar) amMgCargar.onclick = withButtonLock(amMgCargar, loadAmMgMaterias, { loadingText: 'Cargando...' });

    const amMgGuardar = document.getElementById('am_mg_guardar');
    if (amMgGuardar) {
      amMgGuardar.onclick = withButtonLock(amMgGuardar, async () => {
        const aulaEl = document.getElementById('am_mg_aula');
        const aulaId = aulaEl ? Number(aulaEl.value || 0) : 0;
        if (!aulaId) { toast('Seleccioná un grupo.', 'err'); return; }

        const cbs = document.querySelectorAll('#am_mg_materias .am_mg_cb:checked');
        const selectedMateriaIds = Array.from(cbs).map(cb => Number(cb.getAttribute('data-materia-id')));
        const currentSet = new Set((amMgMateriaIds || []).map(Number));
        const selectedSet = new Set((selectedMateriaIds || []).map(Number));
        const toAdd = Array.from(selectedSet).filter(id => !currentSet.has(id));
        const toRemove = Array.from(currentSet).filter(id => !selectedSet.has(id));

        if (!toAdd.length && !toRemove.length) {
          toast('No hay cambios para guardar.');
          return;
        }

        setLoading(true);
        try {
          const alumno_ids = await getAlumnoIdsByAula(aulaId);
          if (!alumno_ids.length) {
            toast('El grupo seleccionado no tiene alumnos activos.', 'err');
            return;
          }

          let totalIns = 0;
          let totalQui = 0;
          for (const materiaId of toAdd) {
            const res = await api('/asistencia/materias/' + encodeURIComponent(materiaId) + '/inscribir', {
              method: 'POST',
              body: JSON.stringify({ alumno_ids }),
            });
            totalIns += Number(res && res.inscritos ? res.inscritos : 0);
          }
          for (const materiaId of toRemove) {
            const res = await api('/asistencia/materias/' + encodeURIComponent(materiaId) + '/quitar', {
              method: 'POST',
              body: JSON.stringify({ alumno_ids }),
            });
            totalQui += Number(res && res.quitados ? res.quitados : 0);
          }

          toast('Materias por grupo actualizadas. Inscritos: ' + totalIns + '. Quitados: ' + totalQui + '.');
          await loadAmMgMaterias();
        } catch (e) {
          toast('Error: ' + (e.message || 'No se pudo guardar'), 'err');
        } finally {
          setLoading(false);
        }
      }, { loadingText: 'Guardando...' });
    }
  }

  // ===================== MIS REGISTROS DE CONDUCTA =====================
  function renderMisRegistros() {
    if (window.NC_AppState) window.NC_AppState.persistRoute({ mainTab: 'conducta-main', screen: 'mis-registros' });
    view.innerHTML = '';
    const card = el('div', { class: 'nc-card' });
    const subTabs = [
      { id: 'mr-individual', label: 'Individuales' },
      { id: 'mr-grupal', label: 'Grupales' },
    ];
    const today = new Date().toISOString().slice(0, 10);
    const from30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    card.innerHTML = `
      <h3 style="margin:0 0 14px">Mis Registros de Conducta</h3>
      <div class="nc-row nc-tabs" style="margin-bottom:14px" id="mr_subtabs">
        ${subTabs.map(t => `<button type="button" class="nc-tab" data-mr-sub="${t.id}">${t.label}</button>`).join('')}
      </div>
      <div class="nc-row" style="flex-wrap:wrap;gap:10px;margin-bottom:14px">
        <div class="nc-field"><label>Buscar (alumno o CI)</label><input type="text" id="mr_search" placeholder="Nombre, apellido o CI" style="min-width:180px;padding:8px" /></div>
        <div class="nc-field"><label>Curso</label><select id="mr_curso">${cursosOptions(true)}</select></div>
        <div class="nc-field"><label>Grupo</label><select id="mr_aula">${aulasOptions(true)}</select></div>
        <div class="nc-field"><label>Desde</label><input type="date" id="mr_from" value="${from30}" /></div>
        <div class="nc-field"><label>Hasta</label><input type="date" id="mr_to" value="${today}" /></div>
        <button class="nc-btn" id="mr_btn_buscar" style="align-self:flex-end">Buscar</button>
      </div>
      <div id="mr_content" style="overflow:auto;min-height:200px">
        <p style="opacity:.7">Seleccioná Individuales o Grupales y presioná Buscar.</p>
      </div>
    `;
    view.appendChild(card);

    let currentSub = 'mr-individual';
    let lastIndividual = [];
    let lastGrupales = [];

    function setSub(id) {
      currentSub = id;
      card.querySelectorAll('[data-mr-sub]').forEach(b => { b.dataset.active = (b.dataset.mrSub === id ? '1' : '0'); });
      renderMrContent();
    }

    async function loadMisRegistros() {
      const qs = new URLSearchParams();
      qs.set('tipo', currentSub === 'mr-grupal' ? 'grupal' : 'individual');
      const search = document.getElementById('mr_search').value.trim();
      if (search) qs.set('search', search);
      const curso_id = document.getElementById('mr_curso').value;
      if (curso_id) qs.set('curso_id', curso_id);
      const aula_id = document.getElementById('mr_aula').value;
      if (aula_id) qs.set('aula_id', aula_id);
      const from = document.getElementById('mr_from').value;
      if (from) qs.set('from', from);
      const to = document.getElementById('mr_to').value;
      if (to) qs.set('to', to);
      setLoading(true);
      try {
        const res = await api('/conducta/mis-registros?' + qs.toString());
        const items = res.items || [];
        if (currentSub === 'mr-grupal') lastGrupales = items;
        else lastIndividual = items;
        renderMrContent();
      } catch (e) {
        toast('Error: ' + e.message, 'err');
        document.getElementById('mr_content').innerHTML = '<p style="color:#b00">Error al cargar.</p>';
      } finally {
        setLoading(false);
      }
    }

    function renderMrContent() {
      const cont = document.getElementById('mr_content');
      if (!cont) return;
      if (currentSub === 'mr-individual') {
        const items = lastIndividual;
        if (items.length === 0) {
          cont.innerHTML = '<p style="opacity:.7">No hay registros individuales con esos filtros.</p>';
          return;
        }
        cont.innerHTML = `
          <p style="margin-bottom:12px;font-weight:600;font-size:14px">Total: <strong>${items.length}</strong> registro${items.length !== 1 ? 's' : ''}</p>
          <table class="nc-table" style="width:100%;border-collapse:collapse;font-size:13px">
            <thead><tr style="background:#f5f5f5">
              <th style="padding:8px">Alumno</th><th style="padding:8px">CI</th><th style="padding:8px">Fecha</th><th style="padding:8px">Grupo</th><th style="padding:8px">Curso</th>
              <th style="padding:8px">Resp.Acad.</th><th style="padding:8px">Respeto</th><th style="padding:8px">Part.Act.</th><th style="padding:8px">Autocont.</th><th style="padding:8px">Auton.Comp.</th><th style="padding:8px">Pres.Orden</th>
              <th style="padding:8px">Acción</th>
            </tr></thead>
            <tbody>
              ${items.map(r => {
                const nombre = escapeHtml((r.nombres || '') + ' ' + (r.apellidos || ''));
                const obs = (r.observacion_item || '').replace(/"/g, '&quot;');
                return `<tr>
                  <td style="padding:8px">${nombre}</td>
                  <td style="padding:8px">${escapeHtml(r.ci || '')}</td>
                  <td style="padding:8px">${escapeHtml(r.fecha || '')}</td>
                  <td style="padding:8px">${escapeHtml(r.aula_nombre || '')}</td>
                  <td style="padding:8px">${escapeHtml(r.curso_nombre || '')}</td>
                  <td style="padding:8px">${r.responsabilidad_academica ?? 0}</td>
                  <td style="padding:8px">${r.respeto_convivencia ?? 0}</td>
                  <td style="padding:8px">${r.participacion_actitud ?? 0}</td>
                  <td style="padding:8px">${r.autocontrol_disciplina ?? 0}</td>
                  <td style="padding:8px">${r.autonomia_compromiso ?? 0}</td>
                  <td style="padding:8px">${r.presentacion_orden ?? 0}</td>
                  <td style="padding:8px">
                    <button type="button" class="nc-btn secondary small nc-mr-edit" data-item-id="${r.item_id || ''}" data-legacy-id="${r.es_legacy ? r.id : ''}" data-fecha="${escapeHtml(r.fecha || '')}" data-obs="${obs}"
                      data-score-resp-acad="${r.responsabilidad_academica ?? 0}" data-score-resp-conv="${r.respeto_convivencia ?? 0}" data-score-part-act="${r.participacion_actitud ?? 0}"
                      data-score-autocont="${r.autocontrol_disciplina ?? 0}" data-score-auton-comp="${r.autonomia_compromiso ?? 0}" data-score-pres-ord="${r.presentacion_orden ?? 0}">Editar</button>
                  </td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        `;
        cont.querySelectorAll('.nc-mr-edit').forEach(btn => {
          btn.onclick = () => {
            const itemId = btn.getAttribute('data-item-id') || null;
            const legacyId = btn.getAttribute('data-legacy-id') || null;
            openEditConductaModal({
              itemId: itemId || null,
              legacyId: legacyId || null,
              fecha: btn.getAttribute('data-fecha') || '',
              observacion_item: (btn.getAttribute('data-obs') || '').replace(/&quot;/g, '"'),
              scores: {
                responsabilidad_academica: Number(btn.getAttribute('data-score-resp-acad') || 0),
                respeto_convivencia: Number(btn.getAttribute('data-score-resp-conv') || 0),
                participacion_actitud: Number(btn.getAttribute('data-score-part-act') || 0),
                autocontrol_disciplina: Number(btn.getAttribute('data-score-autocont') || 0),
                autonomia_compromiso: Number(btn.getAttribute('data-score-auton-comp') || 0),
                presentacion_orden: Number(btn.getAttribute('data-score-pres-ord') || 0)
              }
            }, () => loadMisRegistros());
          };
        });
      } else {
        const items = lastGrupales;
        if (items.length === 0) {
          cont.innerHTML = '<p style="opacity:.7">No hay registros grupales con esos filtros.</p>';
          return;
        }
        cont.innerHTML = `
          <p style="margin-bottom:12px;font-weight:600;font-size:14px">Total: <strong>${items.length}</strong> registro${items.length !== 1 ? 's' : ''}</p>
          <table class="nc-table" style="width:100%;border-collapse:collapse;font-size:13px">
            <thead><tr style="background:#f5f5f5">
              <th style="padding:8px">Fecha</th><th style="padding:8px">Grupo</th><th style="padding:8px">Curso</th><th style="padding:8px">Alumnos</th><th style="padding:8px">Ver</th>
            </tr></thead>
            <tbody>
              ${items.map(r => `
                <tr>
                  <td style="padding:8px">${escapeHtml(r.fecha || '')}</td>
                  <td style="padding:8px">${escapeHtml(r.aula_nombre || '')}</td>
                  <td style="padding:8px">${escapeHtml(r.curso_nombre || '')}</td>
                  <td style="padding:8px">${r.cantidad_alumnos ?? 0}</td>
                  <td style="padding:8px"><button type="button" class="nc-btn secondary small nc-mr-ver-grupal" data-eid="${r.evaluacion_id}">Ver detalle</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        `;
        cont.querySelectorAll('.nc-mr-ver-grupal').forEach(btn => {
          btn.onclick = async () => {
            const eid = btn.getAttribute('data-eid');
            setLoading(true);
            try {
              const res = await api('/conducta/mis-registros/' + eid);
              const h = res.header || {};
              const list = res.items || [];
              const body = el('div');
              body.innerHTML = `
                <div style="margin-bottom:12px">
                  <p><strong>Fecha:</strong> ${escapeHtml(h.fecha || '')} · <strong>Grupo:</strong> ${escapeHtml(h.aula_nombre || '')} · <strong>Curso:</strong> ${escapeHtml(h.curso_nombre || '')}</p>
                  ${h.observacion_general ? `<p style="opacity:.9">Obs. general: ${escapeHtml(h.observacion_general)}</p>` : ''}
                </div>
                <div style="max-height:400px;overflow:auto">
                  <table class="nc-table" style="width:100%;font-size:12px;border-collapse:collapse">
                    <thead><tr style="background:#f0f0f0">
                      <th style="padding:6px">Alumno</th><th style="padding:6px">CI</th>
                      <th style="padding:6px">R.Acad</th><th style="padding:6px">Respeto</th><th style="padding:6px">Part.</th><th style="padding:6px">Autoc.</th><th style="padding:6px">Auton.</th><th style="padding:6px">Pres.</th><th style="padding:6px">Obs.</th>
                    </tr></thead>
                    <tbody>
                      ${list.map(it => `
                        <tr style="border-bottom:1px solid #eee">
                          <td style="padding:6px">${escapeHtml((it.nombres || '') + ' ' + (it.apellidos || ''))}</td>
                          <td style="padding:6px">${escapeHtml(it.ci || '')}</td>
                          <td style="padding:6px">${it.responsabilidad_academica ?? 0}</td>
                          <td style="padding:6px">${it.respeto_convivencia ?? 0}</td>
                          <td style="padding:6px">${it.participacion_actitud ?? 0}</td>
                          <td style="padding:6px">${it.autocontrol_disciplina ?? 0}</td>
                          <td style="padding:6px">${it.autonomia_compromiso ?? 0}</td>
                          <td style="padding:6px">${it.presentacion_orden ?? 0}</td>
                          <td style="padding:6px;max-width:150px">${escapeHtml((it.observacion_item || '').slice(0, 50))}${(it.observacion_item || '').length > 50 ? '…' : ''}</td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>
                </div>
              `;
              openModal('Registro de conducta grupal', body, [{ label: 'Cerrar', className: 'secondary', onClick: (m) => m.close() }]);
            } catch (e) {
              toast('Error: ' + e.message, 'err');
            } finally {
              setLoading(false);
            }
          };
        });
      }
    }

    card.querySelectorAll('[data-mr-sub]').forEach(b => {
      b.onclick = () => setSub(b.dataset.mrSub);
    });
    (function () {
      const btn = document.getElementById('mr_btn_buscar');
      if (btn) btn.onclick = withButtonLock(btn, loadMisRegistros, { loadingText: 'Buscando...' });
    })();
    document.getElementById('mr_search').addEventListener('keypress', (e) => { if (e.key === 'Enter') loadMisRegistros(); });
    setSub('mr-individual');
  }

  // ===================== LISTADO POR GRUPO (PDF) =====================
  async function downloadGrupoListaPdf(aulaId, aulaNombre, estado) {
    const extra = (estado === 'inactivos' || estado === 'listas') ? ('&estado=' + encodeURIComponent(estado)) : '';
    let url = `${API}/aulas/${encodeURIComponent(aulaId)}/lista/pdf?nc_ts=${Date.now()}${extra}`;
    const headers = {};
    if (NC_APP && NC_APP.nonce) headers['X-WP-Nonce'] = NC_APP.nonce;
    const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers });
    if (!res.ok) {
      const err = await res.text().catch(() => '');
      let msg = 'No se pudo exportar el PDF.';
      try {
        const j = JSON.parse(err);
        if (j && j.message) msg = j.message;
      } catch (_) {}
      throw new Error(msg);
    }
    const blob = await res.blob();
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (ctype.includes('application/json') || ctype.includes('text/html')) {
      throw new Error('El servidor no devolvió un PDF.');
    }
    const disposition = res.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename\*?=(?:UTF-8''|"?)([^";\n]+)"?/i);
    let fileName = (match && match[1]) ? decodeURIComponent(match[1].replace(/"/g, '').trim()) : '';
    if (!fileName) {
      const safe = String(aulaNombre || 'grupo').replace(/[^\w.\-]+/g, '_');
      const suffix = estado === 'inactivos' ? '_inactivos' : (estado === 'listas' ? '_desvinculados' : '');
      fileName = 'lista_' + safe + suffix + '.pdf';
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  function renderListaGrupos() {
    if (window.NC_AppState) window.NC_AppState.persistRoute({ mainTab: 'reportes-main', screen: 'lista-grupos' });
    view.innerHTML = '';
    const card = el('div', { class: 'nc-card' });
    card.innerHTML = `
      <h3 style="margin:0 0 8px">Listado de alumnos por grupo</h3>
      <p style="margin:0 0 12px;color:#666;font-size:13px">Un PDF por grupo, con apellido, nombre, cédula y curso. Activos es el padrón actual. Inactivos son los dados de baja. Desvinculados recupera a quienes se les quitó el curso y figuraron en una lista de asistencia de ese grupo.</p>
      <div class="nc-row">
        <div class="nc-field">
          <label>Alumnos</label>
          <select id="lg_estado">
            <option value="activos" selected>Activos</option>
            <option value="inactivos">Inactivos</option>
            <option value="listas">Desvinculados (listas)</option>
          </select>
        </div>
        <div class="nc-field">
          <label>Buscar grupo</label>
          <input id="lg_search" placeholder="Ej: CNA, Lambda, Presencial, Mu" />
        </div>
        <div class="nc-field">
          <label>Curso</label>
          <select id="lg_curso">${cursosOptions(true)}</select>
        </div>
      </div>
    `;

    const out = el('div', { class: 'nc-card' }, `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
        <h3 style="margin:0">Grupos</h3>
        <div id="lg_count" class="nc-pill">0</div>
      </div>
      <div style="overflow:auto;margin-top:10px">
        <table>
          <thead>
            <tr>
              <th>Grupo</th>
              <th>Curso</th>
              <th></th>
            </tr>
          </thead>
          <tbody id="lg_tbody"></tbody>
        </table>
      </div>
    `);

    view.appendChild(card);
    view.appendChild(out);

    const searchEl = document.getElementById('lg_search');
    const cursoEl = document.getElementById('lg_curso');
    const estadoEl = document.getElementById('lg_estado');
    let gruposAll = null;
    let cursosAll = null;

    function modoLista() {
      return (estadoEl && estadoEl.value) || 'activos';
    }

    function esHistorico() {
      const modo = modoLista();
      return modo === 'inactivos' || modo === 'listas';
    }

    function sourceGrupos() {
      return esHistorico() ? (gruposAll || []) : (aulas || []);
    }

    function fillCursos() {
      const prev = cursoEl.value;
      const list = esHistorico() ? (cursosAll || cursos || []) : (cursos || []);
      const opts = ['<option value="">Todos</option>'];
      list.forEach(c => {
        const marca = (esHistorico() && String(c.activo) === '0') ? ' (inactivo)' : '';
        opts.push(`<option value="${escapeAttr(c.id)}">${escapeHtml(c.nombre || '')}${escapeHtml(marca)}</option>`);
      });
      cursoEl.innerHTML = opts.join('');
      if (prev && [...cursoEl.options].some(o => o.value === prev)) cursoEl.value = prev;
    }

    function tokensNombre(nombre) {
      return String(nombre || '').toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .split(/[^a-z0-9]+/).filter(Boolean);
    }

    function esCeaIngenieria(nombre) {
      const t = tokensNombre(nombre);
      if (!t.length || t.includes('cna')) return false;
      return t.includes('mu') || t.includes('nu') || t.includes('zeta');
    }

    function cursoCea() {
      const list = esHistorico() ? (cursosAll || cursos || []) : (cursos || []);
      let fallback = null;
      for (const c of list) {
        const t = tokensNombre(c.nombre);
        if (t.includes('cna') || !t.includes('cea')) continue;
        if (t.length === 1) return c;
        if (!fallback) fallback = c;
      }
      return fallback;
    }

    function cursoDeGrupo(a) {
      if (esCeaIngenieria(a.nombre)) {
        const cea = cursoCea();
        if (cea) return { id: cea.id, nombre: cea.nombre || 'CEA' };
      }
      return { id: a.curso_id, nombre: a.curso_nombre || '' };
    }

    function filteredGrupos() {
      const q = (searchEl.value || '').trim().toLowerCase();
      const cursoId = cursoEl.value;
      return sourceGrupos().filter(a => {
        if (!esHistorico() && String(a.activo) === '0') return false;
        const curso = cursoDeGrupo(a);
        if (cursoId && String(curso.id || '') !== String(cursoId)) return false;
        if (!q) return true;
        const nombre = String(a.nombre || '').toLowerCase();
        const cursoNom = String(curso.nombre || '').toLowerCase();
        return nombre.includes(q) || cursoNom.includes(q);
      });
    }

    function paint() {
      const rows = filteredGrupos();
      const tbody = document.getElementById('lg_tbody');
      const count = document.getElementById('lg_count');
      const labels = { inactivos: 'Exportar inactivos', listas: 'Exportar desvinculados' };
      const btnLabel = labels[modoLista()] || 'Exportar PDF';
      if (count) count.textContent = String(rows.length);
      if (!tbody) return;
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="3" style="color:#666">No hay grupos con ese filtro.</td></tr>';
        return;
      }
      tbody.innerHTML = rows.map(a => {
        const inactivo = String(a.activo) === '0';
        const marca = inactivo ? ' <span style="color:#a15c07;font-size:12px">(grupo inactivo)</span>' : '';
        const curso = cursoDeGrupo(a);
        return `
        <tr>
          <td>${escapeHtml(a.nombre || '')}${marca}</td>
          <td>${escapeHtml(curso.nombre || '')}</td>
          <td style="text-align:right">
            <button type="button" class="nc-btn secondary small" data-lg-pdf="${escapeAttr(a.id)}">${escapeHtml(btnLabel)}</button>
          </td>
        </tr>`;
      }).join('');
      tbody.querySelectorAll('[data-lg-pdf]').forEach(btn => {
        btn.onclick = withButtonLock(btn, async () => {
          const id = btn.getAttribute('data-lg-pdf');
          const grupo = sourceGrupos().find(x => String(x.id) === String(id));
          const nombre = grupo ? (grupo.nombre || 'grupo') : 'grupo';
          const estado = modoLista();
          setLoading(true);
          try {
            await downloadGrupoListaPdf(id, nombre, estado);
            toast('PDF descargado.');
          } catch (e) {
            toast('ERROR: ' + e.message, 'err');
          } finally {
            setLoading(false);
          }
        }, { loadingText: 'Exportando...' });
      });
    }

    async function onEstadoChange() {
      if (esHistorico() && !gruposAll) {
        setLoading(true);
        try {
          const [g, c] = await Promise.all([
            api('/aulas?activo=all'),
            api('/cursos?activo=all'),
          ]);
          gruposAll = Array.isArray(g) ? g : [];
          cursosAll = Array.isArray(c) ? c : [];
        } catch (e) {
          toast('ERROR: ' + e.message, 'err');
          estadoEl.value = 'activos';
        } finally {
          setLoading(false);
        }
      }
      fillCursos();
      paint();
    }

    searchEl.addEventListener('input', paint);
    cursoEl.addEventListener('change', paint);
    estadoEl.addEventListener('change', onEstadoChange);
    paint();
  }

  // ===================== REPORTES POR FECHA =====================
  function renderReportesFecha() {
    view.innerHTML = '';
    const today = new Date().toISOString().slice(0, 10);
    const showRegistroFilter = userPermissions.canViewEvaluator();
    const card = el('div', { class: 'nc-card' });
    card.innerHTML = `
      <h3 style="margin:0 0 10px">Reporte visual por fecha</h3>
      <div class="nc-row">
        <div class="nc-field"><label>Desde</label><input id="r_from" type="date" value="${today}" /></div>
        <div class="nc-field"><label>Hasta</label><input id="r_to" type="date" value="${today}" /></div>
        <div class="nc-field"><label>Grupo</label><select id="r_aula">${aulasOptions(true)}</select></div>
        ${showRegistroFilter ? '<div class="nc-field"><label>Registró</label><select id="r_registro"><option value="">Todas</option></select></div>' : ''}
        <button class="nc-btn" id="r_btn_buscar">Buscar</button>
        <button class="nc-btn secondary" id="r_export_excel">Exportar Excel (CSV)</button>
        <button class="nc-btn secondary" id="r_export_pdf">Exportar PDF</button>
      </div>
      <div style="margin-top:14px;overflow:auto">
        <table>
          <thead>
            <tr>
              <th>Fecha</th><th>Tipo</th><th>Alumno</th><th>CI</th><th>Grupo</th>
                ${userPermissions.canViewEvaluator() ? '<th>Registró</th>' : ''}
              <th>Resp.Acad.</th><th>Respeto/Conv.</th><th>Part.Act.</th><th>Autocont.</th><th>Auton.Comp.</th><th>Pres.Orden</th><th>Obs.</th>
            </tr>
          </thead>
          <tbody id="r_tbody">
            <tr><td colspan="13" style="color:#666">Elegí rango y presioná Buscar.</td></tr>
          </tbody>
        </table>
      </div>
    `;
    view.appendChild(card);

    if (showRegistroFilter) {
      const sel = document.getElementById('r_registro');
      if (sel) {
        api('/reportes/usuarios-registro').then(res => {
          const items = (res && res.items) ? res.items : [];
          items.forEach(u => {
            const opt = document.createElement('option');
            opt.value = u.id;
            opt.textContent = escapeHtml(u.display_name || ('Usuario ' + u.id));
            sel.appendChild(opt);
          });
        }).catch(() => {});
      }
    }

    function labelConducta(v) { const n = Number(v); if (n === 0) return '0 (Inaceptable)'; if (n === 5) return '5 (Excelente)'; return String(n); }

    function getReportesQueryParams() {
      const from = document.getElementById('r_from').value;
      const to = document.getElementById('r_to').value;
      const aula_id = document.getElementById('r_aula').value;
      const qs = new URLSearchParams({ from, to });
      if (aula_id) qs.set('aula_id', aula_id);
      if (showRegistroFilter) {
        const registroEl = document.getElementById('r_registro');
        if (registroEl && registroEl.value) qs.set('evaluador_user_id', registroEl.value);
      }
      return qs;
    }

    async function runReportesSearch() {
      const from = document.getElementById('r_from').value;
      const to = document.getElementById('r_to').value;
      if (!from || !to) { toast('Elegí desde y hasta.', 'err'); return; }
      const qs = getReportesQueryParams();
      setLoading(true);
      try {
        const rows = await api('/reportes/fecha?' + qs.toString());
        const tbody = document.getElementById('r_tbody');
        if (!rows.length) {
          tbody.innerHTML = '<tr><td colspan="13" style="color:#666">No hay registros en ese rango.</td></tr>';
          return;
        }
        tbody.innerHTML = rows.map(r => {
          const nombre = ((r.nombres || '') + ' ' + (r.apellidos || '')).trim();
          return `<tr>
            <td>${escapeHtml(r.fecha || '')}</td>
            <td>${escapeHtml(r.tipo || '')}</td>
            <td>${escapeHtml(nombre)}</td>
            <td>${escapeHtml(r.ci || '')}</td>
            <td>${escapeHtml(r.aula_nombre || '')}</td>
            ${userPermissions.canViewEvaluator() ? `<td>${escapeHtml(r.evaluador_nombre || '')}</td>` : ''}
            <td>${labelConducta(r.responsabilidad_academica)}</td>
            <td>${labelConducta(r.respeto_convivencia)}</td>
            <td>${labelConducta(r.participacion_actitud)}</td>
            <td>${labelConducta(r.autocontrol_disciplina)}</td>
            <td>${labelConducta(r.autonomia_compromiso)}</td>
            <td>${labelConducta(r.presentacion_orden)}</td>
            <td>${escapeHtml((r.observacion || r.observacion_item || '').slice(0, 50))}</td>
          </tr>`;
        }).join('');
      } catch (e) {
        toast('ERROR: ' + e.message, 'err');
      } finally {
        setLoading(false);
      }
    }

    (function () {
      const btn = document.getElementById('r_btn_buscar');
      if (btn) btn.onclick = withButtonLock(btn, runReportesSearch, { loadingText: 'Buscando...' });
    })();

    const rExportExcelBtn = document.getElementById('r_export_excel');
    if (rExportExcelBtn) {
      rExportExcelBtn.onclick = withButtonLock(rExportExcelBtn, async () => {
        const from = document.getElementById('r_from').value;
        const to = document.getElementById('r_to').value;
        if (!from || !to) { toast('Elegí desde y hasta.', 'err'); return; }
        const qs = getReportesQueryParams();
        qs.set('format', 'csv');
        setLoading(true);
        try {
          const url = `${API}/reportes/export?${qs.toString()}&nc_ts=${Date.now()}`;
          const res = await fetch(url, { credentials: 'same-origin', headers: NC_APP.nonce ? { 'X-WP-Nonce': NC_APP.nonce } : {} });
          const blob = await res.blob();
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'reporte-conducta-' + from + '-' + to + '.csv';
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(a.href), 5000);
          toast('Exportado (Excel/CSV).');
        } catch (e) { toast('ERROR: ' + e.message, 'err'); }
        finally { setLoading(false); }
      }, { loadingText: 'Exportando...' });
    }

    const rExportPdfBtn = document.getElementById('r_export_pdf');
    if (rExportPdfBtn) {
      rExportPdfBtn.onclick = withButtonLock(rExportPdfBtn, async () => {
        const from = document.getElementById('r_from').value;
        const to = document.getElementById('r_to').value;
        if (!from || !to) { toast('Elegí desde y hasta.', 'err'); return; }
        const qs = getReportesQueryParams();
        qs.set('format', 'html');
        setLoading(true);
        try {
          const url = `${API}/reportes/export?${qs.toString()}&nc_ts=${Date.now()}`;
          const res = await fetch(url, { credentials: 'same-origin', headers: NC_APP.nonce ? { 'X-WP-Nonce': NC_APP.nonce } : {} });
          if (!res.ok) throw new Error(res.statusText || 'Error al exportar');
          const html = await res.text();
          const w = window.open('', '_blank');
          if (!w) throw new Error('Permití popups para exportar PDF.');
          w.document.open();
          w.document.write(html);
          w.document.close();
          w.focus();
          toast('Abrí la ventana. Usá Imprimir > Guardar como PDF.');
        } catch (e) { toast('ERROR: ' + e.message, 'err'); }
        finally { setLoading(false); }
      }, { loadingText: 'Exportando...' });
    }
  }

  // ===================== LISTADO ALUMNOS (con orden por apellido/nombre) =====================
  function renderListado() {
    if (window.NC_AppState) window.NC_AppState.persistRoute({ mainTab: 'conducta-main', screen: 'listado' });
    view.innerHTML = '';
    const card = el('div', { class: 'nc-card' });
    card.innerHTML = `
      <h3 style="margin:0 0 10px">Listado de alumnos</h3>
      <div class="nc-row">
        <div class="nc-field">
          <label>Buscar (nombre o CI)</label>
          <input id="f_search" placeholder="Ej: Juan / 1234567" />
        </div>
        <div id="f_curso"></div>
        <div id="f_aula"></div>

        <div class="nc-field">
          <label>Ordenar por</label>
          <select id="f_sortby">
            <option value="apellido" selected>Apellido</option>
            <option value="nombre">Nombre</option>
          </select>
        </div>
        <div class="nc-field">
          <label>Orden</label>
          <select id="f_order">
            <option value="ASC" selected>A→Z</option>
            <option value="DESC">Z→A</option>
          </select>
        </div>

        <button class="nc-btn" id="btn_buscar">Buscar</button>
        <button class="nc-btn secondary" id="btn_limpiar">Limpiar</button>
      </div>
      <div class="nc-mini" style="margin-top:10px">
        Tip: al crear un alumno, volvés acá y apretás Buscar para refrescar (o podés usar “Ver listado”).
      </div>
    `;

    const out = el('div', { class: 'nc-card' }, `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
        <h3 style="margin:0">Resultados</h3>
        <div id="count" class="nc-pill">0</div>
      </div>
      
      <div id="f_bulk_actions" style="display:none"></div>
      
      <div style="overflow:auto;margin-top:10px">
        <table>
          <thead>
            <tr id="f_thead_row">
              <th>Nombres</th>
              <th>Apellidos</th>
              <th>CI</th>
              <th>Curso</th>
              <th>Grupo</th>
              <th>Carrera</th>
              <th>Facultad</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody id="tbody">
            <tr><td colspan="8" style="color:#666">Usá filtros y presioná Buscar.</td></tr>
          </tbody>
        </table>
      </div>
      
      <div id="f_pagination"></div>
    `);

    view.appendChild(card);
    view.appendChild(out);

    const filtros = montarFiltrosCursoGrupo('f_curso', 'f_aula');

    // Sin paginación: mostrar todos los registros
    const listadoPaginator = new Paginator({
      itemsPerPage: 99999,
      onPageChange: () => renderListadoTable()
    });

    const listadoSelector = new BulkSelector({
      onSelectionChange: () => {
        listadoSelector.renderActionBar('f_bulk_actions', [
          {
            label: 'Eliminar seleccionados',
            className: 'nc-btn danger small',
            onClick: async (ids) => {
              try {
                setLoading(true);
                await bulkDeleteAlumnos(ids);
                toast('Alumnos eliminados correctamente.');
                listadoSelector.clear();
                runListadoSearch();
              } catch (error) {
                toast(error.message, 'err');
              } finally {
                setLoading(false);
              }
            }
          }
        ]);
      }
    });

    let currentRows = [];

    const btnBuscar = document.getElementById('btn_buscar');
    const btnLimpiar = document.getElementById('btn_limpiar');

    btnBuscar.onclick = withButtonLock(btnBuscar, runListadoSearch, { loadingText: 'Buscando...' });
    document.getElementById('f_search').addEventListener('keypress', (e) => {
      if (e.key === 'Enter') runListadoSearch();
    });
    if (typeof headerSearchPending === 'string' && headerSearchPending) {
      const hs = document.getElementById('f_search');
      if (hs) hs.value = headerSearchPending;
      headerSearchPending = '';
    }
    btnLimpiar.onclick = () => {
      document.getElementById('f_search').value = '';
      filtros.limpiar();
      document.getElementById('f_sortby').value = 'apellido';
      document.getElementById('f_order').value = 'ASC';
      runListadoSearch();
    };

    function renderListadoTable() {
      const tbody = document.getElementById('tbody');
      const theadRow = document.getElementById('f_thead_row');
      const count = document.getElementById('count');
      
      if (!currentRows || currentRows.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" style="color:#666">No hay alumnos con esos filtros.</td></tr>';
        count.textContent = '0';
        listadoPaginator.renderControls('f_pagination');
        return;
      }

      const pageItems = listadoPaginator.getCurrentPageItems();
      const allPageIds = pageItems.map(r => r.id);
      const byId = {};
      pageItems.forEach(r => { byId[String(r.id)] = r; });

      count.textContent = String(currentRows.length);

      // Encabezado de la tabla
      theadRow.innerHTML = `
        <th>Nombres</th>
        <th>Apellidos</th>
        <th>CI</th>
        <th>Curso</th>
        <th>Grupo</th>
        <th>Carrera</th>
        <th>Facultad</th>
        <th>Acciones</th>
      `;

      tbody.innerHTML = pageItems.map(r => {
        return `
          <tr>
            <td>
              ${(() => {
                const nm = (r.nombres || r.nombre || '').trim();
                return nm
                  ? `<button class="nc-link" data-act="view" data-id="${r.id}">${escapeHtml(nm)}</button>`
                  : '';
              })()}
            </td>
            <td>${escapeHtml(r.apellidos || r.apellido || '')}</td>
            <td>${escapeHtml(r.ci)}</td>
            <td>${escapeHtml(r.curso_nombre || '')}</td>
            <td>${escapeHtml(r.aula_nombre || '')}</td>
            <td>${escapeHtml(r.carrera_nombre || r.carrera || '')}</td>
            <td>${escapeHtml(r.facultad_nombre || r.facultad || '')}</td>
            <td>
              ${userPermissions.canManageStudents() ? `
                <button class="nc-btn secondary" data-act="edit" data-id="${r.id}" style="padding:6px 8px">Editar</button>
                <button class="nc-btn danger" data-act="del" data-id="${r.id}" style="padding:6px 8px;margin-left:4px">Eliminar</button>
              ` : ''}
            </td>
          </tr>
        `;
      }).join('');


      // Event listeners para acciones
      tbody.onclick = async (ev) => {
        const btn = ev.target.closest('button[data-act]');
        if (!btn) return;
        const id = btn.getAttribute('data-id');
        const act = btn.getAttribute('data-act');
        const row = byId[String(id)];
        if (!row) return;

        if (act === 'view') {
          const idx = currentRows.findIndex(r => String(r.id) === String(id));
          openAlumnoViewModal(row, (currentRows.length > 1 && idx >= 0) ? { list: currentRows, index: idx } : null);
          return;
        }

        if (act === 'del') {
          if (!confirm(`Eliminar alumno: ${row.nombres} ${row.apellidos} (CI ${row.ci})?`)) return;
          setLoading(true);
          try {
            await api('/alumnos/' + id, { method: 'DELETE' });
            toast('Alumno eliminado.');
            runListadoSearch();
          } catch (e) {
            toast('ERROR: ' + e.message, 'err');
          } finally {
            setLoading(false);
          }
          return;
        }

        if (act === 'edit') {
          openAlumnoEditModal(row, runListadoSearch);
        }
      };

      listadoPaginator.renderControls('f_pagination');
    }

    async function runListadoSearch() {
      const search = document.getElementById('f_search').value.trim();
      const sort_by = document.getElementById('f_sortby').value;
      const order = document.getElementById('f_order').value;

      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      filtros.agregarA(qs);
      if (sort_by) qs.set('sort_by', sort_by);
      if (order) qs.set('order', order);

      setLoading(true);
      try {
        const rows = await api('/alumnos' + (qs.toString() ? `?${qs}` : ''));
        currentRows = rows;
        listadoSelector.clear();
        listadoPaginator.setItems(rows);
        renderListadoTable();
      } catch (e) {
        toast('ERROR: ' + e.message, 'err');
      } finally {
        setLoading(false);
      }
    }

    runListadoSearch();
  }

  // ===================== NUEVO ALUMNO (facultad/carrera con selects) =====================
  function renderNuevoAlumno() {
    view.innerHTML = '';

    const card = el('div', { class: 'nc-card' });
    card.innerHTML = `
      <h3 style="margin:0 0 10px">Agregar alumno</h3>
      <div class="nc-row">
        <div class="nc-field">
          <label>Nombres *</label>
          <input id="n_nombres" placeholder="Ej: Juan Carlos" />
        </div>
        <div class="nc-field">
          <label>Apellidos *</label>
          <input id="n_apellidos" placeholder="Ej: Pérez Gómez" />
        </div>
        <div class="nc-field">
          <label>CI *</label>
          <input id="n_ci" placeholder="Ej: 1234567" />
        </div>
        <div class="nc-field">
          <label>Curso</label>
          <select id="n_curso">${cursosOptions(false)}</select>
        </div>
        <div class="nc-field">
          <label>Grupo</label>
          <select id="n_aula">${aulasOptions(false)}</select>
        </div>
        <div class="nc-field">
          <label>Facultad</label>
          <select id="n_facultad">${facultadesOptions(false)}</select>
        </div>
        <div class="nc-field">
          <label>Carrera</label>
          <select id="n_carrera">
            <option value="">(Sin carrera)</option>
          </select>
        </div>
      </div>

      <div class="nc-row" style="margin-top:10px;align-items:flex-start;gap:14px">
        <div style="min-width:140px">
          <div style="font-size:12px;color:#555;margin-bottom:6px">Foto</div>
          <div id="n_foto_box">
            <div class="nc-photo-badge">SIN FOTO</div>
          </div>
        </div>
        <div class="nc-field" style="flex:1">
          <label>URL de foto (opcional)</label>
          <input id="n_foto_url" placeholder="https://..." />
          <div style="margin-top:8px">
            <label style="font-size:12px;color:#555">O subir una imagen</label>
            <input id="n_foto_file" type="file" accept="image/*,.heic,.heif" />
            <div style="font-size:12px;color:#666;margin-top:6px">* No es obligatorio. Si subís, se guarda en la Biblioteca de Medios de WordPress.</div>
          </div>
        </div>
      </div>

      <div style="margin-top:10px;display:flex;gap:10px;flex-wrap:wrap">
        <button class="nc-btn primary" id="btn_guardar">Guardar</button>
        <button class="nc-btn secondary" id="btn_ir_listado">Ver listado</button>
      </div>

      <div style="margin-top:10px;color:#666;font-size:13px">
        * Obligatorio
      </div>
    `;

    view.appendChild(card);

    const selFac = document.getElementById('n_facultad');
    const selCar = document.getElementById('n_carrera');

    selFac.onchange = async () => {
      const fid = selFac.value;
      selCar.innerHTML = `<option value="">(Sin carrera)</option>`;
      if (!fid) return;
      setLoading(true);
      try {
        const cars = await loadCarreras(fid);
        selCar.innerHTML = [`<option value="">(Sin carrera)</option>`]
          .concat(cars.map(c => `<option value="${c.id}">${escapeHtml(c.nombre)}</option>`))
          .join('');
      } catch (e) {
        toast('ERROR: ' + e.message, 'err');
      } finally {
        setLoading(false);
      }
    };

    // Foto opcional (URL o subida)
    const nFotoBox = document.getElementById('n_foto_box');
    const nFotoUrl = document.getElementById('n_foto_url');
    const nFotoFile = document.getElementById('n_foto_file');

    function renderNewFoto() {
      const url = normalizeFotoUrl(nFotoUrl.value || '');
      if (!url) {
        nFotoBox.innerHTML = `<div class="nc-photo-badge">SIN FOTO</div>`;
        return;
      }
      nFotoBox.innerHTML = `<img class="nc-photo" alt="Foto" src="${escapeAttr(url)}" />`;
    }

    nFotoUrl.oninput = renderNewFoto;
    nFotoFile.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) {
        delete window.__pendingFotoFile;
        return;
      }
      setLoading(true);
      let fileToUse;
      try {
        fileToUse = await ensureFotoFileForUpload(file);
      } catch (err) {
        toast('Error al procesar la imagen: ' + err.message, 'err');
        e.target.value = '';
        delete window.__pendingFotoFile;
        setLoading(false);
        return;
      }
      const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'];
      if (!allowedTypes.includes(fileToUse.type)) {
        toast('Tipo de archivo no permitido. Usa JPG, PNG, GIF, WEBP o HEIC.', 'err');
        e.target.value = '';
        delete window.__pendingFotoFile;
        setLoading(false);
        return;
      }
      const maxSize = 5 * 1024 * 1024; // 5MB
      if (fileToUse.size > maxSize) {
        toast('El archivo es demasiado grande. Máximo 5MB.', 'err');
        e.target.value = '';
        delete window.__pendingFotoFile;
        setLoading(false);
        return;
      }
      try {
        const url = await uploadToMediaLibrary(fileToUse);
        nFotoUrl.value = url;
        toast('Foto cargada. Se vinculará al crear el alumno.', 'ok');
      } catch (err) {
        toast('ERROR al cargar foto: ' + err.message, 'err');
        e.target.value = '';
      } finally {
        setLoading(false);
      }
      
      // ✅ Abrir cropper antes de subir
      /*openImageCropper(file, async (croppedFile) => {
        *setLoading(true);
        try {
          const url = await uploadToMediaLibrary(croppedFile);
          nFotoUrl.value = url;
          renderNewFoto();
          toast('Foto recortada y cargada correctamente.', 'ok');
        } catch (err) {
          toast('ERROR al cargar foto: ' + err.message, 'err');
          e.target.value = '';
        } finally {
          setLoading(false);
        }
      });*/
    });
    
    // 2. En el botón de "Crear Alumno" (después de la creación exitosa):
    // Buscar donde se crea el alumno y agregar esto después:
    /*
    const nuevoAlumno = await api('/alumnos', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    
    const nuevoAlumnoId = nuevoAlumno.id;
    
    // Si hay foto pendiente (OPCIÓN B), subirla ahora
    if (window.__pendingFotoFile && nuevoAlumnoId) {
      try {
        setLoading(true);
        const fotoUrl = await uploadAlumnoFoto(nuevoAlumnoId, window.__pendingFotoFile);
        console.log('Foto subida exitosamente:', fotoUrl);
        toast('Alumno creado con foto correctamente.');
      } catch (err) {
        console.error('Error subiendo foto:', err);
        toast('Alumno creado, pero hubo un error al subir la foto: ' + err.message, 'err');
      } finally {
        setLoading(false);
        delete window.__pendingFotoFile;
      }
    }
    */
    
    // ============================================================================
    // FUNCIÓN AUXILIAR: Preview de imagen antes de subir
    // ============================================================================
    
    
    function previewImageFile(file, previewElement) {
      if (!file || !previewElement) return;
      
      const reader = new FileReader();
      reader.onload = (e) => {
        previewElement.innerHTML = `<img src="${e.target.result}" alt="Preview" style="max-width: 100%; height: auto;" />`;
      };
      reader.onerror = () => {
        console.error('Error leyendo archivo para preview');
      };
      reader.readAsDataURL(file);
    }
    
    // USO EJEMPLO:
    /*
    const fileInput = document.getElementById('m_foto_file');
    const previewBox = document.getElementById('m_foto_box');
    
    fileInput.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (file) {
        previewImageFile(file, previewBox);
      }
    });
    */
    
    // ============================================================================
    // DEBUGGING: Función para verificar FormData
    // ============================================================================
    
    /**
     * Muestra en consola el contenido de un FormData (útil para debugging)
     * @param {FormData} formData 
     */
    function debugFormData(formData) {
      console.log('=== FormData Contents ===');
      for (let pair of formData.entries()) {
        console.log(pair[0] + ':', pair[1]);
      }
      console.log('========================');
    }
    
    // USO:
    /*
    const formData = new FormData();
    formData.append('foto', file);
    debugFormData(formData); // Ver en consola qué se está enviando
    */
    
    // ============================================================================
    // VALIDACIÓN COMPLETA DE IMÁGENES (Opcional pero recomendada)
    // ============================================================================
    
    /**
     * Valida un archivo de imagen antes de subirlo (usar después de ensureFotoFileForUpload si puede ser HEIC).
     */
    function validateImageFile(file) {
      if (!file) {
        return { valid: false, error: 'No se seleccionó ningún archivo' };
      }
      const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'];
      if (!allowedTypes.includes(file.type)) {
        return { valid: false, error: 'Tipo de archivo no permitido. Usa JPG, PNG, GIF, WEBP o HEIC.' };
      }
    
      // Validar tamaño (5MB)
      const maxSize = 5 * 1024 * 1024;
      if (file.size > maxSize) {
        const sizeMB = (file.size / (1024 * 1024)).toFixed(2);
        return { 
          valid: false, 
          error: `El archivo es demasiado grande (${sizeMB}MB). Máximo 5MB.` 
        };
      }
    
      // Validar nombre de archivo (opcional)
      const invalidChars = /[<>:"/\\|?*\x00-\x1F]/g;
      if (invalidChars.test(file.name)) {
        return { 
          valid: false, 
          error: 'El nombre del archivo contiene caracteres no permitidos.' 
        };
      }
    
      return { valid: true, error: null };
    }
    
    // USO:
    /*
    const file = e.target.files[0];
    const validation = validateImageFile(file);
    
    if (!validation.valid) {
      toast(validation.error, 'err');
      e.target.value = ''; // Limpiar input
      return;
    }
    
    // Proceder con la subida...
    */
    
    // ============================================================================
    // ELIMINACIÓN DE FOTO (Usar endpoint DELETE)
    // ============================================================================
    
    /**
     * Elimina la foto de un alumno
     */
    async function deleteAlumnoFoto(alumnoId) {
      if (!alumnoId) {
        throw new Error('ID de alumno es requerido');
      }
    
      const url = `${API}/alumnos/${alumnoId}/foto`;
      
      const res = await fetch(url, {
        method: 'DELETE',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'X-WP-Nonce': NC_APP.nonce
        }
      });
    
      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json')
        ? await res.json().catch(() => ({}))
        : await res.text();
    
      if (!res.ok) {
        const msg = (data && data.message) 
          ? data.message 
          : (typeof data === 'string' ? data : res.statusText);
        throw new Error(msg);
      }
    
      return data;
    }
    
    // USO:
    /*
    // Agregar botón "Eliminar foto" en el modal
    const btnEliminarFoto = el('button', { 
      type: 'button',
      class: 'nc-btn-danger'
    }, 'Eliminar foto');
    
    btnEliminarFoto.addEventListener('click', async () => {
      if (!confirm('¿Eliminar la foto actual?')) return;
      
      setLoading(true);
      try {
        await deleteAlumnoFoto(alumnoId);
        body.querySelector('#m_foto_url').value = '';
        renderFotoPreview('');
        toast('Foto eliminada correctamente.');
      } catch (err) {
        toast('ERROR al eliminar foto: ' + err.message, 'err');
      } finally {
        setLoading(false);
      }
    });
    */


    nFotoFile.onchange = async () => {
      const file = nFotoFile.files && nFotoFile.files[0];
      if (!file) return;
      setLoading(true);
      try {
        const url = await uploadToMediaLibrary(file);
        nFotoUrl.value = url;
        renderNewFoto();
        toast('Foto subida correctamente.');
      } catch (e) {
        toast('ERROR al subir foto: ' + e.message, 'err');
      } finally {
        setLoading(false);
      }
    };
    

    renderNewFoto();

    document.getElementById('btn_ir_listado').onclick = () => openTab('alumnos');

    const btnGuardarNuevo = document.getElementById('btn_guardar');
    btnGuardarNuevo.onclick = withButtonLock(btnGuardarNuevo, async () => {
      const nombres = document.getElementById('n_nombres').value.trim();
      const apellidos = document.getElementById('n_apellidos').value.trim();
      const ci = document.getElementById('n_ci').value.trim();

      // Si seleccionó un archivo pero aún no se subió, lo subimos ahora
      const pendingFile = nFotoFile.files && nFotoFile.files[0];
      if (pendingFile && !((nFotoUrl.value || '').trim())) {
        try {
          setLoading(true);
          const url = await uploadToMediaLibrary(pendingFile);
          nFotoUrl.value = url;
          renderNewFoto();
        } catch (e) {
          toast('ERROR al subir foto: ' + e.message, 'err');
          setLoading(false);
          return;
        } finally {
          setLoading(false);
        }
      }

      const nFotoVal = document.getElementById('n_foto_url');
      const fotoUrlVal = (nFotoVal && nFotoVal.value) ? String(nFotoVal.value).trim() : '';
      const payload = {
        nombres,
        apellidos,
        ci,
        curso_id: Number(document.getElementById('n_curso').value || 0) || null,
        aula_id: Number(document.getElementById('n_aula').value || 0) || null,
        facultad_id: Number(document.getElementById('n_facultad').value || 0) || null,
        carrera_id: Number(document.getElementById('n_carrera').value || 0) || null,
        foto_url: fotoUrlVal || null
      };

      if (!nombres || !apellidos || !ci) {
        toast('Nombres, apellidos y CI son obligatorios.', 'err');
        return;
      }

      setLoading(true);
      try {
        const r = await api('/alumnos', { method: 'POST', body: JSON.stringify(payload) });
        toast('Alumno creado (id: ' + r.id + ').');
        document.getElementById('n_nombres').value = '';
        document.getElementById('n_apellidos').value = '';
        document.getElementById('n_ci').value = '';
      } catch (e) {
        toast('ERROR: ' + e.message, 'err');
      } finally {
        setLoading(false);
      }
    }, { loadingText: 'Guardando...' });
  }

  // ===================== IMPORTAR ALUMNOS =====================
  function renderImportarAlumnos() {
    view.innerHTML = '';
    const card = el('div', { class: 'nc-card' });
    card.innerHTML = `
      <h3 style="margin:0 0 10px">Importar Alumnos desde Excel</h3>
      <div style="margin-bottom:20px;padding:15px;background:#f5f5f5;border-radius:8px;">
        <p style="margin:0 0 10px;"><strong>Instrucciones:</strong></p>
        <ul style="margin:0;padding-left:20px;color:#666;">
          <li>El archivo Excel debe tener las siguientes columnas: <strong>Nombres</strong>, <strong>Apellidos</strong>, <strong>CI</strong></li>
          <li>Columnas opcionales: <strong>Facultad</strong>, <strong>Carrera</strong>, <strong>Curso</strong>, <strong>Aula</strong></li>
          <li>Si las facultades, carreras, cursos o aulas no existen, se crearán automáticamente</li>
          <li>Los alumnos con CI duplicado se omitirán (a menos que actives "Actualizar e inscribir existentes")</li>
          <li>Si activás esa opción, los alumnos existentes se suman al curso/aula del Excel <strong>sin perder</strong> los cursos o aulas que ya tenían</li>
        </ul>
      </div>
      <div class="nc-row">
        <div class="nc-field" style="flex:1">
          <label>Archivo Excel (.xlsx, .xls) *</label>
          <input id="imp_file" type="file" accept=".xlsx,.xls,.xlsm" />
          <div style="font-size:12px;color:#666;margin-top:6px">Formatos soportados: .xlsx, .xls, .xlsm</div>
        </div>
      </div>
      <div class="nc-row" style="margin-top:15px">
        <div class="nc-field">
          <label>Curso por defecto (opcional)</label>
          <select id="imp_curso">${cursosOptions(false)}</select>
        </div>
        <div class="nc-field">
          <label>Aula por defecto (opcional)</label>
          <select id="imp_aula">${aulasOptions(false)}</select>
        </div>
      </div>
      <div class="nc-row" style="margin-top:15px">
        <div class="nc-field">
          <label>
            <input id="imp_skip_duplicates" type="checkbox" checked style="width:auto;min-width:auto" />
            Omitir CIs duplicados
          </label>
        </div>
        <div class="nc-field">
          <label>
            <input id="imp_update_existing" type="checkbox" style="width:auto;min-width:auto" />
            Actualizar e inscribir existentes al curso/aula (sin quitar los actuales)
          </label>
        </div>
      </div>
      <div style="margin-top:20px;display:flex;gap:10px">
        <button class="nc-btn" id="imp_btn_importar">Importar</button>
        <button class="nc-btn secondary" id="imp_btn_limpiar">Limpiar</button>
      </div>
      <div id="imp_results" style="margin-top:20px;display:none"></div>
    `;
    view.appendChild(card);

    document.getElementById('imp_btn_limpiar').onclick = () => {
      document.getElementById('imp_file').value = '';
      document.getElementById('imp_curso').value = '';
      document.getElementById('imp_aula').value = '';
      document.getElementById('imp_skip_duplicates').checked = true;
      document.getElementById('imp_update_existing').checked = false;
      document.getElementById('imp_results').style.display = 'none';
    };

    const btnImportar = document.getElementById('imp_btn_importar');
    btnImportar.onclick = withButtonLock(btnImportar, async () => {
      const fileInput = document.getElementById('imp_file');
      const file = fileInput.files && fileInput.files[0];
      if (!file) {
        toast('Seleccioná un archivo Excel.', 'err');
        return;
      }

      const curso_id = document.getElementById('imp_curso').value;
      const aula_id = document.getElementById('imp_aula').value;
      const skip_duplicates = document.getElementById('imp_skip_duplicates').checked;
      const update_existing = document.getElementById('imp_update_existing').checked;

      setLoading(true);
      const resultsDiv = document.getElementById('imp_results');
      resultsDiv.style.display = 'none';

      try {
        const formData = new FormData();
        formData.append('excel', file);
        if (curso_id) formData.append('curso_id', curso_id);
        if (aula_id) formData.append('aula_id', aula_id);
        formData.append('skip_duplicates', skip_duplicates ? '1' : '0');
        formData.append('update_existing', update_existing ? '1' : '0');

        const res = await fetch(`${API}/alumnos/import?nc_ts=${Date.now()}`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: NC_APP.nonce ? { 'X-WP-Nonce': NC_APP.nonce } : {},
          body: formData
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.message || 'Error al importar');
        }

        const results = data;
        let html = '<div style="padding:15px;background:#f0f7ff;border-radius:8px;border:1px solid #1a73e8;">';
        html += '<h4 style="margin:0 0 10px;color:#1a73e8;">Resultados de la importación</h4>';
        html += `<p style="margin:5px 0;"><strong>Total de filas procesadas:</strong> ${results.total_rows || 0}</p>`;
        html += `<p style="margin:5px 0;color:#0f5132;"><strong>✓ Importados:</strong> ${results.imported || 0}</p>`;
        html += `<p style="margin:5px 0;color:#084298;"><strong>↻ Actualizados / inscritos a curso:</strong> ${results.updated || 0}</p>`;
        html += `<p style="margin:5px 0;color:#856404;"><strong>⊘ Omitidos:</strong> ${results.skipped || 0}</p>`;
        
        if (results.errors && results.errors.length > 0) {
          html += '<div style="margin-top:15px;"><strong style="color:#b00020;">Errores encontrados:</strong><ul style="margin:5px 0;padding-left:20px;">';
          results.errors.slice(0, 10).forEach(err => {
            html += `<li style="color:#666;">Línea ${err.line}: ${escapeHtml(err.message)}</li>`;
          });
          if (results.errors.length > 10) {
            html += `<li style="color:#666;">... y ${results.errors.length - 10} errores más</li>`;
          }
          html += '</ul></div>';
        }
        html += '</div>';

        resultsDiv.innerHTML = html;
        resultsDiv.style.display = 'block';
        toast(`Importación completada: ${results.imported || 0} importados, ${results.updated || 0} actualizados`);
      } catch (e) {
        toast('ERROR: ' + e.message, 'err');
        resultsDiv.innerHTML = `<div style="padding:15px;background:#ffe0e0;border-radius:8px;border:1px solid #b00020;color:#b00020;">Error: ${escapeHtml(e.message)}</div>`;
        resultsDiv.style.display = 'block';
      } finally {
        setLoading(false);
      }
    }, { loadingText: 'Importando...' });
  }

  // ===================== CONDUCTA =====================
  function renderConducta() {
    if (window.NC_AppState) window.NC_AppState.persistRoute({ mainTab: 'conducta-main', screen: 'conducta' });
    view.innerHTML = '';

    const card = el('div', { class: 'nc-card' });
    card.innerHTML = `
      <h3 style="margin:0 0 10px">Registrar conducta</h3>

      <div class="nc-row">
        <div class="nc-field">
          <label>Fecha *</label>
          <input id="c_fecha" type="date" />
        </div>
        <div class="nc-field">
          <label>Curso *</label>
          <select id="c_curso">${cursosOptions(false)}</select>
        </div>
        <div class="nc-field">
          <label>Aula *</label>
          <select id="c_aula">${aulasOptions(false)}</select>
        </div>
        <button class="nc-btn" id="btn_cargar_alumnos">Cargar alumnos</button>
      </div>

      <div class="nc-row" style="margin-top:10px">
        <div class="nc-field" style="flex:1;min-width:320px">
          <label>Observación (opcional)</label>
          <textarea id="c_obs" placeholder="Notas generales..."></textarea>
        </div>
      </div>
    `;

    const groupOpts = CONDUCTA_OPCIONES.map(o => `<option value="${o.value}" ${o.value === 0 ? 'selected' : ''}>${escapeHtml(o.label)}</option>`).join('');
    const card2 = el('div', { class: 'nc-card' }, `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px">
        <h3 style="margin:0">Valor para todo el grupo</h3>
        <button class="nc-btn secondary" id="btn_aplicar_todos" disabled>Aplicar a todos</button>
      </div>
      <div class="nc-row" style="flex-wrap:wrap;margin-bottom:14px;padding:10px;background:#f8f9fa;border-radius:10px">
        <div class="nc-field" style="min-width:160px"><label>Responsabilidad Académica</label><select id="nc_g_responsabilidad_academica">${groupOpts}</select></div>
        <div class="nc-field" style="min-width:160px"><label>Respeto y Convivencia</label><select id="nc_g_respeto_convivencia">${groupOpts}</select></div>
        <div class="nc-field" style="min-width:160px"><label>Participación y Actitud</label><select id="nc_g_participacion_actitud">${groupOpts}</select></div>
        <div class="nc-field" style="min-width:160px"><label>Autocontrol y Disciplina</label><select id="nc_g_autocontrol_disciplina">${groupOpts}</select></div>
        <div class="nc-field" style="min-width:160px"><label>Autonomía y Compromiso</label><select id="nc_g_autonomia_compromiso">${groupOpts}</select></div>
        <div class="nc-field" style="min-width:160px"><label>Presentación y Orden</label><select id="nc_g_presentacion_orden">${groupOpts}</select></div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
        <h3 style="margin:0">Puntuación por alumno</h3>
        <div id="c_count" class="nc-pill">0</div>
      </div>
      
      <div id="c_bulk_actions" style="display:none"></div>
      
      <div style="overflow:auto;margin-top:10px">
        <table>
          <thead>
            <tr id="c_thead_row">
              <th>Alumno</th>
              <th>CI</th>
              <th>Resp.Acad.</th><th>Respeto/Conv.</th><th>Part.Act.</th><th>Autocont.</th><th>Auton.Comp.</th><th>Pres.Orden</th>
            </tr>
          </thead>
          <tbody id="c_tbody">
            <tr><td colspan="8" style="color:#666">Cargá alumnos para puntuar.</td></tr>
          </tbody>
        </table>
      </div>
      
      <div id="c_pagination"></div>
      
      <div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap">
        <button class="nc-btn primary" id="btn_guardar_eval" disabled>Guardar evaluación</button>
      </div>
    `);

    view.appendChild(card);
    view.appendChild(card2);

    // Paginador y selector
    const conductaPaginator = new Paginator({
      itemsPerPage: 20,
      onPageChange: () => renderConductaTable()
    });

    const conductaSelector = new BulkSelector({
      onSelectionChange: () => {
        conductaSelector.renderActionBar('c_bulk_actions', []);
      }
    });

    let currentRows = [];
    /** Valores "valor para todo el grupo" (persisten al cambiar de página) */
    let conductaGroupValues = {};
    /** Overrides por alumno cuando se cambia individualmente */
    let conductaIndividualScores = {};
    let conductaDraftTimer = null;

    function scheduleConductaDraftSave() {
      if (!window.NC_AppState) return;
      if (conductaDraftTimer) clearTimeout(conductaDraftTimer);
      conductaDraftTimer = setTimeout(() => {
        conductaDraftTimer = null;
        if (!currentRows.length) return;
        window.NC_AppState.setConductaDraft({
          fecha: document.getElementById('c_fecha')?.value || '',
          curso_id: document.getElementById('c_curso')?.value || '',
          aula_id: document.getElementById('c_aula')?.value || '',
          obs: document.getElementById('c_obs')?.value || '',
          groupValues: Object.assign({}, conductaGroupValues),
          individualScores: JSON.parse(JSON.stringify(conductaIndividualScores)),
          alumnoIds: currentRows.map(r => Number(r.id)),
        });
      }, 400);
    }

    function getConductaScore(alumnoId, key) {
      const k = String(key);
      if (conductaIndividualScores[alumnoId] != null && conductaIndividualScores[alumnoId][k] !== undefined)
        return Number(conductaIndividualScores[alumnoId][k]);
      if (conductaGroupValues[k] !== undefined) return Number(conductaGroupValues[k]);
      return 5;
    }

    // default fecha hoy
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    document.getElementById('c_fecha').value = `${yyyy}-${mm}-${dd}`;

    (function () {
      const btn = document.getElementById('btn_cargar_alumnos');
      if (btn) btn.onclick = withButtonLock(btn, loadAlumnosForEval, { loadingText: 'Cargando...' });
    })();

    function renderConductaTable() {
      const tbody = document.getElementById('c_tbody');
      const theadRow = document.getElementById('c_thead_row');
      const count = document.getElementById('c_count');
      
      if (!currentRows || currentRows.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" style="color:#666">No hay alumnos para ese curso/aula.</td></tr>`;
        count.textContent = '0';
        document.getElementById('btn_guardar_eval').disabled = true;
        conductaPaginator.renderControls('c_pagination');
        return;
      }

      const pageItems = conductaPaginator.getCurrentPageItems();
      const allPageIds = pageItems.map(r => r.id);
      const byId = {};
      pageItems.forEach(r => { byId[String(r.id)] = r; });

      count.textContent = String(currentRows.length);

      // Actualizar encabezado con checkbox si es admin
      if (userPermissions.canManageStudents()) {
        theadRow.innerHTML = `
          <th class="nc-checkbox-cell">
            <input type="checkbox" id="c_select_all" ${conductaSelector.isAllSelected(allPageIds) ? 'checked="checked"' : ''}>
          </th>
          <th>Alumno</th>
          <th>CI</th>
          <th>Resp.Acad.</th><th>Respeto/Conv.</th><th>Part.Act.</th><th>Autocont.</th><th>Auton.Comp.</th><th>Pres.Orden</th>
        `;
      } else {
        theadRow.innerHTML = `
          <th>Alumno</th>
          <th>CI</th>
          <th>Resp.Acad.</th><th>Respeto/Conv.</th><th>Part.Act.</th><th>Autocont.</th><th>Auton.Comp.</th><th>Pres.Orden</th>
        `;
      }

      const scoreSel = (name, alumnoId, value) => {
        const val = value !== undefined ? Number(value) : 5;
        const opts = CONDUCTA_OPCIONES.map(o => `<option value="${o.value}" ${o.value === val ? 'selected' : ''}>${escapeHtml(o.label)}</option>`).join('');
        return `<select data-alumno="${alumnoId}" data-k="${name}">${opts}</select>`;
      };

      tbody.innerHTML = pageItems.map(r => {
        const isSelected = conductaSelector.isSelected(r.id);
        return `
          <tr class="nc-scores ${isSelected ? 'selected' : ''}" data-alumno="${r.id}">
            ${userPermissions.canManageStudents() ? `
              <td class="nc-checkbox-cell">
                <input type="checkbox" class="c-checkbox" data-id="${r.id}" ${isSelected ? 'checked="checked"' : ''}>
              </td>
            ` : ''}
            <td>
              <button class="nc-link" data-act="view" data-id="${r.id}">
                ${escapeHtml(((r.apellidos || r.apellido) ? ((r.apellidos || r.apellido) + ', ') : '') + (r.nombres || r.nombre || ''))}
              </button>
            </td>
            <td>${escapeHtml(r.ci)}</td>
            <td>${scoreSel('responsabilidad_academica', r.id, getConductaScore(r.id, 'responsabilidad_academica'))}</td>
            <td>${scoreSel('respeto_convivencia', r.id, getConductaScore(r.id, 'respeto_convivencia'))}</td>
            <td>${scoreSel('participacion_actitud', r.id, getConductaScore(r.id, 'participacion_actitud'))}</td>
            <td>${scoreSel('autocontrol_disciplina', r.id, getConductaScore(r.id, 'autocontrol_disciplina'))}</td>
            <td>${scoreSel('autonomia_compromiso', r.id, getConductaScore(r.id, 'autonomia_compromiso'))}</td>
            <td>${scoreSel('presentacion_orden', r.id, getConductaScore(r.id, 'presentacion_orden'))}</td>
          </tr>
        `;
      }).join('');

      const btnGuardarEval = document.getElementById('btn_guardar_eval');
      btnGuardarEval.disabled = false;
      btnGuardarEval.onclick = withButtonLock(btnGuardarEval, saveEval, { loadingText: 'Guardando...' });

      // Event listener para checkbox maestro
      if (userPermissions.canManageStudents()) {
        const selectAllCheckbox = document.getElementById('c_select_all');
        if (selectAllCheckbox) {
          // Remover listener anterior si existe
          selectAllCheckbox.onchange = null;
          selectAllCheckbox.onchange = (e) => {
            e.stopPropagation();
            const wantsAllSelected = e.target.checked;
            const allCurrentlySelected = conductaSelector.isAllSelected(allPageIds);
            
            // Solo actualizar si hay discrepancia
            if (wantsAllSelected !== allCurrentlySelected) {
              conductaSelector.toggleAll(allPageIds);
            }
            // Re-renderizar para sincronizar visualmente
            renderConductaTable();
          };
        }

        // Event listeners para checkboxes individuales
        document.querySelectorAll('.c-checkbox').forEach(checkbox => {
          // Remover listeners anteriores si existen
          checkbox.onchange = null;
          checkbox.onclick = null;
          checkbox.onchange = (e) => {
            e.stopPropagation();
            const id = parseInt(e.target.dataset.id);
            const wantsChecked = e.target.checked;
            
            // Actualizar el estado interno según lo que el usuario quiere
            if (wantsChecked) {
              // Usuario quiere seleccionar -> agregar al selector
              conductaSelector.selectedIds.add(id);
            } else {
              // Usuario quiere deseleccionar -> quitar del selector
              conductaSelector.selectedIds.delete(id);
            }
            // Notificar el cambio de selección
            conductaSelector.onSelectionChange(conductaSelector.getSelectedIds());
            // Re-renderizar para sincronizar visualmente
            renderConductaTable();
          };
        });
      }

      // Event listeners para acciones
      tbody.onclick = (ev) => {
        const btn = ev.target.closest('button[data-act="view"]');
        if (!btn) return;
        const id = btn.getAttribute('data-id');
        const row = byId[String(id)];
        if (row) openAlumnoViewModal(row);
      };

      // Botón aplicar a todos: guarda valores de grupo y aplica a todos los alumnos (todas las páginas)
      const btnAplicar = document.getElementById('btn_aplicar_todos');
      if (btnAplicar) {
        btnAplicar.disabled = false;
        btnAplicar.onclick = () => {
          const v1 = document.getElementById('nc_g_responsabilidad_academica').value;
          const v2 = document.getElementById('nc_g_respeto_convivencia').value;
          const v3 = document.getElementById('nc_g_participacion_actitud').value;
          const v4 = document.getElementById('nc_g_autocontrol_disciplina').value;
          const v5 = document.getElementById('nc_g_autonomia_compromiso').value;
          const v6 = document.getElementById('nc_g_presentacion_orden').value;
          conductaGroupValues = { responsabilidad_academica: v1, respeto_convivencia: v2, participacion_actitud: v3, autocontrol_disciplina: v4, autonomia_compromiso: v5, presentacion_orden: v6 };
          renderConductaTable();
          scheduleConductaDraftSave();
          toast('Valores aplicados a todos los alumnos (todas las páginas). Podés modificar cada alumno individualmente.');
        };
      }

      // Al cambiar un select individual, guardar override de ese alumno
      tbody.querySelectorAll('select[data-alumno][data-k]').forEach(sel => {
        sel.onchange = () => {
          const alumnoId = Number(sel.getAttribute('data-alumno'));
          const k = sel.getAttribute('data-k');
          if (!conductaIndividualScores[alumnoId]) conductaIndividualScores[alumnoId] = {};
          conductaIndividualScores[alumnoId][k] = sel.value;
          scheduleConductaDraftSave();
        };
      });

      conductaPaginator.renderControls('c_pagination');
    }

    async function loadAlumnosForEval(opts) {
      const mergeDraft = opts && opts.mergeDraft ? opts.mergeDraft : null;
      const fecha = document.getElementById('c_fecha').value;
      const curso_id = document.getElementById('c_curso').value;
      const aula_id  = document.getElementById('c_aula').value;

      if (!fecha || !curso_id || !aula_id) {
        toast('Fecha, curso y aula son obligatorios.', 'err');
        return;
      }

      const qs = new URLSearchParams({ curso_id, aula_id });

      setLoading(true);
      try {
        const rows = await api('/alumnos?' + qs.toString());
        currentRows = rows;
        if (mergeDraft) {
          conductaGroupValues = mergeDraft.groupValues ? Object.assign({}, mergeDraft.groupValues) : {};
          conductaIndividualScores = mergeDraft.individualScores ? JSON.parse(JSON.stringify(mergeDraft.individualScores)) : {};
        } else {
          conductaGroupValues = {};
          conductaIndividualScores = {};
        }
        conductaSelector.clear();
        conductaPaginator.setItems(rows);
        renderConductaTable();
        scheduleConductaDraftSave();
      } catch (e) {
        toast('ERROR: ' + e.message, 'err');
      } finally {
        setLoading(false);
      }
    }

    async function saveEval() {
      const fecha = document.getElementById('c_fecha').value;
      const curso_id = Number(document.getElementById('c_curso').value);
      const aula_id  = Number(document.getElementById('c_aula').value);
      const observacion = document.getElementById('c_obs').value.trim();

      const items = [];
      // Recopilar datos de todos los alumnos desde el estado en memoria (persiste al cambiar de página)
      for (const row of currentRows) {
        const alumno_id = Number(row.id);
        items.push({
          alumno_id,
          responsabilidad_academica: getConductaScore(alumno_id, 'responsabilidad_academica'),
          respeto_convivencia: getConductaScore(alumno_id, 'respeto_convivencia'),
          participacion_actitud: getConductaScore(alumno_id, 'participacion_actitud'),
          autocontrol_disciplina: getConductaScore(alumno_id, 'autocontrol_disciplina'),
          autonomia_compromiso: getConductaScore(alumno_id, 'autonomia_compromiso'),
          presentacion_orden: getConductaScore(alumno_id, 'presentacion_orden'),
        });
      }

      const payload = { fecha, curso_id, aula_id, observacion, items };

      setLoading(true);
      try {
        const r = await api('/evaluaciones', { method: 'POST', body: JSON.stringify(payload) });
        toast('Evaluación guardada. ID: ' + r.id);
        document.getElementById('c_obs').value = '';
        if (window.NC_AppState) window.NC_AppState.setConductaDraft(null);
      } catch (e) {
        toast('ERROR: ' + e.message, 'err');
      } finally {
        setLoading(false);
      }
    }

    ['c_fecha', 'c_curso', 'c_aula', 'c_obs'].forEach(fid => {
      const inp = document.getElementById(fid);
      if (inp) inp.addEventListener('change', scheduleConductaDraftSave);
      if (inp && inp.tagName === 'TEXTAREA') inp.addEventListener('input', scheduleConductaDraftSave);
    });

    (async function restoreConductaDraftIfAny() {
      if (!window.NC_AppState) return;
      const d = window.NC_AppState.load().conductaDraft;
      if (!d || !d.aula_id || !d.curso_id) return;
      const fechaEl = document.getElementById('c_fecha');
      const cursoEl = document.getElementById('c_curso');
      const aulaEl = document.getElementById('c_aula');
      const obsEl = document.getElementById('c_obs');
      if (d.fecha && fechaEl) fechaEl.value = d.fecha;
      if (d.curso_id && cursoEl) cursoEl.value = String(d.curso_id);
      if (d.aula_id && aulaEl) aulaEl.value = String(d.aula_id);
      if (d.obs != null && obsEl) obsEl.value = d.obs;
      await loadAlumnosForEval({
        mergeDraft: {
          groupValues: d.groupValues || {},
          individualScores: d.individualScores || {},
        },
      });
    })();
  }

  // ===================== CRUD: CURSOS =====================
  function renderCursosCrud() {
    view.innerHTML = '';

    const card = el('div', { class: 'nc-card' });
    card.innerHTML = `
      <h3 style="margin:0 0 10px">Cursos (crear / editar / eliminar)</h3>
      <div class="nc-row">
        <div class="nc-field">
          <label>Sigla del nuevo curso</label>
          <input id="curso_new" placeholder="Ej: CAPS" />
        </div>
        <div class="nc-field">
          <label>Nombre completo (opcional)</label>
          <input id="curso_new_completo" maxlength="255" />
        </div>
        <button class="nc-btn" id="curso_add">Agregar</button>
        <button class="nc-btn secondary" id="curso_reload">Recargar</button>
      </div>
    `;

    const list = el('div', { class: 'nc-card' }, `
      <div class="nc-inline" style="justify-content:space-between">
        <h3 style="margin:0">Listado</h3>
        <div class="nc-pill" id="curso_count">0</div>
      </div>
      <div style="overflow:auto;margin-top:10px">
        <table>
          <thead><tr><th>ID</th><th>Sigla</th><th>Nombre completo</th><th>Activo</th><th>Acciones</th></tr></thead>
          <tbody id="curso_tbody"></tbody>
        </table>
      </div>
    `);

    view.appendChild(card);
    view.appendChild(list);

    let cursosCrudList = [];
    // guardadoId: fila recién guardada; en las demás se conserva lo escrito sin guardar.
    async function loadCursosCrud(guardadoId = null) {
      try {
        const res = await api('/cursos?activo=all');
        cursosCrudList = Array.isArray(res) ? res : (res && res.items ? res.items : []);
      } catch (_) {
        cursosCrudList = [];
      }
      const pendientes = [];
      document.querySelectorAll('#curso_tbody input[data-k]').forEach(inp => {
        const id = inp.closest('tr').dataset.id;
        if (id !== String(guardadoId) && inp.value !== inp.defaultValue) pendientes.push([id, inp.dataset.k, inp.value]);
      });
      paint();
      pendientes.forEach(([id, k, valor]) => {
        const inp = document.querySelector(`#curso_tbody tr[data-id="${id}"] input[data-k="${k}"]`);
        if (inp) inp.value = valor;
      });
    }

    (function () {
      const addBtn = document.getElementById('curso_add');
      const reloadBtn = document.getElementById('curso_reload');
      if (addBtn) addBtn.onclick = withButtonLock(addBtn, addCurso, { loadingText: 'Creando...' });
      if (reloadBtn) reloadBtn.onclick = withButtonLock(reloadBtn, async () => {
        baseLoaded = false;
        await loadBase(true);
        await loadCursosCrud();
        toast('Cursos recargados.');
      }, { loadingText: 'Recargando...' });
    })();

    loadCursosCrud();

    function paint() {
      const tbody = document.getElementById('curso_tbody');
      if (!tbody) return;
      document.getElementById('curso_count').textContent = String(cursosCrudList.length);

      if (!cursosCrudList.length) {
        tbody.innerHTML = `<tr><td colspan="5" style="color:#666">No hay cursos.</td></tr>`;
        return;
      }

      tbody.innerHTML = cursosCrudList.map(c => {
        const activo = Number(c.activo) !== 0;
        // Con fechas en Año de cursada, Activo cambia solo: el interruptor muestra el estado pero no se toca.
        const cu = c.cursada;
        const dia = ymd => String(ymd).split('-').reverse().join('/');
        const porFecha = cu ? { vigente: `Hasta el ${dia(cu.fin)}`, proxima: `Empieza el ${dia(cu.inicio)}`, archivada: `Terminó el ${dia(cu.fin)}` }[cu.estado] : '';
        return `
        <tr data-id="${c.id}" data-activo="${activo ? '1' : '0'}">
          <td>${c.id}</td>
          <td>
            <input class="nc-input-sm" value="${escapeAttr(c.nombre)}" data-k="nombre" aria-label="Sigla" />
          </td>
          <td>
            <input class="nc-input-sm" value="${escapeAttr(c.nombre_completo || '')}" data-k="nombre_completo" maxlength="255" aria-label="Nombre completo" style="width:100%;min-width:260px" />
          </td>
          <td>
            <label class="nc-toggle-switch" title="${cu ? 'Automático, según Año de cursada' : (activo ? 'Desactivar curso' : 'Activar curso')}" style="position:relative;display:inline-block;width:44px;height:24px;cursor:${cu ? 'default' : 'pointer'};vertical-align:middle">
              <input type="checkbox" role="switch" data-act="toggle" ${activo ? 'checked' : ''} ${cu ? 'disabled' : ''} aria-label="Activo" style="opacity:0;width:0;height:0;position:absolute;margin:0" />
              <span class="nc-toggle-track" style="position:absolute;inset:0;background-color:${activo ? '#2e7d32' : '#ccc'};border-radius:24px;transition:background-color .2s"></span>
              <span class="nc-toggle-thumb" style="position:absolute;height:18px;width:18px;left:3px;top:3px;background:#fff;border-radius:50%;box-shadow:0 1px 3px rgba(0,0,0,.3);transition:transform .2s;transform:translateX(${activo ? '20px' : '0'})"></span>
            </label>
            ${porFecha ? `<div class="nc-mini">${porFecha}</div>` : ''}
          </td>
          <td class="nc-actions">
            <button class="nc-btn secondary" data-act="save">Guardar</button>
            <button class="nc-btn danger" data-act="del">Eliminar</button>
          </td>
        </tr>
      `;
      }).join('');

      tbody.querySelectorAll('button[data-act="save"]').forEach(btn => { btn.onclick = withButtonLock(btn, saveCurso); });
      tbody.querySelectorAll('button[data-act="del"]').forEach(btn => { btn.onclick = withButtonLock(btn, delCurso); });
      tbody.querySelectorAll('input[data-act="toggle"]').forEach(inp => {
        const label = inp.closest('label');
        const track = label ? label.querySelector('.nc-toggle-track') : null;
        const thumb = label ? label.querySelector('.nc-toggle-thumb') : null;
        function syncSwitchVisual() {
          const on = inp.checked;
          if (track) track.style.backgroundColor = on ? '#2e7d32' : '#ccc';
          if (thumb) thumb.style.transform = on ? 'translateX(20px)' : 'translateX(0)';
        }
        inp.onchange = (e) => {
          syncSwitchVisual();
          const tr = e.target.closest('tr');
          if (!tr) return;
          // Mantener en sync el estado del row para otras acciones (Guardar / siguiente toggle)
          tr.dataset.activo = inp.checked ? '1' : '0';
          toggleCursoActivo(e, tr);
        };
      });
    }

    async function toggleCursoActivo(e, tr) {
      const row = tr || (e && e.target && e.target.closest('tr'));
      if (!row) return;
      const id = row.dataset.id;
      const nombre = row.querySelector('input[data-k="nombre"]').value.trim();
      const inp = row.querySelector('input[data-act="toggle"]');
      const activoPrevio = row.dataset.activo === '1';
      // Usar el estado real del switch (no el dataset), y persistirlo como 0/1
      const nuevoActivo = (inp && inp.checked) ? 1 : 0;
      setLoading(true);
      try {
        await api(`/cursos/${id}`, { method: 'PUT', body: JSON.stringify({ nombre, activo: nuevoActivo }) });
        await loadCursosCrud();
        baseLoaded = false;
        await loadBase(true);
        toast(nuevoActivo ? 'Curso activado.' : 'Curso desactivado.');
      } catch (err) {
        if (inp) {
          inp.checked = activoPrevio;
          const label = inp.closest('label');
          const track = label && label.querySelector('.nc-toggle-track');
          const thumb = label && label.querySelector('.nc-toggle-thumb');
          if (track) track.style.backgroundColor = activoPrevio ? '#2e7d32' : '#ccc';
          if (thumb) thumb.style.transform = activoPrevio ? 'translateX(20px)' : 'translateX(0)';
          row.dataset.activo = activoPrevio ? '1' : '0';
        }
        toast('ERROR: ' + err.message, 'err');
      } finally {
        setLoading(false);
      }
    }

    async function addCurso() {
      const nombre = document.getElementById('curso_new').value.trim();
      const nombre_completo = document.getElementById('curso_new_completo').value.trim();
      if (!nombre) return toast('Escribí la sigla del curso.', 'err');

      setLoading(true);
      try {
        await api('/cursos', { method: 'POST', body: JSON.stringify({ nombre, nombre_completo }) });
        document.getElementById('curso_new').value = '';
        document.getElementById('curso_new_completo').value = '';
        baseLoaded = false;
        await loadBase(true);
        await loadCursosCrud();
        toast('Curso creado.');
      } catch (e) {
        toast('ERROR: ' + e.message, 'err');
      } finally {
        setLoading(false);
      }
    }

    async function saveCurso(e) {
      const tr = e.target.closest('tr');
      const id = tr.dataset.id;
      const nombre = tr.querySelector('input[data-k="nombre"]').value.trim();
      const nombre_completo = tr.querySelector('input[data-k="nombre_completo"]').value.trim();
      if (!nombre) return toast('La sigla no puede quedar vacía.', 'err');
      const activo = tr.dataset.activo === '1' ? 1 : 0;

      setLoading(true);
      try {
        await api(`/cursos/${id}`, { method: 'PUT', body: JSON.stringify({ nombre, nombre_completo, activo }) });
        baseLoaded = false;
        await loadBase(true);
        await loadCursosCrud(id);
        toast('Curso actualizado.');
      } catch (err) {
        toast('ERROR: ' + err.message, 'err');
      } finally {
        setLoading(false);
      }
    }

    async function delCurso(e) {
      const tr = e.target.closest('tr');
      const id = tr.dataset.id;
      if (!confirm('¿Eliminar este curso?')) return;

      setLoading(true);
      try {
        await api(`/cursos/${id}`, { method: 'DELETE' });
        baseLoaded = false;
        await loadBase(true);
        await loadCursosCrud();
        toast('Curso eliminado.');
      } catch (err) {
        toast('ERROR: ' + err.message, 'err');
      } finally {
        setLoading(false);
      }
    }
  }

  // ===================== AÑO DE CURSADA =====================
  function renderCursadas() {
    const ESTADOS = {
      sin_fechas: ['Sin fechas', '#6b7280'], proxima: ['Próxima', '#b45309'],
      vigente: ['Vigente', '#15803d'], archivada: ['Archivada', '#6b7280'],
    };
    view.innerHTML = '';
    const card = el('div', { class: 'nc-card' }, `
      <h3 style="margin:0 0 6px">Año de cursada</h3>
      <p class="nc-mini" style="margin:0 0 12px">Fecha de inicio y de fin de cada curso en cada año. Un curso está activo entre esas dos fechas. Al día siguiente de su fin se desactiva y, desde la cursada 2027, se generan solas las fojas de sus alumnos.</p>
      <div id="cursada_anios" class="nc-row" style="gap:8px;margin-bottom:12px"></div>
      <div id="cursada_cuerpo"><p style="color:#666">Cargando…</p></div>
    `);
    view.appendChild(card);
    const aniosEl = card.querySelector('#cursada_anios');
    const cuerpo = card.querySelector('#cursada_cuerpo');
    let datos = null;
    let anio = null;
    let borrador = {}; // año -> curso_id -> {inicio, fin}: lo escrito y todavía no guardado
    const abiertas = new Set(); // archivadas con las fechas abiertas para corregir ("año-curso")

    /** Estado de todo un año según sus cursos. */
    function estadoAnio(a) {
      return ['vigente', 'proxima', 'archivada'].find(e => a.cursos.some(c => c.estado === e)) || 'sin_fechas';
    }

    function usar(res) {
      datos = res;
      if (!datos.anios.some(a => a.anio === anio)) anio = datos.principal;
    }

    async function cargar() {
      try {
        usar(await api('/cursadas'));
        pintar();
      } catch (e) {
        cuerpo.innerHTML = `<p style="color:#b00020">No se pudieron cargar las cursadas: ${escapeHtml(e.message)}</p>`;
      }
    }

    function agregarAnio(n) {
      const base = datos.anios[datos.anios.length - 1];
      datos.anios.push({ anio: n, cursos: base.cursos.map(c => ({ ...c, inicio: null, fin: null, estado: 'sin_fechas' })) });
      anio = n;
      pintar();
      toast(`${n} queda guardado cuando cargues su primera fecha.`);
    }

    function pintar() {
      aniosEl.innerHTML = '';
      datos.anios.forEach(a => {
        const b = el('button', { class: 'nc-tab', type: 'button', 'data-active': a.anio === anio ? '1' : '0' });
        b.textContent = `${a.anio} · ${ESTADOS[estadoAnio(a)][0]}`;
        b.onclick = () => { anio = a.anio; pintar(); };
        aniosEl.appendChild(b);
      });
      const siguiente = datos.anios[datos.anios.length - 1].anio + 1;
      const mas = el('button', { class: 'nc-btn secondary', type: 'button', id: 'cursada_agregar' });
      mas.textContent = `+ ${siguiente}`;
      mas.onclick = () => agregarAnio(siguiente);
      aniosEl.appendChild(mas);

      const cursosAnio = datos.anios.find(a => a.anio === anio).cursos;
      const archivadas = cursosAnio.filter(c => c.estado === 'archivada');
      const resto = cursosAnio.filter(c => c.estado !== 'archivada');
      const tabla = (lista) => `
        <div style="overflow:auto">
          <table>
            <thead><tr><th>Curso</th><th>Inicio</th><th>Fin</th><th>Estado</th></tr></thead>
            <tbody>${lista.map(filaCursada).join('')}</tbody>
          </table>
        </div>`;
      cuerpo.innerHTML = (resto.length ? tabla(resto) : '')
        + (archivadas.length ? `<h4 style="margin:18px 0 8px">Archivadas</h4>${tabla(archivadas)}` : '')
        + `<div style="margin-top:14px"><button class="nc-btn" type="button" id="cursada_guardar">Guardar fechas</button></div>`
        + '<div id="cursada_fojas" style="margin-top:22px"></div>';
      // El botón de crear fojas es solo para 2026.
      if (window.NC_Fojas && anio < 2027 && cursosAnio.some(c => c.inicio)) window.NC_Fojas.montar(cuerpo.querySelector('#cursada_fojas'), anio);

      cuerpo.querySelectorAll('input[data-f]').forEach(inp => {
        inp.oninput = () => {
          const id = inp.closest('tr').dataset.id;
          const c = cursosAnio.find(x => String(x.curso_id) === id);
          const b = (borrador[anio] = borrador[anio] || {});
          b[id] = b[id] || { inicio: c.inicio || '', fin: c.fin || '' };
          b[id][inp.dataset.f] = inp.value;
        };
      });
      cuerpo.querySelectorAll('[data-abrir]').forEach(btn => {
        btn.onclick = () => { abiertas.add(`${anio}-${btn.dataset.abrir}`); pintar(); };
      });
      const guardarBtn = cuerpo.querySelector('#cursada_guardar');
      guardarBtn.onclick = withButtonLock(guardarBtn, guardar, { loadingText: 'Guardando...' });
    }

    function filaCursada(c) {
      const b = (borrador[anio] || {})[c.curso_id];
      const v = b || { inicio: c.inicio || '', fin: c.fin || '' };
      const editable = c.estado !== 'archivada' || b || abiertas.has(`${anio}-${c.curso_id}`);
      const [txt, color] = ESTADOS[c.estado];
      const fojas = c.cierre ? `${c.cierre.fojas} ${c.cierre.fojas === 1 ? 'foja generada' : 'fojas generadas'} el ${c.cierre.at.slice(0, 10).split('-').reverse().join('/')}` : '';
      const celda = (k, nombre) => editable
        ? `<input type="date" data-f="${k}" value="${escapeAttr(v[k])}" aria-label="${nombre} de ${escapeAttr(c.nombre)}" />`
        : escapeHtml(v[k].split('-').reverse().join('/'));
      return `<tr data-id="${c.curso_id}">
        <td title="${escapeAttr(c.nombre_completo || '')}">${escapeHtml(c.nombre)}</td>
        <td>${celda('inicio', 'Inicio')}</td>
        <td>${celda('fin', 'Fin')}</td>
        <td><span style="color:${color};font-weight:600">${txt}</span>${editable ? '' : ` <button class="nc-btn secondary small" type="button" data-abrir="${c.curso_id}">Cambiar fechas</button>`}${fojas ? `<div class="nc-mini">${fojas}</div>` : ''}</td>
      </tr>`;
    }

    async function guardar() {
      // Un campo de fecha a medio escribir llega vacío: se avisa para no borrar la fecha guardada.
      const malo = [...cuerpo.querySelectorAll('input[data-f]')].find(i => i.validity && i.validity.badInput);
      if (malo) { malo.focus(); return toast('Hay una fecha incompleta.', 'err'); }
      const cambios = Object.entries(borrador[anio] || {}).map(([id, f]) => ({ curso_id: Number(id), inicio: f.inicio, fin: f.fin }));
      if (!cambios.length) return toast('No hay cambios para guardar.');
      setLoading(true);
      try {
        const res = await api(`/cursadas/${anio}`, { method: 'PUT', body: JSON.stringify({ cursos: cambios }) });
        delete borrador[anio];
        [...abiertas].forEach(k => { if (k.startsWith(`${anio}-`)) abiertas.delete(k); });
        usar(res);
        pintar();
        toast('Fechas guardadas.');
      } catch (e) {
        toast('ERROR: ' + e.message, 'err');
      } finally {
        setLoading(false);
      }
    }

    cargar();
  }

  // ===================== CRUD: AULAS =====================
  function renderAulasCrud() {
    view.innerHTML = '';

    const card = el('div', { class: 'nc-card' });
    card.innerHTML = `
      <h3 style="margin:0 0 10px">Aulas (crear / editar / eliminar)</h3>
      <div class="nc-row">
        <div class="nc-field">
          <label>Nombre aula</label>
          <input id="aula_new_nombre" placeholder="Ej: 1ro A" />
        </div>
        <div class="nc-field">
          <label>Curso</label>
          <select id="aula_new_curso"></select>
        </div>
        <div class="nc-field">
          <label>Facultad</label>
          <select id="aula_new_fac">${facultadesOptions(false)}</select>
        </div>
        <div class="nc-field">
          <div id="aula_new_car"></div>
        </div>
        <div class="nc-field">
          <label>Turno</label>
          <!-- Turno eliminado -->
        </div>

        <button class="nc-btn" id="aula_add">Agregar</button>
        <button class="nc-btn secondary" id="aula_reload">Recargar</button>
      </div>
    `;

    const list = el('div', { class: 'nc-card' }, `
      <div class="nc-inline" style="justify-content:space-between">
        <h3 style="margin:0">Listado</h3>
        <div class="nc-pill" id="aula_count">0</div>
      </div>
      <div style="overflow:auto;margin-top:10px">
        <table>
          <thead>
            <tr>
              <th>ID</th><th>Nombre</th><th>Curso</th><th>Facultad</th><th>Carrera</th><th>Turno</th><th>Acciones</th>
            </tr>
          </thead>
          <tbody id="aula_tbody"></tbody>
        </table>
      </div>
    `);

    view.appendChild(card);
    view.appendChild(list);

    const carrerasNuevo = montarCarreras(document.getElementById('aula_new_car'), document.getElementById('aula_new_fac'), 'Carrera');
    let carrerasFila = {}; // id de grupo -> lista de carreras de su fila
    let cursosTodos = null; // activos e inactivos: un grupo se puede vincular a cualquiera

    /** Carga todos los cursos. Si falla devuelve false y no se muestran filas, para no guardar un grupo sin su curso. */
    async function cargarCursosTodos() {
      if (cursosTodos) return true;
      try {
        const rows = await api('/cursos?activo=all');
        if (!Array.isArray(rows)) throw new Error('respuesta inválida');
        cursosTodos = rows;
      } catch (e) {
        return false;
      }
      const sel = document.getElementById('aula_new_curso');
      if (sel) sel.innerHTML = cursosOptions(false, sel.value, cursosTodos);
      return true;
    }

    /** Lista de carreras con varias opciones; muestra solo las de la facultad elegida en facSel. */
    function montarCarreras(hueco, facSel, label) {
      const nombres = el('div', { class: 'nc-mini' });
      let cars = [];
      const ctrl = window.NC_Asistencia.createMultiCheckSelect({ label, allLabel: '(Sin carrera)', onChange: pintar });
      const btn = ctrl.el.querySelector('.nc-multi-check-btn');
      ctrl.el.appendChild(nombres);
      hueco.replaceWith(ctrl.el);

      function pintar() {
        const ids = ctrl.getValues();
        nombres.textContent = !facSel.value ? 'Elegí primero la facultad'
          : (ids.length > 1 ? cars.filter(c => ids.includes(Number(c.id))).map(c => c.nombre).join(', ') : '');
        btn.disabled = !facSel.value;
        btn.style.opacity = facSel.value ? '' : '.55';
        btn.style.cursor = facSel.value ? 'pointer' : 'not-allowed';
      }

      async function cargar(ids) {
        const fid = facSel.value;
        const rows = await loadCarreras(fid);
        if (facSel.value !== fid) return;
        cars = rows;
        ctrl.setOptions(cars);
        if (ids) ctrl.setValues(ids.filter(x => cars.some(c => Number(c.id) === Number(x))));
        pintar();
      }

      facSel.onchange = async () => {
        setLoading(true);
        try {
          await cargar();
        } catch (e) {
          toast('ERROR: ' + e.message, 'err');
        } finally {
          setLoading(false);
        }
      };
      pintar();
      return { el: ctrl.el, getValues: ctrl.getValues, cargar, destruir: ctrl.el._ncMultiDestroy };
    }

    (function () {
      const addBtn = document.getElementById('aula_add');
      const reloadBtn = document.getElementById('aula_reload');
      if (addBtn) addBtn.onclick = withButtonLock(addBtn, addAula, { loadingText: 'Creando...' });
      if (reloadBtn) reloadBtn.onclick = withButtonLock(reloadBtn, async () => {
        baseLoaded = false;
        cursosTodos = null;
        await loadBase(true);
        await paint();
        if (cursosTodos) toast('Aulas recargadas.');
      }, { loadingText: 'Recargando...' });
    })();

    paint();

    async function paint() {
      const cursosOk = await cargarCursosTodos();
      const tbody = document.getElementById('aula_tbody');
      if (!tbody) return;
      Object.values(carrerasFila).forEach(c => c.destruir());
      carrerasFila = {};
      document.getElementById('aula_count').textContent = String(aulas.length);

      if (!cursosOk) {
        tbody.innerHTML = `<tr><td colspan="7" style="color:#b00020">No se pudieron cargar los cursos. Presioná Recargar para ver los grupos.</td></tr>`;
        return;
      }

      if (!aulas.length) {
        tbody.innerHTML = `<tr><td colspan="7" style="color:#666">No hay aulas.</td></tr>`;
        return;
      }

      // Para que aparezcan nombres aunque vengan ids
      const cursoMap = Object.fromEntries(cursos.map(c => [String(c.id), c.nombre]));
      const facMap = Object.fromEntries(facultades.map(f => [String(f.id), f.nombre]));

      tbody.innerHTML = (aulas || []).map(a => `
        <tr data-id="${a.id}">
          <td>${a.id}</td>
          <td><input class="nc-input-sm" value="${escapeHtml(a.nombre)}" data-k="nombre" /></td>
          <td>
            <select data-k="curso_id">${cursosOptions(false, a.curso_id || '', cursosTodos)}</select>
          </td>
          <td>
            <select data-k="facultad_id">${facultadesOptions(false, a.facultad_id || '')}</select>
          </td>
          <td>
            <div data-k="carreras"></div>
          </td>
          <td>
            <!-- Turno eliminado -->
          </td>
          <td class="nc-actions">
            <button class="nc-btn secondary" data-act="save">Guardar</button>
            <button class="nc-btn danger" data-act="del">Eliminar</button>
          </td>
        </tr>
      `).join('');

      // Cargar carreras por fila según la facultad actual
      for (const tr of tbody.querySelectorAll('tr[data-id]')) {
        const facSel = tr.querySelector('select[data-k="facultad_id"]');
        const aula = aulas.find(x => String(x.id) === tr.dataset.id) || {};
        const c = carrerasFila[tr.dataset.id] = montarCarreras(tr.querySelector('[data-k="carreras"]'), facSel, '');
        // Dentro de la tabla la lista se abre empujando la fila: flotando quedaría cortada por el borde de la tabla.
        c.el.querySelector('.nc-multi-check-panel').style.position = 'static';
        c.el.querySelector('label').remove();
        if (facSel.value) await c.cargar(aula.carrera_ids || []);
      }

      tbody.querySelectorAll('button[data-act="save"]').forEach(btn => { btn.onclick = withButtonLock(btn, saveAula); });
      tbody.querySelectorAll('button[data-act="del"]').forEach(btn => { btn.onclick = withButtonLock(btn, delAula); });
    }

    async function addAula() {
      const nombre = document.getElementById('aula_new_nombre').value.trim();
      if (!nombre) return toast('Escribí un nombre de aula.', 'err');
      if (!cursosTodos) return toast('No se pudieron cargar los cursos. Presioná Recargar.', 'err');

      const payload = {
        nombre,
        curso_id: Number(document.getElementById('aula_new_curso').value || 0) || null,
        facultad_id: Number(document.getElementById('aula_new_fac').value || 0) || null,
        carrera_ids: carrerasNuevo.getValues(),
        // turno eliminado
      };

      setLoading(true);
      try {
        await api('/aulas', { method: 'POST', body: JSON.stringify(payload) });
        document.getElementById('aula_new_nombre').value = '';
        baseLoaded = false;
        await loadBase(true);
        await paint();
        toast('Aula creada.');
      } catch (e) {
        toast('ERROR: ' + e.message, 'err');
      } finally {
        setLoading(false);
      }
    }

    async function saveAula(e) {
      const tr = e.target.closest('tr');
      const id = tr.dataset.id;

      const payload = {
        nombre: tr.querySelector('input[data-k="nombre"]').value.trim(),
        curso_id: Number(tr.querySelector('select[data-k="curso_id"]').value || 0) || null,
        facultad_id: Number(tr.querySelector('select[data-k="facultad_id"]').value || 0) || null,
        carrera_ids: carrerasFila[id].getValues(),
        // turno eliminado
      };

      if (!payload.nombre) return toast('Nombre inválido.', 'err');

      setLoading(true);
      try {
        await api(`/aulas/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
        baseLoaded = false;
        await loadBase(true);
        await paint();
        toast('Aula actualizada.');
      } catch (err) {
        toast('ERROR: ' + err.message, 'err');
      } finally {
        setLoading(false);
      }
    }

    async function delAula(e) {
      const tr = e.target.closest('tr');
      const id = tr.dataset.id;
      if (!confirm('¿Eliminar esta aula?')) return;

      setLoading(true);
      try {
        await api(`/aulas/${id}`, { method: 'DELETE' });
        baseLoaded = false;
        await loadBase(true);
        await paint();
        toast('Aula eliminada.');
      } catch (err) {
        toast('ERROR: ' + err.message, 'err');
      } finally {
        setLoading(false);
      }
    }
  }

  // ===================== CRUD: FACULTADES + CARRERAS =====================
  function renderFacultadesCarrerasCrud() {
    view.innerHTML = '';

    const cardF = el('div', { class: 'nc-card' });
    cardF.innerHTML = `
      <h3 style="margin:0 0 10px">Facultades (CRUD)</h3>
      <div class="nc-row">
        <div class="nc-field">
          <label>Nueva facultad</label>
          <input id="fac_new" placeholder="Ej: Newton" />
        </div>
        <button class="nc-btn" id="fac_add">Agregar</button>
        <button class="nc-btn secondary" id="fac_reload">Recargar</button>
      </div>

      <div style="overflow:auto;margin-top:12px">
        <table>
          <thead><tr><th>ID</th><th>Nombre</th><th>Acciones</th></tr></thead>
          <tbody id="fac_tbody"></tbody>
        </table>
      </div>
    `;

    const cardC = el('div', { class: 'nc-card' });
    cardC.innerHTML = `
      <h3 style="margin:0 0 10px">Carreras dentro de una Facultad</h3>
      <div class="nc-row">
        <div class="nc-field">
          <label>Facultad</label>
          <select id="car_fac">${facultadesOptions(false)}</select>
        </div>
        <div class="nc-field">
          <label>Nueva carrera</label>
          <input id="car_new" placeholder="Ej: Medicina" />
        </div>
        <button class="nc-btn" id="car_add">Agregar</button>
        <button class="nc-btn secondary" id="car_reload">Recargar</button>
      </div>

      <div style="overflow:auto;margin-top:12px">
        <table>
          <thead><tr><th>ID</th><th>Carrera</th><th>Acciones</th></tr></thead>
          <tbody id="car_tbody"></tbody>
        </table>
      </div>
    `;

    view.appendChild(cardF);
    view.appendChild(cardC);

    (function () {
      const addBtn = document.getElementById('fac_add');
      const reloadBtn = document.getElementById('fac_reload');
      if (addBtn) addBtn.onclick = withButtonLock(addBtn, addFac, { loadingText: 'Creando...' });
      if (reloadBtn) reloadBtn.onclick = withButtonLock(reloadBtn, async () => {
        baseLoaded = false;
        await loadBase(true);
        paintFac();
        paintCarreras(); // refresca select
        toast('Facultades recargadas.');
      }, { loadingText: 'Recargando...' });
    })();

    document.getElementById('car_fac').onchange = paintCarreras;
    (function () {
      const addBtn = document.getElementById('car_add');
      const reloadBtn = document.getElementById('car_reload');
      if (addBtn) addBtn.onclick = withButtonLock(addBtn, addCarrera, { loadingText: 'Creando...' });
      if (reloadBtn) reloadBtn.onclick = withButtonLock(reloadBtn, async () => {
        const fid = document.getElementById('car_fac').value;
        if (fid) delete carrerasByFac[Number(fid)];
        await paintCarreras();
        toast('Carreras recargadas.');
      }, { loadingText: 'Recargando...' });
    })();

    paintFac();
    paintCarreras();

    function paintFac() {
      const tbody = document.getElementById('fac_tbody');
      if (!facultades.length) {
        tbody.innerHTML = `<tr><td colspan="3" style="color:#666">No hay facultades.</td></tr>`;
        return;
      }
      tbody.innerHTML = facultades.map(f => `
        <tr data-id="${f.id}">
          <td>${f.id}</td>
          <td><input class="nc-input-sm" value="${escapeHtml(f.nombre)}" data-k="nombre" /></td>
          <td class="nc-actions">
            <button class="nc-btn secondary" data-act="save">Guardar</button>
            <button class="nc-btn danger" data-act="del">Eliminar</button>
          </td>
        </tr>
      `).join('');

      tbody.querySelectorAll('button[data-act="save"]').forEach(btn => { btn.onclick = withButtonLock(btn, saveFac); });
      tbody.querySelectorAll('button[data-act="del"]').forEach(btn => { btn.onclick = withButtonLock(btn, delFac); });

      // refresca el select de carreras
      document.getElementById('car_fac').innerHTML = facultadesOptions(false, document.getElementById('car_fac').value);
    }

    async function addFac() {
      const nombre = document.getElementById('fac_new').value.trim();
      if (!nombre) return toast('Escribí un nombre de facultad.', 'err');

      setLoading(true);
      try {
        await api('/facultades', { method: 'POST', body: JSON.stringify({ nombre }) });
        document.getElementById('fac_new').value = '';
        baseLoaded = false;
        await loadBase(true);
        paintFac();
        await paintCarreras();
        toast('Facultad creada.');
      } catch (e) {
        toast('ERROR: ' + e.message, 'err');
      } finally {
        setLoading(false);
      }
    }

    async function saveFac(e) {
      const tr = e.target.closest('tr');
      const id = tr.dataset.id;
      const nombre = tr.querySelector('input[data-k="nombre"]').value.trim();
      if (!nombre) return toast('Nombre inválido.', 'err');

      setLoading(true);
      try {
        await api(`/facultades/${id}`, { method: 'PUT', body: JSON.stringify({ nombre }) });
        baseLoaded = false;
        await loadBase(true);
        paintFac();
        await paintCarreras();
        toast('Facultad actualizada.');
      } catch (err) {
        toast('ERROR: ' + err.message, 'err');
      } finally {
        setLoading(false);
      }
    }

    async function delFac(e) {
      const tr = e.target.closest('tr');
      const id = tr.dataset.id;
      if (!confirm('¿Eliminar esta facultad? (se inactivan sus carreras)')) return;

      setLoading(true);
      try {
        await api(`/facultades/${id}`, { method: 'DELETE' });
        baseLoaded = false;
        await loadBase(true);
        paintFac();
        await paintCarreras();
        toast('Facultad eliminada.');
      } catch (err) {
        toast('ERROR: ' + err.message, 'err');
      } finally {
        setLoading(false);
      }
    }

    async function paintCarreras() {
      const fid = document.getElementById('car_fac').value;
      const tbody = document.getElementById('car_tbody');

      if (!fid) {
        tbody.innerHTML = `<tr><td colspan="3" style="color:#666">Elegí una facultad para ver sus carreras.</td></tr>`;
        return;
      }

      setLoading(true);
      try {
        const cars = await loadCarreras(fid);
        if (!cars.length) {
          tbody.innerHTML = `<tr><td colspan="3" style="color:#666">No hay carreras para esta facultad.</td></tr>`;
          return;
        }

        tbody.innerHTML = cars.map(c => `
          <tr data-id="${c.id}">
            <td>${c.id}</td>
            <td><input class="nc-input-sm" value="${escapeHtml(c.nombre)}" data-k="nombre" /></td>
            <td class="nc-actions">
              <button class="nc-btn secondary" data-act="save">Guardar</button>
              <button class="nc-btn danger" data-act="del">Eliminar</button>
            </td>
          </tr>
        `).join('');

        tbody.querySelectorAll('button[data-act="save"]').forEach(btn => { btn.onclick = withButtonLock(btn, saveCarrera); });
        tbody.querySelectorAll('button[data-act="del"]').forEach(btn => { btn.onclick = withButtonLock(btn, delCarrera); });

      } catch (e) {
        toast('ERROR: ' + e.message, 'err');
      } finally {
        setLoading(false);
      }
    }

    async function addCarrera() {
      const fid = document.getElementById('car_fac').value;
      const nombre = document.getElementById('car_new').value.trim();
      if (!fid) return toast('Elegí una facultad.', 'err');
      if (!nombre) return toast('Escribí el nombre de la carrera.', 'err');

      setLoading(true);
      try {
        await api('/carreras', { method: 'POST', body: JSON.stringify({ facultad_id: Number(fid), nombre }) });
        document.getElementById('car_new').value = '';
        delete carrerasByFac[Number(fid)];
        await paintCarreras();
        toast('Carrera creada.');
      } catch (e) {
        toast('ERROR: ' + e.message, 'err');
      } finally {
        setLoading(false);
      }
    }

    async function saveCarrera(e) {
      const tr = e.target.closest('tr');
      const id = tr.dataset.id;
      const fid = document.getElementById('car_fac').value;
      const nombre = tr.querySelector('input[data-k="nombre"]').value.trim();
      if (!nombre) return toast('Nombre inválido.', 'err');

      setLoading(true);
      try {
        await api(`/carreras/${id}`, { method: 'PUT', body: JSON.stringify({ nombre }) });
        delete carrerasByFac[Number(fid)];
        await paintCarreras();
        toast('Carrera actualizada.');
      } catch (err) {
        toast('ERROR: ' + err.message, 'err');
      } finally {
        setLoading(false);
      }
    }

    async function delCarrera(e) {
      const tr = e.target.closest('tr');
      const id = tr.dataset.id;
      const fid = document.getElementById('car_fac').value;
      if (!confirm('¿Eliminar esta carrera?')) return;

      setLoading(true);
      try {
        await api(`/carreras/${id}`, { method: 'DELETE' });
        delete carrerasByFac[Number(fid)];
        await paintCarreras();
        toast('Carrera eliminada.');
      } catch (err) {
        toast('ERROR: ' + err.message, 'err');
      } finally {
        setLoading(false);
      }
    }
  }

  function renderMateriasAdmin() {
    if (!userPermissions.isAdmin() || !window.NC_Asistencia || typeof window.NC_Asistencia.renderMaterias !== 'function') {
      view.innerHTML = '<div class="nc-card"><p>Materias no disponible.</p></div>';
      return;
    }
    window.NC_Asistencia.renderMaterias(view);
  }

  /** Perfil del docente: asignaturas que enseña y cursos de cada una. Propio, o de cualquiera para administradores. */
  async function renderPerfilDocente(docenteId) {
    view.innerHTML = '';
    const card = el('div', { class: 'nc-card' }, '<p>Cargando...</p>');
    view.appendChild(card);
    let p;
    try {
      p = await api('/docentes/' + Number(docenteId) + '/perfil');
    } catch (e) {
      card.innerHTML = '<p style="color:#b00">' + escapeHtml(e.message) + '</p>';
      return;
    }
    const d = p.docente;
    const materias = p.materias || [];
    const propio = Number(d.id) === Number(NC_APP.currentUserId);
    const sinCurso = materias.some(m => !m.cursos.length);
    card.innerHTML = `
      <p style="margin:0 0 4px;font-size:13px;opacity:.7">${propio ? 'Mi perfil' : 'Perfil del docente'}</p>
      <h3 style="margin:0 0 4px">${escapeHtml(d.nombre)}</h3>
      <p style="margin:0 0 18px;font-size:14px;opacity:.8">${escapeHtml([d.rol, d.email].filter(Boolean).join(' · '))}</p>
      <h4 style="margin:0 0 8px">Asignaturas que enseña (${materias.length})</h4>
      ${materias.length ? `
        <div style="overflow:auto">
          <table class="nc-table" style="width:100%">
            <thead><tr><th>Asignatura</th><th>Curso</th></tr></thead>
            <tbody>${materias.map(m => `
              <tr>
                <td style="font-weight:600">${escapeHtml(m.nombre)}</td>
                <td>${m.cursos.length ? m.cursos.map(c => escapeHtml(c.nombre)).join('<br>') : '<span style="opacity:.6">Sin curso asignado</span>'}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>` : '<p style="opacity:.8">Sin asignaturas asignadas.</p>'}
      ${sinCurso && userPermissions.isAdmin() ? '<p style="margin:12px 0 0;font-size:13px;opacity:.7">Los cursos de cada asignatura se definen en Administrador > Asignación masiva > Materias por curso.</p>' : ''}
    `;
  }

  function renderDocentes() {
    view.innerHTML = '';
    const card = el('div', { class: 'nc-card' });
    card.innerHTML = `
      <h3 style="margin:0 0 14px">Docentes</h3>
      <p style="color:#555;margin-bottom:16px;font-size:14px">Crear nuevos docentes o asignar el rol docente a usuarios existentes de tu sitio.</p>
      <div class="nc-row" style="gap:12px;margin-bottom:20px;flex-wrap:wrap">
        <button class="nc-btn" id="nc_doc_crear">Crear docente nuevo</button>
        <button class="nc-btn secondary" id="nc_doc_asignar">Asignar docente (usuario existente)</button>
      </div>
      <h4 style="margin:16px 0 8px">Usuarios con rol docente</h4>
      <div id="nc_doc_list" style="overflow:auto">Cargando...</div>
    `;
    view.appendChild(card);

    async function loadDocentes() {
      const listEl = document.getElementById('nc_doc_list');
      if (!listEl) return;
      try {
        const res = await api('/docentes');
        const items = (res && res.items) ? res.items : [];
        if (!items.length) {
          listEl.innerHTML = '<p style="opacity:.8">No hay usuarios con rol docente.</p>';
          return;
        }
        listEl.innerHTML = `
          <table class="nc-table" style="width:100%">
            <thead><tr><th>Nombre</th><th>Correo</th><th>Usuario</th></tr></thead>
            <tbody>
              ${items.map(d => `
                <tr>
                  <td>${escapeHtml(d.display_name || '')}</td>
                  <td>${escapeHtml(d.user_email || '')}</td>
                  <td>${escapeHtml(d.user_login || '')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        `;
      } catch (e) {
        listEl.innerHTML = '<p style="color:#b00">Error: ' + escapeHtml(e.message) + '</p>';
      }
    }

    (function () {
      const btn = document.getElementById('nc_doc_crear');
      if (btn) btn.onclick = withButtonLock(btn, async () => {
        const email = prompt('Correo electrónico del nuevo docente:');
        if (!email) return;
        const display_name = prompt('Nombre para mostrar (opcional):', '');
        const password = prompt('Contraseña (opcional, se genera una si se deja vacío):', '');
        try {
          await api('/docentes', { method: 'POST', body: JSON.stringify({ email: email.trim(), display_name: (display_name || '').trim(), password: (password || '').trim() }) });
          toast('Docente creado correctamente.');
          loadDocentes();
        } catch (e) {
          toast('Error: ' + e.message, 'err');
        }
      }, { loadingText: 'Creando...' });
    })();

    (function () {
      const btn = document.getElementById('nc_doc_asignar');
      if (btn) btn.onclick = withButtonLock(btn, async () => {
        try {
          const [docRes, usrRes] = await Promise.all([api('/docentes'), api('/usuarios')]);
          const docentes = (docRes && docRes.items) ? docRes.items : [];
          const usuarios = (usrRes && usrRes.items) ? usrRes.items : [];
          const docentesIds = new Set(docentes.map(d => d.id));
          const noDocentes = usuarios.filter(u => !docentesIds.has(u.id));
          if (!noDocentes.length) { toast('Todos los usuarios ya son docentes o no hay usuarios.', 'err'); return; }
          const modal = el('div', { class: 'nc-modal-backdrop', id: 'nc_doc_modal' });
          modal.innerHTML = '<div class="nc-modal" style="max-width:400px"><div class="nc-modal-h"><h3>Asignar docente</h3><button class="nc-modal-x" id="nc_doc_modal_close">&times;</button></div><div class="nc-modal-b"><label style="display:block;margin-bottom:8px">Seleccione el usuario:</label><select id="nc_doc_user_sel" style="width:100%;padding:10px;margin-bottom:12px;border-radius:8px;border:1px solid #ddd">' + noDocentes.map(u => '<option value="' + u.id + '">' + escapeHtml(u.display_name || u.user_email) + ' (' + escapeHtml(u.user_email) + ')</option>').join('') + '</select><button class="nc-btn" id="nc_doc_confirm_asignar">Asignar rol docente</button></div></div></div>';
          modal.onclick = (ev) => { if (ev.target === modal) modal.remove(); };
          modal.querySelector('#nc_doc_modal_close').onclick = () => modal.remove();
          const confirmBtn = modal.querySelector('#nc_doc_confirm_asignar');
          if (confirmBtn) confirmBtn.onclick = withButtonLock(confirmBtn, async () => {
            const uid = parseInt(modal.querySelector('#nc_doc_user_sel').value, 10);
            await api('/docentes/asignar', { method: 'POST', body: JSON.stringify({ user_id: uid }) });
            toast('Rol docente asignado.');
            modal.remove();
            loadDocentes();
          }, { loadingText: 'Asignando...' });
          document.body.appendChild(modal);
        } catch (e) {
          toast('Error: ' + e.message, 'err');
        }
      }, { loadingText: 'Cargando...' });
    })();

    loadDocentes();
  }

  window.NC_ModalRestoreHandlers = Object.assign(window.NC_ModalRestoreHandlers || {}, {
    alumno_view: async (m) => {
      const a = await api('/alumnos/' + Number(m.alumnoId));
      let navOptions = null;
      if (m.listIds && m.listIds.length && m.index >= 0) {
        const list = [];
        for (const id of m.listIds) {
          try {
            list.push(await api('/alumnos/' + Number(id)));
          } catch (_) { /* skip */ }
        }
        const idx = list.findIndex(r => Number(r.id) === Number(m.alumnoId));
        if (idx >= 0) navOptions = { list, index: idx };
      }
      await openAlumnoViewModal(a, navOptions || undefined);
    },
    alumno_edit: async (m) => {
      const a = await api('/alumnos/' + Number(m.alumnoId));
      await openAlumnoEditModal(a);
    },
  });

  // Start — restaurar navegación y modal tras recarga
  await userPermissions.load();
  if (window.NC_AppState) window.NC_AppState.migrateLegacyAsistenciaSub();
  const bootState = window.NC_AppState ? window.NC_AppState.load() : { mainTab: 'dashboard' };
  let bootTab = bootState.mainTab || 'dashboard';
  const hiddenTabs = [];
  if (!userPermissions.canViewReports()) hiddenTabs.push('reportes-main');
  if (!userPermissions.isAdmin()) hiddenTabs.push('pdp-main');
  if (!userPermissions.isAdmin() && !userPermissions.canReviewExamenes()) hiddenTabs.push('puntajes-main');
  // Enlace de los avisos de pedidos de cambio (correo y notificaciones): .../opm/#revisar-examenes
  let bootExamSub = bootState.examenesSub;
  if (window.location.hash === '#revisar-examenes' && userPermissions.canReviewExamenes()) {
    bootTab = 'puntajes-main';
    bootExamSub = 'revisar';
  }
  const bootDocente = docenteIdFromHash();
  if (bootDocente) bootTab = 'perfil-main';
  window.addEventListener('hashchange', () => {
    if (docenteIdFromHash()) openTab('perfil-main', { docenteId: docenteIdFromHash(), skipPersist: true });
    if (window.location.hash === '#revisar-examenes' && userPermissions.canReviewExamenes()) openTab('puntajes-main', { examenesSub: 'revisar' });
  });
  if (!userPermissions.isAdmin() && !(userPermissions.permissions && userPermissions.permissions.is_docente_or_oficina)) hiddenTabs.push('resultados-main');
  if (!userPermissions.canManageStudents() && !userPermissions.canManageCourses() && !userPermissions.canManageAulas() && !userPermissions.canManageFacultades()) {
    hiddenTabs.push('admin-main');
  }
  if (hiddenTabs.includes(bootTab)) bootTab = 'dashboard';

  await openTab(bootTab, {
    skipPersist: true,
    screen: bootState.screen,
    asistenciaSub: bootState.asistenciaSub,
    examenesSub: bootExamSub,
    pdpSub: bootState.pdpSub,
    docenteId: bootDocente || undefined,
  });

  if (window.NC_AppState) {
    await window.NC_AppState.tryRestoreModal();
  }

})();
