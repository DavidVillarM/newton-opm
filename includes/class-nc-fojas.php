<?php
if (!defined('ABSPATH')) exit;

/**
 * Fojas: el registro de cada alumno en cada cursada ("foja 2026"), con su curso, carrera, grupos con fechas y asistencia,
 * y los nombres escritos como eran. Una foja por alumno y por año.
 *
 * Por ahora solo hay fojas en borrador: se crean con el botón de Administrador > Año de cursada, se pueden volver a
 * calcular y no modifican alumnos, cursos, grupos ni asistencias. El cierre de la cursada se agrega después.
 * Solo para 2026: desde 2027 las fojas se generan solas al terminar cada curso (ver NC_Cierre).
 *
 * Tablas propias, que se crean la primera vez que se usa el botón: conducta_fojas y conducta_foja_grupos.
 */
class NC_Fojas {

  /** Con menos listas que estas en un grupo que no es el suyo, pudo haber ido como invitado. */
  const MIN_LISTAS = 5;
  const POR_PAGINA = 25;
  const MOTIVOS = ['pocas_listas', 'sin_grupo', 'sin_asistencia'];

  public static function register_routes(string $ns): void {
    $ruta = function (string $path, string $metodo, string $fn) use ($ns) {
      register_rest_route($ns, $path, [
        'methods' => $metodo, 'callback' => [__CLASS__, $fn], 'permission_callback' => [__CLASS__, 'can_manage'],
      ]);
    };
    $ruta('/fojas/(?P<anio>\d{4})', 'GET', 'listar');
    $ruta('/fojas/(?P<anio>\d{4})/crear', 'POST', 'crear');
    $ruta('/fojas/(?P<anio>\d{4})/revisar', 'POST', 'revisar_varias');
    $ruta('/fojas/(?P<anio>\d{4})/alumno/(?P<foja>\d+)', 'POST', 'revisar');
  }

  public static function can_manage(): bool {
    return NC_Roles::user_is_admin();
  }

  private static function t(string $n): string {
    global $wpdb;
    return $wpdb->prefix . 'conducta_' . $n;
  }

  private static function err(string $m, int $status = 400): WP_Error {
    return new WP_Error('nc_error', $m, ['status' => $status]);
  }

