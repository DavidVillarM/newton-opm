<?php
if (!defined('ABSPATH')) exit;

/**
 * Calendario académico de Medicina: ciclos evaluativos, exámenes previstos, feriados y semanas sin clase.
 *
 * - Los ciclos son los de conducta_pdp_cortes (los mismos que usan los informes por corte): no se duplican.
 * - El ciclo de un examen sale siempre de su fecha (ver join_ciclo). No se guarda en el examen, así que
 *   no puede quedar desactualizado si nw-sys vuelve a publicarlo con otra fecha.
 *
 * Fuente: "Calendario Medicina 2027" y anexo del reglamento. Las fechas de corte son fijas; las demás pueden variar.
 *
 * Ruta: GET /calendario?anio=2027  (docentes, oficina y administradores)
 */
class NC_Calendario {

  const ANIO = 2027;
  /** El Ciclo 0 es el periodo de inicio y el 10 el Curso Intensivo. El 99 es el corte de prueba de 2026. */
  const ULTIMO_CICLO = 10;

  /** número => [nombre, desde, hasta] */
  const CICLOS_2027 = [
    0  => ['Periodo de inicio', '2027-01-06', '2027-01-24'],
    1  => ['Ciclo 1', '2027-01-25', '2027-02-19'],
    2  => ['Ciclo 2', '2027-02-20', '2027-03-19'],
    3  => ['Ciclo 3', '2027-03-20', '2027-04-16'],
    4  => ['Ciclo 4', '2027-04-17', '2027-05-21'],
    5  => ['Ciclo 5', '2027-05-22', '2027-06-18'],
    6  => ['Ciclo 6', '2027-06-19', '2027-07-16'],
    7  => ['Ciclo 7', '2027-07-17', '2027-08-20'],
    8  => ['Ciclo 8', '2027-08-21', '2027-09-17'],
    9  => ['Ciclo 9', '2027-09-18', '2027-10-29'],
    10 => ['Curso Intensivo', '2027-11-01', '2027-12-03'],
  ];

  /** Los 111 exámenes en orden (mes => días). La posición es el número de examen. */
  const EXAMENES_2027 = [
    '01' => [25, 27, 29],
    '02' => [1, 3, 5, 8, 10, 12, 15, 17, 19, 22, 24, 26],
    '03' => [3, 5, 8, 10, 12, 15, 17, 19, 29, 31],
    '04' => [2, 5, 7, 9, 12, 14, 16, 19, 21, 23, 26, 28, 30],
    '05' => [3, 5, 7, 10, 12, 17, 19, 21, 24, 26, 28, 31],
    '06' => [2, 4, 7, 9, 11, 14, 16, 18, 21, 23, 25, 28, 30],
    '07' => [2, 5, 7, 9, 12, 14, 16, 26, 28, 30],
    '08' => [2, 4, 6, 9, 11, 13, 16, 18, 20, 23, 25, 27, 30],
    '09' => [1, 3, 6, 8, 10, 13, 15, 17, 20, 22, 24, 27],
    '10' => [1, 4, 6, 8, 11, 13, 15, 18, 20, 22, 25, 27, 29],
  ];

  const GLOBALES_2027 = ['2027-02-19', '2027-03-19', '2027-04-16', '2027-05-21', '2027-06-18', '2027-07-16', '2027-08-20', '2027-09-17', '2027-10-15'];
  const SIMULACROS_2027 = ['2027-03-29', '2027-07-26', '2027-10-29'];

  /** [fecha, tipo, título, tentativa] */
  const OTRAS_FECHAS_2027 = [
    ['2027-01-01', 'feriado', 'Año Nuevo', 0],
    ['2027-01-06', 'inicio', 'Empiezan las clases', 0],
    ['2027-01-18', 'inicio', 'La asistencia a clases empieza a contar (se suma al Ciclo 1)', 0],
    ['2027-03-01', 'feriado', 'Héroes de la Patria', 0],
    ['2027-03-22', 'sin_clase', 'Semana Santa', 0],
    ['2027-03-23', 'sin_clase', 'Semana Santa', 0],
    ['2027-03-24', 'sin_clase', 'Semana Santa', 0],
    ['2027-03-25', 'feriado', 'Jueves Santo', 0],
    ['2027-03-26', 'feriado', 'Viernes Santo', 0],
    ['2027-03-27', 'sin_clase', 'Semana Santa', 0],
    ['2027-05-01', 'feriado', 'Día del Trabajador', 0],
    ['2027-05-14', 'feriado', 'Independencia', 0],
    ['2027-05-15', 'feriado', 'Independencia', 0],
    ['2027-06-12', 'feriado', 'Paz del Chaco (feriado móvil)', 1],
    ['2027-06-20', 'feriado', 'Jura de la Constitución (feriado móvil)', 1],
    ['2027-07-19', 'sin_clase', 'Receso de invierno', 1],
    ['2027-07-20', 'sin_clase', 'Receso de invierno', 1],
    ['2027-07-21', 'sin_clase', 'Receso de invierno', 1],
    ['2027-07-22', 'sin_clase', 'Receso de invierno', 1],
    ['2027-07-23', 'sin_clase', 'Receso de invierno', 1],
    ['2027-07-24', 'sin_clase', 'Receso de invierno', 1],
    ['2027-08-15', 'feriado', 'Fundación de Asunción', 0],
    ['2027-09-29', 'feriado', 'Batalla de Boquerón (feriado móvil)', 1],
    ['2027-11-01', 'intensivo', 'Empieza el Curso Intensivo', 0],
    ['2027-11-26', 'ingreso', 'Examen de ingreso (fecha posible)', 1],
    ['2027-12-03', 'ingreso', 'Examen de ingreso (fecha posible)', 1],
    ['2027-12-08', 'feriado', 'Virgen de Caacupé', 0],
    ['2027-12-25', 'feriado', 'Navidad', 0],
  ];

