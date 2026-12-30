<?php
if (!defined('ABSPATH')) exit;

/**
 * Cierre automático de cursos, según las fechas de Administrador > Año de cursada:
 *
 * - Un curso con fechas está Activo mientras hoy esté entre su inicio y su fin. Los cursos sin ninguna fecha
 *   conservan el interruptor manual de Administrador > Cursos.
 * - Al día siguiente de su fin se desactiva y se guardan las fojas de sus alumnos en esa cursada, una por curso: la
 *   "foja 2027" de un alumno es el conjunto de sus filas de 2027. Las fojas guardadas no se vuelven a calcular.
 *
 * Las cursadas que terminaron antes de DESDE (las de 2026) no pasan por acá: se revisan con el botón de NC_Fojas.
 *
 * No depende de WP-Cron: corre con la primera visita de cada día, y al guardar fechas. Nadie puede ver el sitio antes.
 * Tablas propias: conducta_foja_cursos y conducta_foja_curso_grupos.
 */
class NC_Cierre {

  const DESDE = '2027-01-01';
  const ANIO = 2027;
  /** Hora (unix) de la próxima corrida. */
  const OPCION = 'nc_cierre_proximo';
  /** "año-curso" => ['fin' => fin con el que se cerró, 'at' => cuándo, 'fojas' => cuántas] */
  const CERRADAS = 'nc_cursadas_cerradas';

  private static function t(string $n): string {
    global $wpdb;
    return $wpdb->prefix . 'conducta_' . $n;
  }

  /** Esta cursada genera sus fojas sola. */
  public static function es_automatica(int $anio, string $fin): bool {
    return $anio >= self::ANIO || $fin >= self::DESDE;
  }

  public static function cerradas(): array {
    return (array) get_option(self::CERRADAS, []);
  }

  /** En cada visita: solo hace algo la primera vez del día. */
  public static function init(): void {
    if (time() < (int) get_option(self::OPCION, 0)) return;
    try {
      self::sincronizar();
    } catch (Throwable $e) {
      error_log('[NC] cierre de cursos: ' . $e->getMessage());
    }
  }

  /** Activa y desactiva los cursos según sus fechas, y genera las fojas de los que terminaron. */
  public static function sincronizar(): void {
    global $wpdb;
    $lock = $wpdb->prefix . 'nc_cierre';
    if ((int) $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, 0)', $lock)) !== 1) return;
    try {
      // Si algo falla a mitad de camino, se reintenta en 10 minutos y no en cada visita.
      update_option(self::OPCION, time() + 600, true);
      $fechas = NC_Calendario::todas_las_fechas();
      if (self::actualizar_activos($fechas) && self::cerrar_terminadas($fechas)) {
        update_option(self::OPCION, (new DateTime('tomorrow', NC_Calendario::zona()))->getTimestamp(), true);
      }
    } finally {
      $wpdb->query($wpdb->prepare('SELECT RELEASE_LOCK(%s)', $lock));
    }
  }

  private static function actualizar_activos(array $fechas): bool {
    global $wpdb;
    $hoy = NC_Calendario::hoy();
    $activo = [];
    foreach ($fechas as $cursos) {
      foreach ($cursos as $id => $f) {
        $activo[$id] = ($activo[$id] ?? 0) || NC_Calendario::estado_cursada($f['inicio'], $f['fin'], $hoy) === 'vigente' ? 1 : 0;
      }
    }
    $ok = true;
    foreach ([0, 1] as $v) {
      $ids = implode(',', array_map('intval', array_keys($activo, $v, true)));
      if ($ids !== '') $ok = $wpdb->query("UPDATE " . self::t('cursos') . " SET activo=$v WHERE id IN ($ids) AND activo<>$v") !== false && $ok;
    }
    return $ok;
  }

  private static function cerrar_terminadas(array $fechas): bool {
    $hoy = NC_Calendario::hoy();
    $cerradas = self::cerradas();
    $listas = null;
    $ok = true;
    foreach (array_keys($fechas) as $anio) {
      foreach (NC_Calendario::cursos_de_cursada($anio, $fechas) as $c) {
        if (!self::es_automatica($anio, $c['fin']) || $hoy <= $c['fin']) continue;
        $antes = $cerradas["$anio-{$c['id']}"] ?? null;
        // Ya cerrada: solo se rehace si se le cambió el fin y volvió a cursarse después del cierre.
        if ($antes && ($antes['fin'] === $c['fin'] || substr($antes['at'], 0, 10) > $c['fin'])) continue;
        $listas = $listas ?? NC_Calendario::listas($fechas);
        $n = self::cerrar($c, $listas);
        if ($n === null) { $ok = false; continue; }
        $cerradas["$anio-{$c['id']}"] = ['fin' => $c['fin'], 'at' => (new DateTime('now', NC_Calendario::zona()))->format('Y-m-d H:i:s'), 'fojas' => $n];
        update_option(self::CERRADAS, $cerradas, false);
      }
    }
    return $ok;
  }

