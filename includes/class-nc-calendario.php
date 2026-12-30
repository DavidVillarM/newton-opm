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
 *
 * Año de cursada: fechas de inicio y fin de cada curso por año (tabla conducta_cursadas). Una cursada queda
 * archivada desde el día siguiente a su fin. El año es el de la cursada, no el del calendario: la 2027 puede empezar en 2026.
 * Rutas: GET /cursadas, PUT /cursadas/{anio}  (solo administradores)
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
    register_rest_route($ns, '/cursadas', [
      'methods'             => WP_REST_Server::READABLE,
      'callback'            => [__CLASS__, 'get_cursadas'],
      'permission_callback' => [__CLASS__, 'can_manage'],
    ]);
    register_rest_route($ns, '/cursadas/(?P<anio>\d{4})', [
      'methods'             => 'PUT',
      'callback'            => [__CLASS__, 'guardar_cursadas'],
      'permission_callback' => [__CLASS__, 'can_manage'],
    ]);
  }

  public static function can_manage(): bool {
    return NC_Roles::user_is_admin();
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

  // ---------------- Año de cursada ----------------

  /** Paraguay, sin cambio de hora desde 2024. WordPress puede estar en UTC, y ahí el día cambia a las 21:00 de Paraguay. */
  public static function zona(): DateTimeZone {
    return new DateTimeZone('-03:00');
  }

  public static function hoy(): string {
    return (new DateTime('now', self::zona()))->format('Y-m-d');
  }

  /** Primer año con cursadas en el sistema. */
  const PRIMERA_CURSADA = 2026;

  /**
   * Tabla de cursadas y nombre de sus columnas de año y fechas. La crea si falta.
   * Si ya existe (la pantalla estuvo antes en el sitio sin pasar por el repositorio) no la modifica:
   * usa sus columnas con el nombre que tengan. Devuelve null si no las reconoce.
   */
  private static function tabla_cursadas(): ?array {
    static $listo = null; // se consulta muchas veces por pedido
    return $listo ?? ($listo = self::buscar_tabla_cursadas());
  }

  private static function buscar_tabla_cursadas(): ?array {
    global $wpdb;
    $t = $wpdb->prefix . 'conducta_cursadas';
    if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($t))) !== $t) {
      $wpdb->query("CREATE TABLE IF NOT EXISTS $t (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        anio SMALLINT UNSIGNED NOT NULL,
        curso_id BIGINT UNSIGNED NOT NULL,
        inicio DATE NOT NULL,
        fin DATE NOT NULL,
        PRIMARY KEY (id),
        UNIQUE KEY anio_curso (anio, curso_id)
      ) " . $wpdb->get_charset_collate());
    }
    $hay = $wpdb->get_col("SHOW COLUMNS FROM $t") ?: [];
    $buscar = fn(array $nombres) => array_values(array_intersect($nombres, $hay))[0] ?? null;
    $r = [
      't'      => $t,
      'anio'   => $buscar(['anio', 'cursada', 'year']),
      'curso'  => $buscar(['curso_id']),
      'inicio' => $buscar(['inicio', 'fecha_inicio', 'desde']),
      'fin'    => $buscar(['fin', 'fecha_fin', 'hasta']),
    ];
    return in_array(null, $r, true) ? null : $r;
  }

  private static function sin_tabla_cursadas(): WP_Error {
    return new WP_Error('nc_db_error', 'No se pudo leer la tabla de cursadas (conducta_cursadas).', ['status' => 500]);
  }

  /** Antes del inicio: proxima. Entre las dos fechas: vigente. Desde el día siguiente al fin: archivada. */
  public static function estado_cursada(?string $inicio, ?string $fin, string $hoy): string {
    if (!$inicio || !$fin) return 'sin_fechas';
    if ($hoy < $inicio) return 'proxima';
    return $hoy <= $fin ? 'vigente' : 'archivada';
  }

  /** @return array<int,array<int,array{inicio:string,fin:string}>> año => curso => fechas */
  private static function fechas_cursadas(array $c): array {
    global $wpdb;
    $out = [];
    $rows = $wpdb->get_results(
      "SELECT x.{$c['anio']} AS anio, x.{$c['curso']} AS curso_id, x.{$c['inicio']} AS inicio, x.{$c['fin']} AS fin
       FROM {$c['t']} x INNER JOIN {$wpdb->prefix}conducta_cursos cu ON cu.id=x.{$c['curso']}
       WHERE x.{$c['inicio']} IS NOT NULL AND x.{$c['fin']} IS NOT NULL", ARRAY_A
    ) ?: [];
    foreach ($rows as $r) {
      $out[(int) $r['anio']][(int) $r['curso_id']] = ['inicio' => substr($r['inicio'], 0, 10), 'fin' => substr($r['fin'], 0, 10)];
    }
    return $out;
  }

  public static function get_cursadas() {
    global $wpdb;
    $c = self::tabla_cursadas();
    if (!$c) return self::sin_tabla_cursadas();
    $fechas = self::fechas_cursadas($c);
    $hoy = self::hoy();
    $cursos = $wpdb->get_results("SELECT id, nombre, nombre_completo, activo FROM {$wpdb->prefix}conducta_cursos ORDER BY nombre", ARRAY_A) ?: [];
    $cerradas = NC_Cierre::cerradas();
    $anios = [];
    $por_estado = [];
    foreach (range(self::PRIMERA_CURSADA, max(array_merge([self::ANIO], array_keys($fechas)))) as $anio) {
      $lista = [];
      foreach ($cursos as $cu) {
        $f = $fechas[$anio][(int) $cu['id']] ?? ['inicio' => null, 'fin' => null];
        $estado = self::estado_cursada($f['inicio'], $f['fin'], $hoy);
        $por_estado[$estado][] = $anio;
        $lista[] = [
          'curso_id' => (int) $cu['id'], 'nombre' => $cu['nombre'], 'nombre_completo' => $cu['nombre_completo'],
          'activo' => (int) $cu['activo'], 'inicio' => $f['inicio'], 'fin' => $f['fin'], 'estado' => $estado,
          'automatica' => $f['fin'] && NC_Cierre::es_automatica($anio, $f['fin']),
          'cierre' => $cerradas["$anio-{$cu['id']}"] ?? null,
        ];
      }
      $anios[] = ['anio' => $anio, 'cursos' => $lista];
    }
    return new WP_REST_Response(['hoy' => $hoy, 'principal' => self::anio_principal($por_estado), 'anios' => $anios], 200);
  }

  /** El último año con cursos vigentes; si no hay, el próximo en empezar; si no, el último con fechas. */
  private static function anio_principal(array $por_estado): int {
    return !empty($por_estado['vigente']) ? max($por_estado['vigente'])
      : (!empty($por_estado['proxima']) ? min($por_estado['proxima'])
      : (!empty($por_estado['archivada']) ? max($por_estado['archivada']) : self::ANIO));
  }

  /**
   * Cursadas que muestran las pantallas del día a día: los cursos de la cursada principal vigentes o por empezar, y los
   * de años anteriores que siguen vigentes por fecha (p. ej. CAPS 2026 hasta febrero de 2027). Un curso que terminó sale:
   * sus alumnos siguen en la lista mientras estén en algún otro.
   * Decide por las fechas, no por el interruptor Activo del curso.
   * @return array{anio:int,cursos:array,fechas:array}|null cursos: ver cursos_de_cursada().
   *         null si no hay fechas cargadas
   */
  public static function cursadas_en_curso(): ?array {
    $fechas = self::todas_las_fechas();
    if (!$fechas) return null;
    $hoy = self::hoy();
    $por_estado = [];
    foreach ($fechas as $anio => $cursos) {
      foreach ($cursos as $f) $por_estado[self::estado_cursada($f['inicio'], $f['fin'], $hoy)][] = $anio;
    }
    $principal = self::anio_principal($por_estado);
    $out = [];
    foreach (array_keys($fechas) as $anio) {
      if ($anio > $principal) continue;
      foreach (self::cursos_de_cursada($anio, $fechas) as $c) {
        $estado = self::estado_cursada($c['inicio'], $c['fin'], $hoy);
        if ($estado === 'vigente' || ($anio === $principal && $estado === 'proxima')) $out[] = $c;
      }
    }
    usort($out, fn($a, $b) => [$b['anio'], $a['nombre']] <=> [$a['anio'], $b['nombre']]);
    return ['anio' => $principal, 'cursos' => $out, 'fechas' => $fechas];
  }

  /**
   * Cursada que define hoy el estado de un curso: la vigente; si no, la próxima; si no, la última. Null si no tiene fechas.
   * @return array{anio:int,inicio:string,fin:string,estado:string}|null
   */
  public static function cursada_de_curso(int $curso_id): ?array {
    return self::cursadas_por_curso()[$curso_id] ?? null;
  }

  private static ?array $por_curso = null;

  private static function cursadas_por_curso(): array {
    if (self::$por_curso !== null) return self::$por_curso;
    $hoy = self::hoy();
    $orden = ['vigente' => 0, 'proxima' => 1, 'archivada' => 2];
    $out = [];
    foreach (self::todas_las_fechas() as $anio => $cursos) {
      foreach ($cursos as $id => $f) {
        $x = ['anio' => $anio] + $f + ['estado' => self::estado_cursada($f['inicio'], $f['fin'], $hoy)];
        $y = $out[$id] ?? null;
        $d = $y ? $orden[$x['estado']] <=> $orden[$y['estado']] : -1;
        if ($d < 0 || ($d === 0 && ($x['estado'] === 'proxima' ? $x['inicio'] < $y['inicio'] : $x['fin'] > $y['fin']))) $out[$id] = $x;
      }
    }
    return self::$por_curso = $out;
  }

  /**
   * Condición SQL: el curso `$c` está activo, o todavía no empezó. Los que no empezaron figuran inactivos, pero
   * se tienen que poder elegir para asignarles alumnos, grupos y materias antes de su inicio.
   */
  public static function sql_curso_disponible(string $c): string {
    $ids = array_keys(array_filter(self::cursadas_por_curso(), fn($x) => $x['estado'] === 'proxima'));
    return $ids ? "($c.activo=1 OR $c.id IN (" . implode(',', array_map('intval', $ids)) . '))' : "$c.activo=1";
  }

  /** " OR $c.id IN (...)" con los cursos que tienen fechas; vacío si no hay. */
  public static function sql_o_con_fechas(string $c): string {
    $ids = array_keys(self::cursadas_por_curso());
    return $ids ? " OR $c.id IN (" . implode(',', array_map('intval', $ids)) . ')' : '';
  }

  /** Fechas de todas las cursadas: año => curso => {inicio, fin}. Vacío si no hay ninguna. */
  public static function todas_las_fechas(): array {
    $c = self::tabla_cursadas();
    return $c ? self::fechas_cursadas($c) : [];
  }

  /**
   * Cursos con fechas en ese año. fin_anterior: fin de la cursada anterior del mismo curso; se_repite: tiene otra después.
   * @return array<int,array{id:int,nombre:string,anio:int,inicio:string,fin:string,fin_anterior:?string,se_repite:bool}>
   */
  public static function cursos_de_cursada(int $anio, array $fechas): array {
    global $wpdb;
    $nombres = array_column($wpdb->get_results("SELECT id, nombre FROM {$wpdb->prefix}conducta_cursos", ARRAY_A) ?: [], 'nombre', 'id');
    $out = [];
    foreach ($fechas[$anio] ?? [] as $id => $f) {
      $antes = [];
      $despues = false;
      foreach ($fechas as $otro => $de_ese) {
        if (!isset($de_ese[$id])) continue;
        if ($otro < $anio) $antes[] = $de_ese[$id]['fin'];
        if ($otro > $anio) $despues = true;
      }
      $out[] = ['id' => $id, 'nombre' => (string) ($nombres[$id] ?? ''), 'anio' => $anio] + $f
        + ['fin_anterior' => $antes ? max($antes) : null, 'se_repite' => $despues];
    }
    return $out;
  }

  /**
   * Cada lista de asistencia activa con su curso y el año de su cursada (null si no cae en ninguna), según curso y fecha.
   * Vale el curso guardado en la lista si tiene cursada en esa fecha (p. ej. clases de CAPS dadas en el grupo Mu). Si no
   * (curso ya eliminado o equivocado), el del grupo, que es el que muestran Reportes y Mis asistencias.
   * Listas sin curso (simulacros): curso 0 y año calendario.
   * @return array<int,array{id:int,fecha:string,grupo_id:int,curso_id:int,curso:string,anio:?int}>
   */
  public static function listas(array $fechas): array {
    $anio_de = function (int $curso, string $fecha) use ($fechas): ?int {
      foreach ($fechas as $anio => $c) {
        if (isset($c[$curso]) && $fecha >= $c[$curso]['inicio'] && $fecha <= $c[$curso]['fin']) return $anio;
      }
      return null;
    };
    $becas = self::cursos_becas();
    $out = NC_Rest_Asistencia::listas_con_curso();
    foreach ($out as &$l) {
      $g = $l['guardado'];
      unset($l['guardado']);
      if ($g['curso_id'] && ($anio = $anio_de($g['curso_id'], $l['fecha'])) !== null) {
        $l = $g + $l + ['anio' => $anio];
        continue;
      }
      if (!$l['curso_id']) {
        $l['anio'] = (int) substr($l['fecha'], 0, 4);
        continue;
      }
      $l['anio'] = $anio_de($l['curso_id'], $l['fecha']);
      if ($l['anio'] !== null || !isset($becas[$l['curso_id']])) continue;
      // BECAS Ext y BECAS Int comparten grupos, que apuntan a uno solo: la fecha dice de cuál es la lista.
      foreach ($becas as $id => $nombre) {
        if (($anio = $anio_de($id, $l['fecha'])) !== null) {
          $l = ['curso_id' => $id, 'curso' => $nombre, 'anio' => $anio] + $l;
          break;
        }
      }
    }
    unset($l);
    return $out;
  }

  /** BECAS Ext y BECAS Int: id => nombre. */
  public static function cursos_becas(): array {
    global $wpdb;
    return array_column($wpdb->get_results("SELECT id, nombre FROM {$wpdb->prefix}conducta_cursos WHERE nombre LIKE 'BECAS%' ORDER BY id", ARRAY_A) ?: [], 'nombre', 'id');
  }

  /** Condición SQL: `s` es una de esas listas de asistencia (ver listas()). */
  public static function sql_listas(array $listas): string {
    return $listas ? 's.id IN (' . implode(',', array_map('intval', array_column($listas, 'id'))) . ')' : '1=0';
  }

  /** Condición SQL: la lista de asistencia `s` pertenece a la cursada de ese año. */
  public static function sql_lista_de_cursada(int $anio, ?array $listas = null): string {
    $listas = $listas ?? self::listas(self::todas_las_fechas());
    return self::sql_listas(array_filter($listas, fn($l) => $l['anio'] === $anio));
  }

  /** Al eliminar un curso se van también sus fechas de cursada. */
  public static function borrar_curso(int $curso_id): void {
    global $wpdb;
    if ($c = self::tabla_cursadas()) $wpdb->delete($c['t'], [$c['curso'] => $curso_id], ['%d']);
    self::$por_curso = null;
  }

  private static function fecha_valida(string $f): bool {
    $d = DateTime::createFromFormat('!Y-m-d', $f);
    return $d && $d->format('Y-m-d') === $f;
  }

  /** Body: {cursos:[{curso_id, inicio, fin}]}. Solo cambia los cursos enviados; las dos fechas vacías borran la cursada. */
  public static function guardar_cursadas(WP_REST_Request $req) {
    global $wpdb;
    $c = self::tabla_cursadas();
    if (!$c) return self::sin_tabla_cursadas();
    $err = fn(string $m) => new WP_Error('nc_error', $m, ['status' => 400]);
    $anio = (int) $req['anio'];
    $fechas = self::fechas_cursadas($c);
    $ultimo = max(array_merge([self::ANIO], array_keys($fechas)));
    if ($anio < self::PRIMERA_CURSADA || $anio > $ultimo + 1) return $err('Año de cursada inválido.');
    $p = $req->get_json_params();
    $filas = is_array($p) && is_array($p['cursos'] ?? null) ? $p['cursos'] : [];
    if (!$filas) return $err('No hay fechas para guardar.');

    $nombres = [];
    foreach ($wpdb->get_results("SELECT id, nombre FROM {$wpdb->prefix}conducta_cursos", ARRAY_A) ?: [] as $cu) $nombres[(int) $cu['id']] = $cu['nombre'];
    $cambios = [];
    foreach ($filas as $f) {
      $id = is_array($f) ? (int) ($f['curso_id'] ?? 0) : 0;
      if (!isset($nombres[$id])) return $err('Curso inexistente.');
      $n = $nombres[$id];
      $ini = is_string($f['inicio'] ?? null) ? trim($f['inicio']) : '';
      $fin = is_string($f['fin'] ?? null) ? trim($f['fin']) : '';
      if ($ini === '' && $fin === '') { $cambios[$id] = null; continue; }
      if ($ini === '' || $fin === '') return $err("$n: faltan completar las dos fechas.");
      if (!self::fecha_valida($ini) || !self::fecha_valida($fin)) return $err("$n: fecha inválida.");
      if ($fin < $ini) return $err("$n: la fecha de fin es anterior a la de inicio.");
      if ((int) substr($ini, 0, 4) < $anio - 1 || (int) substr($fin, 0, 4) > $anio + 1) return $err("$n: las fechas no corresponden a la cursada $anio.");
      foreach ($fechas as $otro => $de_ese) {
        if ($otro === $anio || !isset($de_ese[$id])) continue;
        if ($ini <= $de_ese[$id]['fin'] && $fin >= $de_ese[$id]['inicio']) return $err("$n: se superpone con su cursada $otro.");
      }
      $cambios[$id] = [$ini, $fin];
    }

    $wpdb->query('START TRANSACTION');
    foreach ($cambios as $id => $par) {
      $donde = [$c['anio'] => $anio, $c['curso'] => $id];
      if ($par === null) $ok = $wpdb->delete($c['t'], $donde, ['%d', '%d']);
      else {
        $datos = [$c['inicio'] => $par[0], $c['fin'] => $par[1]];
        $existe = (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM {$c['t']} WHERE {$c['anio']}=%d AND {$c['curso']}=%d", $anio, $id));
        $ok = $existe
          ? $wpdb->update($c['t'], $datos, $donde, ['%s', '%s'], ['%d', '%d'])
          : $wpdb->insert($c['t'], $donde + $datos, ['%d', '%d', '%s', '%s']);
      }
      if ($ok === false) {
        $wpdb->query('ROLLBACK');
        return new WP_Error('nc_db_error', 'No se pudieron guardar las fechas.', ['status' => 500]);
      }
    }
    $wpdb->query('COMMIT');
    self::$por_curso = null;
    NC_Cierre::sincronizar();
    return self::get_cursadas();
  }
}
