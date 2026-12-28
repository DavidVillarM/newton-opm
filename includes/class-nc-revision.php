<?php
if (!defined('ABSPATH')) exit;

/**
 * "Revisar exámenes": pedidos de cambio de clave que hacen los alumnos desde Mi ficha (pregunta por pregunta)
 * y su revisión por los docentes dentro del OPM.
 *
 * Flujo:
 *  1. El alumno pide un cambio en Mi ficha (POST /pdp/ficha/cambio). NC_Pdp valida y llama a registrar():
 *     se guarda una fila por pregunta en {prefix}conducta_cambio_pedidos.
 *  2. Se avisa (correo + notificación del OPM, vía NC_Notificaciones) a cada docente de la materia de la
 *     pregunta (conducta_materia_docentes) y a los usuarios "en copia" (opción nc_revision_copia_usuarios,
 *     configurable por un administrador en el panel).
 *  3. En Exámenes > Revisar exámenes, cada docente ve los pedidos de sus materias (administradores: todos),
 *     agrupados por examen y pregunta, y marca cada pedido como aceptado o rechazado con una respuesta.
 *  4. Al decidir, se avisa al alumno (si su cuenta está vinculada).
 *
 * Aceptar un pedido NO cambia la clave ni los puntajes: la corrección vive en nw-sys. La dirección corrige la
 * clave en nw-sys y vuelve a publicar; los pedidos aceptados quedan en GET /revision/pedidos?estado=aceptado.
 *
 * Rutas (namespace conducta/v1):
 *   GET  /revision/pedidos?estado=pendiente|aceptado|rechazado|resueltos|todos&examen_id=N
 *   POST /revision/pedidos/decidir   {ids:[..], estado:'aceptado'|'rechazado'|'pendiente', respuesta:''}
 *   GET  /revision/resumen           {pendientes:N}
 *   GET  /revision/claves?origen_id=X[&origen=nwsys]  (admin; lo usa nw-sys) claves decididas por pregunta
 *   POST /revision/preguntas/decidir {examen_id, n, resultado: mantener|otra|ninguna|varias|reabrir, opciones, respuesta}
 *   GET  /revision/config            (admin) usuarios en copia + candidatos
 *   POST /revision/config            (admin) {usuarios:[user_id,..]}
 */
class NC_Revision {

  const ESTADOS = ['pendiente', 'aceptado', 'rechazado'];
  const OPCION_COPIA = 'nc_revision_copia_usuarios';
  /** Usuario que recibe copia mientras un administrador no configure otra lista (pedido de Christian, 2026-12-21). */
  const COPIA_LOGIN_INICIAL = 'christianucedo';

  public static function schema_version(): string {
    return '1.2.0';
  }

  /** Decisión por pregunta (una por examen y número de pregunta; el número no cambia al volver a publicar). */
  public static function t_preguntas(): string {
    global $wpdb;
    return $wpdb->prefix . 'conducta_revision_preguntas';
  }

  public static function t(): string {
    global $wpdb;
    return $wpdb->prefix . 'conducta_cambio_pedidos';
  }

  public static function maybe_upgrade(): void {
    if (!function_exists('get_option')) return;
    $stored = (string) get_option('nc_revision_schema_version', '0');
    if (version_compare($stored, self::schema_version(), '>=')) return;
    self::ensure_schema();
    update_option('nc_revision_schema_version', self::schema_version(), false);
    // 1.2.0: las decisiones se aplican a los puntajes al guardarlas; aplicar las que ya estaban guardadas.
    if (version_compare($stored, '1.2.0', '<') && version_compare($stored, '1.1.0', '>=')) {
      global $wpdb;
      try {
        foreach ((array) $wpdb->get_col("SELECT DISTINCT examen_id FROM " . self::t_preguntas()) as $eid) self::aplicar_decisiones((int) $eid);
      } catch (Throwable $e) {
        error_log('[NC] revision 1.2.0 aplicar_decisiones: ' . $e->getMessage());
      }
    }
  }

  public static function ensure_schema(): void {
    global $wpdb;
    if (!$wpdb instanceof wpdb) return;
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $charset = $wpdb->get_charset_collate();
    $t = self::t();
    $sql = "CREATE TABLE $t (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      examen_id BIGINT UNSIGNED NOT NULL,
      alumno_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
      item_id BIGINT UNSIGNED NULL,
      n INT UNSIGNED NOT NULL,
      materia_id BIGINT UNSIGNED NULL,
      clave VARCHAR(5) NOT NULL DEFAULT '',
      marcada VARCHAR(5) NOT NULL DEFAULT '',
      tipo VARCHAR(10) NOT NULL,
      opciones VARCHAR(20) NOT NULL DEFAULT '',
      motivo TEXT NULL,
      estado VARCHAR(12) NOT NULL DEFAULT 'pendiente',
      respuesta TEXT NULL,
      revisado_por BIGINT UNSIGNED NULL,
      revisado_at DATETIME NULL,
      created_at DATETIME NOT NULL,
      PRIMARY KEY (id),
      KEY examen_n (examen_id, n),
      KEY materia_estado (materia_id, estado),
      KEY alumno_id (alumno_id),
      KEY estado (estado)
    ) $charset;";
    dbDelta($sql);

