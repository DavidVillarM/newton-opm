<?php
if (!defined('ABSPATH')) exit;

/**
 * Notificaciones para usuarios de WordPress (docentes, administradores y alumnos con cuenta vinculada).
 *
 * Una sola vía para todo el plugin: dentro de newton.com.py (campana con contador) y por correo.
 *   NC_Notificaciones::enviar($user_ids, 'resultados', 'Título', 'Mensaje', ['url' => ..., 'ref_tipo' => 'examen', 'ref_id' => 12]);
 *
 * Los correos no se mandan en la misma petición: quedan en cola (email_estado = 'pendiente') y los envía
 * wp-cron en tandas (EMAILS_POR_TANDA), así publicar un examen para cientos de alumnos no se cuelga.
 * Direcciones sin usuario de WordPress (opts email_extra) se guardan con user_id = 0: solo correo, sin campana.
 *
 * Rutas (cualquier usuario logueado; cada uno ve solo las suyas):
 *   GET  /notificaciones            ?limit=30   -> { items: [...], no_leidas: N }
 *   GET  /notificaciones/resumen                -> { no_leidas: N }
 *   POST /notificaciones/leer       { ids: [..] } o { todas: true }
 */
class NC_Notificaciones {

  const SCHEMA_VERSION = '1';
  const CRON_HOOK = 'nc_notificaciones_emails';
  const EMAILS_POR_TANDA = 40;

  public static function t(): string {
    global $wpdb;
    return $wpdb->prefix . 'conducta_notificaciones';
  }

  // ---------------------------------------------------------------- esquema