  public static function schema_version(): string {
    return '1.0.0';
  }

  private static function tabla(): string {
    global $wpdb;
    return $wpdb->prefix . 'conducta_calendario';
  }

  /** Va después de NC_Pdp_DB::maybe_upgrade(), que crea la tabla de ciclos. */
  public static function maybe_upgrade(): void {
    if (!function_exists('get_option')) return;
    if (version_compare((string) get_option('nc_calendario_schema_version', '0'), self::schema_version(), '>=')) return;
    self::ensure_schema();
    if (self::cargar_ciclos_2027() && self::cargar_fechas_2027() && self::corregir_tipo_publicados()) {
      update_option('nc_calendario_schema_version', self::schema_version(), false);
    }
  }

  public static function ensure_schema(): void {
    global $wpdb;
    if (!$wpdb instanceof wpdb) return;
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $t = self::tabla();
    $charset = $wpdb->get_charset_collate();
    $sql = "CREATE TABLE $t (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      anio SMALLINT UNSIGNED NOT NULL,
      fecha DATE NOT NULL,
      tipo VARCHAR(20) NOT NULL,
      numero SMALLINT UNSIGNED NULL DEFAULT NULL,
      titulo VARCHAR(120) NOT NULL,
      tentativa TINYINT(1) NOT NULL DEFAULT 0,
      PRIMARY KEY  (id),
      KEY anio_fecha (anio, fecha)
    ) $charset;";
    dbDelta($sql);
  }

  /** Deja las fechas de inicio y fin de los ciclos 2027 iguales al calendario. No toca los informes. */
  private static function cargar_ciclos_2027(): bool {
    global $wpdb;
    $t = NC_Pdp_DB::t('cortes');
    foreach (self::CICLOS_2027 as $numero => [$nombre, $desde, $hasta]) {
      $id = (int) $wpdb->get_var($wpdb->prepare("SELECT id FROM $t WHERE anio=%d AND numero=%d", self::ANIO, $numero));
      $fechas = ['desde' => $desde, 'hasta' => $hasta];
      $ok = $id
        ? $wpdb->update($t, $fechas, ['id' => $id], ['%s', '%s'], ['%d'])
        : $wpdb->insert($t, $fechas + [
          'anio' => self::ANIO,
          'numero' => $numero,
          'nombre' => $nombre,
          'evalua' => ($numero >= 1 && $numero <= 9) ? 1 : 0,
          'permite_ascenso' => $numero === 5 ? 1 : 0,
        ]);
      if ($ok === false) return false;
    }
    return true;
  }

  /** Las 111 fechas de examen y las demás fechas del año. Si el año ya está cargado, no lo pisa. */
  private static function cargar_fechas_2027(): bool {
    global $wpdb;
    $t = self::tabla();
    if ((int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $t WHERE anio=%d", self::ANIO)) > 0) return true;
    $wpdb->query('START TRANSACTION');
    foreach (self::filas_2027() as $f) {
      if ($wpdb->insert($t, $f + ['anio' => self::ANIO]) === false) {
        $wpdb->query('ROLLBACK');
        return false;
      }
    }
    $wpdb->query('COMMIT');
    return true;
  }

  /**
   * Los exámenes publicados desde nw-sys desde que se agregó la clasificación quedaron con tipo 'carrera'
   * por un error de validar() en NC_Rest_Publicar. nw-sys solo envía exámenes de Medicina.
   */
  private static function corregir_tipo_publicados(): bool {
    global $wpdb;
    return $wpdb->query("UPDATE {$wpdb->prefix}conducta_examenes SET tipo='medicina' WHERE tipo='carrera' AND origen='nwsys'") !== false;
  }

  /** @return array<int,array{fecha:string,tipo:string,numero:?int,titulo:string,tentativa:int}> */
  public static function filas_2027(): array {
    $filas = [];
    $n = 0;
    foreach (self::EXAMENES_2027 as $mes => $dias) {
      foreach ($dias as $dia) {
        $n++;
        $fecha = sprintf('%d-%s-%02d', self::ANIO, $mes, $dia);
        $tipo = 'examen';
        $titulo = "Examen $n";
        if (($g = array_search($fecha, self::GLOBALES_2027, true)) !== false) {
          $tipo = 'global';
          $titulo = 'Global ' . ($g + 1);
        } elseif (($s = array_search($fecha, self::SIMULACROS_2027, true)) !== false) {
          $tipo = 'simulacro';
          $titulo = 'Simulacro ' . ($s + 1);
        }
        // El Simulacro 2 se mueve junto con el receso de invierno.
        $filas[] = ['fecha' => $fecha, 'tipo' => $tipo, 'numero' => $n, 'titulo' => $titulo, 'tentativa' => $fecha === '2027-07-26' ? 1 : 0];
      }
    }
    foreach (self::OTRAS_FECHAS_2027 as [$fecha, $tipo, $titulo, $tentativa]) {
      $filas[] = ['fecha' => $fecha, 'tipo' => $tipo, 'numero' => null, 'titulo' => $titulo, 'tentativa' => $tentativa];
    }
    return $filas;
  }

  /**
   * JOIN que agrega a cada examen de Medicina el ciclo que contiene su fecha.
   * $e = alias de conducta_examenes, $c = alias que recibe el ciclo.
   */
  public static function join_ciclo(string $e = 'e', string $c = 'ci'): string {
    $t = NC_Pdp_DB::t('cortes');
    return " LEFT JOIN $t $c ON $e.tipo='medicina' AND $c.numero<=" . self::ULTIMO_CICLO
      . " AND $e.fecha BETWEEN $c.desde AND $c.hasta ";
  }

  /** Ciclo que contiene la fecha, o null si no cae en ninguno. */
  public static function ciclo_de_fecha(string $fecha): ?array {
    global $wpdb;
    $t = NC_Pdp_DB::t('cortes');
    $r = $wpdb->get_row($wpdb->prepare(
      "SELECT id, numero, nombre, desde, hasta FROM $t WHERE numero<=%d AND %s BETWEEN desde AND hasta",
      self::ULTIMO_CICLO, $fecha
    ), ARRAY_A);
    if (!$r) return null;
    return ['id' => (int) $r['id'], 'numero' => (int) $r['numero'], 'nombre' => $r['nombre'], 'desde' => $r['desde'], 'hasta' => $r['hasta']];
  }

  public static function register_routes(string $ns): void {
    register_rest_route($ns, '/calendario', [
      'methods'             => WP_REST_Server::READABLE,
      'callback'            => [__CLASS__, 'get_calendario'],
      'permission_callback' => [__CLASS__, 'can_view'],
    ]);
  }

  public static function can_view(): bool {
    return NC_Roles::user_can_access();
  }

  public static function get_calendario(WP_REST_Request $req) {
    global $wpdb;
    $anio = (int) $req->get_param('anio') ?: self::ANIO;
    $ciclos = $wpdb->get_results($wpdb->prepare(
      "SELECT id, numero, nombre, desde, hasta, evalua FROM " . NC_Pdp_DB::t('cortes') . " WHERE anio=%d AND numero<=%d ORDER BY numero",
      $anio, self::ULTIMO_CICLO
    ), ARRAY_A) ?: [];
    foreach ($ciclos as &$c) foreach (['id', 'numero', 'evalua'] as $k) $c[$k] = (int) $c[$k];
    unset($c);
    $fechas = $wpdb->get_results($wpdb->prepare(
      "SELECT fecha, tipo, numero, titulo, tentativa FROM " . self::tabla() . " WHERE anio=%d ORDER BY fecha, id", $anio
    ), ARRAY_A) ?: [];
    foreach ($fechas as &$f) {
      $f['numero'] = $f['numero'] === null ? null : (int) $f['numero'];
      $f['tentativa'] = (int) $f['tentativa'];
    }
    unset($f);
    $examenes = $wpdb->get_results($wpdb->prepare(
      "SELECT e.id, e.nombre, e.fecha, ci.numero AS ciclo_numero
       FROM {$wpdb->prefix}conducta_examenes e" . self::join_ciclo() . "
       WHERE e.activo=1 AND e.tipo='medicina' AND e.publicado_at IS NOT NULL AND e.fecha BETWEEN %s AND %s
       ORDER BY e.fecha, e.id",
      "$anio-01-01", "$anio-12-31"
    ), ARRAY_A) ?: [];
    foreach ($examenes as &$e) {
      $e['id'] = (int) $e['id'];
      $e['ciclo_numero'] = $e['ciclo_numero'] === null ? null : (int) $e['ciclo_numero'];
    }
    unset($e);
    return new WP_REST_Response([
      'anio' => $anio,
      'hoy' => current_time('Y-m-d'),
      'ciclos' => $ciclos,
      'fechas' => $fechas,
      'examenes' => $examenes,
    ], 200);
  }
}
