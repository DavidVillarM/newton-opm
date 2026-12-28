<?php
if (!defined('ABSPATH')) exit;

/**
 * "Resultados de mi materia": resultados de exámenes publicados desde nw-sys, para docentes.
 *
 * Regla (decisión de dirección): cada docente ve los resultados de TODOS los alumnos que rindieron
 * el examen (de cualquier aula), pero solo en las materias que dicta (tabla conducta_materia_docentes).
 * Los administradores ven todas las materias, y además el resultado general del examen ("Todas las materias").
 *
 * Rutas:
 *   GET /docente/examenes                       exámenes publicados con al menos una de mis materias
 *   GET /docente/examenes/(?P<id>\d+)?materia_id=N
 *        alumnos (puntaje, puesto y respuesta marcada en cada pregunta de la materia), resumen, por aula, análisis de preguntas, temas
 *   GET /docente/examenes/(?P<id>\d+)?materia_id=todas   (solo administradores) lo mismo para el examen completo:
 *        puntaje = total, puesto = puesto general, y además el puntaje de cada alumno en cada materia
 *
 * Además cierra el acceso de no administradores a los datos crudos de exámenes publicados desde
 * nw-sys en las rutas generales de /examenes (ver filtro_rutas_generales).
 */
class NC_Rest_Docente {

  public static function init() {
    add_filter('rest_request_before_callbacks', [__CLASS__, 'filtro_rutas_generales'], 10, 3);
    add_filter('rest_post_dispatch', [__CLASS__, 'filtro_listados_generales'], 10, 3);
  }

  public static function register_routes(string $ns) {
    register_rest_route($ns, '/docente/examenes', [
      [
        'methods'             => WP_REST_Server::READABLE,
        'callback'            => [__CLASS__, 'list_examenes'],
        'permission_callback' => [__CLASS__, 'can_view'],
      ],
    ]);
    register_rest_route($ns, '/docente/examenes/(?P<id>\d+)', [
      [
        'methods'             => WP_REST_Server::READABLE,
        'callback'            => [__CLASS__, 'get_examen'],
        'permission_callback' => [__CLASS__, 'can_view'],
      ],
    ]);
  }

  private static function t(string $name): string {
    global $wpdb;
    return $wpdb->prefix . 'conducta_' . $name;
  }

  private static function err(string $m, int $status = 400) {
    return new WP_Error('nc_docente', $m, ['status' => $status]);
  }

  public static function can_view(): bool {
    if (!is_user_logged_in()) return false;
    return NC_Roles::user_is_admin() || !empty(self::mis_materias());
  }

  /**
   * Materias del usuario actual: [materia_id => nombre]. Administradores: todas las activas.
   */
  public static function mis_materias(?int $user_id = null): array {
    global $wpdb;
    $user_id = $user_id ?: get_current_user_id();
    if (!$user_id) return [];
    if (NC_Roles::user_is_admin($user_id)) {
      $rows = $wpdb->get_results("SELECT id, nombre FROM " . self::t('materias') . " WHERE activo=1", ARRAY_A);
    } else {
      $rows = $wpdb->get_results($wpdb->prepare(
        "SELECT m.id, m.nombre FROM " . self::t('materia_docentes') . " md
         INNER JOIN " . self::t('materias') . " m ON m.id=md.materia_id
         WHERE md.user_id=%d AND md.activo=1 AND m.activo=1",
        $user_id
      ), ARRAY_A);
    }
    $out = [];
    foreach ((array) $rows as $r) $out[(int) $r['id']] = $r['nombre'];
    return $out;
  }

  public static function list_examenes(WP_REST_Request $req) {
    global $wpdb;
    $mias = self::mis_materias();
    if (!$mias) return new WP_REST_Response(['items' => [], 'materias' => []], 200);
    $ids = implode(',', array_map('intval', array_keys($mias)));
    $rows = $wpdb->get_results(
      "SELECT e.id, e.nombre, e.fecha, e.tipo, em.materia_id, em.puntos_maximos, ci.numero AS ciclo_numero, ci.nombre AS ciclo
       FROM " . self::t('examenes') . " e
       INNER JOIN " . self::t('examen_materias') . " em ON em.examen_id=e.id" . NC_Calendario::join_ciclo() . "
       WHERE e.activo=1 AND e.publicado_at IS NOT NULL AND em.materia_id IN ($ids)
       ORDER BY e.fecha DESC, e.id DESC, em.materia_id",
      ARRAY_A
    );
    $ex = [];
    foreach ((array) $rows as $r) {
      $id = (int) $r['id'];
      if (!isset($ex[$id])) {
        $ex[$id] = [
          'id' => $id, 'nombre' => $r['nombre'], 'fecha' => $r['fecha'],
          'ciclo' => $r['ciclo'], 'ciclo_numero' => $r['ciclo'] === null ? null : (int) $r['ciclo_numero'],
          'materias' => [],
        ];
      }
      $ex[$id]['materias'][] = [
        'materia_id' => (int) $r['materia_id'],
        'nombre' => $mias[(int) $r['materia_id']] ?? '',
        'puntos_maximos' => (float) $r['puntos_maximos'],
      ];
    }
    return new WP_REST_Response(['items' => array_values($ex), 'puede_ver_todas' => NC_Roles::user_is_admin()], 200);
  }