  private static function crear_tablas(): void {
    global $wpdb;
    $charset = $wpdb->get_charset_collate();
    $wpdb->query("CREATE TABLE IF NOT EXISTS " . self::t('foja_cursos') . " (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      alumno_id BIGINT UNSIGNED NOT NULL,
      anio SMALLINT UNSIGNED NOT NULL,
      curso_id BIGINT UNSIGNED NOT NULL,
      curso_nombre VARCHAR(191) NOT NULL DEFAULT '',
      inicio DATE NOT NULL,
      fin DATE NOT NULL,
      ci VARCHAR(30) NOT NULL DEFAULT '',
      nombres VARCHAR(191) NOT NULL DEFAULT '',
      apellidos VARCHAR(191) NOT NULL DEFAULT '',
      alumno_activo TINYINT(1) NOT NULL DEFAULT 1,
      facultad_id BIGINT UNSIGNED NULL,
      facultad_nombre VARCHAR(191) NULL,
      carrera_id BIGINT UNSIGNED NULL,
      carrera_nombre VARCHAR(191) NULL,
      subgrupo VARCHAR(20) NULL,
      clases INT UNSIGNED NOT NULL DEFAULT 0,
      presentes INT UNSIGNED NOT NULL DEFAULT 0,
      cerrada_at DATETIME NOT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY alumno_anio_curso (alumno_id, anio, curso_id),
      KEY anio_curso (anio, curso_id)
    ) $charset");
    $wpdb->query("CREATE TABLE IF NOT EXISTS " . self::t('foja_curso_grupos') . " (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      foja_curso_id BIGINT UNSIGNED NOT NULL,
      grupo_id BIGINT UNSIGNED NOT NULL,
      grupo_nombre VARCHAR(191) NOT NULL DEFAULT '',
      desde DATE NULL,
      hasta DATE NULL,
      listas INT UNSIGNED NOT NULL DEFAULT 0,
      presentes INT UNSIGNED NOT NULL DEFAULT 0,
      actual TINYINT(1) NOT NULL DEFAULT 0,
      PRIMARY KEY (id),
      UNIQUE KEY foja_grupo (foja_curso_id, grupo_id)
    ) $charset");
  }

  /** Guarda las fojas de un curso en una cursada. Todo o nada. Devuelve cuántas, o null si falló. */
  private static function cerrar(array $c, array $listas): ?int {
    global $wpdb;
    $fojas = self::calcular($c, $listas);
    if ($fojas === null) return null;
    self::crear_tablas();
    $t = self::t('foja_cursos');
    $tg = self::t('foja_curso_grupos');
    $ahora = (new DateTime('now', NC_Calendario::zona()))->format('Y-m-d H:i:s');
    if ($wpdb->query('START TRANSACTION') === false) return null;
    $ok = $wpdb->query($wpdb->prepare("DELETE g FROM $tg g INNER JOIN $t f ON f.id=g.foja_curso_id WHERE f.anio=%d AND f.curso_id=%d", $c['anio'], $c['id'])) !== false
      && $wpdb->delete($t, ['anio' => $c['anio'], 'curso_id' => $c['id']]) !== false;
    foreach ($fojas as $alumno_id => $f) {
      if (!$ok) break;
      $grupos = $f['grupos'];
      unset($f['grupos']);
      $ok = $wpdb->insert($t, $f + [
        'alumno_id' => $alumno_id, 'anio' => $c['anio'], 'curso_id' => $c['id'], 'curso_nombre' => $c['nombre'],
        'inicio' => $c['inicio'], 'fin' => $c['fin'], 'cerrada_at' => $ahora,
      ]) !== false;
      $foja_id = (int) $wpdb->insert_id;
      foreach ($grupos as $g) $ok = $ok && $wpdb->insert($tg, $g + ['foja_curso_id' => $foja_id]) !== false;
    }
    if (!$ok) {
      error_log("[NC] no se pudieron guardar las fojas {$c['anio']} de {$c['nombre']}: " . $wpdb->last_error);
      $wpdb->query('ROLLBACK');
      return null;
    }
    $wpdb->query('COMMIT');
    return count($fojas);
  }