  public static function ensure_schema(): void {
    global $wpdb;
    if (!$wpdb instanceof wpdb) return;
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $charset = $wpdb->get_charset_collate();
    $t = self::t();
    $sql = "CREATE TABLE $t (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      user_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
      email VARCHAR(191) NOT NULL DEFAULT '',
      tipo VARCHAR(30) NOT NULL,
      titulo VARCHAR(255) NOT NULL,
      mensaje TEXT NOT NULL,
      url VARCHAR(500) NOT NULL DEFAULT '',
      ref_tipo VARCHAR(30) NULL,
      ref_id BIGINT UNSIGNED NULL,
      leida TINYINT(1) NOT NULL DEFAULT 0,
      email_estado VARCHAR(12) NOT NULL DEFAULT 'no',
      created_at DATETIME NOT NULL,
      leida_at DATETIME NULL,
      PRIMARY KEY  (id),
      KEY user_leida (user_id, leida),
      KEY email_estado (email_estado),
      KEY ref (ref_tipo, ref_id)
    ) $charset;";
    dbDelta($sql);
  }

  public static function maybe_upgrade(): void {
    if (get_option('nc_notificaciones_schema_version') === self::SCHEMA_VERSION) return;
    self::ensure_schema();
    update_option('nc_notificaciones_schema_version', self::SCHEMA_VERSION, false);
  }

  public static function init(): void {
    add_action(self::CRON_HOOK, [__CLASS__, 'procesar_emails']);
    add_action('wp_enqueue_scripts', [__CLASS__, 'enqueue'], 30);
  }

  // ---------------------------------------------------------------- envío

  /**
   * Crea una notificación por usuario (sin repetir) y pone en cola sus correos.
   * opts: url, ref_tipo, ref_id, email (bool, por defecto true), email_extra (direcciones sin usuario),
   *       user_ids_extra (más ids de usuario; se suman a $user_ids).
   * Devuelve ['usuarios' => N, 'emails' => M] (M = correos en cola).
   */
  public static function enviar(array $user_ids, string $tipo, string $titulo, string $mensaje, array $opts = []): array {
    global $wpdb;
    self::maybe_upgrade();
    $user_ids = array_merge($user_ids, (array) ($opts['user_ids_extra'] ?? []));
    $ids = array_values(array_unique(array_filter(array_map('intval', $user_ids))));
    $con_email = !array_key_exists('email', $opts) || !empty($opts['email']);
    $url = isset($opts['url']) ? esc_url_raw((string) $opts['url']) : '';
    $ref_tipo = isset($opts['ref_tipo']) ? substr(sanitize_key((string) $opts['ref_tipo']), 0, 30) : null;
    $ref_id = isset($opts['ref_id']) ? (int) $opts['ref_id'] : null;
    $tipo = substr(sanitize_key($tipo), 0, 30);
    $titulo = substr(sanitize_text_field($titulo), 0, 255);
    $mensaje = sanitize_textarea_field($mensaje);
    $ahora = current_time('mysql');

    $filas = [];
    $vistos = [];
    foreach ($ids as $uid) {
      $u = get_userdata($uid);
      if (!$u) continue;
      $mail = is_email($u->user_email) ? strtolower($u->user_email) : '';
      if ($mail !== '') $vistos[$mail] = true;
      $filas[] = [$uid, $mail, ($con_email && $mail !== '') ? 'pendiente' : 'no'];
    }
    if ($con_email) {
      foreach ((array) ($opts['email_extra'] ?? []) as $mail) {
        $mail = strtolower(trim((string) $mail));
        if (!is_email($mail) || isset($vistos[$mail])) continue;
        $vistos[$mail] = true;
        $filas[] = [0, $mail, 'pendiente'];
      }
    }

    $emails = 0;
    foreach (array_chunk($filas, 300) as $parte) {
      $ph = [];
      $vals = [];
      foreach ($parte as [$uid, $mail, $estado]) {
        $ph[] = '(%d,%s,%s,%s,%s,%s,' . ($ref_tipo === null ? 'NULL' : '%s') . ',' . ($ref_id === null ? 'NULL' : '%d') . ',0,%s,%s)';
        array_push($vals, $uid, $mail, $tipo, $titulo, $mensaje, $url);
        if ($ref_tipo !== null) $vals[] = $ref_tipo;
        if ($ref_id !== null) $vals[] = $ref_id;
        array_push($vals, $estado, $ahora);
        if ($estado === 'pendiente') $emails++;
      }
      $sql = "INSERT INTO " . self::t() . " (user_id,email,tipo,titulo,mensaje,url,ref_tipo,ref_id,leida,email_estado,created_at) VALUES "
        . implode(',', $ph);
      if ($wpdb->query($wpdb->prepare($sql, $vals)) === false) {
        error_log('[NC_Notificaciones] insert: ' . $wpdb->last_error);
      }
    }
    if ($emails > 0) self::programar_emails();
    return ['usuarios' => count(array_filter($filas, static function ($f) { return $f[0] > 0; })), 'emails' => $emails];
  }

  private static function programar_emails(int $en = 0): void {
    if (!wp_next_scheduled(self::CRON_HOOK)) {
      wp_schedule_single_event(time() + $en, self::CRON_HOOK);
    }
    if ($en === 0 && function_exists('spawn_cron')) spawn_cron();
  }

  /** wp-cron: manda una tanda de correos pendientes y se vuelve a programar si quedan más. */
  public static function procesar_emails(): void {
    global $wpdb;
    $t = self::t();
    $filas = $wpdb->get_results($wpdb->prepare(
      "SELECT id, email, titulo, mensaje, url FROM $t WHERE email_estado='pendiente' ORDER BY id LIMIT %d",
      self::EMAILS_POR_TANDA
    ), ARRAY_A);
    foreach ((array) $filas as $f) {
      // Marcar antes de enviar: si el proceso se corta, no se repite el correo.
      $wpdb->update($t, ['email_estado' => 'enviando'], ['id' => (int) $f['id'], 'email_estado' => 'pendiente']);
      $cuerpo = $f['mensaje'] . ($f['url'] !== '' ? "\n\n" . $f['url'] : '')
        . "\n\n--\nNewton · " . home_url('/') . "\nEste es un aviso automático.";
      $ok = wp_mail($f['email'], '[Newton] ' . $f['titulo'], $cuerpo);
      $wpdb->update($t, ['email_estado' => $ok ? 'enviado' : 'error'], ['id' => (int) $f['id']]);
    }
    $quedan = (int) $wpdb->get_var("SELECT COUNT(*) FROM $t WHERE email_estado='pendiente'");
    if ($quedan > 0) self::programar_emails(60);
  }

  // ---------------------------------------------------------------- destinatarios

  /** Usuarios con rol docente asignados (activos) a alguna de esas materias. */
  public static function docentes_de_materias(array $materia_ids): array {
    global $wpdb;
    $ids = array_values(array_filter(array_map('intval', $materia_ids)));
    if (!$ids) return [];
    $t = $wpdb->prefix . 'conducta_materia_docentes';
    return array_map('intval', (array) $wpdb->get_col(
      "SELECT DISTINCT user_id FROM $t WHERE activo=1 AND materia_id IN (" . implode(',', $ids) . ")"
    ));
  }

  /** Docentes de esos cursos: los asignados a alguna materia del curso (conducta_curso_materias). */
  public static function docentes_de_cursos(array $curso_ids): array {
    global $wpdb;
    $ids = array_values(array_filter(array_map('intval', $curso_ids)));
    if (!$ids) return [];
    $cm = $wpdb->prefix . 'conducta_curso_materias';
    $md = $wpdb->prefix . 'conducta_materia_docentes';
    return array_map('intval', (array) $wpdb->get_col(
      "SELECT DISTINCT md.user_id FROM $cm cm JOIN $md md ON md.materia_id=cm.materia_id AND md.activo=1
       WHERE cm.curso_id IN (" . implode(',', $ids) . ")"
    ));
  }

  /** Usuarios de WordPress vinculados a esos alumnos (Mi ficha, conducta_pdp_cuentas). Los que no tienen cuenta no aparecen. */
  public static function usuarios_de_alumnos(array $alumno_ids): array {
    global $wpdb;
    $ids = array_values(array_filter(array_map('intval', $alumno_ids)));
    if (!$ids) return [];
    $t = $wpdb->prefix . 'conducta_pdp_cuentas';
    if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $t)) !== $t) return [];
    $out = [];
    foreach (array_chunk($ids, 1000) as $parte) {
      foreach ((array) $wpdb->get_col(
        "SELECT user_id FROM $t WHERE estado='activo' AND alumno_id IN (" . implode(',', $parte) . ")"
      ) as $u) {
        $out[] = (int) $u;
      }
    }
    return array_values(array_unique($out));
  }

  // ---------------------------------------------------------------- REST

  public static function register_routes(string $ns): void {
    register_rest_route($ns, '/notificaciones', [
      'methods' => WP_REST_Server::READABLE,
      'callback' => [__CLASS__, 'rest_listar'],
      'permission_callback' => 'is_user_logged_in',
    ]);
    register_rest_route($ns, '/notificaciones/resumen', [
      'methods' => WP_REST_Server::READABLE,
      'callback' => [__CLASS__, 'rest_resumen'],
      'permission_callback' => 'is_user_logged_in',
    ]);
    register_rest_route($ns, '/notificaciones/leer', [
      'methods' => WP_REST_Server::CREATABLE,
      'callback' => [__CLASS__, 'rest_leer'],
      'permission_callback' => 'is_user_logged_in',
    ]);
  }

  private static function no_leidas(int $uid): int {
    global $wpdb;
    return (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM " . self::t() . " WHERE user_id=%d AND leida=0", $uid));
  }

  public static function rest_listar(WP_REST_Request $req) {
    global $wpdb;
    self::maybe_upgrade();
    $uid = get_current_user_id();
    $limit = max(1, min(100, (int) ($req->get_param('limit') ?: 30)));
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT id, tipo, titulo, mensaje, url, ref_tipo, ref_id, leida, created_at FROM " . self::t()
      . " WHERE user_id=%d ORDER BY id DESC LIMIT %d", $uid, $limit
    ), ARRAY_A);
    foreach ((array) $rows as &$r) {
      $r['id'] = (int) $r['id'];
      $r['leida'] = (int) $r['leida'] === 1;
      $r['ref_id'] = $r['ref_id'] !== null ? (int) $r['ref_id'] : null;
    }
    unset($r);
    return new WP_REST_Response(['items' => $rows ?: [], 'no_leidas' => self::no_leidas($uid)], 200);
  }

  public static function rest_resumen() {
    self::maybe_upgrade();
    return new WP_REST_Response(['no_leidas' => self::no_leidas(get_current_user_id())], 200);
  }

  public static function rest_leer(WP_REST_Request $req) {
    global $wpdb;
    $uid = get_current_user_id();
    $p = $req->get_json_params() ?: [];
    $ahora = current_time('mysql');
    if (!empty($p['todas'])) {
      $wpdb->query($wpdb->prepare("UPDATE " . self::t() . " SET leida=1, leida_at=%s WHERE user_id=%d AND leida=0", $ahora, $uid));
    } else {
      $ids = array_values(array_filter(array_map('intval', (array) ($p['ids'] ?? []))));
      if ($ids) {
        $wpdb->query($wpdb->prepare(
          "UPDATE " . self::t() . " SET leida=1, leida_at=%s WHERE user_id=%d AND id IN (" . implode(',', $ids) . ")", $ahora, $uid
        ));
      }
    }
    return new WP_REST_Response(['no_leidas' => self::no_leidas($uid)], 200);
  }

  // ---------------------------------------------------------------- campana

  /** Carga la campana en la página del OPM (/opm) y en Mi ficha ([newton_ficha]). */
  public static function enqueue(): void {
    if (!is_user_logged_in() || !is_singular()) return;
    global $post;
    if (!$post) return;
    $es_opm = in_array($post->post_name, ['opm', 'conducta'], true);
    $es_ficha = has_shortcode((string) $post->post_content, 'newton_ficha')
      || strpos((string) get_post_meta($post->ID, '_elementor_data', true), 'newton_ficha') !== false;
    if (!$es_opm && !$es_ficha) return;
    $path = NC_PATH . 'assets/dist/notificaciones.js';
    wp_enqueue_script('nc-notificaciones', NC_URL . 'assets/dist/notificaciones.js', [],
      file_exists($path) ? filemtime($path) : NC_VERSION, true);
    wp_localize_script('nc-notificaciones', 'NC_NOTIF', [
      'apiUrl' => esc_url_raw(rest_url('conducta/v1')),
      'nonce' => wp_create_nonce('wp_rest'),
      'contexto' => $es_opm ? 'opm' : 'ficha',
    ]);
  }
}