  public static function get_examen(WP_REST_Request $req) {
    global $wpdb;
    $examen_id = (int) $req['id'];
    // "Todas las materias": resultado general del examen, solo para administradores.
    $todas = (string) $req->get_param('materia_id') === 'todas';
    $materia_id = $todas ? 0 : (int) $req->get_param('materia_id');
    $mias = self::mis_materias();
    if ($todas) {
      if (!NC_Roles::user_is_admin()) return self::err('Solo los administradores ven todas las materias.', 403);
    } elseif (!isset($mias[$materia_id])) {
      return self::err('No tiene asignada esa materia.', 403);
    }
    $ex = $wpdb->get_row($wpdb->prepare(
      "SELECT e.id, e.nombre, e.fecha, SUM(em.puntos_maximos) AS puntos_maximos FROM " . self::t('examenes') . " e
       INNER JOIN " . self::t('examen_materias') . " em ON em.examen_id=e.id AND (%d=0 OR em.materia_id=%d)
       WHERE e.id=%d AND e.activo=1 AND e.publicado_at IS NOT NULL
       GROUP BY e.id, e.nombre, e.fecha",
      $materia_id, $materia_id, $examen_id
    ), ARRAY_A);
    if (!$ex) return self::err('Examen no encontrado o sin esa materia.', 404);

    // Alumnos: todos los que rindieron (tienen resultado), con su puntaje en la materia (o el total del examen)
    $t_aul = NC_DB::table_grupos();
    $alumnos = $wpdb->get_results($wpdb->prepare(
      "SELECT a.id AS alumno_id, a.apellidos, a.nombres, a.ci, r.aula_id, au.nombre AS aula, r.puesto AS puesto_general,
              " . ($todas ? 'r.total' : 'COALESCE(p.puntaje, 0)') . " AS puntaje
       FROM " . self::t('examen_resultados') . " r
       INNER JOIN " . self::t('alumnos') . " a ON a.id=r.alumno_id
       LEFT JOIN $t_aul au ON au.id=r.aula_id
       LEFT JOIN " . self::t('examen_puntajes') . " p
              ON p.examen_id=r.examen_id AND p.alumno_id=r.alumno_id AND p.materia_id=%d AND p.tema_id IS NULL
       WHERE r.examen_id=%d
       ORDER BY puntaje DESC, " . ($todas ? 'r.puesto, ' : '') . "a.apellidos, a.nombres",
      $materia_id, $examen_id
    ), ARRAY_A) ?: [];
    // Puesto en la materia: empatados comparten puesto (1, 2, 2, 4).
    // En el resultado general vale el puesto guardado (el mismo que ve el alumno en Mi ficha).
    $prev = null; $puesto = 0;
    foreach ($alumnos as $i => &$a) {
      $a['puntaje'] = (float) $a['puntaje'];
      if ($prev === null || $a['puntaje'] < $prev) { $puesto = $i + 1; $prev = $a['puntaje']; }
      $a['puesto'] = ($todas && $a['puesto_general'] !== null) ? (int) $a['puesto_general'] : $puesto;
      $a['alumno_id'] = (int) $a['alumno_id'];
      unset($a['puesto_general']);
    }
    unset($a);
    $materias = $todas ? self::materias_del_examen($examen_id, $alumnos) : [];

    $puntajes = array_column($alumnos, 'puntaje');
    $n = count($puntajes);
    $resumen = [
      'n' => $n,
      'puntos_maximos' => (float) $ex['puntos_maximos'],
      'media' => $n ? round(array_sum($puntajes) / $n, 2) : null,
      'max' => $n ? max($puntajes) : null,
      'min' => $n ? min($puntajes) : null,
    ];
    $por_aula = [];
    foreach ($alumnos as $a) {
      $k = $a['aula'] ?: 'Sin aula';
      $por_aula[$k][] = $a['puntaje'];
    }
    $aulas = [];
    foreach ($por_aula as $k => $v) $aulas[] = ['aula' => $k, 'n' => count($v), 'media' => round(array_sum($v) / count($v), 2)];

    // Preguntas de la materia: clave, tema, estadísticas y elección de cada opción (contada aquí)
    $items = $wpdb->get_results($wpdb->prepare(
      "SELECT id, orden_canonico AS n, materia_id, respuesta_correcta AS clave, anulado, tema, stats
       FROM " . self::t('examen_items') . " WHERE examen_id=%d AND (%d=0 OR materia_id=%d) ORDER BY orden_canonico",
      $examen_id, $materia_id, $materia_id
    ), ARRAY_A) ?: [];
    $conteo = [];
    $marcas = [];
    if ($items) {
      $ids = implode(',', array_map(static function ($i) { return (int) $i['id']; }, $items));
      // Respuesta marcada por cada alumno en cada pregunta de la materia (para la lista por pregunta)
      foreach ((array) $wpdb->get_results(
        "SELECT alumno_id, item_id, respuesta_alumno AS r, es_correcta AS ok
         FROM " . self::t('examen_respuestas') . " WHERE examen_id=" . (int) $examen_id . " AND item_id IN ($ids)",
        ARRAY_A
      ) as $r) {
        $marcas[(int) $r['alumno_id']][(int) $r['item_id']] = [$r['r'], (int) $r['ok']];
      }
      foreach ((array) $wpdb->get_results(
        "SELECT item_id, COALESCE(respuesta_alumno, '-') AS r, COUNT(*) AS c
         FROM " . self::t('examen_respuestas') . " WHERE examen_id=" . (int) $examen_id . " AND item_id IN ($ids)
         GROUP BY item_id, COALESCE(respuesta_alumno, '-')",
        ARRAY_A
      ) as $r) {
        $conteo[(int) $r['item_id']][$r['r']] = (int) $r['c'];
      }
    }
    $item_ids = array_map(static function ($i) { return (int) $i['id']; }, $items);
    $temas = [];
    foreach ($items as &$it) {
      $c = $conteo[(int) $it['id']] ?? [];
      $tot = array_sum($c) ?: 1;
      $stats = $it['stats'] ? json_decode($it['stats'], true) : [];
      $it['opciones'] = [];
      foreach ($c as $op => $k) $it['opciones'][$op] = round($k / $tot, 3);
      $it['aciertos'] = $it['anulado'] ? null : round(($c[$it['clave']] ?? 0) / $tot, 3);
      $it['discriminacion'] = $stats['discriminacion'] ?? null;
      $it['alerta'] = $stats['alerta'] ?? null;
      $it['anulado'] = (int) $it['anulado'] === 1;
      $it['n'] = (int) $it['n'];
      $it['materia_id'] = (int) $it['materia_id'];
      unset($it['stats'], $it['id']);
      if ($it['tema'] && $it['aciertos'] !== null) $temas[$it['tema']][] = $it['aciertos'];
    }
    unset($it);
    // Por alumno, alineado con $items: respuestas = letra marcada (A-H), '-' en blanco, '*' más de una marca;
    // correctas = '1' si la pregunta cuenta como acierto (las anuladas cuentan para todos), '0' si no.
    foreach ($alumnos as &$a) {
      $m = $marcas[$a['alumno_id']] ?? [];
      $resp = ''; $ok = ''; $aciertos = 0; $blancos = 0;
      foreach ($item_ids as $iid) {
        $x = $m[$iid] ?? [null, 0];
        $c = ($x[0] === null || $x[0] === '') ? '-' : strtoupper(substr((string) $x[0], 0, 1));
        $resp .= $c;
        $ok .= $x[1] ? '1' : '0';
        if ($x[1]) $aciertos++;
        elseif ($c === '-') $blancos++;
      }
      $a['respuestas'] = $resp;
      $a['correctas'] = $ok;
      $a['aciertos'] = $aciertos;
      $a['errores'] = count($item_ids) - $aciertos - $blancos;
      $a['blancos'] = $blancos;
    }
    unset($a);

    $temas_out = [];
    foreach ($temas as $tema => $v) $temas_out[] = ['tema' => $tema, 'preguntas' => count($v), 'aciertos' => round(array_sum($v) / count($v), 3)];
    usort($temas_out, static function ($a, $b) { return $a['aciertos'] <=> $b['aciertos']; });

    return new WP_REST_Response([
      'examen' => ['id' => (int) $ex['id'], 'nombre' => $ex['nombre'], 'fecha' => $ex['fecha']],
      'materia' => $todas ? ['id' => 'todas', 'nombre' => 'Todas las materias'] : ['id' => $materia_id, 'nombre' => $mias[$materia_id]],
      'materias' => $materias, // solo en "Todas las materias"
      'resumen' => $resumen,
      'aulas' => $aulas,
      'alumnos' => $alumnos,
      'items' => $items,
      'temas' => $temas_out,
      // Estado de revisión de las preguntas con pedidos de cambio (n => {estado, texto, ...}), ver NC_Revision.
      'revisiones' => (object) (class_exists('NC_Revision') ? (NC_Revision::estados_preguntas([$examen_id])[$examen_id] ?? []) : []),
    ], 200);
  }