  private static function hay_tablas(): bool {
    global $wpdb;
    return $wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like(self::t('foja_grupos')))) === self::t('foja_grupos');
  }

  private static function crear_tablas(): void {
    global $wpdb;
    $charset = $wpdb->get_charset_collate();
    $wpdb->query("CREATE TABLE IF NOT EXISTS " . self::t('fojas') . " (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      alumno_id BIGINT UNSIGNED NOT NULL,
      anio SMALLINT UNSIGNED NOT NULL,
      estado VARCHAR(20) NOT NULL DEFAULT 'borrador',
      ci VARCHAR(30) NOT NULL DEFAULT '',
      nombres VARCHAR(191) NOT NULL DEFAULT '',
      apellidos VARCHAR(191) NOT NULL DEFAULT '',
      alumno_activo TINYINT(1) NOT NULL DEFAULT 1,
      curso_id BIGINT UNSIGNED NULL,
      curso_nombre VARCHAR(191) NULL,
      facultad_id BIGINT UNSIGNED NULL,
      facultad_nombre VARCHAR(191) NULL,
      carrera_id BIGINT UNSIGNED NULL,
      carrera_nombre VARCHAR(191) NULL,
      subgrupo VARCHAR(20) NULL,
      clases INT UNSIGNED NOT NULL DEFAULT 0,
      presentes INT UNSIGNED NOT NULL DEFAULT 0,
      sin_grupo TINYINT(1) NOT NULL DEFAULT 0,
      sin_asistencia TINYINT(1) NOT NULL DEFAULT 0,
      decision VARCHAR(10) NULL,
      revisado_por BIGINT UNSIGNED NULL,
      revisado_at DATETIME NULL,
      calculada_at DATETIME NOT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY alumno_anio (alumno_id, anio),
      KEY anio (anio)
    ) $charset");
    $wpdb->query("CREATE TABLE IF NOT EXISTS " . self::t('foja_grupos') . " (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      foja_id BIGINT UNSIGNED NOT NULL,
      grupo_id BIGINT UNSIGNED NOT NULL,
      grupo_nombre VARCHAR(191) NOT NULL DEFAULT '',
      curso_id BIGINT UNSIGNED NULL,
      curso_nombre VARCHAR(191) NULL,
      desde DATE NULL,
      hasta DATE NULL,
      listas INT UNSIGNED NOT NULL DEFAULT 0,
      presentes INT UNSIGNED NOT NULL DEFAULT 0,
      actual TINYINT(1) NOT NULL DEFAULT 0,
      manual TINYINT(1) NOT NULL DEFAULT 0,
      dudoso TINYINT(1) NOT NULL DEFAULT 0,
      decision VARCHAR(10) NULL,
      PRIMARY KEY (id),
      UNIQUE KEY foja_grupo (foja_id, grupo_id)
    ) $charset");
  }

  /** Condición SQL sobre la foja `f`: tiene ese motivo de revisión y nadie lo resolvió todavía. */
  private static function sql_pendiente(string $motivo): string {
    $base = "COALESCE(f.decision,'')<>'excluida'";
    if ($motivo === 'pocas_listas') {
      return "($base AND EXISTS (SELECT 1 FROM " . self::t('foja_grupos') . " d WHERE d.foja_id=f.id AND d.dudoso=1 AND d.decision IS NULL))";
    }
    return "(f.$motivo=1 AND f.decision IS NULL)";
  }

  private static function sql_pendientes(): string {
    return '(' . implode(' OR ', array_map([__CLASS__, 'sql_pendiente'], self::MOTIVOS)) . ')';
  }

  // ---------------- Cálculo ----------------

  /** Listas de asistencia con curso que no caen dentro de ninguna cursada: faltan fechas o están mal. */
  private static function listas_sin_cursada(array $fechas): array {
    $out = [];
    foreach (NC_Calendario::listas($fechas) as $l) { // vienen por fecha
      if ($l['anio'] !== null) continue;
      $c = &$out[$l['curso_id']];
      $c = ['curso' => $l['curso'], 'listas' => ($c['listas'] ?? 0) + 1, 'desde' => $c['desde'] ?? $l['fecha'], 'hasta' => $l['fecha']];
      unset($c);
    }
    return array_values($out);
  }

  /** Fojas de esa cursada según los datos de hoy. Solo lee. alumno_id => [columnas de la foja, 'grupos' => grupo_id => columnas] */
  private static function calcular(int $anio, array $fechas): array {
    global $wpdb;
    $al = self::t('alumnos');
    $primera = min(array_keys($fechas)) === $anio;
    $nombres = fn(string $tabla) => array_column($wpdb->get_results("SELECT id, nombre FROM $tabla", ARRAY_A) ?: [], 'nombre', 'id');
    $cursos = $nombres(self::t('cursos'));
    $facultades = $nombres(self::t('facultades'));
    $carreras = $nombres(self::t('carreras'));
    $grupos = [];
    foreach ($wpdb->get_results("SELECT id, nombre, curso_id FROM " . NC_DB::table_grupos(), ARRAY_A) ?: [] as $g) {
      $grupos[(int) $g['id']] = ['curso_id' => NC_Rest_Asistencia::curso_de_grupo((string) $g['nombre'], (int) $g['curso_id'])] + $g;
    }
    $becas = NC_Calendario::cursos_becas();
    $con_fechas = []; // cursos con cursada en algún año
    foreach ($fechas as $de_ese) $con_fechas += $de_ese;

    $listas = NC_Calendario::listas($fechas);
    $anotados = NC_Rest_Asistencia::anotados_en_cursadas(NC_Calendario::cursos_de_cursada($anio, $fechas), $listas);

    // Asistencia de la cursada, por alumno, grupo y curso. Las listas sin curso son simulacros: cuentan para el
    // promedio, pero no dicen a qué grupo pertenecía el alumno.
    $por_curso = [];
    foreach ($listas as $l) if ($l['anio'] === $anio) $por_curso[$l['curso_id']][] = $l;
    $por_alumno = [];
    foreach ($por_curso as $cid => $suyas) {
      $grupo = $cid ? 'COALESCE(s.grupo_id, s.aula_id, 0)' : '0';
      $marcas = $wpdb->get_results(
        "SELECT i.alumno_id, $grupo AS grupo_id, MIN(s.fecha) AS desde, MAX(s.fecha) AS hasta, COUNT(*) AS listas,
                COALESCE(SUM(COALESCE(m.asistio, i.asistio)),0) AS presentes
         FROM " . self::t('asistencia_items') . " i
         INNER JOIN " . self::t('asistencias') . " s ON s.id=i.asistencia_id
         LEFT JOIN " . self::t('asistencia_modificaciones') . " m ON m.asistencia_id=i.asistencia_id AND m.asistencia_item_id=i.id
         WHERE " . NC_Calendario::sql_listas($suyas) . "
         GROUP BY 1, 2", ARRAY_A
      );
      if ($marcas === null || $wpdb->last_error) return [];
      foreach ($marcas as $m) $por_alumno[(int) $m['alumno_id']][] = $m + ['curso_id' => $cid];
    }

    $ids = $anotados + $por_alumno;
    if ($primera) {
      // En la primera cursada entra también todo alumno activo que no esté anotado en una posterior.
      $despues = [];
      foreach (array_keys($fechas) as $otro) {
        if ($otro > $anio) $despues += NC_Rest_Asistencia::anotados_en_cursadas(NC_Calendario::cursos_de_cursada($otro, $fechas), $listas);
      }
      foreach ($wpdb->get_col($wpdb->prepare("SELECT id FROM $al WHERE activo=1 AND created_at < %s", ($anio + 1) . '-01-01')) ?: [] as $id) {
        if (!isset($despues[(int) $id])) $ids[(int) $id] = true;
      }
    }
    if (!$ids) return [];

    $alumnos = [];
    foreach ($wpdb->get_results("SELECT * FROM $al WHERE id IN (" . implode(',', array_keys($ids)) . ")", ARRAY_A) ?: [] as $a) $alumnos[(int) $a['id']] = $a;
    $extra = []; // grupos adicionales de hoy
    foreach ($wpdb->get_results("SELECT alumno_id, aula_id FROM " . self::t('alumno_aulas') . " WHERE activo=1", ARRAY_A) ?: [] as $r) $extra[(int) $r['alumno_id']][] = (int) $r['aula_id'];

    $hoy_es = current_time('Y-m-d');
    $out = [];
    foreach (array_keys($ids) as $id) {
      $a = $alumnos[$id] ?? ['ci' => '', 'nombres' => '', 'apellidos' => "Alumno eliminado (#$id)", 'activo' => 0];
      $suyos = $anotados[$id] ?? [];
      $clases = $presentes = $sin_curso = 0;
      $listas_curso = [];
      $gs = [];
      foreach ($por_alumno[$id] ?? [] as $m) {
        $clases += (int) $m['listas'];
        $presentes += (int) $m['presentes'];
        $cid = (int) $m['curso_id'];
        if (!$cid) { $sin_curso++; continue; }
        $listas_curso[$cid] = ($listas_curso[$cid] ?? 0) + (int) $m['listas'];
        $gid = (int) $m['grupo_id'];
        if (!$gid) continue;
        $g = $gs[$gid] ?? ['desde' => $m['desde'], 'hasta' => $m['hasta'], 'listas' => 0, 'presentes' => 0, 'cursos' => []];
        $g['desde'] = min($g['desde'], $m['desde']);
        $g['hasta'] = max($g['hasta'], $m['hasta']);
        $g['listas'] += (int) $m['listas'];
        $g['presentes'] += (int) $m['presentes'];
        $g['cursos'][$cid] = ($g['cursos'][$cid] ?? 0) + (int) $m['listas'];
        $gs[$gid] = $g;
      }

      // Grupos que tiene hoy: son de esta cursada si tienen asistencia en ella o si su curso es de esta cursada.
      $hoy = array_unique(array_filter(array_merge([(int) ($a['grupo_id'] ?? 0) ?: (int) ($a['aula_id'] ?? 0)], $extra[$id] ?? [])));
      foreach ($hoy as $gid) {
        if (!isset($grupos[$gid])) continue;
        $gc = (int) $grupos[$gid]['curso_id'];
        if (isset($becas[$gc])) $gc = array_key_first(array_intersect_key($suyos, $becas)) ?? $gc; // comparten grupos
        $es_de_esta = isset($gs[$gid]) || isset($suyos[$gc]) || ($primera && (!$gc || !isset($con_fechas[$gc]) || isset($fechas[$anio][$gc])));
        if (!$es_de_esta) continue;
        $gs[$gid] = ($gs[$gid] ?? ['desde' => null, 'hasta' => null, 'listas' => 0, 'presentes' => 0, 'cursos' => $gc ? [$gc => 0] : []]) + ['actual' => 1];
      }

      arsort($listas_curso);
      $actual = (int) ($a['curso_id'] ?? 0);
      $curso = isset($suyos[$actual]) || ($primera && $actual && !isset($con_fechas[$actual])) ? $actual : null;
      $curso = $curso ?? array_key_first($listas_curso) ?? array_key_first($suyos);
      if (!$curso && $anio === 2026 && $sin_curso) $curso = array_search('CEA', $cursos, true) ?: null; // los simulacros de 2026 son de CEA

      $filas = [];
      foreach ($gs as $gid => $g) {
        arsort($g['cursos']);
        $gc = array_key_first($g['cursos']);
        $filas[$gid] = [
          'grupo_id' => $gid, 'grupo_nombre' => (string) ($grupos[$gid]['nombre'] ?? "Grupo eliminado (#$gid)"),
          'curso_id' => $gc, 'curso_nombre' => $gc ? ($cursos[$gc] ?? null) : null,
          'desde' => $g['desde'], 'hasta' => $g['hasta'], 'listas' => $g['listas'], 'presentes' => $g['presentes'],
          'actual' => $g['actual'] ?? 0, 'manual' => 0,
          'dudoso' => empty($g['actual']) && $g['listas'] < self::MIN_LISTAS ? 1 : 0,
        ];
      }
      $fac = (int) ($a['facultad_id'] ?? 0) ?: null;
      $car = (int) ($a['carrera_id'] ?? 0) ?: null;
      $out[$id] = [
        'ci' => (string) $a['ci'], 'nombres' => (string) $a['nombres'], 'apellidos' => (string) $a['apellidos'],
        'alumno_activo' => (int) $a['activo'],
        'curso_id' => $curso ?: null, 'curso_nombre' => $curso ? ($cursos[$curso] ?? null) : null,
        'facultad_id' => $fac, 'facultad_nombre' => $fac ? ($facultades[$fac] ?? null) : null,
        'carrera_id' => $car, 'carrera_nombre' => $car ? ($carreras[$car] ?? null) : null,
        'subgrupo' => ($a['subgrupo'] ?? '') ?: null,
        'clases' => $clases, 'presentes' => $presentes, 'sin_asistencia' => $clases || ($curso && ($fechas[$anio][$curso]['inicio'] ?? '') > $hoy_es) ? 0 : 1, // antes de empezar el curso es lo normal
        'grupos' => $filas,
      ];
    }
    return $out;
  }

  // ---------------- Rutas ----------------

  /** Crea o vuelve a calcular las fojas en borrador de esa cursada. Conserva lo ya revisado y los grupos agregados a mano. */
  public static function crear(WP_REST_Request $req) {
    global $wpdb;
    $anio = (int) $req['anio'];
    $fechas = NC_Calendario::todas_las_fechas();
    if (empty($fechas[$anio])) return self::err("La cursada $anio no tiene fechas cargadas.");
    if ($anio >= NC_Cierre::ANIO) return self::err("Las fojas $anio se generan solas, curso por curso, al día siguiente de su fin.");
    self::crear_tablas();
    if (!self::hay_tablas()) return self::err('No se pudieron crear las tablas de fojas.', 500);
    $t = self::t('fojas');
    $tg = self::t('foja_grupos');
    if ($wpdb->get_var($wpdb->prepare("SELECT 1 FROM $t WHERE anio=%d AND estado<>'borrador' LIMIT 1", $anio))) {
      return self::err("Las fojas $anio ya están cerradas.", 409);
    }
    $nuevas = self::calcular($anio, $fechas);
    if (!$nuevas) return self::err($wpdb->last_error ? 'No se pudo leer la asistencia.' : "No hay alumnos en la cursada $anio.", $wpdb->last_error ? 500 : 400);

    $viejas = [];
    foreach ($wpdb->get_results($wpdb->prepare("SELECT id, alumno_id, decision FROM $t WHERE anio=%d", $anio), ARRAY_A) ?: [] as $f) $viejas[(int) $f['alumno_id']] = $f + ['grupos' => []];
    foreach ($wpdb->get_results($wpdb->prepare("SELECT f.alumno_id, g.* FROM $tg g INNER JOIN $t f ON f.id=g.foja_id WHERE f.anio=%d", $anio), ARRAY_A) ?: [] as $g) {
      $viejas[(int) $g['alumno_id']]['grupos'][(int) $g['grupo_id']] = $g;
    }

    $ahora = current_time('mysql');
    $ok = $wpdb->query('START TRANSACTION') !== false;
    foreach ($nuevas as $alumno_id => $f) {
      if (!$ok) break;
      $grupos = $f['grupos'];
      unset($f['grupos']);
      $antes = $viejas[$alumno_id] ?? null;
      foreach ($antes['grupos'] ?? [] as $gid => $g) {
        if (isset($grupos[$gid])) $grupos[$gid]['decision'] = $g['decision'];
        elseif ((int) $g['manual']) $grupos[$gid] = array_diff_key($g, array_flip(['id', 'foja_id', 'alumno_id']));
      }
      $f['calculada_at'] = $ahora;
      if ($antes) {
        $foja_id = (int) $antes['id'];
        $ok = $wpdb->update($t, $f, ['id' => $foja_id]) !== false
          && $wpdb->delete($tg, ['foja_id' => $foja_id]) !== false;
        unset($viejas[$alumno_id]);
      } else {
        $ok = $wpdb->insert($t, $f + ['alumno_id' => $alumno_id, 'anio' => $anio]) !== false;
        $foja_id = (int) $wpdb->insert_id;
      }
      foreach ($grupos as $g) $ok = $ok && $wpdb->insert($tg, $g + ['foja_id' => $foja_id]) !== false;
    }
    foreach ($viejas as $f) { // ya no son de esta cursada
      $ok = $ok && $wpdb->delete($tg, ['foja_id' => (int) $f['id']]) !== false && $wpdb->delete($t, ['id' => (int) $f['id']]) !== false;
    }
    $ok = $ok && self::marcar_sin_grupo($wpdb->prepare('f.anio=%d', $anio));
    if (!$ok) {
      $wpdb->query('ROLLBACK');
      return self::err('No se pudieron guardar las fojas. No cambió nada.', 500);
    }
    $wpdb->query('COMMIT');
    return self::listar($req);
  }

  /** ?ver=pendientes|todas|pocas_listas|sin_grupo|sin_asistencia|excluidas & buscar & pagina */
  public static function listar(WP_REST_Request $req) {
    global $wpdb;
    $anio = (int) $req['anio'];
    $fechas = NC_Calendario::todas_las_fechas();
    $res = ['anio' => $anio, 'creadas' => false, 'min_listas' => self::MIN_LISTAS, 'sin_cursada' => self::listas_sin_cursada($fechas)];
    $t = self::t('fojas');
    if (!self::hay_tablas() || !$wpdb->get_var($wpdb->prepare("SELECT 1 FROM $t WHERE anio=%d LIMIT 1", $anio))) {
      return new WP_REST_Response($res, 200);
    }
    $cuenta = [];
    foreach (self::MOTIVOS as $m) $cuenta[] = 'SUM(' . self::sql_pendiente($m) . ") AS $m";
    $r = $wpdb->get_row($wpdb->prepare(
      "SELECT COUNT(*) AS todas, SUM(" . self::sql_pendientes() . ") AS pendientes, SUM(COALESCE(f.decision,'')='excluida') AS excluidas,
              SUM(f.alumno_activo=0) AS inactivos, SUM(f.clases) AS clases, MAX(f.calculada_at) AS calculada, " . implode(', ', $cuenta) . "
       FROM $t f WHERE f.anio=%d", $anio
    ), ARRAY_A);
    $calculada = $r['calculada'];
    unset($r['calculada']);

    $ver = (string) $req->get_param('ver') ?: 'pendientes';
    [$where, $params] = self::filtro($anio, $ver, (string) $req->get_param('buscar'));
    $total = (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $t f WHERE $where", $params));
    $paginas = max(1, (int) ceil($total / self::POR_PAGINA));
    $pagina = min($paginas, max(1, (int) $req->get_param('pagina')));
    $fojas = $wpdb->get_results($wpdb->prepare(
      "SELECT f.* FROM $t f WHERE $where ORDER BY f.apellidos, f.nombres, f.id LIMIT %d OFFSET %d",
      array_merge($params, [self::POR_PAGINA, ($pagina - 1) * self::POR_PAGINA])
    ), ARRAY_A) ?: [];
    $grupos = [];
    if ($fojas) {
      $ids = implode(',', array_map('intval', array_column($fojas, 'id')));
      foreach ($wpdb->get_results("SELECT * FROM " . self::t('foja_grupos') . " WHERE foja_id IN ($ids) ORDER BY desde IS NULL, desde, id", ARRAY_A) ?: [] as $g) {
        $grupos[(int) $g['foja_id']][] = [
          'grupo_id' => (int) $g['grupo_id'], 'grupo' => $g['grupo_nombre'], 'curso' => $g['curso_nombre'],
          'desde' => $g['desde'], 'hasta' => $g['hasta'], 'listas' => (int) $g['listas'], 'presentes' => (int) $g['presentes'],
          'manual' => (int) $g['manual'], 'dudoso' => (int) $g['dudoso'], 'decision' => $g['decision'],
        ];
      }
    }
    $items = array_map(fn($f) => [
      'id' => (int) $f['id'], 'alumno_id' => (int) $f['alumno_id'], 'ci' => $f['ci'], 'nombres' => $f['nombres'], 'apellidos' => $f['apellidos'],
      'activo' => (int) $f['alumno_activo'], 'curso' => $f['curso_nombre'], 'carrera' => $f['carrera_nombre'], 'facultad' => $f['facultad_nombre'],
      'subgrupo' => $f['subgrupo'], 'clases' => (int) $f['clases'], 'presentes' => (int) $f['presentes'],
      'sin_grupo' => (int) $f['sin_grupo'], 'sin_asistencia' => (int) $f['sin_asistencia'], 'decision' => $f['decision'],
      'grupos' => $grupos[(int) $f['id']] ?? [],
    ], $fojas);
    return new WP_REST_Response(['creadas' => true, 'calculada' => $calculada, 'resumen' => array_map('intval', $r),
      'ver' => $ver, 'total' => $total, 'pagina' => $pagina, 'paginas' => $paginas, 'items' => $items] + $res, 200);
  }

  /** @return array{0:string,1:array} condición sobre `f` y sus parámetros */
  private static function filtro(int $anio, string $ver, string $buscar): array {
    global $wpdb;
    $where = 'f.anio=%d';
    $params = [$anio];
    if (in_array($ver, self::MOTIVOS, true)) $where .= ' AND ' . self::sql_pendiente($ver);
    elseif ($ver === 'excluidas') $where .= " AND f.decision='excluida'";
    elseif ($ver !== 'todas') $where .= ' AND ' . self::sql_pendientes();
    $buscar = trim(sanitize_text_field($buscar));
    if ($buscar !== '') {
      $like = '%' . $wpdb->esc_like($buscar) . '%';
      $where .= " AND (f.ci LIKE %s OR CONCAT(f.nombres,' ',f.apellidos) LIKE %s OR CONCAT(f.apellidos,' ',f.nombres) LIKE %s)";
      array_push($params, $like, $like, $like);
    }
    return [$where, $params];
  }

  /**
   * Resuelve una foja. Body: {decision: incluida|excluida|null} para la foja, {grupo_id, decision: si|no|null} para un grupo
   * dudoso, {agregar_grupo_id} para sumar un grupo a mano o {quitar_grupo_id} para sacarlo.
   */
  public static function revisar(WP_REST_Request $req) {
    global $wpdb;
    if (!self::hay_tablas()) return self::err('Foja no encontrada.', 404);
    $t = self::t('fojas');
    $tg = self::t('foja_grupos');
    $foja = $wpdb->get_row($wpdb->prepare("SELECT id, estado FROM $t WHERE id=%d AND anio=%d", (int) $req['foja'], (int) $req['anio']), ARRAY_A);
    if (!$foja) return self::err('Foja no encontrada.', 404);
    if ($foja['estado'] !== 'borrador') return self::err('La foja está cerrada.', 409);
    $id = (int) $foja['id'];
    $p = $req->get_json_params() ?: [];
    $d = $p['decision'] ?? null;

    if (!empty($p['agregar_grupo_id'])) {
      $g = $wpdb->get_row($wpdb->prepare(
        "SELECT g.id, g.nombre, g.curso_id, c.nombre AS curso FROM " . NC_DB::table_grupos() . " g LEFT JOIN " . self::t('cursos') . " c ON c.id=g.curso_id WHERE g.id=%d",
        (int) $p['agregar_grupo_id']
      ), ARRAY_A);
      if (!$g) return self::err('Grupo no encontrado.', 404);
      if ($wpdb->get_var($wpdb->prepare("SELECT 1 FROM $tg WHERE foja_id=%d AND grupo_id=%d", $id, $g['id']))) return self::err('La foja ya tiene ese grupo.');
      $ok = $wpdb->insert($tg, ['foja_id' => $id, 'grupo_id' => (int) $g['id'], 'grupo_nombre' => $g['nombre'], 'curso_id' => $g['curso_id'], 'curso_nombre' => $g['curso'], 'manual' => 1]) !== false;
    } elseif (!empty($p['quitar_grupo_id'])) {
      $ok = (bool) $wpdb->delete($tg, ['foja_id' => $id, 'grupo_id' => (int) $p['quitar_grupo_id'], 'manual' => 1]);
    } elseif (!empty($p['grupo_id'])) {
      if (!in_array($d, ['si', 'no', null], true)) return self::err('Decisión inválida.');
      $ok = $wpdb->update($tg, ['decision' => $d], ['foja_id' => $id, 'grupo_id' => (int) $p['grupo_id'], 'dudoso' => 1]) !== false;
    } else {
      if (!in_array($d, ['incluida', 'excluida', null], true)) return self::err('Decisión inválida.');
      $ok = $wpdb->update($t, ['decision' => $d], ['id' => $id]) !== false;
    }
    if (!$ok) return self::err('No se pudo guardar.', 500);
    self::marcar_sin_grupo("f.id=$id");
    self::firmar("id=$id");
    return self::listar($req);
  }

  /** Resuelve de una vez los pendientes de un motivo. Body: {motivo, buscar, decision}. No toca lo ya resuelto. */
  public static function revisar_varias(WP_REST_Request $req) {
    global $wpdb;
    if (!self::hay_tablas()) return self::err('No hay fojas.', 404);
    $p = $req->get_json_params() ?: [];
    $motivo = (string) ($p['motivo'] ?? '');
    $d = $p['decision'] ?? null;
    if (!in_array($motivo, self::MOTIVOS, true)) return self::err('Motivo inválido.');
    if (!in_array($d, $motivo === 'pocas_listas' ? ['si', 'no'] : ['incluida', 'excluida'], true)) return self::err('Decisión inválida.');
    $t = self::t('fojas');
    [$where, $params] = self::filtro((int) $req['anio'], $motivo, (string) ($p['buscar'] ?? ''));
    $ids = $wpdb->get_col($wpdb->prepare("SELECT f.id FROM $t f WHERE f.estado='borrador' AND $where", $params)) ?: [];
    if ($ids) {
      $in = implode(',', array_map('intval', $ids));
      $ok = $motivo === 'pocas_listas'
        ? $wpdb->query($wpdb->prepare("UPDATE " . self::t('foja_grupos') . " SET decision=%s WHERE dudoso=1 AND decision IS NULL AND foja_id IN ($in)", $d))
        : $wpdb->query($wpdb->prepare("UPDATE $t SET decision=%s WHERE decision IS NULL AND id IN ($in)", $d));
      if ($ok === false) return self::err('No se pudo guardar.', 500);
      self::marcar_sin_grupo("f.id IN ($in)");
      self::firmar("id IN ($in)");
    }
    return self::listar($req);
  }

  /** Sin grupo: no tiene ninguno, o en todos se decidió que fue como invitado. */
  private static function marcar_sin_grupo(string $where): bool {
    global $wpdb;
    return $wpdb->query("UPDATE " . self::t('fojas') . " f SET f.sin_grupo=NOT EXISTS (
      SELECT 1 FROM " . self::t('foja_grupos') . " g WHERE g.foja_id=f.id AND COALESCE(g.decision,'')<>'no') WHERE $where") !== false;
  }

  private static function firmar(string $where): void {
    global $wpdb;
    $wpdb->query($wpdb->prepare("UPDATE " . self::t('fojas') . " SET revisado_por=%d, revisado_at=%s WHERE $where", get_current_user_id(), current_time('mysql')));
  }
}
