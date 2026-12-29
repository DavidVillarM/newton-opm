<?php
if (!defined('ABSPATH')) exit;

/**
 * Publicación de resultados desde nw-sys (corrección de matrices en la PC de la institución).
 *
 * nw-sys corrige el examen y lo envía entero en una sola llamada. La llamada es idempotente:
 * la clave es (origen, origen_id). Publicar de nuevo el mismo origen_id reemplaza todos los datos
 * de ese examen (ítems, respuestas, puntajes por materia, totales) dentro de una transacción.
 *
 * Rutas (solo administradores, ver NC_Roles::user_is_admin):
 *   POST   /examenes/publicar                     publicar o reemplazar (dry_run=true solo valida)
 *   GET    /examenes/publicar?origen_id=...       estado de un examen publicado
 *   DELETE /examenes/publicar/(?P<origen_id>...)  despublicar (oculta; los datos quedan)
 *   GET    /examenes/publicar/clasificacion       cursos activos con sus facultades y carreras, para clasificar
 *
 * Clasificación: el cuerpo trae clasificacion = {cursos: [ids], facultades: [ids], carreras: [ids]} (al menos uno).
 * Se guarda en conducta_examen_clasificacion. Al publicar (notificar, por defecto true) se avisa con
 * NC_Notificaciones a los docentes de esos cursos y de las materias del examen, y a los alumnos de la
 * clasificación que tienen cuenta vinculada (Mi ficha). Ver destinatarios().
 */
class NC_Rest_Publicar {

  const ORIGEN_DEFECTO = 'nwsys';

  public static function register_routes(string $ns) {
    register_rest_route($ns, '/examenes/publicar', [
      [
        'methods'             => WP_REST_Server::CREATABLE,
        'callback'            => [__CLASS__, 'publicar'],
        'permission_callback' => [__CLASS__, 'can_publish'],
      ],
      [
        'methods'             => WP_REST_Server::READABLE,
        'callback'            => [__CLASS__, 'estado'],
        'permission_callback' => [__CLASS__, 'can_publish'],
      ],
    ]);
    register_rest_route($ns, '/examenes/publicar/clasificacion', [
      [
        'methods'             => WP_REST_Server::READABLE,
        'callback'            => [__CLASS__, 'opciones_clasificacion'],
        'permission_callback' => [__CLASS__, 'can_publish'],
      ],
    ]);
    register_rest_route($ns, '/examenes/publicar/(?P<origen_id>[A-Za-z0-9_.:-]{1,64})', [
      [
        'methods'             => WP_REST_Server::DELETABLE,
        'callback'            => [__CLASS__, 'despublicar'],
        'permission_callback' => [__CLASS__, 'can_publish'],
      ],
    ]);
  }

  public static function can_publish(): bool {
    return NC_Roles::user_is_admin();
  }

  private static function err(string $message, int $status = 400, array $extra = []) {
    return new WP_Error('nc_publicar', $message, array_merge(['status' => $status], $extra));
  }

  private static function t(string $name): string {
    global $wpdb;
    return $wpdb->prefix . 'conducta_' . $name;
  }

  private static function ci_norm($ci): string {
    return preg_replace('/[^0-9A-Za-z]/', '', (string) $ci);
  }

  private static function num($v): ?float {
    return is_numeric($v) ? (float) $v : null;
  }

  private static function origen_de(array $p): string {
    $o = isset($p['origen']) ? preg_replace('/[^a-z0-9_-]/', '', strtolower((string) $p['origen'])) : '';
    return $o !== '' ? substr($o, 0, 20) : self::ORIGEN_DEFECTO;
  }

  private static function origen_id_valido($v): string {
    $v = (string) $v;
    return preg_match('/^[A-Za-z0-9_.:-]{1,64}$/', $v) ? $v : '';
  }