  /**
   * Materias del examen en el orden de sus preguntas, con promedio, máximo y mínimo.
   * Agrega a cada alumno 'por_materia' = [materia_id => puntaje].
   */
  private static function materias_del_examen(int $examen_id, array &$alumnos): array {
    global $wpdb;
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT em.materia_id, m.nombre, em.puntos_maximos, MIN(i.orden_canonico) AS primera, COUNT(i.id) AS preguntas
       FROM " . self::t('examen_materias') . " em
       LEFT JOIN " . self::t('materias') . " m ON m.id=em.materia_id
       LEFT JOIN " . self::t('examen_items') . " i ON i.examen_id=em.examen_id AND i.materia_id=em.materia_id
       WHERE em.examen_id=%d
       GROUP BY em.materia_id, m.nombre, em.puntos_maximos
       ORDER BY (MIN(i.orden_canonico) IS NULL), MIN(i.orden_canonico), em.materia_id",
      $examen_id
    ), ARRAY_A) ?: [];
    $puntajes = [];
    foreach ((array) $wpdb->get_results($wpdb->prepare(
      "SELECT alumno_id, materia_id, puntaje FROM " . self::t('examen_puntajes') . "
       WHERE examen_id=%d AND materia_id IS NOT NULL AND tema_id IS NULL",
      $examen_id
    ), ARRAY_A) as $p) {
      $puntajes[(int) $p['alumno_id']][(int) $p['materia_id']] = (float) $p['puntaje'];
    }
    foreach ($alumnos as &$a) {
      $a['por_materia'] = [];
      foreach ($rows as $r) $a['por_materia'][(int) $r['materia_id']] = $puntajes[$a['alumno_id']][(int) $r['materia_id']] ?? 0.0;
    }
    unset($a);
    $out = [];
    foreach ($rows as $r) {
      $mid = (int) $r['materia_id'];
      $v = array_map(static function ($a) use ($mid) { return $a['por_materia'][$mid]; }, $alumnos);
      $out[] = [
        'id' => $mid,
        'nombre' => (string) ($r['nombre'] ?? ''),
        'preguntas' => (int) $r['preguntas'],
        'puntos_maximos' => (float) $r['puntos_maximos'],
        'media' => $v ? round(array_sum($v) / count($v), 2) : null,
        'max' => $v ? max($v) : null,
        'min' => $v ? min($v) : null,
      ];
    }
    return $out;
  }

  /** ¿El examen fue publicado desde nw-sys (tiene origen)? */
  private static function es_publicado_externo(int $examen_id): bool {
    global $wpdb;
    return (bool) $wpdb->get_var($wpdb->prepare(
      "SELECT 1 FROM " . self::t('examenes') . " WHERE id=%d AND origen IS NOT NULL", $examen_id
    ));
  }

  /**
   * Rutas generales /examenes/{id}/... de un examen publicado desde nw-sys: solo administradores.
   * Los docentes usan /docente/examenes, que filtra por sus materias.
   */
  public static function filtro_rutas_generales($response, $handler, WP_REST_Request $req) {
    if ($response instanceof WP_Error || NC_Roles::user_is_admin()) return $response;
    if (preg_match('#^/conducta/v1/examenes/(\d+)(/|$)#', $req->get_route(), $m) && self::es_publicado_externo((int) $m[1])) {
      return self::err('Use "Resultados" para ver los resultados de sus materias.', 403);
    }
    return $response;
  }

  /** Listados generales (/puntajes, /puntajes/historial): sin filas de exámenes publicados desde nw-sys para no administradores. */
  public static function filtro_listados_generales($result, $server, WP_REST_Request $req) {
    $ruta = $req->get_route();
    if (!in_array($ruta, ['/conducta/v1/puntajes', '/conducta/v1/puntajes/historial'], true)) return $result;
    if (!($result instanceof WP_REST_Response) || NC_Roles::user_is_admin()) return $result;
    $data = $result->get_data();
    if (empty($data['items']) || !is_array($data['items'])) return $result;
    global $wpdb;
    $ext = array_flip(array_map('intval', (array) $wpdb->get_col(
      "SELECT id FROM " . self::t('examenes') . " WHERE origen IS NOT NULL"
    )));
    if (!$ext) return $result;
    $data['items'] = array_values(array_filter($data['items'], static function ($r) use ($ext) {
      return !isset($ext[(int) ($r['examen_id'] ?? 0)]);
    }));
    $result->set_data($data);
    return $result;
  }
}
