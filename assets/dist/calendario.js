(function () {
  'use strict';

  // Calendario de Medicina: ciclos evaluativos, fechas previstas y exámenes publicados desde nw-sys en cada ciclo.
  // Datos: GET /calendario (ver class-nc-calendario.php).

  const API = (String(window.NC_APP && window.NC_APP.apiUrl || '').startsWith('http'))
    ? String(window.NC_APP.apiUrl || '').replace(/\/$/, '')
    : (window.location.origin + String(window.NC_APP && window.NC_APP.apiUrl || '')).replace(/\/$/, '');
  const nonce = (window.NC_APP && window.NC_APP.nonce) || '';

  const TIPO = {
    examen: ['Examen', '#dbeafe', '#1e40af'],
    global: ['Global', '#ffedd5', '#9a3412'],
    simulacro: ['Simulacro', '#fee2e2', '#991b1b'],
    feriado: ['Feriado', '#e5e7eb', '#374151'],
    sin_clase: ['Sin clase', '#fce7f3', '#9d174d'],
    inicio: ['Inicio', '#dcfce7', '#166534'],
    intensivo: ['Intensivo', '#ede9fe', '#5b21b6'],
    ingreso: ['Ingreso', '#ede9fe', '#5b21b6'],
  };
  const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const TD = 'padding:6px 8px;border:1px solid var(--opm-border,#ddd);text-align:left';

  const esExamen = f => f.numero != null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function fecha(ymd) {
    const [a, m, d] = String(ymd).split('-').map(Number);
    return DIAS[new Date(a, m - 1, d).getDay()] + ' ' + String(d).padStart(2, '0') + '/' + String(m).padStart(2, '0');
  }

  // Los exámenes muestran su nombre dentro de la etiqueta; las demás fechas, el tipo y el motivo.
  function etiqueta(f) {
    const [tipo, fondo, color] = TIPO[f.tipo] || [f.tipo, '#e5e7eb', '#374151'];
    const txt = esExamen(f) ? f.titulo : tipo;
    return `<span style="background:${fondo};color:${color};font-size:12px;font-weight:600;padding:1px 8px;border-radius:999px;white-space:nowrap">${esc(txt)}</span>${esExamen(f) ? '' : ' ' + esc(f.titulo)}`;
  }

  function filasCiclo(fechas, examenes) {
    const porDia = {};
    fechas.forEach(f => { (porDia[f.fecha] = porDia[f.fecha] || { previstas: [], enviados: [] }).previstas.push(f); });
    examenes.forEach(e => { (porDia[e.fecha] = porDia[e.fecha] || { previstas: [], enviados: [] }).enviados.push(e); });
    return Object.keys(porDia).sort().map(d => {
      const { previstas, enviados } = porDia[d];
      return `<tr><td style="${TD};white-space:nowrap">${fecha(d)}</td>
        <td style="${TD}">${previstas.map(f => etiqueta(f) + (f.tentativa ? ' <small>(puede variar)</small>' : '')).join('<br>') || '<small>Fuera de las fechas previstas</small>'}</td>
        <td style="${TD}">${enviados.map(e => esc(e.nombre)).join('<br>')}</td></tr>`;
    }).join('');
  }

  function tabla(fechas, examenes) {
    const filas = filasCiclo(fechas, examenes);
    if (!filas) return '<p style="margin:8px 0">Sin fechas de examen.</p>';
    return `<div style="overflow:auto;margin:8px 0 4px"><table class="nc-table" style="width:100%;border-collapse:collapse;font-size:13px">
      <thead><tr><th style="${TD}">Fecha</th><th style="${TD}">Previsto</th><th style="${TD}">Examen publicado</th></tr></thead><tbody>${filas}</tbody></table></div>`;
  }

  async function render(view) {
    view.innerHTML = '<div class="nc-card"><p>Cargando…</p></div>';
    let d;
    try {
      const res = await fetch(API + '/calendario?nc_ts=' + Date.now(), { credentials: 'same-origin', cache: 'no-store', headers: { 'X-WP-Nonce': nonce } });
      d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || res.statusText);
    } catch (e) {
      view.innerHTML = '<div class="nc-card"><p style="color:#b00">' + esc(e.message) + '</p></div>';
      return;
    }
    const enCiclo = c => f => f.fecha >= c.desde && f.fecha <= c.hasta;
    const actual = d.ciclos.find(c => d.hoy >= c.desde && d.hoy <= c.hasta);
    const sinCiclo = d.examenes.filter(e => e.ciclo_numero == null);
    const fueraDeCiclo = d.fechas.filter(f => !d.ciclos.some(c => enCiclo(c)(f)));
    const bloque = (titulo, detalle, cuerpo, abierto) => `<details ${abierto ? 'open' : ''} style="border-top:1px solid var(--opm-border,#ddd);padding:10px 0">
      <summary style="cursor:pointer"><strong>${titulo}</strong> <span style="color:var(--opm-muted,#64748b)">${detalle}</span></summary>${cuerpo}</details>`;

    view.innerHTML = `<div class="nc-card">
      <h3 style="margin:0 0 6px">Calendario Medicina ${d.anio}</h3>
      <p style="margin:0 0 12px;color:var(--opm-muted,#64748b)">Cada examen enviado desde nw-sys entra solo en el ciclo que corresponde a su fecha. Las fechas de corte son fijas; las demás pueden variar.</p>
      ${d.ciclos.map(c => {
        const fechas = d.fechas.filter(enCiclo(c));
        const examenes = d.examenes.filter(e => e.ciclo_numero === c.numero);
        const previstos = fechas.filter(esExamen).length;
        const detalle = `${fecha(c.desde)} al ${fecha(c.hasta)}`
          + (previstos ? ` · ${previstos} exámenes previstos` : '')
          + (examenes.length ? ` · ${examenes.length} publicado${examenes.length === 1 ? '' : 's'}` : '')
          + (actual === c ? ' · en curso' : '');
        return bloque(esc(c.nombre), detalle, tabla(fechas, examenes), actual === c);
      }).join('')}
      ${sinCiclo.length || fueraDeCiclo.length ? bloque('Fuera de los ciclos', sinCiclo.length ? `${sinCiclo.length} examen${sinCiclo.length === 1 ? '' : 'es'} sin ciclo` : '', tabla(fueraDeCiclo, sinCiclo), false) : ''}
    </div>`;
  }

  window.NC_Calendario = { render };
})();