  /**
   * Valida el cuerpo y devuelve [datos normalizados, errores, rechazados].
   * Errores = el examen no se puede publicar. Rechazados = alumnos que se omiten (con motivo).
   */
  private static function validar(array $p): array {
    global $wpdb;
    $errores = [];

    $origen_id = self::origen_id_valido($p['origen_id'] ?? '');
    if ($origen_id === '') $errores[] = 'origen_id falta o no es válido (letras, números, _ . : -; hasta 64).';
    $nombre = trim(sanitize_text_field((string) ($p['nombre'] ?? '')));
    if ($nombre === '') $errores[] = 'nombre es obligatorio.';
    $fecha = (string) ($p['fecha'] ?? '');
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $fecha)) $errores[] = 'fecha debe tener el formato AAAA-MM-DD.';
    $tipo = (string) ($p['tipo'] ?? 'medicina');
    if (!in_array($tipo, ['medicina', 'ingenieria'], true)) $errores[] = 'tipo debe ser medicina o ingenieria.';

    $pts = is_array($p['puntos'] ?? null) ? $p['puntos'] : [];
    $puntos = [];
    foreach (['acierto' => 1, 'anulado' => 1, 'error' => 0, 'blanco' => 0] as $k => $def) {
      $puntos[$k] = isset($pts[$k]) && is_numeric($pts[$k]) ? (float) $pts[$k] : (float) $def;
    }

    // Materias existentes
    $mat_ok = [];
    foreach ((array) $wpdb->get_col("SELECT id FROM " . self::t('materias') . " WHERE activo=1") as $id) {
      $mat_ok[(int) $id] = true;
    }
    $materias = [];
    foreach ((array) ($p['materias'] ?? []) as $m) {
      $mid = (int) ($m['materia_id'] ?? 0);
      $max = self::num($m['puntos_maximos'] ?? null);
      if (!isset($mat_ok[$mid])) { $errores[] = "materia_id $mid no existe o no está activa."; continue; }
      if ($max === null || $max <= 0) { $errores[] = "puntos_maximos de la materia $mid debe ser mayor que 0."; continue; }
      $materias[$mid] = $max;
    }
    if (!$materias) $errores[] = 'materias está vacío.';

    // Ítems
    $items = [];
    foreach ((array) ($p['items'] ?? []) as $it) {
      $n = (int) ($it['n'] ?? 0);
      $mid = (int) ($it['materia_id'] ?? 0);
      $clave = strtolower(trim((string) ($it['clave'] ?? '')));
      $anulado = !empty($it['anulado']) || $clave === 'z';
      if ($n <= 0 || isset($items[$n])) { $errores[] = "Ítem con número inválido o repetido: $n."; continue; }
      if (!isset($materias[$mid])) { $errores[] = "Ítem $n: materia_id $mid no está en materias."; continue; }
      if (!$anulado && !preg_match('/^[a-h]$/', $clave)) { $errores[] = "Ítem $n: clave \"$clave\" no válida."; continue; }
      $stats = $it['stats'] ?? null;
      if (isset($it['alerta'])) {
        $stats = is_array($stats) ? $stats : [];
        $stats['alerta'] = $it['alerta'];
      }
      $items[$n] = [
        'materia_id' => $mid,
        'clave'      => $anulado ? 'Z' : strtoupper($clave),
        'anulado'    => $anulado ? 1 : 0,
        'tema'       => isset($it['tema']) ? substr(sanitize_text_field((string) $it['tema']), 0, 255) : null,
        'enunciado'  => isset($it['enunciado']) ? wp_kses_post((string) $it['enunciado']) : '',
        'stats'      => $stats !== null ? wp_json_encode($stats) : null,
      ];
    }
    if (!$items) $errores[] = 'items está vacío.';
    ksort($items);
    $n_items = $items ? max(array_keys($items)) : 0;
    if ($items && $n_items !== count($items)) $errores[] = "Los ítems deben ir del 1 al $n_items sin saltos.";

    // Alumnos: por id de OPM, con la CI como control cruzado
    $rechazados = [];
    $alumnos = [];
    $lista = (array) ($p['alumnos'] ?? []);
    if (!$lista) $errores[] = 'alumnos está vacío.';
    $ids = array_values(array_filter(array_map(static function ($a) { return (int) ($a['alumno_id'] ?? 0); }, $lista)));
    $en_opm = [];
    if ($ids) {
      $rows = $wpdb->get_results(
        "SELECT id, ci, aula_id FROM " . self::t('alumnos') . " WHERE id IN (" . implode(',', array_map('intval', $ids)) . ")",
        ARRAY_A
      );
      foreach ((array) $rows as $r) $en_opm[(int) $r['id']] = $r;
    }
    foreach ($lista as $a) {
      $aid = (int) ($a['alumno_id'] ?? 0);
      $ci = self::ci_norm($a['ci'] ?? '');
      if (!isset($en_opm[$aid])) { $rechazados[] = ['alumno_id' => $aid, 'ci' => $ci, 'motivo' => 'alumno no encontrado']; continue; }
      if ($ci === '' || self::ci_norm($en_opm[$aid]['ci']) !== $ci) {
        $rechazados[] = ['alumno_id' => $aid, 'ci' => $ci, 'motivo' => 'la CI no coincide con la del alumno en OPM']; continue;
      }
      if (isset($alumnos[$aid])) { $rechazados[] = ['alumno_id' => $aid, 'ci' => $ci, 'motivo' => 'alumno repetido']; continue; }
      $resp = strtolower((string) ($a['respuestas'] ?? ''));
      if ($n_items && strlen($resp) !== $n_items) {
        $rechazados[] = ['alumno_id' => $aid, 'ci' => $ci, 'motivo' => "respuestas debe tener $n_items caracteres"]; continue;
      }
      if (!preg_match('/^[a-h*\-]*$/', $resp)) {
        $rechazados[] = ['alumno_id' => $aid, 'ci' => $ci, 'motivo' => 'respuestas con caracteres no válidos']; continue;
      }
      $por_materia = [];
      foreach ((array) ($a['materias'] ?? []) as $m) {
        $mid = (int) ($m['materia_id'] ?? 0);
        $v = self::num($m['puntaje'] ?? null);
        if (isset($materias[$mid]) && $v !== null) $por_materia[$mid] = $v;
      }
      $total = self::num($a['total'] ?? null);
      if ($total === null) { $rechazados[] = ['alumno_id' => $aid, 'ci' => $ci, 'motivo' => 'falta total']; continue; }
      $aula = (int) ($a['aula_id'] ?? 0) ?: (int) ($en_opm[$aid]['aula_id'] ?? 0);
      $alumnos[$aid] = [
        'aula_id'     => $aula ?: null,
        'total'       => $total,
        'puesto'      => isset($a['puesto']) && is_numeric($a['puesto']) ? (int) $a['puesto'] : null,
        'materias'    => $por_materia,
        'respuestas'  => $resp,
      ];
    }
    if ($lista && !$alumnos) $errores[] = 'Ningún alumno es válido.';

    // Clasificación: cursos, facultades y carreras (varios de cada uno; al menos uno en total).
    $clasif = ['curso' => [], 'facultad' => [], 'carrera' => []];
    $cp = $p['clasificacion'] ?? null;
    if (!is_array($cp)) {
      $errores[] = 'Falta clasificar el examen por Curso, Facultad y Carrera (actualizá nw-sys).';
    } else {
      $tablas = ['curso' => ['cursos', 'conducta_cursos'], 'facultad' => ['facultades', 'conducta_facultades'],
                 'carrera' => ['carreras', 'conducta_carreras']];
      foreach ($tablas as $clase => [$clave, $tabla]) {
        $ids = array_values(array_unique(array_filter(array_map('intval', (array) ($cp[$clave] ?? [])))));
        if (!$ids) continue;
        $ok = array_map('intval', (array) $wpdb->get_col(
          "SELECT id FROM {$wpdb->prefix}$tabla WHERE id IN (" . implode(',', $ids) . ")"
        ));
        foreach (array_diff($ids, $ok) as $mal) $errores[] = "$clase $mal no existe en OPM.";
        $clasif[$clase] = $ok;
      }
      if (!$clasif['curso'] && !$clasif['facultad'] && !$clasif['carrera']) {
        $errores[] = 'Elegí al menos un Curso, una Facultad o una Carrera para el examen.';
      }
    }

    return [[
      'origen'    => self::origen_de($p),
      'origen_id' => $origen_id,
      'nombre'    => $nombre,
      'fecha'     => $fecha,
      'tipo'      => $tipo,
      'puntos'    => $puntos,
      'materias'  => $materias,
      'items'     => $items,
      'alumnos'   => $alumnos,
      'clasif'    => $clasif,
      'notificar' => !array_key_exists('notificar', $p) || !empty($p['notificar']),
    ], $errores, $rechazados];
  }

  /** Inserta filas en bloques (evita miles de INSERT sueltos). */
  private static function insert_many(string $table, array $cols, array $formats, array $rows, int $chunk = 500): bool {
    global $wpdb;
    foreach (array_chunk($rows, $chunk) as $part) {
      $ph = [];
      $vals = [];
      foreach ($part as $r) {
        $one = [];
        foreach ($formats as $i => $f) {
          if ($r[$i] === null) { $one[] = 'NULL'; continue; }
          $one[] = $f;
          $vals[] = $r[$i];
        }
        $ph[] = '(' . implode(',', $one) . ')';
      }
      $sql = "INSERT INTO $table (" . implode(',', $cols) . ") VALUES " . implode(',', $ph);
      if ($wpdb->query($vals ? $wpdb->prepare($sql, $vals) : $sql) === false) return false;
    }
    return true;
  }

  public static function publicar(WP_REST_Request $req) {
    global $wpdb;
    if (class_exists('NC_Examenes_DB')) NC_Examenes_DB::maybe_upgrade();
    $p = $req->get_json_params() ?: [];
    [$d, $errores, $rechazados] = self::validar($p);
    $dry = !empty($p['dry_run']);
    $t_ex = self::t('examenes');
    $existente = $d['origen_id'] !== '' ? $wpdb->get_row($wpdb->prepare(
      "SELECT id, publicado_at FROM $t_ex WHERE origen=%s AND origen_id=%s", $d['origen'], $d['origen_id']
    ), ARRAY_A) : null;

    if ($errores) {
      return self::err('No se puede publicar: ' . implode(' ', $errores), 400, ['errores' => $errores, 'rechazados' => $rechazados]);
    }
    $resumen = [
      'examen_id'  => $existente ? (int) $existente['id'] : null,
      'creado'     => !$existente,
      'alumnos'    => count($d['alumnos']),
      'items'      => count($d['items']),
      'rechazados' => $rechazados,
      'ciclo'      => $d['tipo'] === 'medicina' ? NC_Calendario::ciclo_de_fecha($d['fecha']) : null,   // sale de la fecha; null = fuera del calendario
    ];
    $dest = self::destinatarios($d['clasif'], array_keys($d['materias']));
    $resumen['destinatarios'] = [
      'alumnos'            => count($dest['alumnos']),
      'alumnos_con_cuenta' => count($dest['usuarios_alumnos']),
      'docentes'           => count($dest['docentes']),
    ];
    if ($dry) return new WP_REST_Response($resumen + ['dry_run' => true], 200);

    $user_id = get_current_user_id();
    $wpdb->query('START TRANSACTION');
    try {
      $fila = [
        'nombre'        => $d['nombre'],
        'tipo'          => $d['tipo'],
        'curso_id'      => $d['clasif']['curso'][0] ?? null,   // el primero, para las listas que muestran un curso
        'fecha'         => $d['fecha'],
        'activo'        => 1,
        'origen'        => $d['origen'],
        'origen_id'     => $d['origen_id'],
        'publicado_at'  => current_time('mysql'),
        'publicado_por' => $user_id,
      ];
      if ($existente) {
        $examen_id = (int) $existente['id'];
        if ($wpdb->update($t_ex, $fila, ['id' => $examen_id]) === false) throw new RuntimeException('examen');
        foreach (['examen_respuestas', 'examen_puntajes', 'examen_resultados', 'examen_items', 'examen_shuffle', 'examen_aulas', 'examen_materias'] as $t) {
          if ($wpdb->delete(self::t($t), ['examen_id' => $examen_id], ['%d']) === false) throw new RuntimeException($t);
        }
      } else {
        $fila['creado_por'] = $user_id;
        if (!$wpdb->insert($t_ex, $fila)) throw new RuntimeException('examen');
        $examen_id = (int) $wpdb->insert_id;
      }

      $rows = [];
      foreach ($d['materias'] as $mid => $max) $rows[] = [$examen_id, $mid, $max];
      if (!self::insert_many(self::t('examen_materias'), ['examen_id', 'materia_id', 'puntos_maximos'], ['%d', '%d', '%f'], $rows)) {
        throw new RuntimeException('materias');
      }

      $rows = [];
      foreach ($d['items'] as $n => $it) {
        $rows[] = [$examen_id, $n, $it['materia_id'], $it['enunciado'], $it['clave'], $d['puntos']['acierto'], $it['anulado'], $it['tema'], $it['stats']];
      }
      if (!self::insert_many(self::t('examen_items'),
        ['examen_id', 'orden_canonico', 'materia_id', 'enunciado', 'respuesta_correcta', 'puntos_item', 'anulado', 'tema', 'stats'],
        ['%d', '%d', '%d', '%s', '%s', '%f', '%d', '%s', '%s'], $rows)) {
        throw new RuntimeException('items');
      }
      $item_id = [];
      foreach ((array) $wpdb->get_results($wpdb->prepare(
        "SELECT id, orden_canonico FROM " . self::t('examen_items') . " WHERE examen_id=%d", $examen_id
      ), ARRAY_A) as $r) {
        $item_id[(int) $r['orden_canonico']] = (int) $r['id'];
      }

      $res = [];
      $punt = [];
      $resp = [];
      $aulas = [];
      foreach ($d['alumnos'] as $aid => $a) {
        $res[] = [$examen_id, $aid, $a['aula_id'], $a['total'], $a['puesto']];
        if ($a['aula_id']) $aulas[$a['aula_id']] = true;
        foreach ($a['materias'] as $mid => $v) $punt[] = [$examen_id, $aid, $mid, $v];
        foreach ($d['items'] as $n => $it) {
          $c = $a['respuestas'][$n - 1] ?? '-';
          $marcada = ($c === '-') ? null : ($c === '*' ? '*' : strtoupper($c));
          if ($it['anulado']) { $ok = 1; $pts = $d['puntos']['anulado']; }
          elseif ($marcada === null) { $ok = 0; $pts = $d['puntos']['blanco']; }
          elseif ($marcada === $it['clave']) { $ok = 1; $pts = $d['puntos']['acierto']; }
          else { $ok = 0; $pts = $d['puntos']['error']; }
          $resp[] = [$examen_id, $aid, $item_id[$n], $marcada, $ok, $pts];
        }
      }
      if (!self::insert_many(self::t('examen_resultados'), ['examen_id', 'alumno_id', 'aula_id', 'total', 'puesto'],
        ['%d', '%d', '%d', '%f', '%d'], $res)) throw new RuntimeException('resultados');
      if (!self::insert_many(self::t('examen_puntajes'), ['examen_id', 'alumno_id', 'materia_id', 'puntaje'],
        ['%d', '%d', '%d', '%f'], $punt)) throw new RuntimeException('puntajes');
      if (!self::insert_many(self::t('examen_respuestas'),
        ['examen_id', 'alumno_id', 'item_id', 'respuesta_alumno', 'es_correcta', 'puntos_obtenidos'],
        ['%d', '%d', '%d', '%s', '%d', '%f'], $resp)) throw new RuntimeException('respuestas');
      if ($wpdb->delete(self::t('examen_clasificacion'), ['examen_id' => $examen_id], ['%d']) === false) {
        throw new RuntimeException('clasificacion');
      }
      $rows = [];
      foreach ($d['clasif'] as $tipo => $ids) foreach ($ids as $rid) $rows[] = [$examen_id, $tipo, $rid];
      if ($rows && !self::insert_many(self::t('examen_clasificacion'), ['examen_id', 'tipo', 'ref_id'], ['%d', '%s', '%d'], $rows)) {
        throw new RuntimeException('clasificacion');
      }

      $rows = [];
      foreach (array_keys($aulas) as $au) $rows[] = [$examen_id, $au];
      if ($rows && !self::insert_many(self::t('examen_aulas'), ['examen_id', 'aula_id'], ['%d', '%d'], $rows)) {
        throw new RuntimeException('aulas');
      }
      $wpdb->query('COMMIT');
    } catch (Throwable $e) {
      $wpdb->query('ROLLBACK');
      error_log('[NC_Publicar] ' . $e->getMessage() . ' ' . $wpdb->last_error);
      return self::err('Error al guardar (' . $e->getMessage() . '). No se publicó nada.', 500);
    }
    error_log(sprintf('[NC_Publicar] examen %d (%s:%s) publicado por usuario %d: %d alumnos, %d ítems, %d rechazados',
      $examen_id, $d['origen'], $d['origen_id'], $user_id, count($d['alumnos']), count($d['items']), count($rechazados)));
    $resumen['examen_id'] = $examen_id;
    // Las decisiones de Revisar exámenes (otra clave, Z) siguen valiendo aunque nw-sys no traiga la clave corregida.
    $resumen['revisiones_aplicadas'] = class_exists('NC_Revision') ? NC_Revision::aplicar_decisiones($examen_id) : 0;
    $resumen['notificados'] = null;
    if ($d['notificar'] && class_exists('NC_Notificaciones')) {
      $ya_publicado = $existente && !empty($existente['publicado_at']);
      $resumen['notificados'] = self::notificar($examen_id, $d, $dest, $ya_publicado);
    }
    return new WP_REST_Response($resumen, $existente ? 200 : 201);
  }

  /**
   * Quiénes reciben el aviso de un examen clasificado.
   *  - Alumnos activos que cumplen las dos condiciones (cada una se aplica solo si se eligió algo):
   *      curso:  están en alguno de los cursos (conducta_alumno_cursos o su curso principal);
   *      facultad/carrera: su carrera está elegida, o su facultad está elegida sin elegir ninguna carrera de ella.
   *    Solo se pueden avisar los que tienen cuenta vinculada en Mi ficha (usuarios_alumnos).
   *  - Docentes: los de las materias de esos cursos y los de las materias del examen.
   */
  public static function destinatarios(array $clasif, array $materia_ids = []): array {
    global $wpdb;
    $cursos = array_map('intval', $clasif['curso'] ?? []);
    $facs = array_map('intval', $clasif['facultad'] ?? []);
    $cars = array_map('intval', $clasif['carrera'] ?? []);
    $alumnos = [];
    if ($cursos || $facs || $cars) {
      $t_al = self::t('alumnos');
      $t_ac = self::t('alumno_cursos');
      $where = ['a.activo=1'];
      if ($cursos) {
        $in = implode(',', $cursos);
        $where[] = "(a.curso_id IN ($in) OR EXISTS (SELECT 1 FROM $t_ac ac WHERE ac.alumno_id=a.id AND ac.activo=1 AND ac.curso_id IN ($in)))";
      }
      if ($facs || $cars) {
        $facs_de_cars = $cars ? array_map('intval', (array) $wpdb->get_col(
          "SELECT DISTINCT facultad_id FROM " . self::t('carreras') . " WHERE id IN (" . implode(',', $cars) . ")"
        )) : [];
        $facs_solas = array_values(array_diff($facs, $facs_de_cars));
        $o = [];
        if ($cars) $o[] = 'a.carrera_id IN (' . implode(',', $cars) . ')';
        if ($facs_solas) $o[] = 'a.facultad_id IN (' . implode(',', $facs_solas) . ')';
        $where[] = '(' . implode(' OR ', $o) . ')';
      }
      $alumnos = array_map('intval', (array) $wpdb->get_col("SELECT a.id FROM $t_al a WHERE " . implode(' AND ', $where)));
    }
    $docentes = [];
    $usuarios_alumnos = [];
    if (class_exists('NC_Notificaciones')) {
      $docentes = array_values(array_unique(array_merge(
        NC_Notificaciones::docentes_de_cursos($cursos),
        NC_Notificaciones::docentes_de_materias($materia_ids)
      )));
      $usuarios_alumnos = NC_Notificaciones::usuarios_de_alumnos($alumnos);
    }
    return ['alumnos' => $alumnos, 'usuarios_alumnos' => $usuarios_alumnos, 'docentes' => $docentes];
  }

  private static function notificar(int $examen_id, array $d, array $dest, bool $actualizado): array {
    $fecha = date_i18n('d/m/Y', strtotime($d['fecha']));
    $titulo = ($actualizado ? 'Resultados actualizados: ' : 'Resultados publicados: ') . $d['nombre'];
    $base = 'Ya están ' . ($actualizado ? 'actualizados ' : '') . "los resultados del examen {$d['nombre']} del $fecha.";
    $ref = ['ref_tipo' => 'examen', 'ref_id' => $examen_id];
    $ficha = (string) apply_filters('nc_ficha_url', home_url('/mi-ficha/'));
    $opm = (string) apply_filters('nc_opm_url', home_url('/opm/'));
    $a = NC_Notificaciones::enviar($dest['usuarios_alumnos'], 'resultados', $titulo,
      $base . ' Entrá a Mi ficha para ver tu puntaje y tus respuestas.', $ref + ['url' => $ficha]);
    $doc = array_values(array_diff($dest['docentes'], $dest['usuarios_alumnos']));
    $b = NC_Notificaciones::enviar($doc, 'resultados', $titulo,
      $base . ' Podés verlos en OPM > Resultados.', $ref + ['url' => $opm]);
    return ['alumnos' => $a['usuarios'], 'docentes' => $b['usuarios'], 'emails' => $a['emails'] + $b['emails']];
  }

  /**
   * Cursos activos, cada uno con las facultades y carreras que tiene (las del curso, si las tiene, y las de
   * sus alumnos activos), más todas las facultades y carreras activas. Lo usa nw-sys para clasificar.
   */
  public static function opciones_clasificacion() {
    global $wpdb;
    $t_cur = self::t('cursos');
    $t_al = self::t('alumnos');
    $t_ac = self::t('alumno_cursos');
    $cursos = (array) $wpdb->get_results("SELECT id, nombre, carrera_id FROM $t_cur WHERE activo=1 ORDER BY nombre", ARRAY_A);
    $lazos = (array) $wpdb->get_results(
      "SELECT x.curso_id, a.facultad_id, a.carrera_id, COUNT(DISTINCT a.id) n FROM (
         SELECT id AS alumno_id, curso_id FROM $t_al WHERE activo=1 AND curso_id IS NOT NULL
         UNION SELECT alumno_id, curso_id FROM $t_ac WHERE activo=1
       ) x JOIN $t_al a ON a.id=x.alumno_id AND a.activo=1
       GROUP BY x.curso_id, a.facultad_id, a.carrera_id", ARRAY_A);
    $por = [];
    foreach ($lazos as $l) {
      $c = (int) $l['curso_id'];
      if ($l['facultad_id']) $por[$c]['f'][(int) $l['facultad_id']] = true;
      if ($l['carrera_id']) $por[$c]['k'][(int) $l['carrera_id']] = true;
      $por[$c]['n'] = ($por[$c]['n'] ?? 0) + (int) $l['n'];
    }
    foreach ((array) $wpdb->get_results("SELECT curso_id, facultad_id FROM " . NC_DB::table_curso_facultades(), ARRAY_A) as $l) {
      $por[(int) $l['curso_id']]['f'][(int) $l['facultad_id']] = true;
    }
    $out = [];
    foreach ($cursos as $c) {
      $id = (int) $c['id'];
      $f = array_keys($por[$id]['f'] ?? []);
      $k = array_keys($por[$id]['k'] ?? []);
      if ($c['carrera_id']) $k[] = (int) $c['carrera_id'];
      $out[] = ['id' => $id, 'nombre' => $c['nombre'], 'alumnos' => (int) ($por[$id]['n'] ?? 0),
                'facultades' => array_values(array_unique($f)), 'carreras' => array_values(array_unique($k))];
    }
    $facs = (array) $wpdb->get_results("SELECT id, nombre FROM " . self::t('facultades') . " WHERE activo=1 ORDER BY nombre", ARRAY_A);
    $cars = (array) $wpdb->get_results("SELECT id, nombre, facultad_id FROM " . self::t('carreras') . " WHERE activo=1 ORDER BY nombre", ARRAY_A);
    foreach ($facs as &$f) $f['id'] = (int) $f['id'];
    unset($f);
    foreach ($cars as &$k) { $k['id'] = (int) $k['id']; $k['facultad_id'] = (int) $k['facultad_id']; }
    unset($k);
    return new WP_REST_Response(['cursos' => $out, 'facultades' => $facs, 'carreras' => $cars], 200);
  }

  public static function estado(WP_REST_Request $req) {
    global $wpdb;
    $origen_id = self::origen_id_valido($req->get_param('origen_id'));
    if ($origen_id === '') return self::err('origen_id es obligatorio.');
    $origen = self::origen_de(['origen' => $req->get_param('origen')]);
    $ex = $wpdb->get_row($wpdb->prepare(
      "SELECT id, nombre, fecha, tipo, activo, publicado_at FROM " . self::t('examenes') . " WHERE origen=%s AND origen_id=%s",
      $origen, $origen_id
    ), ARRAY_A);
    if (!$ex) return new WP_REST_Response(['publicado' => false, 'existe' => false], 200);
    $n = (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM " . self::t('examen_resultados') . " WHERE examen_id=%d", $ex['id']));
    return new WP_REST_Response([
      'existe'       => true,
      'publicado'    => !empty($ex['publicado_at']) && (int) $ex['activo'] === 1,
      'examen_id'    => (int) $ex['id'],
      'nombre'       => $ex['nombre'],
      'fecha'        => $ex['fecha'],
      'publicado_at' => $ex['publicado_at'],
      'alumnos'      => $n,
      'clasificacion' => self::clasificacion_de((int) $ex['id']),
    ], 200);
  }

  public static function clasificacion_de(int $examen_id): array {
    global $wpdb;
    $out = ['cursos' => [], 'facultades' => [], 'carreras' => []];
    $map = ['curso' => 'cursos', 'facultad' => 'facultades', 'carrera' => 'carreras'];
    foreach ((array) $wpdb->get_results($wpdb->prepare(
      "SELECT tipo, ref_id FROM " . self::t('examen_clasificacion') . " WHERE examen_id=%d ORDER BY id", $examen_id
    ), ARRAY_A) as $r) {
      if (isset($map[$r['tipo']])) $out[$map[$r['tipo']]][] = (int) $r['ref_id'];
    }
    return $out;
  }

  public static function despublicar(WP_REST_Request $req) {
    global $wpdb;
    $origen_id = self::origen_id_valido($req['origen_id']);
    $origen = self::origen_de(['origen' => $req->get_param('origen')]);
    $t_ex = self::t('examenes');
    $id = (int) $wpdb->get_var($wpdb->prepare("SELECT id FROM $t_ex WHERE origen=%s AND origen_id=%s", $origen, $origen_id));
    if (!$id) return self::err('Examen no encontrado', 404);
    $wpdb->update($t_ex, ['publicado_at' => null], ['id' => $id]);
    error_log(sprintf('[NC_Publicar] examen %d (%s:%s) despublicado por usuario %d', $id, $origen, $origen_id, get_current_user_id()));
    return new WP_REST_Response(['examen_id' => $id, 'publicado' => false], 200);
  }
}