  /** Alumnos anotados en ese curso en esa cursada, o con asistencia en él. Solo lee. alumno_id => columnas y 'grupos'; null si falló. */
  private static function calcular(array $c, array $listas): ?array {
    global $wpdb;
    $id = (int) $c['id'];
    $es_cea = $c['nombre'] === 'CEA'; // los simulacros, que no tienen curso, son de CEA
    $suyas = array_filter($listas, fn($l) => ($l['curso_id'] === $id && $l['anio'] === $c['anio'])
      || ($es_cea && !$l['curso_id'] && $l['fecha'] >= $c['inicio'] && $l['fecha'] <= $c['fin']));
    $marcas = [];
    if ($suyas) {
      $filas = $wpdb->get_results(
        "SELECT i.alumno_id, IF(COALESCE(s.curso_id,0)=0, 0, COALESCE(s.grupo_id, s.aula_id, 0)) AS grupo_id,
                MIN(s.fecha) AS desde, MAX(s.fecha) AS hasta, COUNT(*) AS listas,
                COALESCE(SUM(COALESCE(m.asistio, i.asistio)),0) AS presentes
         FROM " . self::t('asistencia_items') . " i
         INNER JOIN " . self::t('asistencias') . " s ON s.id=i.asistencia_id
         LEFT JOIN " . self::t('asistencia_modificaciones') . " m ON m.asistencia_id=i.asistencia_id AND m.asistencia_item_id=i.id
         WHERE " . NC_Calendario::sql_listas($suyas) . "
         GROUP BY 1, 2", ARRAY_A
      );
      if ($filas === null || $wpdb->last_error) return null;
      foreach ($filas as $m) $marcas[(int) $m['alumno_id']][(int) $m['grupo_id']] = $m;
    }
    $anotados = array_map(fn() => true, NC_Rest_Asistencia::anotados_en_cursadas([$c], $listas));
    // Anotado recién después del fin y sin asistencia: no cursó esta cursada.
    foreach ($wpdb->get_col($wpdb->prepare(
      "SELECT alumno_id FROM " . self::t('alumno_cursos') . " WHERE curso_id=%d AND DATE(created_at)>%s", $id, $c['fin']
    )) ?: [] as $a) if (!isset($marcas[(int) $a])) unset($anotados[(int) $a]);
    $ids = array_keys($anotados + $marcas);
    if ($wpdb->last_error) return null;
    if (!$ids) return [];
    $in = implode(',', $ids);

    $nombres = fn(string $tabla) => array_column($wpdb->get_results("SELECT id, nombre FROM $tabla", ARRAY_A) ?: [], 'nombre', 'id');
    $facultades = $nombres(self::t('facultades'));
    $carreras = $nombres(self::t('carreras'));
    $becas = NC_Calendario::cursos_becas(); // comparten grupos
    $grupos = $del_curso = [];
    foreach ($wpdb->get_results("SELECT id, nombre, curso_id FROM " . NC_DB::table_grupos(), ARRAY_A) ?: [] as $g) {
      $gc = NC_Rest_Asistencia::curso_de_grupo((string) $g['nombre'], (int) $g['curso_id']);
      $grupos[(int) $g['id']] = $g['nombre'];
      if ($gc === $id || (isset($becas[$id]) && isset($becas[$gc]))) $del_curso[(int) $g['id']] = true;
    }
    $extra = [];
    foreach ($wpdb->get_results("SELECT alumno_id, aula_id FROM " . self::t('alumno_aulas') . " WHERE activo=1 AND alumno_id IN ($in)", ARRAY_A) ?: [] as $r) {
      $extra[(int) $r['alumno_id']][] = (int) $r['aula_id'];
    }
    $alumnos = [];
    foreach ($wpdb->get_results("SELECT * FROM " . self::t('alumnos') . " WHERE id IN ($in)", ARRAY_A) ?: [] as $a) $alumnos[(int) $a['id']] = $a;
    if ($wpdb->last_error) return null;

    $out = [];
    foreach ($ids as $aid) {
      $a = $alumnos[$aid] ?? ['ci' => '', 'nombres' => '', 'apellidos' => "Alumno eliminado (#$aid)", 'activo' => 0];
      $clases = $presentes = 0;
      $gs = [];
      $fila = fn(int $gid, array $m) => [
        'grupo_id' => $gid, 'grupo_nombre' => (string) ($grupos[$gid] ?? "Grupo eliminado (#$gid)"),
        'desde' => $m['desde'] ?? null, 'hasta' => $m['hasta'] ?? null,
        'listas' => (int) ($m['listas'] ?? 0), 'presentes' => (int) ($m['presentes'] ?? 0), 'actual' => 0,
      ];
      foreach ($marcas[$aid] ?? [] as $gid => $m) {
        $clases += (int) $m['listas'];
        $presentes += (int) $m['presentes'];
        if ($gid) $gs[$gid] = $fila($gid, $m);
      }
      foreach (array_filter(array_merge([(int) ($a['grupo_id'] ?? 0) ?: (int) ($a['aula_id'] ?? 0)], $extra[$aid] ?? [])) as $gid) {
        if (!isset($gs[$gid]) && !(isset($anotados[$aid]) && isset($del_curso[$gid]))) continue;
        $gs[$gid] = ['actual' => 1] + ($gs[$gid] ?? $fila($gid, []));
      }
      $fac = (int) ($a['facultad_id'] ?? 0) ?: null;
      $car = (int) ($a['carrera_id'] ?? 0) ?: null;
      $out[$aid] = [
        'ci' => (string) $a['ci'], 'nombres' => (string) $a['nombres'], 'apellidos' => (string) $a['apellidos'], 'alumno_activo' => (int) $a['activo'],
        'facultad_id' => $fac, 'facultad_nombre' => $fac ? ($facultades[$fac] ?? null) : null,
        'carrera_id' => $car, 'carrera_nombre' => $car ? ($carreras[$car] ?? null) : null,
        'subgrupo' => ($a['subgrupo'] ?? '') ?: null, 'clases' => $clases, 'presentes' => $presentes, 'grupos' => $gs,
      ];
    }
    return $out;
  }
}