    $t = self::t_preguntas();
    $sql = "CREATE TABLE $t (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      examen_id BIGINT UNSIGNED NOT NULL,
      n INT UNSIGNED NOT NULL,
      materia_id BIGINT UNSIGNED NULL,
      resultado VARCHAR(10) NOT NULL,
      opciones VARCHAR(20) NOT NULL DEFAULT '',
      clave_original VARCHAR(5) NOT NULL DEFAULT '',
      respuesta TEXT NULL,
      decidido_por BIGINT UNSIGNED NULL,
      decidido_at DATETIME NOT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY examen_n (examen_id, n)
    ) $charset;";
    dbDelta($sql);
  }

  public static function register_routes(string $ns): void {
    register_rest_route($ns, '/revision/pedidos', [
      'methods' => WP_REST_Server::READABLE,
      'callback' => [__CLASS__, 'rest_list'],
      'permission_callback' => [__CLASS__, 'can_review'],
    ]);
    register_rest_route($ns, '/revision/pedidos/decidir', [
      'methods' => WP_REST_Server::CREATABLE,
      'callback' => [__CLASS__, 'rest_decidir'],
      'permission_callback' => [__CLASS__, 'can_review'],
    ]);
    register_rest_route($ns, '/revision/preguntas/decidir', [
      'methods' => WP_REST_Server::CREATABLE,
      'callback' => [__CLASS__, 'rest_decidir_pregunta'],
      'permission_callback' => [__CLASS__, 'can_review'],
    ]);
    // Para nw-sys: claves decididas en Revisar exámenes, para corregir su clave y volver a corregir.
    register_rest_route($ns, '/revision/claves', [
      'methods' => WP_REST_Server::READABLE,
      'callback' => [__CLASS__, 'rest_claves'],
      'permission_callback' => [__CLASS__, 'can_admin'],
    ]);
    register_rest_route($ns, '/revision/resumen', [
      'methods' => WP_REST_Server::READABLE,
      'callback' => [__CLASS__, 'rest_resumen'],
      'permission_callback' => [__CLASS__, 'can_review'],
    ]);
    register_rest_route($ns, '/revision/config', [
      [
        'methods' => WP_REST_Server::READABLE,
        'callback' => [__CLASS__, 'rest_config_get'],
        'permission_callback' => [__CLASS__, 'can_admin'],
      ],
      [
        'methods' => WP_REST_Server::CREATABLE,
        'callback' => [__CLASS__, 'rest_config_set'],
        'permission_callback' => [__CLASS__, 'can_admin'],
      ],
    ]);
  }

  /** Docentes con al menos una materia, y administradores. */
  public static function can_review(): bool {
    if (!is_user_logged_in()) return false;
    return NC_Roles::user_is_admin() || !empty(NC_Rest_Docente::mis_materias());
  }

  public static function can_admin(): bool {
    return is_user_logged_in() && NC_Roles::user_is_admin();
  }

  /** Página del OPM (shortcode del panel). Filtrable si cambia de dirección. */
  public static function url_panel(): string {
    return (string) apply_filters('nc_opm_url', home_url('/opm/')) . '#revisar-examenes';
  }

  // ---------------------------------------------------------------- registro + avisos

  /**
   * Guarda los pedidos ya validados por NC_Pdp::solicitar_cambio_puntaje y avisa a docentes y usuarios en copia.
   * @param array $pedidos cada uno: n, item_id, materia_id, materia, clave, marcada, tipo, opciones (array), motivo
   * @return int cantidad de filas guardadas
   */
  public static function registrar(int $user_id, int $alumno_id, int $examen_id, array $pedidos): int {
    global $wpdb;
    self::maybe_upgrade();
    $ahora = current_time('mysql');
    $guardados = [];
    foreach ($pedidos as $p) {
      $ok = $wpdb->insert(self::t(), [
        'examen_id' => $examen_id,
        'alumno_id' => $alumno_id,
        'user_id' => $user_id,
        'item_id' => !empty($p['item_id']) ? (int) $p['item_id'] : null,
        'n' => (int) $p['n'],
        'materia_id' => !empty($p['materia_id']) ? (int) $p['materia_id'] : null,
        'clave' => (string) ($p['clave'] ?? ''),
        'marcada' => (string) ($p['marcada'] ?? ''),
        'tipo' => (string) $p['tipo'],
        'opciones' => implode(',', (array) ($p['opciones'] ?? [])),
        'motivo' => (string) ($p['motivo'] ?? ''),
        'estado' => 'pendiente',
        'created_at' => $ahora,
      ]);
      if ($ok) $guardados[] = $p;
    }
    if ($guardados) {
      try {
        self::avisar_pedido($alumno_id, $examen_id, $guardados);
      } catch (Throwable $e) {
        error_log('[NC] revision avisar_pedido: ' . $e->getMessage());
      }
    }
    return count($guardados);
  }

  /** Texto de una línea para un pedido. */
  public static function describir(array $p): string {
    $ops = is_array($p['opciones'] ?? null) ? $p['opciones'] : array_filter(explode(',', (string) ($p['opciones'] ?? '')));
    $txt = 'Pregunta ' . (int) $p['n'];
    if (!empty($p['materia'])) $txt .= ' (' . $p['materia'] . ')';
    $txt .= ', clave ' . ($p['clave'] !== '' ? $p['clave'] : '—') . ': ';
    if ($p['tipo'] === 'otra') $txt .= 'la correcta es ' . implode('', $ops);
    elseif ($p['tipo'] === 'ninguna') $txt .= 'ninguna opción es correcta, anular';
    elseif ($p['tipo'] === 'varias') $txt .= 'son correctas ' . implode(', ', $ops) . ', anular';
    else $txt .= $p['tipo'];
    if (!empty($p['motivo'])) $txt .= '. Motivo: ' . $p['motivo'];
    return $txt;
  }

  private static function examen(int $examen_id): array {
    global $wpdb;
    $ex = $wpdb->get_row($wpdb->prepare(
      "SELECT nombre, fecha FROM {$wpdb->prefix}conducta_examenes WHERE id=%d",
      $examen_id
    ), ARRAY_A);
    return $ex ?: ['nombre' => 'Examen ' . $examen_id, 'fecha' => ''];
  }

  private static function alumno(int $alumno_id): array {
    global $wpdb;
    $a = $wpdb->get_row($wpdb->prepare(
      "SELECT nombres, apellidos, ci FROM {$wpdb->prefix}conducta_alumnos WHERE id=%d",
      $alumno_id
    ), ARRAY_A);
    return $a ?: ['nombres' => '', 'apellidos' => '', 'ci' => ''];
  }

  private static function nombre_alumno(array $a): string {
    $n = trim($a['apellidos'] . ', ' . $a['nombres'], ', ');
    return $n !== '' ? $n : 'Alumno';
  }

  /** Usuarios en copia de cada pedido (ids de WP). */
  public static function usuarios_copia(): array {
    $ids = get_option(self::OPCION_COPIA, null);
    if (is_array($ids)) return array_values(array_filter(array_map('intval', $ids)));
    $u = get_user_by('login', self::COPIA_LOGIN_INICIAL);
    return $u ? [(int) $u->ID] : [];
  }

  /** Docentes activos de una materia (ids de WP). */
  private static function docentes_de_materia(int $materia_id): array {
    if ($materia_id <= 0) return [];
    if (class_exists('NC_Notificaciones') && method_exists('NC_Notificaciones', 'docentes_de_materias')) {
      return array_values(array_unique(array_map('intval', NC_Notificaciones::docentes_de_materias([$materia_id]))));
    }
    global $wpdb;
    return array_map('intval', $wpdb->get_col($wpdb->prepare(
      "SELECT DISTINCT user_id FROM {$wpdb->prefix}conducta_materia_docentes WHERE materia_id=%d AND activo=1",
      $materia_id
    )));
  }

  /**
   * Envía la notificación del OPM y el correo. Usa NC_Notificaciones (correo + campana); si no está instalado,
   * manda solo el correo con wp_mail.
   */
  private static function enviar(array $user_ids, string $tipo, string $titulo, string $mensaje, int $ref_id = 0, string $url = ''): void {
    $user_ids = array_values(array_unique(array_filter(array_map('intval', $user_ids))));
    if (!$user_ids) return;
    $url = $url !== '' ? $url : self::url_panel();
    if (class_exists('NC_Notificaciones')) {
      NC_Notificaciones::enviar($user_ids, $tipo, $titulo, $mensaje, [
        'url' => $url,
        'ref_tipo' => 'examen',
        'ref_id' => $ref_id,
        'email' => true,
      ]);
      return;
    }
    foreach ($user_ids as $uid) {
      $u = get_userdata($uid);
      if ($u && is_email($u->user_email)) wp_mail($u->user_email, $titulo, $mensaje . "\n\n" . $url);
    }
  }

  private static function avisar_pedido(int $alumno_id, int $examen_id, array $pedidos): void {
    $ex = self::examen($examen_id);
    $al = self::alumno($alumno_id);
    $quien = self::nombre_alumno($al) . ($al['ci'] !== '' ? ' (CI ' . $al['ci'] . ')' : '');
    $examen_txt = $ex['nombre'] . ($ex['fecha'] ? ' del ' . date_i18n('d/m/Y', strtotime($ex['fecha'])) : '');
    $copia = self::usuarios_copia();

    $por_materia = [];
    foreach ($pedidos as $p) $por_materia[(int) ($p['materia_id'] ?? 0)][] = $p;

    foreach ($por_materia as $mid => $lista) {
      // Quien está en copia recibe el aviso completo abajo; no se le duplica como docente.
      $docentes = array_diff(self::docentes_de_materia($mid), $copia);
      if (!$docentes) continue;
      $materia = (string) ($lista[0]['materia'] ?? '');
      $titulo = 'Pedido de cambio: ' . $examen_txt . ($materia !== '' ? ' · ' . $materia : '');
      $lineas = array_map([__CLASS__, 'describir'], $lista);
      $msg = $quien . ' pide revisar ' . (count($lista) === 1 ? 'una pregunta' : count($lista) . ' preguntas')
        . ' de ' . $examen_txt . ":\n- " . implode("\n- ", $lineas)
        . "\n\nRevisalo en Exámenes > Revisar exámenes.";
      self::enviar($docentes, 'cambio', $titulo, $msg, $examen_id);
    }

    if ($copia) {
      $titulo = 'Pedido de cambio: ' . $examen_txt;
      $lineas = array_map([__CLASS__, 'describir'], $pedidos);
      $msg = $quien . ' pide revisar ' . (count($pedidos) === 1 ? 'una pregunta' : count($pedidos) . ' preguntas')
        . ' de ' . $examen_txt . ":\n- " . implode("\n- ", $lineas)
        . "\n\nRevisalo en Exámenes > Revisar exámenes.";
      self::enviar($copia, 'cambio', $titulo, $msg, $examen_id);
    }
  }

  // ---------------------------------------------------------------- REST

  private static function err(string $m, int $status = 400) {
    return new WP_Error('nc_revision', $m, ['status' => $status]);
  }

  /** Condición SQL de materias visibles para el usuario actual ('' = todas). */
  private static function filtro_materias(): ?string {
    if (NC_Roles::user_is_admin()) return '';
    $ids = array_map('intval', array_keys(NC_Rest_Docente::mis_materias()));
    if (!$ids) return null;
    return ' AND p.materia_id IN (' . implode(',', $ids) . ')';
  }

  public static function rest_list(WP_REST_Request $req) {
    global $wpdb;
    self::maybe_upgrade();
    $filtro = self::filtro_materias();
    if ($filtro === null) return new WP_REST_Response(['items' => [], 'examenes' => []], 200);
    $estado = sanitize_key((string) ($req->get_param('estado') ?: 'pendiente'));
    $where = '1=1' . $filtro;
    if (in_array($estado, self::ESTADOS, true)) $where .= $wpdb->prepare(' AND p.estado=%s', $estado);
    elseif ($estado === 'resueltos') $where .= " AND p.estado<>'pendiente'";
    $examen_id = (int) $req->get_param('examen_id');
    if ($examen_id > 0) $where .= $wpdb->prepare(' AND p.examen_id=%d', $examen_id);

    $t = self::t();
    $rows = $wpdb->get_results(
      "SELECT p.*, e.nombre AS examen, e.fecha, m.nombre AS materia,
              a.nombres, a.apellidos, a.ci, u.display_name AS revisor
       FROM $t p
       LEFT JOIN {$wpdb->prefix}conducta_examenes e ON e.id=p.examen_id
       LEFT JOIN {$wpdb->prefix}conducta_materias m ON m.id=p.materia_id
       LEFT JOIN {$wpdb->prefix}conducta_alumnos a ON a.id=p.alumno_id
       LEFT JOIN {$wpdb->users} u ON u.ID=p.revisado_por
       WHERE $where
       ORDER BY e.fecha DESC, p.examen_id DESC, p.n ASC, p.created_at ASC
       LIMIT 2000",
      ARRAY_A
    ) ?: [];

    $items = [];
    $examenes = [];
    foreach ($rows as $r) {
      $eid = (int) $r['examen_id'];
      $examenes[$eid] = ['id' => $eid, 'nombre' => (string) $r['examen'], 'fecha' => (string) $r['fecha']];
      $items[] = [
        'id' => (int) $r['id'],
        'examen_id' => $eid,
        'n' => (int) $r['n'],
        'materia_id' => (int) $r['materia_id'],
        'materia' => (string) $r['materia'],
        'alumno' => self::nombre_alumno(['nombres' => (string) $r['nombres'], 'apellidos' => (string) $r['apellidos']]),
        'ci' => (string) $r['ci'],
        'clave' => (string) $r['clave'],
        'marcada' => (string) $r['marcada'],
        'tipo' => (string) $r['tipo'],
        'opciones' => array_values(array_filter(explode(',', (string) $r['opciones']))),
        'motivo' => (string) $r['motivo'],
        'estado' => (string) $r['estado'],
        'respuesta' => (string) $r['respuesta'],
        'revisor' => (string) $r['revisor'],
        'revisado_at' => (string) $r['revisado_at'],
        'created_at' => (string) $r['created_at'],
      ];
    }
    $estados = [];
    foreach (self::estados_preguntas(array_keys($examenes)) as $eid => $preg) {
      foreach ($preg as $n => $e) $estados[$eid . ':' . $n] = $e;
    }
    return new WP_REST_Response(['items' => $items, 'examenes' => array_values($examenes), 'preguntas' => (object) $estados, 'es_admin' => NC_Roles::user_is_admin()], 200);
  }

  public static function rest_resumen(WP_REST_Request $req) {
    global $wpdb;
    self::maybe_upgrade();
    $filtro = self::filtro_materias();
    if ($filtro === null) return new WP_REST_Response(['pendientes' => 0], 200);
    $n = (int) $wpdb->get_var("SELECT COUNT(*) FROM " . self::t() . " p WHERE p.estado='pendiente'$filtro");
    return new WP_REST_Response(['pendientes' => $n], 200);
  }

  public static function rest_decidir(WP_REST_Request $req) {
    global $wpdb;
    $p = $req->get_json_params();
    $p = is_array($p) ? $p : [];
    $ids = array_values(array_unique(array_filter(array_map('intval', (array) ($p['ids'] ?? [])))));
    $estado = sanitize_key((string) ($p['estado'] ?? ''));
    $respuesta = trim(sanitize_textarea_field((string) ($p['respuesta'] ?? '')));
    if (!$ids) return self::err('Elegí al menos un pedido.');
    if (count($ids) > 500) return self::err('Demasiados pedidos a la vez.');
    if (!in_array($estado, self::ESTADOS, true)) return self::err('Estado inválido.');
    if ($estado === 'rechazado' && $respuesta === '') return self::err('Escribí por qué se rechaza; el alumno lo va a ver.');

    $filtro = self::filtro_materias();
    if ($filtro === null) return self::err('Sin permiso.', 403);
    $t = self::t();
    $rows = $wpdb->get_results(
      "SELECT p.* FROM $t p WHERE p.id IN (" . implode(',', $ids) . ")$filtro",
      ARRAY_A
    ) ?: [];
    if (count($rows) !== count($ids)) return self::err('Algunos pedidos no son de tus materias o ya no existen.', 403);

    $uid = get_current_user_id();
    $ahora = current_time('mysql');
    $in = implode(',', $ids);
    if ($estado === 'pendiente') {
      $wpdb->query($wpdb->prepare(
        "UPDATE $t SET estado='pendiente', respuesta=%s, revisado_por=NULL, revisado_at=NULL WHERE id IN ($in)",
        $respuesta
      ));
    } else {
      $wpdb->query($wpdb->prepare(
        "UPDATE $t SET estado=%s, respuesta=%s, revisado_por=%d, revisado_at=%s WHERE id IN ($in)",
        $estado,
        $respuesta,
        $uid,
        $ahora
      ));
    }

    if ($estado !== 'pendiente') {
      try {
        self::avisar_alumnos($rows, $estado, $respuesta);
      } catch (Throwable $e) {
        error_log('[NC] revision avisar_alumnos: ' . $e->getMessage());
      }
    }
    return new WP_REST_Response(['ok' => true, 'actualizados' => count($rows)], 200);
  }

  /** Un aviso por alumno y examen con todas las preguntas decididas. */
  private static function avisar_alumnos(array $rows, string $estado, string $respuesta): void {
    global $wpdb;
    $grupos = [];
    foreach ($rows as $r) $grupos[(int) $r['alumno_id'] . ':' . (int) $r['examen_id']][] = $r;
    $t_cu = NC_Pdp_DB::t('cuentas');
    foreach ($grupos as $lista) {
      $alumno_id = (int) $lista[0]['alumno_id'];
      $examen_id = (int) $lista[0]['examen_id'];
      $user_id = (int) $wpdb->get_var($wpdb->prepare(
        "SELECT user_id FROM $t_cu WHERE alumno_id=%d AND estado='activo'",
        $alumno_id
      ));
      if ($user_id <= 0) continue;
      $ex = self::examen($examen_id);
      $ns = array_map(function ($r) { return (int) $r['n']; }, $lista);
      sort($ns);
      $preg = (count($ns) === 1 ? 'la pregunta ' : 'las preguntas ') . implode(', ', $ns);
      $verbo = $estado === 'aceptado' ? (count($ns) === 1 ? 'fue aceptado' : 'fueron aceptados') : (count($ns) === 1 ? 'fue rechazado' : 'fueron rechazados');
      $titulo = 'Respuesta a tu pedido de cambio: ' . $ex['nombre'];
      $msg = 'Tu pedido sobre ' . $preg . ' de ' . $ex['nombre'] . ' ' . $verbo . '.';
      if ($estado === 'aceptado') $msg .= ' Tu puntaje ya está actualizado en Mi ficha.';
      if ($respuesta !== '') $msg .= "\n\nRevisión del docente: " . $respuesta;
      self::enviar([$user_id], 'cambio_respuesta', $titulo, $msg, $examen_id, (string) apply_filters('nc_ficha_url', home_url('/mi-ficha/')));
    }
  }

  public static function rest_config_get(WP_REST_Request $req) {
    $roles = array_values(array_unique(array_merge(NC_Roles::admin_role_slugs(), ['docente'])));
    $users = get_users(['role__in' => $roles, 'orderby' => 'display_name', 'order' => 'ASC', 'number' => 500]);
    $cands = [];
    foreach ($users as $u) {
      $cands[] = ['id' => (int) $u->ID, 'nombre' => $u->display_name, 'email' => $u->user_email];
    }
    return new WP_REST_Response(['usuarios' => self::usuarios_copia(), 'candidatos' => $cands], 200);
  }

  public static function rest_config_set(WP_REST_Request $req) {
    $p = $req->get_json_params();
    $ids = array_values(array_unique(array_filter(array_map('intval', (array) (is_array($p) ? ($p['usuarios'] ?? []) : [])))));
    $ids = array_values(array_filter($ids, function ($id) { return (bool) get_userdata($id); }));
    update_option(self::OPCION_COPIA, $ids, false);
    return new WP_REST_Response(['ok' => true, 'usuarios' => $ids], 200);
  }

  // ---------------------------------------------------------------- estado de cada pregunta (visible para todos)

  const RESULTADOS = ['mantener', 'otra', 'ninguna', 'varias'];

  private static function lista_letras(array $ops): string {
    $ops = array_values($ops);
    if (count($ops) <= 1) return implode('', $ops);
    return implode(', ', array_slice($ops, 0, -1)) . ' y ' . end($ops);
  }

  /** Texto de un pedido o resultado: "la correcta es B", "Z: ninguna opción es correcta", "Z: son correctas A y C". */
  public static function texto_eleccion(string $tipo, array $ops): string {
    if ($tipo === 'otra') return 'la correcta es ' . implode('', $ops);
    if ($tipo === 'ninguna') return 'Z: ninguna opción es correcta';
    if ($tipo === 'varias') return 'Z: son correctas ' . self::lista_letras($ops);
    if ($tipo === 'mantener') return 'se mantiene la clave';
    return $tipo;
  }

  /**
   * Estado de revisión de cada pregunta con pedidos, para mostrar a alumnos, docentes y administradores.
   * [examen_id][n] => [
   *   estado: 'en_revision' (hay pedidos sin decidir, o se decidió un cambio que todavía no se publicó)
   *         | 'revisado'    (la clave publicada cambió tras la revisión)
   *         | 'confirmada'  (se revisó y se mantiene la clave),
   *   pedidos: [{tipo, opciones, cantidad}]   (cada elección distinta que pidieron los alumnos),
   *   resultado: {tipo, opciones} | null,      (decisión del docente)
   *   falta_publicar: bool, clave_original, clave_actual ('Z' si está anulada), respuesta, texto
   * ]
   */
  public static function estados_preguntas(array $examen_ids): array {
    global $wpdb;
    $ids = array_values(array_unique(array_filter(array_map('intval', $examen_ids))));
    if (!$ids) return [];
    self::maybe_upgrade();
    $in = implode(',', $ids);
    $pedidos = $wpdb->get_results(
      "SELECT examen_id, n, tipo, opciones, clave, estado, created_at FROM " . self::t() . " WHERE examen_id IN ($in) ORDER BY created_at, id",
      ARRAY_A
    ) ?: [];
    if (!$pedidos) return [];
    $dec = [];
    foreach ((array) $wpdb->get_results("SELECT * FROM " . self::t_preguntas() . " WHERE examen_id IN ($in)", ARRAY_A) as $d) {
      $dec[(int) $d['examen_id']][(int) $d['n']] = $d;
    }
    $items = [];
    foreach ((array) $wpdb->get_results(
      "SELECT examen_id, orden_canonico AS n, respuesta_correcta AS clave, anulado FROM {$wpdb->prefix}conducta_examen_items WHERE examen_id IN ($in)",
      ARRAY_A
    ) as $i) {
      $items[(int) $i['examen_id']][(int) $i['n']] = (int) $i['anulado'] === 1 ? 'Z' : strtoupper((string) $i['clave']);
    }

    $por = [];
    foreach ($pedidos as $p) $por[(int) $p['examen_id']][(int) $p['n']][] = $p;
    $out = [];
    foreach ($por as $eid => $preg) {
      foreach ($preg as $n => $lista) {
        $d = $dec[$eid][$n] ?? null;
        $original = $d ? (string) $d['clave_original'] : (string) $lista[0]['clave'];
        if ($original === '') $original = 'Z';
        $actual = $items[$eid][$n] ?? '';
        $pend = 0;
        $elecciones = [];
        foreach ($lista as $p) {
          if ($p['estado'] === 'pendiente') $pend++;
          $k = $p['tipo'] . ':' . $p['opciones'];
          if (!isset($elecciones[$k])) $elecciones[$k] = ['tipo' => $p['tipo'], 'opciones' => array_values(array_filter(explode(',', (string) $p['opciones']))), 'cantidad' => 0];
          $elecciones[$k]['cantidad']++;
        }
        $elecciones = array_values($elecciones);
        usort($elecciones, function ($a, $b) { return $b['cantidad'] <=> $a['cantidad']; });

        $resultado = $d ? ['tipo' => (string) $d['resultado'], 'opciones' => array_values(array_filter(explode(',', (string) $d['opciones'])))] : null;
        $publicado = false;
        if ($resultado) {
          if ($resultado['tipo'] === 'otra') $publicado = $actual === implode('', $resultado['opciones']);
          elseif (in_array($resultado['tipo'], ['ninguna', 'varias'], true)) $publicado = $actual === 'Z';
        }
        $cambio_sin_decision = !$resultado && $actual !== '' && $actual !== $original;

        if ($pend > 0) $estado = 'en_revision';
        elseif ($resultado && $resultado['tipo'] === 'mantener') $estado = 'confirmada';
        elseif ($resultado) $estado = $publicado ? 'revisado' : 'en_revision';
        elseif ($cambio_sin_decision) $estado = 'revisado';
        else $estado = 'confirmada';

        $pedido_txt = implode(' · ', array_map(function ($e) {
          return self::texto_eleccion($e['tipo'], $e['opciones']) . ($e['cantidad'] > 1 ? ' (' . $e['cantidad'] . ' pedidos)' : '');
        }, $elecciones));
        if ($estado === 'en_revision') {
          $texto = 'En revisión. Piden: ' . $pedido_txt . '.';
          if ($pend === 0 && $resultado) $texto .= ' Decisión: ' . self::texto_eleccion($resultado['tipo'], $resultado['opciones']) . ' (falta publicar la corrección).';
        } elseif ($estado === 'revisado') {
          if ($resultado && $resultado['tipo'] !== 'otra') $texto = 'Revisado: ' . self::texto_eleccion($resultado['tipo'], $resultado['opciones']) . '. Antes la clave era ' . $original . '.';
          elseif ($actual === 'Z') $texto = 'Revisado: anulada (Z). Antes la clave era ' . $original . '.';
          else $texto = 'Revisado: la clave cambió de ' . $original . ' a ' . $actual . '.';
        } else {
          $texto = 'Revisada: se mantiene la clave ' . ($actual !== '' ? $actual : $original) . '. Pedían: ' . $pedido_txt . '.';
        }
        $resp = $d ? trim((string) $d['respuesta']) : '';
        if ($resp !== '' && $estado !== 'en_revision') $texto .= ' Respuesta del docente: ' . $resp;

        $out[$eid][$n] = [
          'n' => $n,
          'estado' => $estado,
          'pedidos' => $elecciones,
          'pendientes' => $pend,
          'resultado' => $resultado,
          'falta_publicar' => $resultado && $resultado['tipo'] !== 'mantener' && !$publicado,
          'clave_original' => $original,
          'clave_actual' => $actual,
          'respuesta' => $resp,
          'texto' => $texto,
        ];
      }
    }
    return $out;
  }

  /**
   * Decisión del docente sobre una pregunta: mantener la clave, otra clave, Z ninguna correcta o Z varias correctas.
   * Los pedidos pendientes que piden exactamente eso quedan aceptados; los demás, rechazados. resultado 'reabrir'
   * borra la decisión y vuelve a poner en pendiente los pedidos de la pregunta.
   */
  public static function rest_decidir_pregunta(WP_REST_Request $req) {
    global $wpdb;
    self::maybe_upgrade();
    $p = $req->get_json_params();
    $p = is_array($p) ? $p : [];
    $examen_id = (int) ($p['examen_id'] ?? 0);
    $n = (int) ($p['n'] ?? 0);
    $resultado = sanitize_key((string) ($p['resultado'] ?? ''));
    $respuesta = trim(sanitize_textarea_field((string) ($p['respuesta'] ?? '')));
    $ops = [];
    foreach ((array) ($p['opciones'] ?? []) as $o) {
      $o = strtoupper(trim((string) $o));
      if (in_array($o, NC_Pdp::OPCIONES_RESPUESTA, true) && !in_array($o, $ops, true)) $ops[] = $o;
    }
    sort($ops);
    if ($examen_id <= 0 || $n <= 0) return self::err('Pregunta inválida.');
    if ($resultado !== 'reabrir' && !in_array($resultado, self::RESULTADOS, true)) return self::err('Elegí una decisión.');

    $t = self::t();
    $lista = $wpdb->get_results($wpdb->prepare("SELECT * FROM $t WHERE examen_id=%d AND n=%d", $examen_id, $n), ARRAY_A) ?: [];
    if (!$lista) return self::err('Esta pregunta no tiene pedidos.', 404);
    $materia_id = (int) $lista[0]['materia_id'];
    if (!NC_Roles::user_is_admin() && !isset(NC_Rest_Docente::mis_materias()[$materia_id])) return self::err('Sin permiso: no es de tus materias.', 403);

    $tp = self::t_preguntas();
    $previa = $wpdb->get_row($wpdb->prepare("SELECT clave_original FROM $tp WHERE examen_id=%d AND n=%d", $examen_id, $n), ARRAY_A);
    if ($resultado === 'reabrir') {
      // Vuelve la pregunta a la clave que tenía antes de la revisión (y los puntajes con ella).
      if ($previa && (string) $previa['clave_original'] !== '') self::aplicar_clave($examen_id, $n, (string) $previa['clave_original']);
      $wpdb->query($wpdb->prepare("DELETE FROM $tp WHERE examen_id=%d AND n=%d", $examen_id, $n));
      $wpdb->query($wpdb->prepare("UPDATE $t SET estado='pendiente', respuesta='', revisado_por=NULL, revisado_at=NULL WHERE examen_id=%d AND n=%d", $examen_id, $n));
      return new WP_REST_Response(['ok' => true, 'estado' => self::estados_preguntas([$examen_id])[$examen_id][$n] ?? null], 200);
    }

    $it = $wpdb->get_row($wpdb->prepare(
      "SELECT respuesta_correcta, anulado FROM {$wpdb->prefix}conducta_examen_items WHERE examen_id=%d AND orden_canonico=%d",
      $examen_id, $n
    ), ARRAY_A);
    $clave = !$it ? '' : ((int) $it['anulado'] === 1 ? 'Z' : strtoupper((string) $it['respuesta_correcta']));
    $original = $previa ? (string) $previa['clave_original'] : (string) $lista[0]['clave'];
    if ($original === '') $original = $clave;
    if ($resultado === 'otra') {
      if (count($ops) !== 1) return self::err('Elegí cuál es la respuesta correcta.');
      if ($ops[0] === $original) return self::err($ops[0] . ' ya era la clave; elegí "Mantener la clave".');
    } elseif ($resultado === 'varias') {
      if (count($ops) < 2) return self::err('Marcá al menos dos respuestas correctas.');
    } else {
      $ops = [];
    }
    if ($resultado === 'mantener' && $respuesta === '') return self::err('Escribí por qué se mantiene la clave; los alumnos lo van a ver.');

    $uid = get_current_user_id();
    $ahora = current_time('mysql');
    $wpdb->query($wpdb->prepare("DELETE FROM $tp WHERE examen_id=%d AND n=%d", $examen_id, $n));
    $wpdb->insert($tp, [
      'examen_id' => $examen_id,
      'n' => $n,
      'materia_id' => $materia_id ?: null,
      'resultado' => $resultado,
      'opciones' => implode(',', $ops),
      'clave_original' => $original,
      'respuesta' => $respuesta,
      'decidido_por' => $uid,
      'decidido_at' => $ahora,
    ]);
    // La decisión se aplica ya en el OPM: clave del ítem, acierto de cada alumno, puntaje por materia, total y puesto.
    $cambio = self::aplicar_clave($examen_id, $n, self::clave_de_resultado($resultado, $ops, $original));

    $aceptados = [];
    $rechazados = [];
    foreach ($lista as $r) {
      if ($r['estado'] !== 'pendiente') continue;
      $coincide = $resultado !== 'mantener' && $r['tipo'] === $resultado
        && ($resultado === 'ninguna' || (string) $r['opciones'] === implode(',', $ops));
      if ($coincide) $aceptados[] = $r; else $rechazados[] = $r;
    }
    $txt_res = 'Decisión: ' . self::texto_eleccion($resultado, $ops) . ($resultado === 'mantener' ? ' ' . $original : '') . '.';
    $resp_final = trim($txt_res . ($respuesta !== '' ? ' ' . $respuesta : ''));
    foreach (['aceptado' => $aceptados, 'rechazado' => $rechazados] as $estado => $rows) {
      if (!$rows) continue;
      $in = implode(',', array_map(function ($r) { return (int) $r['id']; }, $rows));
      $wpdb->query($wpdb->prepare(
        "UPDATE $t SET estado=%s, respuesta=%s, revisado_por=%d, revisado_at=%s WHERE id IN ($in)",
        $estado, $resp_final, $uid, $ahora
      ));
      try {
        self::avisar_alumnos($rows, $estado, $resp_final);
      } catch (Throwable $e) {
        error_log('[NC] revision avisar_alumnos: ' . $e->getMessage());
      }
    }
    return new WP_REST_Response([
      'ok' => true,
      'aceptados' => count($aceptados),
      'rechazados' => count($rechazados),
      'alumnos_con_cambio' => $cambio['alumnos'],
      'estado' => self::estados_preguntas([$examen_id])[$examen_id][$n] ?? null,
    ], 200);
  }

  // ---------------------------------------------------------------- aplicar la decisión a los puntajes

  /** Clave que queda publicada según la decisión: una letra, o 'Z' (anulada: punto para todos). */
  public static function clave_de_resultado(string $resultado, array $ops, string $original): string {
    if ($resultado === 'otra' && count($ops) === 1) return (string) $ops[0];
    if ($resultado === 'ninguna' || $resultado === 'varias') return 'Z';
    return $original;
  }

  /**
   * Puntos que usó nw-sys en este examen (acierto, anulado, error, blanco), leídos de las respuestas publicadas.
   * nw-sys los manda al publicar pero no se guardan aparte; si falta algún caso se usa el valor por defecto.
   */
  private static function puntos_examen(int $examen_id): array {
    global $wpdb;
    $pts = ['acierto' => 1.0, 'anulado' => 1.0, 'error' => 0.0, 'blanco' => 0.0];
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT CASE WHEN i.anulado=1 THEN 'anulado'
                   WHEN r.respuesta_alumno IS NULL OR r.respuesta_alumno='' THEN 'blanco'
                   WHEN r.es_correcta=1 THEN 'acierto' ELSE 'error' END AS caso,
              MAX(r.puntos_obtenidos) AS p
       FROM {$wpdb->prefix}conducta_examen_respuestas r
       INNER JOIN {$wpdb->prefix}conducta_examen_items i ON i.id=r.item_id
       WHERE r.examen_id=%d
       GROUP BY caso",
      $examen_id
    ), ARRAY_A) ?: [];
    foreach ($rows as $r) if (isset($pts[$r['caso']]) && $r['p'] !== null) $pts[$r['caso']] = (float) $r['p'];
    return $pts;
  }

  /**
   * Deja la pregunta n del examen con la clave $clave (letra o 'Z' = anulada) y recalcula, para cada alumno, el
   * acierto y los puntos de esa pregunta; el puntaje de su materia y su total cambian en la diferencia, y se
   * recalculan los puestos. Es idempotente: aplicarla otra vez (o después de publicar de nuevo desde nw-sys con la
   * clave ya corregida) no suma nada, porque solo cuenta la diferencia con lo que ya está guardado.
   * @return array{alumnos:int}
   */
  public static function aplicar_clave(int $examen_id, int $n, string $clave): array {
    global $wpdb;
    $clave = strtoupper(trim($clave));
    if ($clave === '') return ['alumnos' => 0];
    $t_it = $wpdb->prefix . 'conducta_examen_items';
    $t_r = $wpdb->prefix . 'conducta_examen_respuestas';
    $t_p = $wpdb->prefix . 'conducta_examen_puntajes';
    $t_res = $wpdb->prefix . 'conducta_examen_resultados';
    $it = $wpdb->get_row($wpdb->prepare(
      "SELECT id, materia_id, respuesta_correcta, anulado FROM $t_it WHERE examen_id=%d AND orden_canonico=%d",
      $examen_id, $n
    ), ARRAY_A);
    if (!$it) return ['alumnos' => 0];
    $pts = self::puntos_examen($examen_id);
    $anular = $clave === 'Z';
    $wpdb->update($t_it, ['respuesta_correcta' => $anular ? 'Z' : $clave, 'anulado' => $anular ? 1 : 0], ['id' => (int) $it['id']]);

    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT id, alumno_id, respuesta_alumno, es_correcta, puntos_obtenidos FROM $t_r WHERE examen_id=%d AND item_id=%d",
      $examen_id, (int) $it['id']
    ), ARRAY_A) ?: [];
    $cambiados = 0;
    foreach ($rows as $r) {
      $m = strtoupper((string) $r['respuesta_alumno']);
      if ($anular) { $ok = 1; $p = $pts['anulado']; }
      elseif ($m === '') { $ok = 0; $p = $pts['blanco']; }
      elseif ($m === $clave) { $ok = 1; $p = $pts['acierto']; }
      else { $ok = 0; $p = $pts['error']; }
      $delta = round($p - (float) $r['puntos_obtenidos'], 4);
      if ($ok === (int) $r['es_correcta'] && abs($delta) < 0.0001) continue;
      $wpdb->update($t_r, ['es_correcta' => $ok, 'puntos_obtenidos' => $p], ['id' => (int) $r['id']]);
      if (abs($delta) >= 0.0001) {
        $aid = (int) $r['alumno_id'];
        if ((int) $it['materia_id'] > 0) {
          $wpdb->query($wpdb->prepare(
            "UPDATE $t_p SET puntaje=puntaje+%f WHERE examen_id=%d AND alumno_id=%d AND materia_id=%d",
            $delta, $examen_id, $aid, (int) $it['materia_id']
          ));
        }
        $wpdb->query($wpdb->prepare(
          "UPDATE $t_res SET total=total+%f WHERE examen_id=%d AND alumno_id=%d",
          $delta, $examen_id, $aid
        ));
        $cambiados++;
      }
    }
    if ($cambiados) self::recalcular_puestos($examen_id);
    return ['alumnos' => $cambiados];
  }

  /**
   * Recalcula puestos por total. Respeta cómo los publicó nw-sys: si había puestos compartidos, los empatados
   * comparten (1, 2, 2, 4); si no (modo "como la macro de Excel"), los empatados se ordenan por su puesto anterior
   * y los puestos siguen siendo únicos (1, 2, 3, 4).
   */
  private static function recalcular_puestos(int $examen_id): void {
    global $wpdb;
    $t_res = $wpdb->prefix . 'conducta_examen_resultados';
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT id, total, puesto FROM $t_res WHERE examen_id=%d ORDER BY total DESC, (puesto IS NULL), puesto, id", $examen_id
    ), ARRAY_A) ?: [];
    $vistos = [];
    $compartido = false;
    foreach ($rows as $r) {
      if ($r['puesto'] === null) continue;
      if (isset($vistos[$r['puesto']])) { $compartido = true; break; }
      $vistos[$r['puesto']] = true;
    }
    $puesto = 0;
    $prev = null;
    foreach ($rows as $i => $r) {
      $tot = round((float) $r['total'], 4);
      if (!$compartido || $prev === null || $tot < $prev) $puesto = $i + 1;
      $prev = $tot;
      if ((int) $r['puesto'] !== $puesto) $wpdb->update($t_res, ['puesto' => $puesto], ['id' => (int) $r['id']]);
    }
  }

  /**
   * Vuelve a aplicar las decisiones de revisión de un examen. Se llama después de publicar desde nw-sys, que
   * reemplaza ítems y puntajes: si nw-sys ya trae la clave corregida no cambia nada; si no, la decisión vuelve a valer.
   */
  public static function aplicar_decisiones(int $examen_id): int {
    global $wpdb;
    self::maybe_upgrade();
    $rows = $wpdb->get_results($wpdb->prepare("SELECT n, resultado, opciones, clave_original FROM " . self::t_preguntas() . " WHERE examen_id=%d", $examen_id), ARRAY_A) ?: [];
    $tot = 0;
    foreach ($rows as $d) {
      if ($d['resultado'] === 'mantener') continue; // la clave queda como la publica nw-sys
      $ops = array_values(array_filter(explode(',', (string) $d['opciones'])));
      $r = self::aplicar_clave($examen_id, (int) $d['n'], self::clave_de_resultado((string) $d['resultado'], $ops, (string) $d['clave_original']));
      $tot += $r['alumnos'];
    }
    return $tot;
  }

  /**
   * GET /revision/claves?origen_id=X: decisiones de un examen publicado desde nw-sys, para que nw-sys actualice
   * su clave y vuelva a corregir. clave = letra en minúscula o 'z' (anulada), como en nw-sys.
   */
  public static function rest_claves(WP_REST_Request $req) {
    global $wpdb;
    self::maybe_upgrade();
    $origen_id = (string) $req->get_param('origen_id');
    $origen = sanitize_key((string) ($req->get_param('origen') ?: 'nwsys'));
    if (!preg_match('/^[A-Za-z0-9_.:-]{1,64}$/', $origen_id)) return self::err('origen_id inválido.');
    $ex = $wpdb->get_row($wpdb->prepare(
      "SELECT id, nombre, fecha FROM {$wpdb->prefix}conducta_examenes WHERE origen=%s AND origen_id=%s",
      $origen, $origen_id
    ), ARRAY_A);
    if (!$ex) return self::err('Ese examen no está publicado en el OPM.', 404);
    $eid = (int) $ex['id'];
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT d.n, d.resultado, d.opciones, d.clave_original, d.respuesta, d.decidido_at, u.display_name AS revisor
       FROM " . self::t_preguntas() . " d LEFT JOIN {$wpdb->users} u ON u.ID=d.decidido_por
       WHERE d.examen_id=%d ORDER BY d.n",
      $eid
    ), ARRAY_A) ?: [];
    $pend = [];
    foreach ((array) $wpdb->get_results($wpdb->prepare(
      "SELECT n, COUNT(*) c FROM " . self::t() . " WHERE examen_id=%d AND estado='pendiente' GROUP BY n", $eid
    ), ARRAY_A) as $r) $pend[(int) $r['n']] = (int) $r['c'];
    $out = [];
    foreach ($rows as $r) {
      $ops = array_values(array_filter(explode(',', (string) $r['opciones'])));
      $out[] = [
        'n' => (int) $r['n'],
        'clave' => strtolower(self::clave_de_resultado((string) $r['resultado'], $ops, (string) $r['clave_original'])),
        'resultado' => (string) $r['resultado'],
        'opciones' => $ops,
        'clave_original' => strtolower((string) $r['clave_original']),
        'texto' => self::texto_eleccion((string) $r['resultado'], $ops),
        'respuesta' => (string) $r['respuesta'],
        'revisor' => (string) $r['revisor'],
        'decidido_at' => (string) $r['decidido_at'],
      ];
    }
    return new WP_REST_Response([
      'examen_id' => $eid,
      'nombre' => (string) $ex['nombre'],
      'claves' => $out,
      'pendientes' => array_sum($pend),
    ], 200);
  }
}
