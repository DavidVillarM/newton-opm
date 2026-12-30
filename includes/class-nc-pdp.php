<?php
if (!defined('ABSPATH')) exit;

/**
 * Reglas del reglamento de planes de pago 2027 y la ficha del estudiante.
 *
 * Todos los estudiantes están en Plan Estándar. Las becas PDP +, PDP-A y PDP-B
 * se asignan aparte. Después de cada corte vienen tres días: R reporte, V
 * revisión y E envío. El día de envío se cierra la revisión del estudiante y
 * el informe se confirma. Hasta esa confirmación el plan vigente no se mueve.
 *
 * Mínimos (art. 14), sobre el plan que la persona tiene en el corte:
 *   PDP +   asistencia 70, exámenes rendidos 70, promedio 70, simulacro y globales 70
 *   PDP-A   70 / 70 / 65 / 65
 *   PDP-B   70 / 70 / 60 / 60
 *   Estándar  no tiene requisitos de beca
 *
 * Un ciclo incumplido es un llamado (art. 19.1). Dos ciclos seguidos bajan un
 * escalón (art. 19.2). En el Ciclo 1 no hay pérdida, salvo quien no fue alumno
 * en 2026: ahí el Ciclo 1 o el 2 ya bajan el plan (art. 12.4).
 * Dos semanas seguidas sin asistir, sin justificación, pasan al Plan Estándar (art. 19.4).
 * El ascenso es uno solo, en el Corte 5, si los ciclos 3, 4 y 5 cumplen el plan
 * inmediato superior (art. 22). El Plan Estándar no asciende y, si se llegó por
 * pérdida, no se recupera en el año (art. 21.2).
 */
class NC_Pdp {

  public static function etiqueta(string $plan): string {
    switch ($plan) {
      case 'pdp_plus': return 'PDP +';
      case 'pdp_a': return 'PDP-A';
      case 'pdp_b': return 'PDP-B';
      case 'estandar': return 'Plan Estándar';
      default: return 'Plan Estándar';
    }
  }

  public static function rank(string $plan): int {
    switch ($plan) {
      case 'pdp_plus': return 3;
      case 'pdp_a': return 2;
      case 'pdp_b': return 1;
      case 'estandar': return 0;
      default: return -1;
    }
  }

  public static function lower(string $plan): string {
    switch ($plan) {
      case 'pdp_plus': return 'pdp_a';
      case 'pdp_a': return 'pdp_b';
      default: return 'estandar';
    }
  }

  public static function higher(string $plan): ?string {
    switch ($plan) {
      case 'pdp_b': return 'pdp_a';
      case 'pdp_a': return 'pdp_plus';
      default: return null;
    }
  }

  public static function es_plan(string $plan): bool {
    return in_array($plan, ['pdp_plus', 'pdp_a', 'pdp_b', 'estandar'], true);
  }

  /** @return array{clases:int,examenes:int,promedio:int,simulacro:int,globales:int}|null */
  public static function umbrales(string $plan): ?array {
    switch ($plan) {
      case 'pdp_plus':
        return ['clases' => 70, 'examenes' => 70, 'promedio' => 70, 'simulacro' => 70, 'globales' => 70];
      case 'pdp_a':
        return ['clases' => 70, 'examenes' => 70, 'promedio' => 65, 'simulacro' => 65, 'globales' => 65];
      case 'pdp_b':
        return ['clases' => 70, 'examenes' => 70, 'promedio' => 60, 'simulacro' => 60, 'globales' => 60];
      default:
        return null;
    }
  }

  public static function planes_catalogo(): array {
    $out = [];
    foreach (['pdp_plus', 'pdp_a', 'pdp_b', 'estandar'] as $codigo) {
      $out[] = [
        'codigo' => $codigo,
        'etiqueta' => self::etiqueta($codigo),
        'umbrales' => self::umbrales($codigo),
      ];
    }
    return $out;
  }

  public static function clase_examen(string $nombre): string {
    $n = function_exists('mb_strtolower') ? mb_strtolower($nombre, 'UTF-8') : strtolower($nombre);
    if (strpos($n, 'simulacro') !== false) return 'simulacro';
    if (strpos($n, 'global') !== false) return 'global';
    return 'sumativo';
  }

  public static function fecha_larga(string $ymd): string {
    $ts = strtotime($ymd . ' 12:00:00');
    if (!$ts) return $ymd;
    $meses = [1 => 'enero', 2 => 'febrero', 3 => 'marzo', 4 => 'abril', 5 => 'mayo', 6 => 'junio', 7 => 'julio', 8 => 'agosto', 9 => 'septiembre', 10 => 'octubre', 11 => 'noviembre', 12 => 'diciembre'];
    return (int) date('j', $ts) . ' de ' . $meses[(int) date('n', $ts)] . ' de ' . date('Y', $ts);
  }

  public static function mes_es(string $ymd): string {
    $ts = strtotime($ymd . ' 12:00:00');
    if (!$ts) return '';
    $meses = [1 => 'enero', 2 => 'febrero', 3 => 'marzo', 4 => 'abril', 5 => 'mayo', 6 => 'junio', 7 => 'julio', 8 => 'agosto', 9 => 'septiembre', 10 => 'octubre', 11 => 'noviembre', 12 => 'diciembre'];
    return $meses[(int) date('n', $ts)] ?? '';
  }

  public static function hoy(): string {
    return function_exists('current_time') ? current_time('Y-m-d') : date('Y-m-d');
  }

  /**
   * Tres días después del corte: R reporte, V revisión, E envío.
   * El corte de prueba deja la revisión abierta hasta el 30 de diciembre.
   * @return array{reporte:string,revision:string,envio:string}
   */
  public static function fechas_revision(array $corte): array {
    if (self::es_corte_prueba($corte)) {
      return ['reporte' => '2026-12-01', 'revision' => '2026-12-30', 'envio' => '2026-12-31'];
    }
    $dt = DateTime::createFromFormat('Y-m-d', (string) ($corte['hasta'] ?? ''));
    if (!$dt) return ['reporte' => '', 'revision' => '', 'envio' => ''];
    $r = clone $dt;
    $v = clone $dt;
    $e = clone $dt;
    $r->modify('+1 day');
    $v->modify('+2 day');
    $e->modify('+3 day');
    return [
      'reporte' => $r->format('Y-m-d'),
      'revision' => $v->format('Y-m-d'),
      'envio' => $e->format('Y-m-d'),
    ];
  }

  public static function revision_abierta(array $corte, ?string $hoy = null): bool {
    $hoy = $hoy ?: self::hoy();
    $f = self::fechas_revision($corte);
    return $f['reporte'] !== '' && $hoy >= $f['reporte'] && $hoy < $f['envio'];
  }

  public static function fase_corte(array $corte, ?string $hoy = null): string {
    $hoy = $hoy ?: self::hoy();
    $f = self::fechas_revision($corte);
    if ($f['reporte'] === '' || $hoy < $f['reporte']) return 'ciclo';
    if ($hoy < $f['envio']) return 'revision';
    return 'envio';
  }

  /** Sin beca asignada, el estudiante está en Plan Estándar. */
  public static function plan_efectivo(?array $asig): array {
    if ($asig && self::es_plan((string) ($asig['plan'] ?? ''))) return $asig;
    return [
      'plan' => 'estandar',
      'plan_recuperable' => null,
      'vigente_desde' => (string) ($asig['vigente_desde'] ?? ''),
      'alumno_nuevo' => !empty($asig['alumno_nuevo']),
    ];
  }

  private static function ahora(): string {
    return function_exists('current_time') ? current_time('mysql') : date('Y-m-d H:i:s');
  }

  /** @return int[] */
  private static function ids_alumnos_activos(): array {
    global $wpdb;
    $al = $wpdb->prefix . 'conducta_alumnos';
    return self::ints($wpdb->get_col("SELECT id FROM $al WHERE activo=1 ORDER BY id ASC") ?: []);
  }

  /**
   * En el día de reporte emite el informe. En el día de envío cierra la revisión
   * y confirma los informes que no tienen un pedido de cambio.
   */
  public static function sincronizar_calendario(): void {
    static $hecho = false;
    if ($hecho) return;
    $hecho = true;
    $hoy = self::hoy();
    $cortes = self::cortes(2027);
    $prueba = self::corte_prueba_abierto($hoy);
    if ($prueba) $cortes[] = $prueba;
    foreach ($cortes as $c) {
      if (!(int) ($c['evalua'] ?? 0) && !self::es_corte_prueba($c)) continue;
      $f = self::fechas_revision($c);
      if ($f['reporte'] === '' || $hoy < $f['reporte']) continue;
      $existentes = self::reportes_del_corte((int) $c['id']);
      if (!$existentes) self::emitir_corte((int) $c['id'], 0);
      if ($hoy >= $f['envio']) self::cerrar_envio((int) $c['id']);
    }
  }

  private static function cerrar_envio(int $corte_id): void {
    foreach (self::reportes_del_corte($corte_id) as $rep) {
      if (($rep['estado'] ?? '') === 'confirmado') continue;
      if (trim((string) ($rep['estudiante_obs'] ?? '')) !== '') continue;
      self::confirmar((int) $rep['id'], 0, true, 'Cierre automático del día de envío.');
    }
  }

  public static function cuota_siguiente(string $ymd): string {
    $dt = DateTime::createFromFormat('Y-m-d', $ymd);
    if (!$dt) return $ymd;
    $dt->modify('first day of next month');
    return $dt->format('Y-m-d');
  }

  public static function normalizar_ci(string $ci): string {
    return strtoupper((string) preg_replace('/[^0-9A-Za-z]/', '', $ci));
  }

  /** @return int[] */
  private static function ints(array $ids): array {
    $out = [];
    foreach ($ids as $id) {
      $n = (int) $id;
      if ($n > 0) $out[$n] = $n;
    }
    return array_values($out);
  }

  private static function placeholders(array $ids): string {
    return implode(',', array_fill(0, count($ids), '%d'));
  }

  public static function cortes(int $anio = 2027): array {
    global $wpdb;
    $t = NC_Pdp_DB::t('cortes');
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT * FROM $t WHERE anio=%d ORDER BY numero ASC",
      $anio
    ), ARRAY_A);
    return $rows ?: [];
  }

  public static function corte_por_id(int $id): ?array {
    global $wpdb;
    $t = NC_Pdp_DB::t('cortes');
    $row = $wpdb->get_row($wpdb->prepare("SELECT * FROM $t WHERE id=%d", $id), ARRAY_A);
    return $row ?: null;
  }

  /**
   * Antes de que abra el Ciclo 1 de 2027, la ficha muestra todos los simulacros
   * del año en curso, del 1 de enero hasta hoy.
   * @return array{anio:int,numero:int,nombre:string,desde:string,hasta:string,evalua:int,vista_previa:int,solo_simulacro:int}|null
   */
  public static function periodo_de_vista(?string $hoy = null): ?array {
    $hoy = $hoy ?: self::hoy();
    if (self::corte_abierto($hoy)) return null;
    $anio = (int) substr($hoy, 0, 4);
    if ($hoy < '2027-01-18') $anio = 2026;
    $desde = sprintf('%04d-01-01', $anio);
    $fin = sprintf('%04d-12-31', $anio);
    $hasta = $hoy < $fin ? $hoy : $fin;
    if ($hasta < $desde) return null;
    return [
      'anio' => $anio,
      'numero' => 0,
      'nombre' => 'Simulacros ' . $anio,
      'desde' => $desde,
      'hasta' => $hasta,
      'evalua' => 0,
      'vista_previa' => 1,
      'solo_simulacro' => 1,
    ];
  }

  public static function es_corte_prueba(?array $corte): bool {
    return $corte && (int) ($corte['anio'] ?? 0) === 2026 && (int) ($corte['numero'] ?? 0) === 99;
  }

  /** Crea el corte de prueba de diciembre 2026 si todavía no existe. */
  public static function asegurar_corte_prueba(): ?array {
    global $wpdb;
    $t = NC_Pdp_DB::t('cortes');
    $row = $wpdb->get_row($wpdb->prepare(
      "SELECT * FROM $t WHERE anio=%d AND numero=%d",
      2026,
      99
    ), ARRAY_A);
    if ($row) return $row;
    $wpdb->insert($t, [
      'anio' => 2026,
      'numero' => 99,
      'nombre' => 'Corte de prueba',
      'desde' => '2026-01-01',
      'hasta' => '2026-12-31',
      'evalua' => 1,
      'permite_ascenso' => 0,
      'notas' => 'Corte de prueba con los simulacros de 2026. No cambia el plan.',
    ], ['%d', '%d', '%s', '%s', '%s', '%d', '%d', '%s']);
    $id = (int) $wpdb->insert_id;
    if ($id) return self::corte_por_id($id);
    $row = $wpdb->get_row($wpdb->prepare(
      "SELECT * FROM $t WHERE anio=%d AND numero=%d",
      2026,
      99
    ), ARRAY_A);
    return $row ?: null;
  }

  /** @return array<int,array> */
  private static function planes_para_prueba(): array {
    $hoy = self::hoy();
    $out = self::planes_en_fecha($hoy);
    global $wpdb;
    $t = NC_Pdp_DB::t('asignaciones');
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT * FROM $t WHERE vigente_desde>%s ORDER BY alumno_id ASC, vigente_desde ASC, id ASC",
      $hoy
    ), ARRAY_A);
    foreach ($rows ?: [] as $r) {
      $id = (int) $r['alumno_id'];
      if (!isset($out[$id])) $out[$id] = $r;
    }
    return $out;
  }

  private static function metricas_de_prueba(array $m): array {
    if (($m['promedio_sumativo'] ?? null) === null) {
      $m['promedio_sumativo'] = self::promedio_visible($m, true);
    }
    return $m;
  }

  private static function asegurar_informe_prueba(int $alumno_id, array $corte, ?array $plan, ?array $proximo, bool $nuevo): void {
    $existentes = self::reportes_del_corte((int) $corte['id']);
    $prev = $existentes[$alumno_id] ?? null;
    if ($prev && ($prev['estado'] ?? '') !== 'emitido') return;
    $asig = self::plan_efectivo($plan ?: $proximo);
    $asig['alumno_nuevo'] = $nuevo;
    $hasta = self::hoy() < $corte['hasta'] ? self::hoy() : $corte['hasta'];
    $mets = self::metricas_por_alumnos([$alumno_id], $corte, $hasta, true);
    $m = self::metricas_de_prueba($mets[$alumno_id] ?? self::metricas_vacias());
    $viejos = self::reportes_confirmados([$alumno_id]);
    $eval = self::evaluar_alumno($alumno_id, $corte, $asig, $m, $viejos[$alumno_id] ?? []);
    $eval['texto'] = 'Corte de prueba. ' . $eval['texto'] . ' Este corte no cambia el plan.';
    self::guardar_reporte((int) $corte['id'], $eval, $prev);
  }

  public static function corte_prueba_abierto(?string $hoy = null): ?array {
    $hoy = $hoy ?: self::hoy();
    if ($hoy < '2026-12-01' || $hoy > '2026-12-31') return null;
    $corte = self::asegurar_corte_prueba();
    if (!$corte) return null;
    $corte['solo_simulacro'] = 1;
    return $corte;
  }

  public static function corte_abierto(?string $hoy = null): ?array {
    $hoy = $hoy ?: self::hoy();
    foreach (self::cortes(2027) as $c) {
      if (!(int) $c['evalua']) continue;
      if ($hoy >= $c['desde'] && $hoy <= $c['hasta']) return $c;
    }
    foreach (self::cortes(2027) as $c) {
      if ((int) $c['numero'] === 1 && $hoy >= '2027-01-18' && $hoy < $c['desde']) return $c;
    }
    return null;
  }

  public static function cortes_resumen(): array {
    self::sincronizar_calendario();
    global $wpdb;
    $cortes = self::cortes(2027);
    $t = NC_Pdp_DB::t('reportes');
    $counts = $wpdb->get_results("SELECT corte_id, estado, COUNT(*) c FROM $t GROUP BY corte_id, estado", ARRAY_A);
    $map = [];
    foreach ($counts ?: [] as $r) {
      $map[(int) $r['corte_id']][(string) $r['estado']] = (int) $r['c'];
    }
    $hoy = self::hoy();
    $asignados = self::planes_en_fecha($hoy);
    $conBeca = 0;
    foreach ($asignados as $p) {
      if (in_array((string) ($p['plan'] ?? ''), ['pdp_plus', 'pdp_a', 'pdp_b'], true)) $conBeca++;
    }
    $abierto = self::corte_abierto($hoy);
    $prueba = self::corte_prueba_abierto($hoy);
    if ($prueba) array_unshift($cortes, $prueba);
    $out = [];
    foreach ($cortes as $c) {
      $id = (int) $c['id'];
      $est = $map[$id] ?? [];
      $fechas = self::fechas_revision($c);
      $out[] = [
        'id' => $id,
        'anio' => (int) $c['anio'],
        'numero' => (int) $c['numero'],
        'nombre' => $c['nombre'],
        'desde' => $c['desde'],
        'hasta' => $c['hasta'],
        'evalua' => (int) $c['evalua'],
        'permite_ascenso' => (int) $c['permite_ascenso'],
        'notas' => $c['notas'],
        'actual' => ($abierto && (int) $abierto['id'] === $id) || ($prueba && (int) $prueba['id'] === $id),
        'reporte' => $fechas['reporte'],
        'revision' => $fechas['revision'],
        'envio' => $fechas['envio'],
        'fase' => self::fase_corte($c, $hoy),
        'informes' => [
          'emitido' => $est['emitido'] ?? 0,
          'verificado' => $est['verificado'] ?? 0,
          'confirmado' => $est['confirmado'] ?? 0,
        ],
      ];
    }
    return ['cortes' => $out, 'con_plan' => $conBeca, 'hoy' => $hoy];
  }

  /** @return array<int,array> alumno_id => asignación vigente */
  public static function planes_en_fecha(string $fecha): array {
    global $wpdb;
    $t = NC_Pdp_DB::t('asignaciones');
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT * FROM $t WHERE vigente_desde<=%s ORDER BY alumno_id ASC, vigente_desde DESC, id DESC",
      $fecha
    ), ARRAY_A);
    $out = [];
    foreach ($rows ?: [] as $r) {
      $id = (int) $r['alumno_id'];
      if (!isset($out[$id])) $out[$id] = $r;
    }
    return $out;
  }

  public static function plan_en(int $alumno_id, string $fecha): ?array {
    global $wpdb;
    $t = NC_Pdp_DB::t('asignaciones');
    $row = $wpdb->get_row($wpdb->prepare(
      "SELECT * FROM $t WHERE alumno_id=%d AND vigente_desde<=%s ORDER BY vigente_desde DESC, id DESC LIMIT 1",
      $alumno_id,
      $fecha
    ), ARRAY_A);
    return $row ?: null;
  }

  public static function plan_proximo(int $alumno_id, string $fecha): ?array {
    global $wpdb;
    $t = NC_Pdp_DB::t('asignaciones');
    $row = $wpdb->get_row($wpdb->prepare(
      "SELECT * FROM $t WHERE alumno_id=%d AND vigente_desde>%s ORDER BY vigente_desde ASC, id ASC LIMIT 1",
      $alumno_id,
      $fecha
    ), ARRAY_A);
    return $row ?: null;
  }

  private static function insert_asignacion(int $alumno_id, string $plan, string $desde, string $origen, ?int $reporte_id, ?string $anterior, ?string $recuperable, string $nota, int $user_id): bool {
    global $wpdb;
    $ok = $wpdb->insert(NC_Pdp_DB::t('asignaciones'), [
      'alumno_id' => $alumno_id,
      'plan' => $plan,
      'vigente_desde' => $desde,
      'origen' => $origen,
      'reporte_id' => $reporte_id,
      'plan_anterior' => $anterior,
      'plan_recuperable' => $recuperable,
      'nota' => $nota,
      'creado_por' => $user_id ?: null,
      'created_at' => self::ahora(),
    ]);
    return $ok !== false;
  }

  public static function set_alumno_nuevo(int $alumno_id, bool $nuevo): void {
    global $wpdb;
    $t = NC_Pdp_DB::t('perfiles');
    $wpdb->query($wpdb->prepare(
      "INSERT INTO $t (alumno_id, alumno_nuevo, updated_at) VALUES (%d, %d, %s)
       ON DUPLICATE KEY UPDATE alumno_nuevo=VALUES(alumno_nuevo), updated_at=VALUES(updated_at)",
      $alumno_id,
      $nuevo ? 1 : 0,
      self::ahora()
    ));
  }

  public static function alumno_nuevo(int $alumno_id): bool {
    global $wpdb;
    $t = NC_Pdp_DB::t('perfiles');
    $v = $wpdb->get_var($wpdb->prepare("SELECT alumno_nuevo FROM $t WHERE alumno_id=%d", $alumno_id));
    return (int) $v === 1;
  }

  /** @return array{ok:bool,mensaje:string,sin_cambio?:bool} */
  public static function asignar_manual(int $alumno_id, string $plan, string $desde, bool $alumno_nuevo, string $nota, int $user_id): array {
    if (!self::es_plan($plan)) return ['ok' => false, 'mensaje' => 'Plan no válido.'];
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $desde)) $desde = self::hoy();
    if (!self::alumno_activo($alumno_id)) return ['ok' => false, 'mensaje' => 'No encontramos a ese estudiante.'];
    self::set_alumno_nuevo($alumno_id, $alumno_nuevo);
    $prev = self::plan_en($alumno_id, $desde);
    if ($prev && (string) $prev['plan'] === $plan && (string) $prev['vigente_desde'] === $desde) {
      return ['ok' => true, 'mensaje' => 'El plan ya estaba asignado. Se actualizó la marca de alumno nuevo.', 'sin_cambio' => true];
    }
    $rec = $prev['plan_recuperable'] ?? null;
    if ($rec === '') $rec = null;
    if ($plan === 'estandar' || ($rec && ($plan === $rec || self::rank($plan) > self::rank((string) $rec)))) {
      $rec = null;
    }
    $ok = self::insert_asignacion(
      $alumno_id,
      $plan,
      $desde,
      'manual',
      null,
      $prev['plan'] ?? null,
      $rec,
      $nota,
      $user_id
    );
    if (!$ok) return ['ok' => false, 'mensaje' => 'No se pudo guardar el plan.'];
    return ['ok' => true, 'mensaje' => 'Plan asignado.'];
  }

  public static function asignar_curso(int $curso_id, string $plan, string $desde, bool $solo_sin_plan, bool $marcar_nuevos, int $user_id): array {
    if (!self::es_plan($plan)) return ['ok' => false, 'mensaje' => 'Plan no válido.', 'asignados' => 0, 'omitidos' => 0];
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $desde)) $desde = self::hoy();
    $ids = self::alumnos_de_curso($curso_id);
    $asignados = 0;
    $omitidos = 0;
    foreach ($ids as $id) {
      $prev = self::plan_en($id, $desde);
      if ($solo_sin_plan && $prev) {
        $omitidos++;
        continue;
      }
      $res = self::asignar_manual($id, $plan, $desde, $marcar_nuevos ? true : self::alumno_nuevo($id), 'Asignación por curso', $user_id);
      if (!empty($res['ok'])) $asignados++;
    }
    return ['ok' => true, 'mensaje' => 'Listo.', 'asignados' => $asignados, 'omitidos' => $omitidos];
  }

  /**
   * Estudiantes activos del curso, con el plan que tienen hoy.
   * @return array<int,array>
   */
  public static function listar_curso(int $curso_id): array {
    if ($curso_id <= 0) return [];
    global $wpdb;
    $al = $wpdb->prefix . 'conducta_alumnos';
    $ac = $wpdb->prefix . 'conducta_alumno_cursos';
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT DISTINCT a.id, a.nombres, a.apellidos, a.ci
       FROM $al a
       LEFT JOIN $ac ac ON ac.alumno_id=a.id AND ac.activo=1
       WHERE a.activo=1 AND (a.curso_id=%d OR ac.curso_id=%d)
       ORDER BY a.apellidos ASC, a.nombres ASC",
      $curso_id,
      $curso_id
    ), ARRAY_A);
    if (!$rows) return [];
    $ids = [];
    foreach ($rows as $r) $ids[] = (int) $r['id'];
    $planes = self::planes_en_fecha(self::hoy());
    $perfiles = self::perfiles($ids);
    $out = [];
    foreach ($rows as $r) {
      $id = (int) $r['id'];
      $plan = $planes[$id]['plan'] ?? '';
      $out[] = [
        'id' => $id,
        'nombres' => $r['nombres'],
        'apellidos' => $r['apellidos'],
        'ci' => $r['ci'],
        'plan' => $plan ?: 'estandar',
        'plan_etiqueta' => self::etiqueta($plan ?: 'estandar'),
        'alumno_nuevo' => !empty($perfiles[$id]['alumno_nuevo']),
      ];
    }
    return $out;
  }

  /**
   * Asigna la misma beca a los estudiantes elegidos de la lista.
   * Si $alumno_nuevo es null, no toca la marca del artículo 12.4.
   * @return array{ok:bool,mensaje:string,asignados:int}
   */
  public static function asignar_varios(array $ids, string $plan, string $desde, ?bool $alumno_nuevo, int $user_id): array {
    $ids = self::ints($ids);
    if (!$ids) return ['ok' => false, 'mensaje' => 'Marcá al menos un estudiante.', 'asignados' => 0];
    if (!self::es_plan($plan)) return ['ok' => false, 'mensaje' => 'Elegí una beca.', 'asignados' => 0];
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $desde)) $desde = self::hoy();
    $n = 0;
    foreach ($ids as $id) {
      $nuevo = $alumno_nuevo === null ? self::alumno_nuevo($id) : $alumno_nuevo;
      $res = self::asignar_manual($id, $plan, $desde, $nuevo, 'Asignación desde el curso', $user_id);
      if (!empty($res['ok'])) $n++;
    }
    return ['ok' => true, 'mensaje' => 'Beca asignada a ' . $n . ' estudiante' . ($n === 1 ? '' : 's') . '.', 'asignados' => $n];
  }

  /** @return int[] */
  private static function alumnos_de_curso(int $curso_id): array {
    global $wpdb;
    $al = $wpdb->prefix . 'conducta_alumnos';
    $ac = $wpdb->prefix . 'conducta_alumno_cursos';
    $rows = $wpdb->get_col($wpdb->prepare(
      "SELECT DISTINCT a.id FROM $al a
       LEFT JOIN $ac ac ON ac.alumno_id=a.id AND ac.activo=1
       WHERE a.activo=1 AND (a.curso_id=%d OR ac.curso_id=%d)",
      $curso_id,
      $curso_id
    ));
    return self::ints($rows ?: []);
  }

  private static function alumno_activo(int $alumno_id): bool {
    global $wpdb;
    $t = $wpdb->prefix . 'conducta_alumnos';
    return (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $t WHERE id=%d AND activo=1", $alumno_id)) > 0;
  }

  public static function buscar_alumnos(string $q): array {
    global $wpdb;
    $q = trim($q);
    if ($q === '') return [];
    $like = '%' . $wpdb->esc_like($q) . '%';
    $ci = '%' . $wpdb->esc_like(self::normalizar_ci($q)) . '%';
    $al = $wpdb->prefix . 'conducta_alumnos';
    $car = $wpdb->prefix . 'conducta_carreras';
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT a.id, a.nombres, a.apellidos, a.ci, a.foto_url, a.subgrupo, car.nombre AS carrera
       FROM $al a
       LEFT JOIN $car car ON car.id=a.carrera_id
       WHERE a.activo=1 AND (
         a.nombres LIKE %s OR a.apellidos LIKE %s OR CONCAT(a.nombres,' ',a.apellidos) LIKE %s
         OR CONCAT(a.apellidos,' ',a.nombres) LIKE %s
         OR a.ci LIKE %s OR REPLACE(REPLACE(REPLACE(a.ci,'.',''),'-',''),' ','') LIKE %s
       )
       ORDER BY a.apellidos ASC, a.nombres ASC
       LIMIT 25",
      $like, $like, $like, $like, $like, $ci
    ), ARRAY_A);
    if (!$rows) return [];
    $ids = [];
    foreach ($rows as $r) $ids[] = (int) $r['id'];
    $planes = [];
    foreach (self::planes_en_fecha(self::hoy()) as $aid => $p) {
      if (in_array((int) $aid, $ids, true)) $planes[(int) $aid] = $p;
    }
    $cuentas = self::cuentas_de($ids);
    $contexto = self::contexto_busqueda($ids);
    $out = [];
    foreach ($rows as $r) {
      $id = (int) $r['id'];
      $plan = $planes[$id]['plan'] ?? '';
      $ctx = $contexto[$id] ?? ['cursos' => [], 'grupos' => []];
      $out[] = [
        'id' => $id,
        'nombres' => $r['nombres'],
        'apellidos' => $r['apellidos'],
        'ci' => $r['ci'],
        'carrera' => $r['carrera'] ?: '',
        'subgrupo' => $r['subgrupo'] ?: '',
        'cursos' => $ctx['cursos'],
        'grupos' => $ctx['grupos'],
        'curso' => $ctx['cursos'][0] ?? '',
        'foto_url' => self::foto_admin($r['foto_url'] ?? ''),
        'plan' => $plan ?: 'estandar',
        'plan_etiqueta' => self::etiqueta($plan ?: 'estandar'),
        'email' => $cuentas[$id]['email'] ?? '',
        'user_id' => isset($cuentas[$id]) ? (int) $cuentas[$id]['user_id'] : 0,
      ];
    }
    return $out;
  }

  /** @return array<int,array{cursos:string[],grupos:string[]}> */
  private static function contexto_busqueda(array $ids): array {
    $ids = self::ints($ids);
    $out = [];
    foreach ($ids as $id) $out[$id] = ['cursos' => [], 'grupos' => []];
    if (!$ids) return $out;
    global $wpdb;
    $ph = self::placeholders($ids);
    $al = $wpdb->prefix . 'conducta_alumnos';
    $cu = $wpdb->prefix . 'conducta_cursos';
    $ac = $wpdb->prefix . 'conducta_alumno_cursos';
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT a.id AS alumno_id, c.nombre
       FROM $al a INNER JOIN $cu c ON c.id=a.curso_id
       WHERE a.id IN ($ph) AND a.curso_id IS NOT NULL AND a.curso_id<>0",
      $ids
    ), ARRAY_A);
    foreach ($rows ?: [] as $r) {
      if ($r['nombre'] !== '') $out[(int) $r['alumno_id']]['cursos'][$r['nombre']] = $r['nombre'];
    }
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT ac.alumno_id, c.nombre
       FROM $ac ac INNER JOIN $cu c ON c.id=ac.curso_id
       WHERE ac.activo=1 AND ac.alumno_id IN ($ph)",
      $ids
    ), ARRAY_A);
    foreach ($rows ?: [] as $r) {
      if ($r['nombre'] !== '') $out[(int) $r['alumno_id']]['cursos'][$r['nombre']] = $r['nombre'];
    }
    $gr = NC_DB::table_grupos();
    $aa = $wpdb->prefix . 'conducta_alumno_aulas';
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT x.alumno_id, g.nombre FROM (
         SELECT id AS alumno_id, grupo_id AS gid FROM $al WHERE id IN ($ph) AND grupo_id IS NOT NULL AND grupo_id<>0
         UNION
         SELECT id AS alumno_id, aula_id AS gid FROM $al WHERE id IN ($ph) AND aula_id IS NOT NULL AND aula_id<>0
         UNION
         SELECT alumno_id, aula_id AS gid FROM $aa WHERE activo=1 AND alumno_id IN ($ph)
       ) x INNER JOIN $gr g ON g.id=x.gid",
      array_merge($ids, $ids, $ids)
    ), ARRAY_A);
    foreach ($rows ?: [] as $r) {
      if ($r['nombre'] !== '') $out[(int) $r['alumno_id']]['grupos'][$r['nombre']] = $r['nombre'];
    }
    foreach ($out as $id => $row) {
      $cursos = array_values($row['cursos']);
      $grupos = array_values($row['grupos']);
      sort($cursos);
      sort($grupos);
      $out[$id] = ['cursos' => $cursos, 'grupos' => $grupos];
    }
    return $out;
  }

  /** @return array<int,array> */
  private static function cuentas_de(array $ids): array {
    $ids = self::ints($ids);
    if (!$ids) return [];
    global $wpdb;
    $t = NC_Pdp_DB::t('cuentas');
    $ph = self::placeholders($ids);
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT * FROM $t WHERE estado='activo' AND alumno_id IN ($ph)",
      $ids
    ), ARRAY_A);
    $out = [];
    foreach ($rows ?: [] as $r) $out[(int) $r['alumno_id']] = $r;
    return $out;
  }

  public static function alumno_por_ci(string $ci): ?array {
    $n = self::normalizar_ci($ci);
    if (strlen($n) < 4) return null;
    global $wpdb;
    $t = $wpdb->prefix . 'conducta_alumnos';
    $rows = $wpdb->get_results("SELECT id, ci, nombres, apellidos FROM $t WHERE activo=1", ARRAY_A);
    foreach ($rows ?: [] as $r) {
      if (self::normalizar_ci((string) $r['ci']) === $n) return $r;
    }
    return null;
  }

  public static function alumno_id_de_usuario(int $user_id): int {
    global $wpdb;
    $t = NC_Pdp_DB::t('cuentas');
    return (int) $wpdb->get_var($wpdb->prepare(
      "SELECT alumno_id FROM $t WHERE user_id=%d AND estado='activo'",
      $user_id
    ));
  }

  /** @return array{ok:bool,mensaje:string} */
  public static function solicitar_vinculo(int $user_id, string $ci): array {
    if (self::alumno_id_de_usuario($user_id) > 0) {
      return ['ok' => false, 'mensaje' => 'Tu cuenta de Google ya está vinculada.'];
    }
    $alumno = self::alumno_por_ci($ci);
    if (!$alumno) return ['ok' => false, 'mensaje' => 'No encontramos esa cédula en el OPM. Revisala o avisá a administración.'];
    $cuentas = self::cuentas_de([(int) $alumno['id']]);
    if (!empty($cuentas[(int) $alumno['id']])) {
      return ['ok' => false, 'mensaje' => 'Esa cédula ya está vinculada a otra cuenta. Avisá a administración.'];
    }
    $user = get_userdata($user_id);
    $email = $user ? (string) $user->user_email : '';
    global $wpdb;
    $t = NC_Pdp_DB::t('solicitudes');
    $pend = $wpdb->get_row($wpdb->prepare(
      "SELECT id FROM $t WHERE user_id=%d AND estado='pendiente' ORDER BY id DESC LIMIT 1",
      $user_id
    ), ARRAY_A);
    $data = [
      'email' => $email,
      'ci' => self::normalizar_ci($ci),
      'alumno_id' => (int) $alumno['id'],
      'estado' => 'pendiente',
    ];
    if ($pend) {
      $wpdb->update($t, $data, ['id' => (int) $pend['id']]);
    } else {
      $data['user_id'] = $user_id;
      $data['created_at'] = self::ahora();
      $wpdb->insert($t, $data);
    }
    return ['ok' => true, 'mensaje' => 'Listo. Administración tiene que aprobar el vínculo. Cuando lo haga, actualizá esta página.'];
  }

  public static function solicitud_de_usuario(int $user_id): ?array {
    global $wpdb;
    $t = NC_Pdp_DB::t('solicitudes');
    $al = $wpdb->prefix . 'conducta_alumnos';
    $row = $wpdb->get_row($wpdb->prepare(
      "SELECT s.*, a.nombres, a.apellidos
       FROM $t s
       LEFT JOIN $al a ON a.id=s.alumno_id
       WHERE s.user_id=%d
       ORDER BY s.id DESC LIMIT 1",
      $user_id
    ), ARRAY_A);
    return $row ?: null;
  }

  public static function solicitudes(string $estado = 'pendiente'): array {
    global $wpdb;
    $t = NC_Pdp_DB::t('solicitudes');
    $al = $wpdb->prefix . 'conducta_alumnos';
    $where = '';
    $params = [];
    if ($estado !== '' && $estado !== 'todas') {
      $where = 'WHERE s.estado=%s';
      $params[] = $estado;
    }
    $sql = "SELECT s.*, a.nombres, a.apellidos, a.ci AS ci_alumno
            FROM $t s
            LEFT JOIN $al a ON a.id=s.alumno_id
            $where
            ORDER BY s.id DESC
            LIMIT 100";
    $rows = $params
      ? $wpdb->get_results($wpdb->prepare($sql, $params), ARRAY_A)
      : $wpdb->get_results($sql, ARRAY_A);
    $out = [];
    foreach ($rows ?: [] as $r) {
      $out[] = self::solicitud_publica($r);
    }
    return $out;
  }

  private static function solicitud_publica(array $r): array {
    return [
      'id' => (int) $r['id'],
      'user_id' => (int) $r['user_id'],
      'email' => $r['email'],
      'ci' => $r['ci'],
      'alumno_id' => $r['alumno_id'] ? (int) $r['alumno_id'] : 0,
      'alumno' => trim(((string) ($r['nombres'] ?? '')) . ' ' . ((string) ($r['apellidos'] ?? ''))),
      'estado' => $r['estado'],
      'nota' => $r['nota'],
      'created_at' => $r['created_at'],
    ];
  }

  /** @return array{ok:bool,mensaje:string} */
  public static function resolver_solicitud(int $id, string $accion, string $nota, int $admin_id): array {
    global $wpdb;
    $t = NC_Pdp_DB::t('solicitudes');
    $row = $wpdb->get_row($wpdb->prepare("SELECT * FROM $t WHERE id=%d", $id), ARRAY_A);
    if (!$row) return ['ok' => false, 'mensaje' => 'Solicitud no encontrada.'];
    if ($row['estado'] !== 'pendiente') return ['ok' => false, 'mensaje' => 'Esa solicitud ya fue resuelta.'];
    if ($accion === 'rechazar') {
      $wpdb->update($t, [
        'estado' => 'rechazada',
        'nota' => $nota,
        'resuelto_por' => $admin_id,
        'resuelto_at' => self::ahora(),
      ], ['id' => $id]);
      return ['ok' => true, 'mensaje' => 'Solicitud rechazada.'];
    }
    $res = self::vincular((int) $row['alumno_id'], (int) $row['user_id'], (string) $row['email'], $admin_id);
    if (!$res['ok']) return $res;
    $wpdb->update($t, [
      'estado' => 'aprobada',
      'nota' => $nota,
      'resuelto_por' => $admin_id,
      'resuelto_at' => self::ahora(),
    ], ['id' => $id]);
    return ['ok' => true, 'mensaje' => 'Cuenta vinculada.'];
  }

  /** @return array{ok:bool,mensaje:string} */
  public static function vincular_email(int $alumno_id, string $email, int $admin_id): array {
    $email = sanitize_email($email);
    if (!$email || !is_email($email)) return ['ok' => false, 'mensaje' => 'El correo no es válido.'];
    $user = get_user_by('email', $email);
    if (!$user) {
      return ['ok' => false, 'mensaje' => 'No hay una cuenta con ese correo. El estudiante tiene que entrar una vez con Google.'];
    }
    $res = self::vincular($alumno_id, (int) $user->ID, $email, $admin_id);
    if ($res['ok']) {
      global $wpdb;
      $t = NC_Pdp_DB::t('solicitudes');
      $wpdb->query($wpdb->prepare(
        "UPDATE $t SET estado='aprobada', resuelto_por=%d, resuelto_at=%s WHERE user_id=%d AND estado='pendiente'",
        $admin_id,
        self::ahora(),
        (int) $user->ID
      ));
    }
    return $res;
  }

  /** @return array{ok:bool,mensaje:string} */
  private static function vincular(int $alumno_id, int $user_id, string $email, int $admin_id): array {
    if ($alumno_id <= 0 || $user_id <= 0) return ['ok' => false, 'mensaje' => 'Faltan datos para vincular.'];
    if (!self::alumno_activo($alumno_id)) return ['ok' => false, 'mensaje' => 'No encontramos a ese estudiante.'];
    $cuentas = self::cuentas_de([$alumno_id]);
    if (!empty($cuentas[$alumno_id]) && (int) $cuentas[$alumno_id]['user_id'] !== $user_id) {
      return ['ok' => false, 'mensaje' => 'Ese estudiante ya está vinculado a otra cuenta.'];
    }
    $otro = self::alumno_id_de_usuario($user_id);
    if ($otro && $otro !== $alumno_id) {
      return ['ok' => false, 'mensaje' => 'Esa cuenta de Google ya está vinculada a otro estudiante.'];
    }
    if ($otro === $alumno_id) return ['ok' => true, 'mensaje' => 'Ya estaba vinculada.'];
    global $wpdb;
    $ok = $wpdb->insert(NC_Pdp_DB::t('cuentas'), [
      'alumno_id' => $alumno_id,
      'user_id' => $user_id,
      'email' => $email,
      'estado' => 'activo',
      'vinculado_por' => $admin_id ?: null,
      'created_at' => self::ahora(),
    ]);
    if ($ok === false) return ['ok' => false, 'mensaje' => 'No se pudo guardar el vínculo.'];
    return ['ok' => true, 'mensaje' => 'Cuenta vinculada.'];
  }

  /** @return array{ok:bool,mensaje:string} */
  public static function desvincular(int $alumno_id): array {
    if ($alumno_id <= 0) return ['ok' => false, 'mensaje' => 'Falta el estudiante.'];
    global $wpdb;
    $deleted = $wpdb->delete(NC_Pdp_DB::t('cuentas'), ['alumno_id' => $alumno_id], ['%d']);
    if ($deleted === false) return ['ok' => false, 'mensaje' => 'No se pudo quitar el vínculo.'];
    if (!$deleted) return ['ok' => false, 'mensaje' => 'Ese estudiante no tiene una cuenta de Google vinculada.'];
    return ['ok' => true, 'mensaje' => 'Vínculo quitado. El estudiante puede volver a pedir la unión con su cédula.'];
  }

  public static function listar_cuentas(): array {
    global $wpdb;
    $t = NC_Pdp_DB::t('cuentas');
    $al = $wpdb->prefix . 'conducta_alumnos';
    $rows = $wpdb->get_results(
      "SELECT c.alumno_id, c.user_id, c.email, c.created_at, a.nombres, a.apellidos, a.ci
       FROM $t c
       LEFT JOIN $al a ON a.id=c.alumno_id
       WHERE c.estado='activo'
       ORDER BY a.apellidos, a.nombres, c.email
       LIMIT 400",
      ARRAY_A
    );
    $out = [];
    foreach ($rows ?: [] as $r) {
      $out[] = [
        'alumno_id' => (int) $r['alumno_id'],
        'user_id' => (int) $r['user_id'],
        'email' => (string) $r['email'],
        'nombres' => (string) ($r['nombres'] ?? ''),
        'apellidos' => (string) ($r['apellidos'] ?? ''),
        'ci' => (string) ($r['ci'] ?? ''),
        'created_at' => (string) ($r['created_at'] ?? ''),
      ];
    }
    return $out;
  }

  public static function buscar_usuarios(string $q): array {
    $q = trim($q);
    if (strlen($q) < 2) return [];
    $users = get_users([
      'search' => '*' . $q . '*',
      'search_columns' => ['user_email', 'display_name', 'user_login'],
      'number' => 15,
    ]);
    $out = [];
    foreach ($users as $u) {
      $aid = self::alumno_id_de_usuario((int) $u->ID);
      $cab = $aid ? self::cabecera($aid) : null;
      $out[] = [
        'id' => (int) $u->ID,
        'email' => $u->user_email,
        'nombre' => $u->display_name,
        'alumno_id' => $aid,
        'alumno' => $cab ? trim(((string) $cab['apellidos']) . ', ' . ((string) $cab['nombres'])) : '',
        'ci' => $cab ? (string) $cab['ci'] : '',
      ];
    }
    return $out;
  }

  private static function foto_admin($url): string {
    $url = trim((string) $url);
    if ($url === '' || $url === '0') return '';
    if (preg_match('#^https?://#i', $url)) return $url;
    if (isset($url[0]) && $url[0] === '/' && function_exists('home_url')) return home_url($url);
    return $url;
  }

  public static function metricas_vacias(): array {
    return [
      'asistencia_clases' => null,
      'clases_presentes' => 0,
      'clases_total' => 0,
      'asistencia_examenes' => null,
      'examenes_rendidos' => 0,
      'examenes_esperados' => 0,
      'promedio_sumativo' => null,
      'simulacros' => [],
      'globales' => [],
      'sumativos' => [],
      'conducta_ok' => null,
      'conducta_nota' => 'Sin evaluación de conducta en el ciclo.',
      'dos_semanas' => false,
    ];
  }

  /**
   * @param int[] $alumno_ids
   * @return array<int,array>
   */
  public static function metricas_por_alumnos(array $alumno_ids, array $corte, string $hasta_tope, bool $contar_simulacro = false): array {
    $alumno_ids = self::ints($alumno_ids);
    $base = [];
    foreach ($alumno_ids as $id) $base[$id] = self::metricas_vacias();
    if (!$alumno_ids) return $base;

    $asis_desde = $corte['desde'];
    $exam_desde = $corte['desde'];
    if ((int) $corte['anio'] === 2027 && (int) $corte['numero'] === 1) {
      $asis_desde = '2027-01-18';
    }
    $hasta = $hasta_tope < $corte['hasta'] ? $hasta_tope : $corte['hasta'];
    if ($hasta < $asis_desde) return $base;

    global $wpdb;
    [$cursos, $aulas] = self::pertenencias($alumno_ids);

    $t_ex = $wpdb->prefix . 'conducta_examenes';
    $examenes = $wpdb->get_results($wpdb->prepare(
      "SELECT id, nombre, fecha, tipo, curso_id FROM $t_ex WHERE activo=1 AND fecha>=%s AND fecha<=%s",
      $exam_desde,
      $hasta
    ), ARRAY_A) ?: [];

    $exam_ids = [];
    foreach ($examenes as $e) $exam_ids[] = (int) $e['id'];
    $exam_aulas = [];
    $pts = [];
    $res = [];
    $maximos = [];

    if ($exam_ids) {
      $ph = self::placeholders($exam_ids);
      $t_ea = $wpdb->prefix . 'conducta_examen_aulas';
      $rows = $wpdb->get_results($wpdb->prepare("SELECT examen_id, aula_id FROM $t_ea WHERE examen_id IN ($ph)", $exam_ids), ARRAY_A);
      foreach ($rows ?: [] as $r) $exam_aulas[(int) $r['examen_id']][] = (int) $r['aula_id'];

      $phA = self::placeholders($alumno_ids);
      $t_ep = $wpdb->prefix . 'conducta_examen_puntajes';
      $params = array_merge($exam_ids, $alumno_ids);
      $rows = $wpdb->get_results($wpdb->prepare(
        "SELECT examen_id, alumno_id, SUM(puntaje) pts FROM $t_ep WHERE examen_id IN ($ph) AND alumno_id IN ($phA) GROUP BY examen_id, alumno_id",
        $params
      ), ARRAY_A);
      foreach ($rows ?: [] as $r) $pts[(int) $r['examen_id']][(int) $r['alumno_id']] = (float) $r['pts'];

      $t_er = $wpdb->prefix . 'conducta_examen_resultados';
      $rows = $wpdb->get_results($wpdb->prepare(
        "SELECT examen_id, alumno_id, total FROM $t_er WHERE examen_id IN ($ph) AND alumno_id IN ($phA)",
        $params
      ), ARRAY_A);
      foreach ($rows ?: [] as $r) $res[(int) $r['examen_id']][(int) $r['alumno_id']] = (float) $r['total'];

      $t_em = $wpdb->prefix . 'conducta_examen_materias';
      $t_et = $wpdb->prefix . 'conducta_examen_temas';
      $rowsM = $wpdb->get_results($wpdb->prepare("SELECT examen_id, SUM(puntos_maximos) m FROM $t_em WHERE examen_id IN ($ph) GROUP BY examen_id", $exam_ids), ARRAY_A);
      $rowsT = $wpdb->get_results($wpdb->prepare("SELECT examen_id, SUM(puntos_maximos) m FROM $t_et WHERE examen_id IN ($ph) GROUP BY examen_id", $exam_ids), ARRAY_A);
      foreach ($rowsM ?: [] as $r) $maximos[(int) $r['examen_id']] = (float) $r['m'];
      foreach ($rowsT ?: [] as $r) {
        $id = (int) $r['examen_id'];
        if (empty($maximos[$id])) $maximos[$id] = (float) $r['m'];
      }
    }

    $t_items = $wpdb->prefix . 'conducta_asistencia_items';
    $t_asis = $wpdb->prefix . 'conducta_asistencias';
    $sim_sql = self::sql_es_simulacro('s');
    $solo_sim = !empty($corte['solo_simulacro']);
    $phA = self::placeholders($alumno_ids);
    $params = array_merge($alumno_ids, [$asis_desde, $hasta, '%justif%']);
    $att_rows = $wpdb->get_results($wpdb->prepare(
      "SELECT i.alumno_id, s.fecha, i.asistio, $sim_sql AS es_simulacro
       FROM $t_items i
       INNER JOIN $t_asis s ON s.id=i.asistencia_id AND s.activo=1
       WHERE i.alumno_id IN ($phA) AND s.fecha>=%s AND s.fecha<=%s
         AND (i.observacion IS NULL OR i.observacion NOT LIKE %s)",
      $params
    ), ARRAY_A) ?: [];
    $att = [];
    foreach ($att_rows as $r) $att[(int) $r['alumno_id']][] = $r;

    $conducta = self::conducta_por_alumnos($alumno_ids, $exam_desde, $hasta);

    foreach ($alumno_ids as $aid) {
      $m = self::metricas_vacias();
      $clases = $att[$aid] ?? [];
      $presentes = 0;
      $total = 0;
      foreach ($clases as $row) {
        $es_sim = (int) $row['es_simulacro'] === 1;
        if ($solo_sim && !$es_sim) continue;
        if (!$solo_sim && !$contar_simulacro && $es_sim) continue;
        $total++;
        if ((int) $row['asistio'] === 1) $presentes++;
      }
      $m['clases_presentes'] = $presentes;
      $m['clases_total'] = $total;
      $m['asistencia_clases'] = $total > 0 ? round($presentes / $total * 100, 1) : null;
      $m['dos_semanas'] = self::dos_semanas($clases, $hasta_tope);

      $esperados = 0;
      $rendidos = 0;
      $sum_pct = [];
      $sims = [];
      $globs = [];
      $sums = [];
      foreach ($examenes as $e) {
        $eid = (int) $e['id'];
        $match = false;
        $curso_ex = (int) ($e['curso_id'] ?? 0);
        if ($curso_ex && in_array($curso_ex, $cursos[$aid] ?? [], true)) $match = true;
        if (!$match && !empty($exam_aulas[$eid])) {
          foreach ($exam_aulas[$eid] as $aula) {
            if (in_array((int) $aula, $aulas[$aid] ?? [], true)) {
              $match = true;
              break;
            }
          }
        }
        $tiene_pts = isset($pts[$eid][$aid]);
        $tiene_res = isset($res[$eid][$aid]);
        if ($tiene_pts || $tiene_res) $match = true;
        if (!$match) continue;
        $clase = self::clase_examen((string) $e['nombre']);
        if ($solo_sim && $clase !== 'simulacro') continue;
        $esperados++;
        $rindio = $tiene_pts || $tiene_res;
        if ($rindio) $rendidos++;
        $max = $maximos[$eid] ?? 0;
        $base_pts = $tiene_pts ? $pts[$eid][$aid] : ($tiene_res ? $res[$eid][$aid] : null);
        $pct = ($rindio && $max > 0 && $base_pts !== null) ? round(max(0, min(100, $base_pts / $max * 100)), 1) : null;
        $item = [
          'id' => $eid,
          'nombre' => $e['nombre'],
          'fecha' => $e['fecha'],
          'rindio' => $rindio,
          'porcentaje' => $pct,
        ];
        if ($clase === 'simulacro') $sims[] = $item;
        elseif ($clase === 'global') $globs[] = $item;
        else {
          $sums[] = $item;
          if ($pct !== null) $sum_pct[] = $pct;
        }
      }
      $m['examenes_esperados'] = $esperados;
      $m['examenes_rendidos'] = $rendidos;
      $m['asistencia_examenes'] = $esperados > 0 ? round($rendidos / $esperados * 100, 1) : null;
      $m['promedio_sumativo'] = $sum_pct ? round(array_sum($sum_pct) / count($sum_pct), 1) : null;
      $m['simulacros'] = $sims;
      $m['globales'] = $globs;
      $m['sumativos'] = $sums;
      $cond = $conducta[$aid] ?? ['ok' => null, 'nota' => 'Sin evaluación de conducta en el ciclo.'];
      $m['conducta_ok'] = $cond['ok'];
      $m['conducta_nota'] = $cond['nota'];
      $base[$aid] = $m;
    }
    return $base;
  }

  private static function columna_existe(string $table, string $col): bool {
    global $wpdb;
    $found = $wpdb->get_var($wpdb->prepare("SHOW COLUMNS FROM `$table` LIKE %s", $col));
    return !empty($found);
  }

  /** @return array<int,array{ok:?bool,nota:string}> */
  private static function conducta_por_alumnos(array $ids, string $desde, string $hasta): array {
    global $wpdb;
    $ph = self::placeholders($ids);
    $params = array_merge($ids, [$desde, $hasta]);
    $filas = [];
    $t_items = $wpdb->prefix . 'conducta_evaluaciones_items';
    $t_hdr = $wpdb->prefix . 'conducta_evaluaciones_hdr';
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT i.alumno_id, i.responsabilidad_academica, i.respeto_convivencia, i.participacion_actitud,
              i.autocontrol_disciplina, i.autonomia_compromiso, i.presentacion_orden,
              i.observacion, h.observacion_general
       FROM $t_items i
       INNER JOIN $t_hdr h ON h.id=i.evaluacion_id AND h.activo=1
       WHERE i.alumno_id IN ($ph) AND h.fecha>=%s AND h.fecha<=%s",
      $params
    ), ARRAY_A);
    foreach ($rows ?: [] as $r) $filas[(int) $r['alumno_id']][] = $r;

    $t_legacy = $wpdb->prefix . 'conducta_evaluaciones';
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT alumno_id, c1 AS responsabilidad_academica, c2 AS respeto_convivencia, c3 AS participacion_actitud,
              c4 AS autocontrol_disciplina, c5 AS autonomia_compromiso, c6 AS presentacion_orden,
              observacion, '' AS observacion_general
       FROM $t_legacy
       WHERE alumno_id IN ($ph) AND fecha>=%s AND fecha<=%s",
      $params
    ), ARRAY_A);
    foreach ($rows ?: [] as $r) $filas[(int) $r['alumno_id']][] = $r;

    $out = [];
    foreach ($ids as $id) $out[$id] = self::analizar_conducta($filas[$id] ?? []);
    return $out;
  }

  private static function analizar_conducta(array $filas): array {
    if (!$filas) return ['ok' => null, 'nota' => 'Sin evaluación de conducta en el ciclo.'];
    $keys = ['responsabilidad_academica', 'respeto_convivencia', 'participacion_actitud', 'autocontrol_disciplina', 'autonomia_compromiso', 'presentacion_orden'];
    $any_zero = false;
    $any_pos = false;
    $sancion = false;
    foreach ($filas as $f) {
      $obs = trim(((string) ($f['observacion'] ?? '')) . ' ' . ((string) ($f['observacion_general'] ?? '')));
      if ($obs !== '' && preg_match('/sanci[oó]n|falta grave|expulsi/iu', $obs)) $sancion = true;
      foreach ($keys as $k) {
        if (!isset($f[$k]) || $f[$k] === '' || $f[$k] === null) continue;
        $v = (int) $f[$k];
        if ($v === 0) $any_zero = true;
        if ($v > 0) $any_pos = true;
      }
    }
    if ($sancion) return ['ok' => false, 'nota' => 'Hay una observación de sanción o falta grave en el ciclo.'];
    if ($any_zero && $any_pos) return ['ok' => false, 'nota' => 'Hay una dimensión en 0 (inaceptable) en una evaluación del ciclo.'];
    if ($any_zero && !$any_pos) {
      return ['ok' => true, 'nota' => 'Las evaluaciones del ciclo están todas en 0. No se toma como falta: puede ser un registro vacío.'];
    }
    return ['ok' => true, 'nota' => 'Sin faltas de conducta registradas en el ciclo.'];
  }

  private static function dos_semanas(array $rows, string $hoy): bool {
    $weeks = [];
    foreach ($rows as $r) {
      if ((int) ($r['es_simulacro'] ?? 0) === 1) continue;
      $ts = strtotime($r['fecha'] . ' 12:00:00');
      if (!$ts) continue;
      $n = (int) date('N', $ts);
      $monday = strtotime('-' . ($n - 1) . ' days', $ts);
      $key = date('Y-m-d', $monday);
      if (!isset($weeks[$key])) $weeks[$key] = ['p' => 0, 't' => 0, 'monday' => $monday];
      $weeks[$key]['t']++;
      if ((int) $r['asistio'] === 1) $weeks[$key]['p']++;
    }
    if (count($weeks) < 2) return false;
    ksort($weeks);
    $prev = null;
    foreach ($weeks as $w) {
      $sunday = date('Y-m-d', strtotime('+6 days', $w['monday']));
      $absent = $sunday < $hoy && $w['t'] > 0 && $w['p'] === 0;
      if ($prev && $prev['absent']) {
        $gap = (int) round(($w['monday'] - $prev['monday']) / 86400);
        if ($gap === 7 && $absent) return true;
      }
      $prev = ['monday' => $w['monday'], 'absent' => $absent];
    }
    return false;
  }

  /** @return array{cursos:array<int,int[]>,aulas:array<int,int[]>} */
  private static function pertenencias(array $ids): array {
    global $wpdb;
    $cursos = [];
    $aulas = [];
    foreach ($ids as $id) {
      $cursos[$id] = [];
      $aulas[$id] = [];
    }
    $ph = self::placeholders($ids);
    $al = $wpdb->prefix . 'conducta_alumnos';
    $rows = $wpdb->get_results($wpdb->prepare("SELECT id, curso_id, grupo_id, aula_id FROM $al WHERE id IN ($ph)", $ids), ARRAY_A);
    foreach ($rows ?: [] as $r) {
      $id = (int) $r['id'];
      if ((int) $r['curso_id']) $cursos[$id][(int) $r['curso_id']] = true;
      if ((int) $r['grupo_id']) $aulas[$id][(int) $r['grupo_id']] = true;
      if ((int) $r['aula_id']) $aulas[$id][(int) $r['aula_id']] = true;
    }
    $ac = $wpdb->prefix . 'conducta_alumno_cursos';
    $rows = $wpdb->get_results($wpdb->prepare("SELECT alumno_id, curso_id FROM $ac WHERE activo=1 AND alumno_id IN ($ph)", $ids), ARRAY_A);
    foreach ($rows ?: [] as $r) {
      if ((int) $r['curso_id']) $cursos[(int) $r['alumno_id']][(int) $r['curso_id']] = true;
    }
    $aa = $wpdb->prefix . 'conducta_alumno_aulas';
    $rows = $wpdb->get_results($wpdb->prepare("SELECT alumno_id, aula_id FROM $aa WHERE activo=1 AND alumno_id IN ($ph)", $ids), ARRAY_A);
    foreach ($rows ?: [] as $r) {
      if ((int) $r['aula_id']) $aulas[(int) $r['alumno_id']][(int) $r['aula_id']] = true;
    }
    $out_c = [];
    $out_a = [];
    foreach ($ids as $id) {
      $out_c[$id] = array_map('intval', array_keys($cursos[$id]));
      $out_a[$id] = array_map('intval', array_keys($aulas[$id]));
    }
    return [$out_c, $out_a];
  }

  /** @return array{cumple:bool,sin_datos:bool,requisitos:array} */
  public static function evaluar_metricas(array $m, string $plan): array {
    $th = self::umbrales($plan);
    if (!$th) {
      return [
        'cumple' => true,
        'sin_datos' => false,
        'requisitos' => self::requisitos_informativos($m),
      ];
    }
    $reqs = [];
    $clases = self::num($m['asistencia_clases'] ?? null);
    $reqs[] = [
      'codigo' => 'clases',
      'etiqueta' => 'Asistencia a clases',
      'valor' => $clases,
      'minimo' => $th['clases'],
      'ok' => (int) ($m['clases_total'] ?? 0) === 0 ? true : self::pasa($clases, $th['clases']),
      'nota' => (int) ($m['clases_total'] ?? 0) === 0
        ? 'Sin clases registradas en el ciclo.'
        : ((int) ($m['clases_presentes'] ?? 0)) . ' de ' . ((int) $m['clases_total']) . ' clases.',
    ];
    $ex = self::num($m['asistencia_examenes'] ?? null);
    $reqs[] = [
      'codigo' => 'examenes',
      'etiqueta' => 'Asistencia a exámenes',
      'valor' => $ex,
      'minimo' => $th['examenes'],
      'ok' => (int) ($m['examenes_esperados'] ?? 0) === 0 ? true : self::pasa($ex, $th['examenes']),
      'nota' => (int) ($m['examenes_esperados'] ?? 0) === 0
        ? 'Sin exámenes cargados en el ciclo.'
        : ((int) ($m['examenes_rendidos'] ?? 0)) . ' de ' . ((int) $m['examenes_esperados']) . ' exámenes rendidos. El examen no rendido no baja el promedio, pero sí cuenta como inasistencia.',
    ];
    $prom = self::num($m['promedio_sumativo'] ?? null);
    $reqs[] = [
      'codigo' => 'promedio',
      'etiqueta' => 'Promedio de exámenes',
      'valor' => $prom,
      'minimo' => $th['promedio'],
      'ok' => $prom === null ? true : self::pasa($prom, $th['promedio']),
      'nota' => $prom === null ? 'Sin exámenes sumativos con porcentaje en el ciclo.' : 'Promedio de los exámenes rendidos, sin contar globales ni simulacros.',
    ];
    $reqs[] = self::req_simulacro($m['simulacros'] ?? [], $th['simulacro']);
    $reqs[] = self::req_globales($m['globales'] ?? [], $th['globales']);
    $cond_ok = array_key_exists('conducta_ok', $m) ? $m['conducta_ok'] : null;
    $reqs[] = [
      'codigo' => 'conducta',
      'etiqueta' => 'Conducta',
      'valor' => null,
      'minimo' => null,
      'ok' => $cond_ok === false ? false : true,
      'nota' => (string) ($m['conducta_nota'] ?? ''),
    ];
    if (!empty($m['dos_semanas'])) {
      $reqs[] = [
        'codigo' => 'ausencia',
        'etiqueta' => 'Dos semanas seguidas',
        'valor' => 0,
        'minimo' => null,
        'ok' => false,
        'nota' => 'Dos semanas de clase seguidas sin asistir y sin justificación. El plan pasa al Plan Estándar.',
      ];
    }
    $ok = true;
    foreach ($reqs as $r) {
      if ($r['ok'] === false) $ok = false;
    }
    $sin = (int) ($m['clases_total'] ?? 0) === 0
      && (int) ($m['examenes_esperados'] ?? 0) === 0
      && $cond_ok === null
      && empty($m['simulacros'])
      && empty($m['globales'])
      && empty($m['dos_semanas']);
    return ['cumple' => $sin ? true : $ok, 'sin_datos' => $sin, 'requisitos' => $reqs];
  }

  private static function requisitos_informativos(array $m): array {
    return [
      [
        'codigo' => 'clases',
        'etiqueta' => 'Asistencia a clases',
        'valor' => self::num($m['asistencia_clases'] ?? null),
        'minimo' => null,
        'ok' => null,
        'nota' => 'El Plan Estándar no tiene un mínimo de beca.',
      ],
      [
        'codigo' => 'examenes',
        'etiqueta' => 'Asistencia a exámenes',
        'valor' => self::num($m['asistencia_examenes'] ?? null),
        'minimo' => null,
        'ok' => null,
        'nota' => '',
      ],
      [
        'codigo' => 'promedio',
        'etiqueta' => 'Promedio de exámenes',
        'valor' => self::num($m['promedio_sumativo'] ?? null),
        'minimo' => null,
        'ok' => null,
        'nota' => '',
      ],
    ];
  }

  private static function req_simulacro(array $sims, int $min): array {
    if (!$sims) {
      return ['codigo' => 'simulacro', 'etiqueta' => 'Simulacros', 'valor' => null, 'minimo' => $min, 'ok' => true, 'nota' => 'Este ciclo no tiene simulacro.'];
    }
    $peor = null;
    $fail = false;
    $notas = [];
    foreach ($sims as $s) {
      $nombre = (string) ($s['nombre'] ?? 'Simulacro');
      if (empty($s['rindio'])) {
        $fail = true;
        $notas[] = $nombre . ' no rendido';
        continue;
      }
      if (!isset($s['porcentaje']) || $s['porcentaje'] === null) {
        $notas[] = $nombre . ' rendido, sin porcentaje';
        continue;
      }
      $p = (float) $s['porcentaje'];
      $peor = $peor === null ? $p : min($peor, $p);
      if ($p + 0.001 < $min) {
        $fail = true;
        $notas[] = $nombre . ' ' . $p . '%';
      }
    }
    return [
      'codigo' => 'simulacro',
      'etiqueta' => 'Simulacros',
      'valor' => $peor,
      'minimo' => $min,
      'ok' => !$fail,
      'nota' => $notas ? implode('. ', $notas) . '.' : 'Cada simulacro del ciclo llega al mínimo.',
    ];
  }

  private static function req_globales(array $items, int $min): array {
    if (!$items) {
      return ['codigo' => 'globales', 'etiqueta' => 'Promedio de globales', 'valor' => null, 'minimo' => $min, 'ok' => true, 'nota' => 'Este ciclo no tiene examen global.'];
    }
    $pcts = [];
    $alguno = false;
    foreach ($items as $s) {
      if (!empty($s['rindio'])) $alguno = true;
      if (isset($s['porcentaje']) && $s['porcentaje'] !== null) $pcts[] = (float) $s['porcentaje'];
    }
    if (!$alguno) {
      return ['codigo' => 'globales', 'etiqueta' => 'Promedio de globales', 'valor' => null, 'minimo' => $min, 'ok' => false, 'nota' => 'No rindió el global del ciclo.'];
    }
    if (!$pcts) {
      return ['codigo' => 'globales', 'etiqueta' => 'Promedio de globales', 'valor' => null, 'minimo' => $min, 'ok' => true, 'nota' => 'Global rendido, sin porcentaje calculable.'];
    }
    $avg = round(array_sum($pcts) / count($pcts), 1);
    return [
      'codigo' => 'globales',
      'etiqueta' => 'Promedio de globales',
      'valor' => $avg,
      'minimo' => $min,
      'ok' => self::pasa($avg, $min),
      'nota' => 'Promedio de los globales rendidos.',
    ];
  }

  private static function num($v): ?float {
    if ($v === null || $v === '') return null;
    return round((float) $v, 1);
  }

  private static function pasa(?float $valor, $min): bool {
    if ($valor === null) return true;
    return $valor + 0.001 >= (float) $min;
  }

  /**
   * @param array<int,array> $reportes_por_numero informes confirmados, clave = número de corte
   */
  public static function evaluar_alumno(int $alumno_id, array $corte, array $asignacion, array $metricas, array $reportes_por_numero): array {
    $plan = (string) ($asignacion['plan'] ?? '');
    if ($plan === '' || !self::es_plan($plan)) $plan = 'estandar';
    $ev = self::evaluar_metricas($metricas, $plan);
    $numero = (int) $corte['numero'];
    $nuevo = !empty($asignacion['alumno_nuevo']);
    $notas = [];
    $cuota = null;
    $rec_nuevo = null;
    $cambia = false;

    if (!empty($metricas['dos_semanas']) && $plan !== 'estandar') {
      $efecto = 'baja_ausencia';
      $propuesto = 'estandar';
      $rec_nuevo = null;
      $cambia = true;
      $cuota = self::cuota_siguiente($corte['hasta']);
      $cumple = false;
    } elseif (!empty($ev['sin_datos']) && $plan !== 'estandar') {
      $efecto = 'sin_datos';
      $propuesto = $plan;
      $cumple = true;
    } elseif ($plan === 'estandar') {
      $efecto = 'mantiene';
      $propuesto = 'estandar';
      $cumple = true;
    } elseif (!$ev['cumple']) {
      $cumple = false;
      $prev = $reportes_por_numero[$numero - 1] ?? null;
      $racha = $prev && (int) ($prev['cuenta_racha'] ?? 0) === 1;
      if ($nuevo && $numero >= 1 && $numero <= 2) {
        $efecto = 'baja_124';
        $propuesto = self::lower($plan);
        $rec_nuevo = $propuesto === 'estandar' ? null : $plan;
        $cambia = true;
        $cuota = self::cuota_siguiente($corte['hasta']);
      } elseif ($numero <= 1) {
        $efecto = 'llamado';
        $propuesto = $plan;
      } elseif ($racha) {
        $efecto = 'baja';
        $propuesto = self::lower($plan);
        $rec_nuevo = $propuesto === 'estandar' ? null : $plan;
        $cambia = true;
        $cuota = self::cuota_siguiente($corte['hasta']);
      } else {
        $efecto = 'llamado';
        $propuesto = $plan;
      }
    } else {
      $cumple = true;
      $efecto = 'mantiene';
      $propuesto = $plan;
      $puede_asc = self::puede_ascender($plan, $corte, $metricas, $reportes_por_numero, $notas);
      $rec = $asignacion['plan_recuperable'] ?? null;
      if ($rec === '') $rec = null;
      $puede_rec = $rec && self::puede_recuperar((string) $rec, $corte, $metricas, $reportes_por_numero);
      if ($puede_asc) {
        $up = self::higher($plan);
        $efecto = 'asciende';
        $propuesto = $up;
        $rec_nuevo = null;
        $cambia = true;
        $cuota = self::cuota_siguiente($corte['hasta']);
      } elseif ($puede_rec) {
        $efecto = 'recupera';
        $propuesto = (string) $rec;
        $rec_nuevo = null;
        $cambia = true;
        $cuota = self::cuota_siguiente($corte['hasta']);
      }
    }

    $texto = self::armar_texto($efecto, $plan, (string) $propuesto, $cuota);
    if (!empty($metricas['dos_semanas']) && $plan === 'estandar') {
      $texto .= ' Igual hay dos semanas seguidas sin asistir.';
    }
    if ($notas) $texto .= ' ' . implode(' ', $notas);
    $reconocimiento = null;
    if ($numero === 9 && self::es_plan($plan)) {
      $reconocimiento = self::reconocimiento($alumno_id, $plan, $cumple && $efecto !== 'baja_ausencia', $corte['hasta']);
    }
    $detalle = $metricas;
    $detalle['requisitos'] = $ev['requisitos'];
    $detalle['notas'] = $notas;

    return [
      'alumno_id' => $alumno_id,
      'efecto' => $efecto,
      'texto' => $texto,
      'cumple' => $cumple ? 1 : 0,
      'plan_vigente' => $plan,
      'plan_etiqueta' => self::etiqueta($plan),
      'plan_propuesto' => $propuesto,
      'plan_propuesto_etiqueta' => $propuesto ? self::etiqueta($propuesto) : '',
      'recuperable_nuevo' => $rec_nuevo,
      'cambia' => $cambia,
      'cuota_desde' => $cuota,
      'requisitos' => $ev['requisitos'],
      'detalle' => $detalle,
      'reconocimiento' => $reconocimiento,
      'asistencia_clases' => self::num($metricas['asistencia_clases'] ?? null),
      'asistencia_examenes' => self::num($metricas['asistencia_examenes'] ?? null),
      'promedio_sumativo' => self::num($metricas['promedio_sumativo'] ?? null),
      'dos_semanas' => !empty($metricas['dos_semanas']),
    ];
  }

  private static function puede_ascender(string $plan, array $corte, array $metricas, array $reportes, array &$notas): bool {
    if ((int) $corte['numero'] !== 5) return false;
    $up = self::higher($plan);
    if (!$up) return false;
    $cumple_ahora = self::evaluar_metricas($metricas, $up)['cumple'];
    if (!$cumple_ahora) return false;
    foreach ([3, 4] as $n) {
      $rep = $reportes[$n] ?? null;
      if (!$rep || ($rep['estado'] ?? '') !== 'confirmado') {
        $notas[] = 'El ascenso del Corte 5 necesita los informes confirmados de los ciclos 3 y 4, cumpliendo ' . self::etiqueta($up) . '.';
        return false;
      }
      $det = self::detalle_de($rep);
      if (!self::evaluar_metricas($det, $up)['cumple']) return false;
    }
    return self::evaluar_metricas($metricas, $up)['cumple'];
  }

  private static function puede_recuperar(string $plan_recuperable, array $corte, array $metricas, array $reportes): bool {
    if (!self::es_plan($plan_recuperable) || $plan_recuperable === 'estandar') return false;
    if (!self::evaluar_metricas($metricas, $plan_recuperable)['cumple']) return false;
    $prev = $reportes[(int) $corte['numero'] - 1] ?? null;
    if (!$prev || ($prev['estado'] ?? '') !== 'confirmado') return false;
    return self::evaluar_metricas(self::detalle_de($prev), $plan_recuperable)['cumple'];
  }

  private static function detalle_de(array $reporte): array {
    $det = $reporte['detalle'] ?? [];
    if (is_string($det)) $det = json_decode($det, true);
    return is_array($det) ? $det : [];
  }

  private static function armar_texto(string $efecto, string $plan, string $propuesto, ?string $cuota): string {
    $p = self::etiqueta($plan);
    $n = $propuesto ? self::etiqueta($propuesto) : '';
    $cuando = $cuota ? (' desde la cuota de ' . self::mes_es($cuota)) : '';
    switch ($efecto) {
      case 'sin_plan':
        return 'Todavía no hay un plan de pago asignado. La asistencia y los puntajes igual se pueden ver.';
      case 'sin_datos':
        return 'Todavía no hay clases ni exámenes cargados en este ciclo.';
      case 'mantiene':
        return $plan === 'estandar'
          ? 'Sigue en el Plan Estándar. Este plan no tiene requisitos de beca.'
          : "Por ahora se cumplen los requisitos de $p.";
      case 'llamado':
        return "No se cumplen los requisitos de $p. Corresponde un llamado de atención: el plan se mantiene. Si el ciclo siguiente también incumple, el plan baja.";
      case 'baja':
        return "Se propone bajar de $p a $n$cuando, porque hay dos ciclos seguidos sin cumplir.";
      case 'baja_124':
        return "Se propone bajar de $p a $n$cuando, sin llamado previo, porque el plan está condicionado a los ciclos 1 y 2.";
      case 'baja_ausencia':
        return "Se propone pasar al Plan Estándar$cuando por dos semanas seguidas de inasistencia, sin justificación.";
      case 'asciende':
        return "Se propone subir de $p a $n$cuando. Es la única oportunidad de ascenso del año.";
      case 'recupera':
        return "Se propone recuperar $n$cuando, por dos ciclos seguidos cumpliendo ese plan.";
      default:
        return '';
    }
  }

  private static function reconocimiento(int $alumno_id, string $plan, bool $cumple_ciclo, string $hasta): array {
    $sims = self::simulacros_del_anio($alumno_id, 2027, $hasta);
    $pcts = [];
    $rendidos = 0;
    foreach ($sims as $s) {
      if (!empty($s['rindio'])) $rendidos++;
      if (isset($s['porcentaje']) && $s['porcentaje'] !== null) $pcts[] = (float) $s['porcentaje'];
    }
    $avg = $pcts ? round(array_sum($pcts) / count($pcts), 1) : null;
    $ok_sims = count($sims) >= 3 && $rendidos >= 3 && $avg !== null && $avg + 0.001 >= 75;
    if (!$cumple_ciclo || !$ok_sims) {
      return [
        'tipo' => 'ninguno',
        'texto' => 'No reúne las tres condiciones del reconocimiento: plan en el Corte 9, ciclo 9 cumplido y los tres simulacros con promedio de 75% o más.',
        'promedio_simulacros' => $avg,
        'simulacros' => count($sims),
      ];
    }
    if ($plan === 'pdp_plus') {
      return ['tipo' => 'gratis', 'texto' => 'Curso Intensivo sin costo.', 'promedio_simulacros' => $avg, 'simulacros' => count($sims)];
    }
    if ($plan === 'pdp_a') {
      return ['tipo' => 'descuento_50', 'texto' => '50% de descuento sobre el Curso Intensivo.', 'promedio_simulacros' => $avg, 'simulacros' => count($sims)];
    }
    return ['tipo' => 'ninguno', 'texto' => 'Este plan no tiene reconocimiento sobre el Curso Intensivo.', 'promedio_simulacros' => $avg, 'simulacros' => count($sims)];
  }

  private static function simulacros_del_anio(int $alumno_id, int $anio, string $hasta): array {
    global $wpdb;
    $t = $wpdb->prefix . 'conducta_examenes';
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT id, nombre, fecha FROM $t WHERE activo=1 AND fecha>=%s AND fecha<=%s AND nombre LIKE %s ORDER BY fecha ASC",
      $anio . '-01-01',
      $hasta,
      '%simulacro%'
    ), ARRAY_A) ?: [];
    if (!$rows) return [];
    $metricas = self::metricas_por_alumnos([$alumno_id], [
      'anio' => $anio,
      'numero' => 0,
      'desde' => $anio . '-01-01',
      'hasta' => $hasta,
    ], $hasta);
    return $metricas[$alumno_id]['simulacros'] ?? [];
  }

  /** @return array<int,array<int,array>> alumno => numero => reporte confirmado */
  private static function reportes_confirmados(array $ids): array {
    $ids = self::ints($ids);
    if (!$ids) return [];
    global $wpdb;
    $r = NC_Pdp_DB::t('reportes');
    $c = NC_Pdp_DB::t('cortes');
    $ph = self::placeholders($ids);
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT r.*, c.numero FROM $r r INNER JOIN $c c ON c.id=r.corte_id
       WHERE r.estado='confirmado' AND r.alumno_id IN ($ph)",
      $ids
    ), ARRAY_A);
    $out = [];
    foreach ($rows ?: [] as $row) {
      $out[(int) $row['alumno_id']][(int) $row['numero']] = $row;
    }
    return $out;
  }

  /** @return array{ok:bool,mensaje:string,creados:int,actualizados:int,omitidos:int} */
  public static function emitir_corte(int $corte_id, int $user_id): array {
    $corte = self::corte_por_id($corte_id);
    if (!$corte) return ['ok' => false, 'mensaje' => 'Corte no encontrado.', 'creados' => 0, 'actualizados' => 0, 'omitidos' => 0];
    if (!(int) $corte['evalua']) return ['ok' => false, 'mensaje' => 'Ese periodo no se evalúa.', 'creados' => 0, 'actualizados' => 0, 'omitidos' => 0];
    $prueba = self::es_corte_prueba($corte);
    if ($prueba) $corte['solo_simulacro'] = 1;
    $fecha_plan = $prueba ? self::hoy() : $corte['hasta'];
    $hoy = self::hoy();
    $hasta = $hoy < $corte['hasta'] ? $hoy : $corte['hasta'];
    $asignados = $prueba ? self::planes_para_prueba() : self::planes_en_fecha($fecha_plan);
    $ids = self::ids_alumnos_activos();
    if (!$ids) return ['ok' => false, 'mensaje' => 'No hay estudiantes activos.', 'creados' => 0, 'actualizados' => 0, 'omitidos' => 0];
    $planes = [];
    $perfiles = self::perfiles($ids);
    foreach ($ids as $aid) {
      $planes[$aid] = self::plan_efectivo($asignados[$aid] ?? null);
      $planes[$aid]['alumno_nuevo'] = !empty($perfiles[(int) $aid]['alumno_nuevo']);
    }
    $metricas = self::metricas_por_alumnos($ids, $corte, $hasta, $prueba);
    if ($prueba) {
      foreach ($metricas as $aid => $m) $metricas[$aid] = self::metricas_de_prueba($m);
    }
    $viejos = self::reportes_confirmados($ids);
    $existentes = self::reportes_del_corte($corte_id);
    $creados = 0;
    $actualizados = 0;
    $omitidos = 0;
    foreach ($ids as $aid) {
      $eval = self::evaluar_alumno($aid, $corte, $planes[$aid], $metricas[$aid] ?? self::metricas_vacias(), $viejos[$aid] ?? []);
      $prev = $existentes[$aid] ?? null;
      if ($prev && ($prev['estado'] ?? '') === 'confirmado') {
        $omitidos++;
        continue;
      }
      $rid = self::guardar_reporte($corte_id, $eval, $prev);
      if ($prev) $actualizados++;
      else $creados++;
      self::alerta_de_reporte($rid, $corte, $eval);
    }
    return [
      'ok' => true,
      'mensaje' => 'Informe emitido. El estudiante puede pedir un cambio hasta el día anterior al envío. El día de envío se confirma el corte.',
      'creados' => $creados,
      'actualizados' => $actualizados,
      'omitidos' => $omitidos,
    ];
  }

  /** @return array<int,array> */
  private static function reportes_del_corte(int $corte_id): array {
    global $wpdb;
    $t = NC_Pdp_DB::t('reportes');
    $rows = $wpdb->get_results($wpdb->prepare("SELECT * FROM $t WHERE corte_id=%d", $corte_id), ARRAY_A);
    $out = [];
    foreach ($rows ?: [] as $r) $out[(int) $r['alumno_id']] = $r;
    return $out;
  }

  private static function guardar_reporte(int $corte_id, array $eval, ?array $prev): int {
    global $wpdb;
    $t = NC_Pdp_DB::t('reportes');
    $data = [
      'corte_id' => $corte_id,
      'alumno_id' => (int) $eval['alumno_id'],
      'plan_vigente' => $eval['plan_vigente'] ?: 'estandar',
      'plan_propuesto' => $eval['plan_propuesto'] ?: $eval['plan_vigente'],
      'recuperable_nuevo' => $eval['recuperable_nuevo'],
      'efecto' => $eval['efecto'],
      'cumple' => (int) $eval['cumple'],
      'asistencia_clases' => $eval['asistencia_clases'],
      'asistencia_examenes' => $eval['asistencia_examenes'],
      'promedio_sumativo' => $eval['promedio_sumativo'],
      'texto' => $eval['texto'],
      'detalle' => wp_json_encode($eval['detalle']),
      'reconocimiento' => $eval['reconocimiento'] ? wp_json_encode($eval['reconocimiento']) : null,
      'cuota_desde' => $eval['cuota_desde'],
      'estado' => 'emitido',
      'estudiante_conforme' => 1,
      'updated_at' => self::ahora(),
    ];
    if ($prev) {
      $wpdb->update($t, $data, ['id' => (int) $prev['id']]);
      $wpdb->query($wpdb->prepare(
        "UPDATE $t SET estudiante_conforme=1, estudiante_obs=NULL, verificado_at=NULL, cuenta_racha=0, aplicado=NULL WHERE id=%d",
        (int) $prev['id']
      ));
      return (int) $prev['id'];
    }
    $data['created_at'] = self::ahora();
    $wpdb->insert($t, $data);
    return (int) $wpdb->insert_id;
  }

  private static function alerta_de_reporte(int $reporte_id, array $corte, array $eval): void {
    global $wpdb;
    $t = NC_Pdp_DB::t('alertas');
    $wpdb->delete($t, ['reporte_id' => $reporte_id], ['%d']);
    $tipo = (string) $eval['efecto'];
    if (!in_array($tipo, ['llamado', 'baja', 'baja_124', 'baja_ausencia', 'asciende', 'recupera'], true)) return;
    $wpdb->insert($t, [
      'alumno_id' => (int) $eval['alumno_id'],
      'reporte_id' => $reporte_id,
      'corte_id' => (int) $corte['id'],
      'tipo' => $tipo,
      'mensaje' => $corte['nombre'] . ': ' . $eval['texto'],
      'leida' => 0,
      'created_at' => self::ahora(),
    ]);
  }

  /** @return array<int,array> */
  private static function perfiles(array $ids): array {
    $ids = self::ints($ids);
    if (!$ids) return [];
    global $wpdb;
    $t = NC_Pdp_DB::t('perfiles');
    $ph = self::placeholders($ids);
    $rows = $wpdb->get_results($wpdb->prepare("SELECT * FROM $t WHERE alumno_id IN ($ph)", $ids), ARRAY_A);
    $out = [];
    foreach ($rows ?: [] as $r) $out[(int) $r['alumno_id']] = $r;
    return $out;
  }

  public static function reportes_corte(int $corte_id): array {
    self::sincronizar_calendario();
    global $wpdb;
    $t = NC_Pdp_DB::t('reportes');
    $al = $wpdb->prefix . 'conducta_alumnos';
    $cu = $wpdb->prefix . 'conducta_cursos';
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT r.*, a.nombres, a.apellidos, a.ci, c.nombre AS curso
       FROM $t r
       INNER JOIN $al a ON a.id=r.alumno_id
       LEFT JOIN $cu c ON c.id=a.curso_id
       WHERE r.corte_id=%d
       ORDER BY a.apellidos ASC, a.nombres ASC",
      $corte_id
    ), ARRAY_A);
    $out = [];
    foreach ($rows ?: [] as $r) $out[] = self::reporte_publico($r);
    return $out;
  }

  public static function reporte_publico(array $r): array {
    $det = self::detalle_de($r);
    $rec = $r['reconocimiento'] ?? null;
    if (is_string($rec) && $rec !== '') $rec = json_decode($rec, true);
    return [
      'id' => (int) $r['id'],
      'corte_id' => (int) $r['corte_id'],
      'alumno_id' => (int) $r['alumno_id'],
      'nombres' => $r['nombres'] ?? '',
      'apellidos' => $r['apellidos'] ?? '',
      'ci' => $r['ci'] ?? '',
      'curso' => $r['curso'] ?? '',
      'corte_nombre' => $r['corte_nombre'] ?? '',
      'corte_numero' => isset($r['numero']) ? (int) $r['numero'] : (isset($r['corte_numero']) ? (int) $r['corte_numero'] : null),
      'plan_vigente' => $r['plan_vigente'],
      'plan_etiqueta' => self::etiqueta((string) $r['plan_vigente']),
      'plan_propuesto' => $r['plan_propuesto'],
      'plan_propuesto_etiqueta' => self::etiqueta((string) $r['plan_propuesto']),
      'efecto' => $r['efecto'],
      'texto' => $r['texto'],
      'cumple' => (int) $r['cumple'],
      'asistencia_clases' => self::num($r['asistencia_clases']),
      'asistencia_examenes' => self::num($r['asistencia_examenes']),
      'promedio_sumativo' => self::num($r['promedio_sumativo']),
      'cuota_desde' => $r['cuota_desde'],
      'estado' => $r['estado'],
      'aplicado' => $r['aplicado'] === null ? null : (int) $r['aplicado'],
      'cuenta_racha' => (int) $r['cuenta_racha'],
      'estudiante_conforme' => 1,
      'estudiante_obs' => $r['estudiante_obs'],
      'verificado_at' => $r['verificado_at'],
      'confirmado_at' => $r['confirmado_at'],
      'confirmacion_nota' => $r['confirmacion_nota'],
      'requisitos' => $det['requisitos'] ?? [],
      'reconocimiento' => is_array($rec) ? $rec : null,
      'notas' => $det['notas'] ?? [],
    ];
  }

  /** @return array{ok:bool,mensaje:string,reporte?:array} */
  public static function verificar(int $reporte_id, int $user_id, string $obs): array {
    $alumno_id = self::alumno_id_de_usuario($user_id);
    $rep = self::reporte_por_id($reporte_id);
    if (!$rep || (int) $rep['alumno_id'] !== $alumno_id) return ['ok' => false, 'mensaje' => 'No encontramos ese informe.'];
    if ($rep['estado'] === 'confirmado') return ['ok' => false, 'mensaje' => 'Este informe ya fue confirmado.'];
    $corte = self::corte_por_id((int) $rep['corte_id']);
    if (!$corte || !self::revision_abierta($corte)) {
      return ['ok' => false, 'mensaje' => 'El periodo de revisión ya cerró. El día de envío se cierra el pedido de cambios.'];
    }
    $obs = trim($obs);
    if ($obs === '') return ['ok' => false, 'mensaje' => 'Escribí qué cambio pedís.'];
    global $wpdb;
    $wpdb->update(NC_Pdp_DB::t('reportes'), [
      'estado' => 'verificado',
      'estudiante_conforme' => 1,
      'estudiante_obs' => $obs,
      'verificado_at' => self::ahora(),
      'updated_at' => self::ahora(),
    ], ['id' => $reporte_id]);
    $wpdb->insert(NC_Pdp_DB::t('alertas'), [
      'alumno_id' => $alumno_id,
      'reporte_id' => $reporte_id,
      'corte_id' => (int) $rep['corte_id'],
      'tipo' => 'cambio',
      'mensaje' => 'Solicitud de cambio del informe: ' . $obs,
      'leida' => 0,
      'created_at' => self::ahora(),
    ]);
    $nuevo = self::reporte_por_id($reporte_id);
    return ['ok' => true, 'mensaje' => 'Enviamos tu solicitud de cambio.', 'reporte' => $nuevo ? self::reporte_publico($nuevo) : null];
  }

  /** Opciones de respuesta que un alumno puede indicar al pedir un cambio (hoja de respuestas A-D). */
  const OPCIONES_RESPUESTA = ['A', 'B', 'C', 'D'];

  /**
   * Pedido de cambio de clave, pregunta por pregunta, sobre un examen del alumno.
   * Cada pedido: ['n' => número de pregunta en el examen del alumno, 'tipo' => 'otra'|'ninguna'|'varias', 'opciones' => ['B', ...], 'motivo' => texto opcional].
   *  - otra: la respuesta correcta es otra opción (exactamente una, distinta de la clave).
   *  - ninguna: ninguna opción es correcta; pide anular la pregunta.
   *  - varias: hay más de una opción correcta (dos o más); pide anular la pregunta.
   * Se valida contra las preguntas publicadas del examen del alumno y queda como alerta de tipo 'cambio' para administración.
   * @return array{ok:bool,mensaje:string}
   */
  public static function solicitar_cambio_puntaje(int $user_id, int $examen_id, array $pedidos): array {
    $alumno_id = self::alumno_id_de_usuario($user_id);
    if ($alumno_id <= 0) return ['ok' => false, 'mensaje' => 'Tu cuenta todavía no está vinculada.'];
    if ($examen_id <= 0) return ['ok' => false, 'mensaje' => 'Elegí un examen.'];
    if (!$pedidos) return ['ok' => false, 'mensaje' => 'Elegí al menos una pregunta.'];
    $preguntas = self::preguntas_alumno($alumno_id, [$examen_id])[$examen_id] ?? [];
    if (!$preguntas) return ['ok' => false, 'mensaje' => 'Este examen no tiene respuestas por pregunta cargadas.'];
    $por_n = [];
    foreach ($preguntas as $q) $por_n[$q['n']] = $q;

    $lineas = [];
    $vistas = [];
    $validados = [];
    foreach ($pedidos as $p) {
      if (!is_array($p)) return ['ok' => false, 'mensaje' => 'Pedido inválido.'];
      $n = (int) ($p['n'] ?? 0);
      $q = $por_n[$n] ?? null;
      if (!$q) return ['ok' => false, 'mensaje' => "La pregunta $n no está en tu examen."];
      if (isset($vistas[$n])) return ['ok' => false, 'mensaje' => "La pregunta $n está repetida."];
      $vistas[$n] = true;
      if ($q['anulado']) return ['ok' => false, 'mensaje' => "La pregunta $n ya está anulada."];
      $ops = [];
      foreach ((array) ($p['opciones'] ?? []) as $o) {
        $o = strtoupper(trim((string) $o));
        if (in_array($o, self::OPCIONES_RESPUESTA, true) && !in_array($o, $ops, true)) $ops[] = $o;
      }
      sort($ops);
      $tipo = (string) ($p['tipo'] ?? '');
      $cab = 'Pregunta ' . $n . ($q['materia'] !== '' ? ' (' . $q['materia'] . ')' : '') . ', clave ' . $q['clave'] . ': ';
      if ($tipo === 'otra') {
        if (count($ops) !== 1) return ['ok' => false, 'mensaje' => "Pregunta $n: elegí cuál es la respuesta correcta."];
        if ($ops[0] === $q['clave']) return ['ok' => false, 'mensaje' => "Pregunta $n: " . $ops[0] . ' ya es la respuesta correcta.'];
        $lineas[] = $cab . 'la correcta es ' . $ops[0];
      } elseif ($tipo === 'ninguna') {
        $lineas[] = $cab . 'ninguna opción es correcta, anular';
      } elseif ($tipo === 'varias') {
        if (count($ops) < 2) return ['ok' => false, 'mensaje' => "Pregunta $n: marcá al menos dos respuestas correctas."];
        $lineas[] = $cab . 'son correctas ' . implode(', ', $ops) . ', anular';
      } else {
        return ['ok' => false, 'mensaje' => "Pregunta $n: elegí qué cambio pedís."];
      }
      $motivo = trim(preg_replace('/\s+/u', ' ', sanitize_textarea_field((string) ($p['motivo'] ?? ''))));
      if ($motivo !== '') $lineas[count($lineas) - 1] .= '. Motivo: ' . mb_substr($motivo, 0, 500);
      $validados[] = [
        'n' => $n,
        'item_id' => $q['item_id'],
        'materia_id' => $q['materia_id'],
        'materia' => $q['materia'],
        'clave' => $q['clave'],
        'marcada' => $q['marcada'],
        'tipo' => $tipo,
        'opciones' => $tipo === 'ninguna' ? [] : $ops,
        'motivo' => $motivo !== '' ? mb_substr($motivo, 0, 500) : '',
      ];
    }

    global $wpdb;
    $ex = $wpdb->get_row($wpdb->prepare(
      "SELECT nombre, fecha FROM {$wpdb->prefix}conducta_examenes WHERE id=%d",
      $examen_id
    ), ARRAY_A);
    $partes = ['Solicitud de cambio de respuestas'];
    if ($ex) {
      $partes[] = (string) $ex['nombre'];
      $partes[] = (string) $ex['fecha'];
    }
    $wpdb->insert(NC_Pdp_DB::t('alertas'), [
      'alumno_id' => $alumno_id,
      'tipo' => 'cambio',
      'mensaje' => implode(' · ', $partes) . ' · ' . implode(' · ', $lineas),
      'leida' => 0,
      'created_at' => self::ahora(),
    ]);
    // Pedido estructurado para Exámenes > Revisar exámenes; avisa por correo y en el OPM a los docentes de cada materia.
    if (class_exists('NC_Revision')) NC_Revision::registrar($user_id, $alumno_id, $examen_id, $validados);
    $cant = count($lineas);
    return ['ok' => true, 'mensaje' => 'Enviamos tu solicitud de cambio (' . $cant . ($cant === 1 ? ' pregunta' : ' preguntas') . '). Los docentes de la materia la van a revisar.'];
  }

  /** @return array{ok:bool,mensaje:string} */
  public static function confirmar(int $reporte_id, int $admin_id, bool $aplicar, string $nota): array {
    $rep = self::reporte_por_id($reporte_id);
    if (!$rep) return ['ok' => false, 'mensaje' => 'Informe no encontrado.'];
    if ($rep['estado'] === 'confirmado') return ['ok' => false, 'mensaje' => 'Ese informe ya está confirmado.'];
    $corte = self::corte_por_id((int) $rep['corte_id']);
    $efectos_cambio = ['baja', 'baja_124', 'baja_ausencia', 'asciende', 'recupera'];
    $prueba = self::es_corte_prueba($corte);
    $cambia = !$prueba
      && $aplicar
      && in_array((string) $rep['efecto'], $efectos_cambio, true)
      && (string) $rep['plan_propuesto'] !== (string) $rep['plan_vigente'];
    $cuenta = (!$prueba && $aplicar && in_array((string) $rep['efecto'], ['llamado', 'baja', 'baja_124', 'baja_ausencia'], true)) ? 1 : 0;
    if ($cambia) {
      $desde = $rep['cuota_desde'] ?: ($corte ? self::cuota_siguiente($corte['hasta']) : self::hoy());
      $origen = 'corte';
      if ($rep['efecto'] === 'asciende') $origen = 'ascenso';
      if ($rep['efecto'] === 'recupera') $origen = 'recuperacion';
      $rec = $rep['recuperable_nuevo'] ?: null;
      $ok = self::insert_asignacion(
        (int) $rep['alumno_id'],
        (string) $rep['plan_propuesto'],
        $desde,
        $origen,
        $reporte_id,
        (string) $rep['plan_vigente'],
        $rec,
        $nota,
        $admin_id
      );
      if (!$ok) return ['ok' => false, 'mensaje' => 'No se pudo aplicar el cambio de plan.'];
    }
    global $wpdb;
    $wpdb->update(NC_Pdp_DB::t('reportes'), [
      'estado' => 'confirmado',
      'aplicado' => $aplicar ? 1 : 0,
      'cuenta_racha' => $cuenta,
      'confirmado_por' => $admin_id,
      'confirmado_at' => self::ahora(),
      'confirmacion_nota' => $nota,
      'updated_at' => self::ahora(),
    ], ['id' => $reporte_id]);
    if ($prueba) return ['ok' => true, 'mensaje' => 'Corte de prueba cerrado. El plan no cambia.'];
    return ['ok' => true, 'mensaje' => $cambia ? 'Cambio confirmado.' : ($aplicar ? 'Informe confirmado.' : 'Informe desestimado. El plan no cambia y este ciclo no cuenta como incumplimiento.')];
  }

  private static function reporte_por_id(int $id): ?array {
    global $wpdb;
    $t = NC_Pdp_DB::t('reportes');
    $al = $wpdb->prefix . 'conducta_alumnos';
    $row = $wpdb->get_row($wpdb->prepare(
      "SELECT r.*, a.nombres, a.apellidos, a.ci FROM $t r LEFT JOIN $al a ON a.id=r.alumno_id WHERE r.id=%d",
      $id
    ), ARRAY_A);
    return $row ?: null;
  }

  public static function riesgo_actual(): array {
    $hoy = self::hoy();
    $corte = self::corte_abierto($hoy);
    if (!$corte) return ['corte' => null, 'filas' => [], 'hoy' => $hoy];
    $planes = self::planes_en_fecha($hoy);
    $ids = array_map('intval', array_keys($planes));
    if (!$ids) return ['corte' => self::corte_breve($corte), 'filas' => [], 'hoy' => $hoy];
    $perfiles = self::perfiles($ids);
    foreach ($planes as $aid => $p) $planes[$aid]['alumno_nuevo'] = !empty($perfiles[(int) $aid]['alumno_nuevo']);
    $metricas = self::metricas_por_alumnos($ids, $corte, $hoy);
    $viejos = self::reportes_confirmados($ids);
    $nombres = self::nombres_alumnos($ids);
    $filas = [];
    foreach ($ids as $aid) {
      $eval = self::evaluar_alumno($aid, $corte, $planes[$aid], $metricas[$aid] ?? self::metricas_vacias(), $viejos[$aid] ?? []);
      if (in_array($eval['efecto'], ['mantiene', 'sin_datos', 'sin_plan'], true)) continue;
      $nom = $nombres[$aid] ?? ['nombres' => '', 'apellidos' => '', 'ci' => '', 'curso' => ''];
      $filas[] = array_merge($eval, $nom);
    }
    $orden = ['baja_ausencia' => 0, 'baja_124' => 1, 'baja' => 2, 'llamado' => 3, 'recupera' => 4, 'asciende' => 5];
    usort($filas, function ($a, $b) use ($orden) {
      $oa = $orden[$a['efecto']] ?? 9;
      $ob = $orden[$b['efecto']] ?? 9;
      if ($oa !== $ob) return $oa <=> $ob;
      return strcmp($a['apellidos'] . $a['nombres'], $b['apellidos'] . $b['nombres']);
    });
    $limpias = [];
    foreach ($filas as $f) {
      unset($f['detalle']);
      $limpias[] = $f;
    }
    return ['corte' => self::corte_breve($corte), 'filas' => $limpias, 'hoy' => $hoy];
  }

  /**
   * Lista de seguimiento: asistencia, puntajes y proyección de llamado o descenso.
   * En diciembre 2026 usa a quienes rindieron o asistieron a un simulacro.
   */
  public static function seguimiento(): array {
    $hoy = self::hoy();
    $corte = self::corte_abierto($hoy);
    $prueba = false;
    $solo_sim = false;
    $periodo = $corte;
    if (!$periodo) {
      $prueba_corte = self::corte_prueba_abierto($hoy);
      if ($prueba_corte) {
        $periodo = $prueba_corte;
        $prueba = true;
        $solo_sim = true;
      } else {
        $vista = self::periodo_de_vista($hoy);
        if ($vista) {
          $periodo = $vista;
          $solo_sim = true;
        }
      }
    }
    if (!$periodo) {
      return [
        'hoy' => $hoy,
        'periodo' => null,
        'origen' => '',
        'prueba' => 0,
        'nota' => 'Todavía no hay un periodo para seguir.',
        'filas' => [],
        'conteo' => ['todos' => 0, 'segura' => 0, 'llamado' => 0, 'descenso' => 0, 'neutra' => 0],
      ];
    }

    $desde = (string) $periodo['desde'];
    $hasta = $hoy < (string) $periodo['hasta'] ? $hoy : (string) $periodo['hasta'];
    $ids = $solo_sim
      ? self::alumnos_con_simulacro($desde, $hasta)
      : self::alumnos_seguimiento_ciclo($desde, $hasta);
    $planes = $prueba || $solo_sim ? self::planes_para_prueba() : self::planes_en_fecha($hoy);
    foreach (array_keys($planes) as $aid) {
      $ids[] = (int) $aid;
    }
    $ids = self::ints($ids);
    $ids = self::alumnos_activos($ids);
    if (!$ids) {
      return [
        'hoy' => $hoy,
        'periodo' => self::periodo_seguimiento($periodo),
        'origen' => (string) ($periodo['nombre'] ?? ''),
        'prueba' => $prueba || $solo_sim ? 1 : 0,
        'nota' => $solo_sim
          ? 'Todavía no hay estudiantes con simulacro en este periodo.'
          : 'Todavía no hay estudiantes para seguir en este ciclo.',
        'filas' => [],
        'conteo' => ['todos' => 0, 'segura' => 0, 'llamado' => 0, 'descenso' => 0, 'neutra' => 0],
      ];
    }

    $perfiles = self::perfiles($ids);
    $metricas = self::metricas_por_alumnos($ids, $periodo, $hasta, $solo_sim || $prueba);
    $viejos = self::reportes_confirmados($ids);
    $nombres = self::nombres_alumnos($ids);
    $filas = [];
    $conteo = ['todos' => 0, 'segura' => 0, 'llamado' => 0, 'descenso' => 0, 'neutra' => 0];

    foreach ($ids as $aid) {
      $asig = self::plan_efectivo($planes[$aid] ?? null);
      $asig['alumno_nuevo'] = !empty($perfiles[$aid]['alumno_nuevo']);
      $m = $metricas[$aid] ?? self::metricas_vacias();
      if ($solo_sim || $prueba) $m = self::metricas_de_prueba($m);
      $eval_corte = $periodo;
      if ($prueba || $solo_sim) {
        $eval_corte['numero'] = 2;
        $eval_corte['evalua'] = 1;
      }
      $eval = self::evaluar_alumno($aid, $eval_corte, $asig, $m, $viejos[$aid] ?? []);
      $zona = self::zona_seguimiento($eval, $prueba || $solo_sim);
      $nom = $nombres[$aid] ?? ['nombres' => '', 'apellidos' => '', 'ci' => '', 'curso' => ''];
      $prom = ($solo_sim || $prueba)
        ? self::promedio_visible($m, true)
        : self::num($m['promedio_sumativo'] ?? null);
      $sims = [];
      foreach ($m['simulacros'] ?? [] as $s) {
        $sims[] = [
          'nombre' => (string) ($s['nombre'] ?? 'Simulacro'),
          'fecha' => (string) ($s['fecha'] ?? ''),
          'rindio' => !empty($s['rindio']) ? 1 : 0,
          'porcentaje' => isset($s['porcentaje']) && $s['porcentaje'] !== null ? self::num($s['porcentaje']) : null,
        ];
      }
      usort($sims, function ($a, $b) {
        return strcmp((string) $a['fecha'], (string) $b['fecha']);
      });
      $ultimos = array_slice($sims, -5);
      $plan = (string) ($asig['plan'] ?? '');
      $fila = [
        'alumno_id' => $aid,
        'nombres' => $nom['nombres'],
        'apellidos' => $nom['apellidos'],
        'ci' => $nom['ci'],
        'curso' => $nom['curso'],
        'plan' => $plan ?: 'estandar',
        'plan_etiqueta' => self::etiqueta($plan ?: 'estandar'),
        'asistencia_clases' => self::num($m['asistencia_clases'] ?? null),
        'clases_presentes' => (int) ($m['clases_presentes'] ?? 0),
        'clases_total' => (int) ($m['clases_total'] ?? 0),
        'asistencia_examenes' => self::num($m['asistencia_examenes'] ?? null),
        'examenes_rendidos' => (int) ($m['examenes_rendidos'] ?? 0),
        'examenes_esperados' => (int) ($m['examenes_esperados'] ?? 0),
        'promedio' => $prom,
        'simulacros' => $ultimos,
        'efecto' => $eval['efecto'],
        'zona' => $zona,
        'texto' => $eval['texto'],
        'cumple' => (int) $eval['cumple'],
      ];
      $filas[] = $fila;
      $conteo['todos']++;
      if (isset($conteo[$zona])) $conteo[$zona]++;
    }

    usort($filas, function ($a, $b) {
      $pa = $a['promedio'];
      $pb = $b['promedio'];
      if ($pa === null && $pb !== null) return 1;
      if ($pb === null && $pa !== null) return -1;
      if ($pa !== null && $pb !== null && $pa != $pb) return $pb <=> $pa;
      $aa = $a['asistencia_clases'];
      $ab = $b['asistencia_clases'];
      if ($aa === null && $ab !== null) return 1;
      if ($ab === null && $aa !== null) return -1;
      if ($aa !== null && $ab !== null && $aa != $ab) return $ab <=> $aa;
      return strcmp($a['apellidos'] . $a['nombres'], $b['apellidos'] . $b['nombres']);
    });
    foreach ($filas as $i => $f) $filas[$i]['puesto'] = $i + 1;

    $nota = $solo_sim || $prueba
      ? 'Lista de quienes tienen simulacro en este periodo. El llamado marca a quien no llega a su plan. El descenso marca a quien queda lejos: dos o más requisitos por debajo. Esto no cambia el plan.'
      : 'Proyección del ciclo abierto, con la asistencia y los puntajes ya cargados. El plan no se mueve hasta confirmar el corte.';

    return [
      'hoy' => $hoy,
      'periodo' => self::periodo_seguimiento($periodo),
      'origen' => (string) ($periodo['nombre'] ?? ''),
      'prueba' => $prueba || $solo_sim ? 1 : 0,
      'nota' => $nota,
      'filas' => $filas,
      'conteo' => $conteo,
    ];
  }

  private static function periodo_seguimiento(array $c): array {
    return [
      'id' => (int) ($c['id'] ?? 0),
      'numero' => (int) ($c['numero'] ?? 0),
      'nombre' => (string) ($c['nombre'] ?? ''),
      'desde' => (string) ($c['desde'] ?? ''),
      'hasta' => (string) ($c['hasta'] ?? ''),
      'notas' => (string) ($c['notas'] ?? ''),
    ];
  }

  /** @return int[] */
  private static function alumnos_con_simulacro(string $desde, string $hasta): array {
    global $wpdb;
    $ids = [];
    $t_items = $wpdb->prefix . 'conducta_asistencia_items';
    $t_asis = $wpdb->prefix . 'conducta_asistencias';
    $sim_sql = self::sql_es_simulacro('s');
    $rows = $wpdb->get_col($wpdb->prepare(
      "SELECT DISTINCT i.alumno_id FROM $t_items i
       INNER JOIN $t_asis s ON s.id=i.asistencia_id AND s.activo=1
       WHERE s.fecha>=%s AND s.fecha<=%s AND $sim_sql=1",
      $desde,
      $hasta
    ));
    foreach ($rows ?: [] as $id) $ids[] = (int) $id;

    $t_ex = $wpdb->prefix . 'conducta_examenes';
    $t_ep = $wpdb->prefix . 'conducta_examen_puntajes';
    $rows = $wpdb->get_col($wpdb->prepare(
      "SELECT DISTINCT p.alumno_id FROM $t_ep p
       INNER JOIN $t_ex e ON e.id=p.examen_id AND e.activo=1
       WHERE e.fecha>=%s AND e.fecha<=%s AND LOWER(e.nombre) LIKE %s",
      $desde,
      $hasta,
      '%simulacro%'
    ));
    foreach ($rows ?: [] as $id) $ids[] = (int) $id;

    $t_er = $wpdb->prefix . 'conducta_examen_resultados';
    if (self::columna_existe($t_er, 'alumno_id')) {
      $rows = $wpdb->get_col($wpdb->prepare(
        "SELECT DISTINCT r.alumno_id FROM $t_er r
         INNER JOIN $t_ex e ON e.id=r.examen_id AND e.activo=1
         WHERE e.fecha>=%s AND e.fecha<=%s AND LOWER(e.nombre) LIKE %s",
        $desde,
        $hasta,
        '%simulacro%'
      ));
      foreach ($rows ?: [] as $id) $ids[] = (int) $id;
    }
    return self::ints($ids);
  }

  /** @return int[] */
  private static function alumnos_seguimiento_ciclo(string $desde, string $hasta): array {
    global $wpdb;
    $ids = [];
    $t_items = $wpdb->prefix . 'conducta_asistencia_items';
    $t_asis = $wpdb->prefix . 'conducta_asistencias';
    $rows = $wpdb->get_col($wpdb->prepare(
      "SELECT DISTINCT i.alumno_id FROM $t_items i
       INNER JOIN $t_asis s ON s.id=i.asistencia_id AND s.activo=1
       WHERE s.fecha>=%s AND s.fecha<=%s",
      $desde,
      $hasta
    ));
    foreach ($rows ?: [] as $id) $ids[] = (int) $id;

    $t_ex = $wpdb->prefix . 'conducta_examenes';
    $t_ep = $wpdb->prefix . 'conducta_examen_puntajes';
    $rows = $wpdb->get_col($wpdb->prepare(
      "SELECT DISTINCT p.alumno_id FROM $t_ep p
       INNER JOIN $t_ex e ON e.id=p.examen_id AND e.activo=1
       WHERE e.fecha>=%s AND e.fecha<=%s",
      $desde,
      $hasta
    ));
    foreach ($rows ?: [] as $id) $ids[] = (int) $id;
    return self::ints($ids);
  }

  /**
   * @param int[] $ids
   * @return int[]
   */
  private static function alumnos_activos(array $ids): array {
    $ids = self::ints($ids);
    if (!$ids) return [];
    global $wpdb;
    $al = $wpdb->prefix . 'conducta_alumnos';
    $ph = self::placeholders($ids);
    $rows = $wpdb->get_col($wpdb->prepare(
      "SELECT id FROM $al WHERE activo=1 AND id IN ($ph)",
      $ids
    ));
    return self::ints($rows ?: []);
  }

  private static function zona_seguimiento(array $eval, bool $vista_previa): string {
    $efecto = (string) ($eval['efecto'] ?? '');
    if (in_array($efecto, ['baja', 'baja_124', 'baja_ausencia'], true)) return 'descenso';
    if ($efecto === 'llamado') {
      if ($vista_previa) {
        $fallas = 0;
        foreach ($eval['requisitos'] ?? [] as $r) {
          if (($r['ok'] ?? null) === false) $fallas++;
        }
        if ($fallas >= 2 || !empty($eval['dos_semanas'])) return 'descenso';
      }
      return 'llamado';
    }
    if (in_array($efecto, ['mantiene', 'asciende', 'recupera'], true)) {
      return ((string) ($eval['plan_vigente'] ?? '') === 'estandar') ? 'neutra' : 'segura';
    }
    return 'neutra';
  }

  /** @return array<int,array> */
  private static function nombres_alumnos(array $ids): array {
    $ids = self::ints($ids);
    if (!$ids) return [];
    global $wpdb;
    $al = $wpdb->prefix . 'conducta_alumnos';
    $cu = $wpdb->prefix . 'conducta_cursos';
    $ph = self::placeholders($ids);
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT a.id, a.nombres, a.apellidos, a.ci, c.nombre AS curso FROM $al a LEFT JOIN $cu c ON c.id=a.curso_id WHERE a.id IN ($ph)",
      $ids
    ), ARRAY_A);
    $out = [];
    foreach ($rows ?: [] as $r) {
      $out[(int) $r['id']] = [
        'nombres' => $r['nombres'],
        'apellidos' => $r['apellidos'],
        'ci' => $r['ci'],
        'curso' => $r['curso'] ?: '',
      ];
    }
    return $out;
  }

  private static function corte_breve(array $c): array {
    return [
      'id' => (int) $c['id'],
      'numero' => (int) $c['numero'],
      'nombre' => $c['nombre'],
      'desde' => $c['desde'],
      'hasta' => $c['hasta'],
      'notas' => $c['notas'],
      'reporte' => self::fechas_revision($c)['reporte'],
      'revision' => self::fechas_revision($c)['revision'],
      'envio' => self::fechas_revision($c)['envio'],
    ];
  }

  public static function resumen_alertas(): array {
    global $wpdb;
    $t = NC_Pdp_DB::t('alertas');
    $al = $wpdb->prefix . 'conducta_alumnos';
    $n = (int) $wpdb->get_var("SELECT COUNT(*) FROM $t WHERE leida=0");
    $rows = $wpdb->get_results(
      "SELECT al.id, al.tipo, al.mensaje, al.created_at, a.nombres, a.apellidos
       FROM $t al INNER JOIN $al a ON a.id=al.alumno_id
       WHERE al.leida=0 ORDER BY al.id DESC LIMIT 8",
      ARRAY_A
    );
    return ['pendientes' => $n, 'items' => $rows ?: []];
  }

  public static function alertas(bool $solo_no_leidas = false): array {
    global $wpdb;
    $t = NC_Pdp_DB::t('alertas');
    $al = $wpdb->prefix . 'conducta_alumnos';
    $where = $solo_no_leidas ? 'WHERE al.leida=0' : '';
    $rows = $wpdb->get_results(
      "SELECT al.*, a.nombres, a.apellidos, a.ci
       FROM $t al INNER JOIN $al a ON a.id=al.alumno_id
       $where ORDER BY al.id DESC LIMIT 80",
      ARRAY_A
    );
    return $rows ?: [];
  }

  public static function marcar_alertas(array $ids, bool $todas): void {
    global $wpdb;
    $t = NC_Pdp_DB::t('alertas');
    if ($todas) {
      $wpdb->query("UPDATE $t SET leida=1 WHERE leida=0");
      return;
    }
    $ids = self::ints($ids);
    if (!$ids) return;
    $ph = self::placeholders($ids);
    $wpdb->query($wpdb->prepare("UPDATE $t SET leida=1 WHERE id IN ($ph)", $ids));
  }

  public static function ficha_usuario(int $user_id): array {
    $alumno_id = self::alumno_id_de_usuario($user_id);
    $user = get_userdata($user_id);
    $email = $user ? (string) $user->user_email : '';
    if (!$alumno_id) {
      $sol = self::solicitud_de_usuario($user_id);
      return [
        'vinculado' => false,
        'email' => $email,
        'solicitud' => $sol ? self::solicitud_publica($sol) : null,
      ];
    }
    $ficha = self::ficha_de($alumno_id, true);
    $ficha['vinculado'] = true;
    $ficha['email'] = $email;
    return $ficha;
  }

  public static function ficha_de(int $alumno_id, bool $propia): array {
    self::sincronizar_calendario();
    $cab = self::cabecera($alumno_id);
    if (!$cab) return ['vinculado' => false, 'error' => 'Estudiante no encontrado.'];
    $hoy = self::hoy();
    $plan = self::plan_efectivo(self::plan_en($alumno_id, $hoy));
    $proximo = self::plan_proximo($alumno_id, $hoy);
    $nuevo = self::alumno_nuevo($alumno_id);
    $cuenta = self::cuentas_de([$alumno_id]);
    $user_id = isset($cuenta[$alumno_id]) ? (int) $cuenta[$alumno_id]['user_id'] : 0;
    $foto_admin = self::foto_admin($cab['foto_url'] ?? '');
    $foto_google = ($user_id && function_exists('get_avatar_url')) ? (string) get_avatar_url($user_id, ['size' => 256]) : '';
    $foto = $foto_admin !== '' ? $foto_admin : $foto_google;
    $origen = $foto_admin !== '' ? 'administracion' : ($foto_google !== '' ? 'google' : 'ninguna');

    $corte = self::corte_abierto($hoy);
    $vista = $corte ? null : self::periodo_de_vista($hoy);
    $prueba = $corte ? null : self::corte_prueba_abierto($hoy);
    $proy = null;
    $resumen = ['clases' => null, 'examenes' => null, 'promedio' => null, 'origen' => ''];
    if ($corte) {
      $asig = $plan;
      $asig['alumno_nuevo'] = $nuevo;
      $mets = self::metricas_por_alumnos([$alumno_id], $corte, $hoy);
      $viejos = self::reportes_confirmados([$alumno_id]);
      $proy = self::evaluar_alumno($alumno_id, $corte, $asig, $mets[$alumno_id] ?? self::metricas_vacias(), $viejos[$alumno_id] ?? []);
      unset($proy['detalle']);
      $proy['corte'] = self::corte_breve($corte);
      $resumen = [
        'clases' => $proy['asistencia_clases'],
        'examenes' => $proy['asistencia_examenes'],
        'promedio' => $proy['promedio_sumativo'],
        'origen' => $corte['nombre'],
      ];
    } elseif ($vista) {
      $mets = self::metricas_por_alumnos([$alumno_id], $vista, $hoy, true);
      $m = $mets[$alumno_id] ?? self::metricas_vacias();
      $resumen = [
        'clases' => self::num($m['asistencia_clases'] ?? null),
        'examenes' => self::num($m['asistencia_examenes'] ?? null),
        'promedio' => self::promedio_visible($m, true),
        'origen' => $vista['nombre'],
      ];
    }
    if ($prueba) {
      self::asegurar_informe_prueba($alumno_id, $prueba, $plan, $proximo, $nuevo);
      $asig = self::plan_efectivo($plan ?: $proximo);
      $asig['alumno_nuevo'] = $nuevo;
      $hasta = $hoy < $prueba['hasta'] ? $hoy : $prueba['hasta'];
      $mets = self::metricas_por_alumnos([$alumno_id], $prueba, $hasta, true);
      $m = self::metricas_de_prueba($mets[$alumno_id] ?? self::metricas_vacias());
      $viejos = self::reportes_confirmados([$alumno_id]);
      $proy = self::evaluar_alumno($alumno_id, $prueba, $asig, $m, $viejos[$alumno_id] ?? []);
      unset($proy['detalle']);
      $proy['corte'] = self::corte_breve($prueba);
      $proy['texto'] = 'Corte de prueba. ' . $proy['texto'] . ' Este corte no cambia el plan.';
    }

    $informes = self::informes_alumno($alumno_id);
    if (!$corte && !$vista && $informes) {
      $ult = $informes[0];
      $resumen = [
        'clases' => $ult['asistencia_clases'],
        'examenes' => $ult['asistencia_examenes'],
        'promedio' => $ult['promedio_sumativo'],
        'origen' => $ult['corte_nombre'] ?: 'Último corte',
      ];
    }
    $pendiente = null;
    foreach ($informes as $inf) {
      if ($inf['estado'] !== 'confirmado') {
        $pendiente = $inf;
        break;
      }
    }
    if ($pendiente) {
      $corte_inf = self::corte_por_id((int) $pendiente['corte_id']);
      $fechas_inf = $corte_inf ? self::fechas_revision($corte_inf) : ['reporte' => '', 'revision' => '', 'envio' => ''];
      $pendiente['revision_abierta'] = $corte_inf ? self::revision_abierta($corte_inf, $hoy) : false;
      $pendiente['reporte'] = $fechas_inf['reporte'];
      $pendiente['revision'] = $fechas_inf['revision'];
      $pendiente['envio'] = $fechas_inf['envio'];
    }

    $codigo = $plan['plan'] ?? 'estandar';
    $academico = $vista
      ? self::detalle_academico($alumno_id, (int) $vista['anio'], $vista['desde'], $vista['hasta'], true, true)
      : self::detalle_academico($alumno_id, 2027);

    return [
      'vinculada' => true,
      'vinculado' => true,
      'propia' => $propia,
      'email' => $cuenta[$alumno_id]['email'] ?? '',
      'alumno' => [
        'id' => $alumno_id,
        'nombres' => $cab['nombres'],
        'apellidos' => $cab['apellidos'],
        'ci' => $cab['ci'],
        'cursos' => $cab['cursos'],
        'grupos' => $cab['grupos'],
        'carrera' => $cab['carrera'],
        'subgrupo' => $cab['subgrupo'],
        'foto' => $foto,
        'foto_origen' => $origen,
      ],
      'plan' => $codigo ? [
        'codigo' => $codigo,
        'etiqueta' => self::etiqueta($codigo),
        'desde' => $plan['vigente_desde'],
        'recuperable' => $plan['plan_recuperable'] ?: null,
        'recuperable_etiqueta' => $plan['plan_recuperable'] ? self::etiqueta((string) $plan['plan_recuperable']) : '',
        'alumno_nuevo' => $nuevo,
        'umbrales' => self::umbrales($codigo),
      ] : null,
      'proximo' => $proximo ? [
        'codigo' => $proximo['plan'],
        'etiqueta' => self::etiqueta((string) $proximo['plan']),
        'desde' => $proximo['vigente_desde'],
        'origen' => $proximo['origen'],
      ] : null,
      'movimiento' => self::movimiento($alumno_id, $hoy),
      'resumen' => $resumen,
      'proyeccion' => $proy,
      'informes' => $informes,
      'informe_pendiente' => $pendiente,
      'cortes' => self::linea_de_cortes($alumno_id, $informes),
      'puntajes' => $academico['puntajes'],
      'preguntas' => self::preguntas_alumno($alumno_id, array_column($academico['puntajes'], 'examen_id')),
      // Puesto, Top 3 y Corte de cada examen: solo puntos, sin nombres.
      'resumen_examenes' => (object) self::resumen_examenes($alumno_id, array_column($academico['puntajes'], 'examen_id')),
      // En revisión / Revisado / Revisada, por examen y número de pregunta: lo ven todos los alumnos del examen.
      'revisiones' => class_exists('NC_Revision') ? (object) array_map(function ($x) { return (object) $x; }, NC_Revision::estados_preguntas(array_column($academico['puntajes'], 'examen_id'))) : (object) [],
      'asistencias' => $academico['asistencias'],
      'materias' => $academico['materias'],
    ];
  }

  /**
   * Respuesta del alumno en cada pregunta de sus exámenes (los que nw-sys publica con respuestas).
   * Devuelve [examen_id => [[n, materia, clave, anulado, marcada, ok], ...]] en el orden de las preguntas.
   * marcada: letra A-H, '-' en blanco, '*' más de una marca. ok: 1 si cuenta como acierto (las anuladas cuentan).
   * Los exámenes de nw-sys despublicados no se muestran.
   */
  private static function preguntas_alumno(int $alumno_id, array $examen_ids): array {
    global $wpdb;
    $ids = array_values(array_unique(array_filter(array_map('intval', $examen_ids))));
    if (!$ids) return [];
    $t_er = $wpdb->prefix . 'conducta_examen_respuestas';
    $t_ei = $wpdb->prefix . 'conducta_examen_items';
    $t_ex = $wpdb->prefix . 'conducta_examenes';
    $t_mat = $wpdb->prefix . 'conducta_materias';
    $publicado = self::columna_existe($t_ex, 'origen') ? ' AND (e.origen IS NULL OR e.publicado_at IS NOT NULL)' : '';
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT r.examen_id, i.id AS item_id, i.materia_id, i.orden_canonico AS n, m.nombre AS materia, i.respuesta_correcta AS clave, i.anulado,
              r.respuesta_alumno AS marcada, r.es_correcta AS ok
       FROM $t_er r
       INNER JOIN $t_ei i ON i.id=r.item_id
       INNER JOIN $t_ex e ON e.id=r.examen_id AND e.activo=1$publicado
       LEFT JOIN $t_mat m ON m.id=i.materia_id
       WHERE r.alumno_id=%d AND r.examen_id IN (" . implode(',', $ids) . ")
       ORDER BY r.examen_id, i.orden_canonico",
      $alumno_id
    ), ARRAY_A) ?: [];
    $out = [];
    foreach ($rows as $r) {
      $c = (string) ($r['marcada'] ?? '');
      $out[(int) $r['examen_id']][] = [
        'n' => (int) $r['n'],
        'item_id' => (int) $r['item_id'],
        'materia_id' => (int) $r['materia_id'],
        'materia' => $r['materia'] ?: '',
        'clave' => (int) $r['anulado'] === 1 ? '' : strtoupper((string) $r['clave']),
        'anulado' => (int) $r['anulado'] === 1,
        'marcada' => $c === '' ? '-' : strtoupper(substr($c, 0, 1)),
        'ok' => (int) $r['ok'] === 1,
      ];
    }
    return $out;
  }

  /**
   * Puesto del alumno y puntos de referencia de cada examen.
   * Devuelve [examen_id => [puesto, rindieron, top3 => [totales], corte => [totales de los puestos 40 al 45]]].
   * - Exámenes publicados desde nw-sys: total y puesto guardados (los mismos de "Todas las materias" en Resultados).
   * - Los demás: el total es la suma de los puntajes cargados y los empatados comparten puesto (1, 2, 2, 4). Si a algún
   *   alumno le falta el puntaje de una materia o tema, el examen se omite: el puesto saldría mal.
   * top3 y corte van por posición en la lista ordenada: con empates el puntaje se repite.
   */
  private static function resumen_examenes(int $alumno_id, array $examen_ids): array {
    global $wpdb;
    $ids = array_values(array_unique(array_filter(array_map('intval', $examen_ids))));
    if (!$ids) return [];
    $t_ex = $wpdb->prefix . 'conducta_examenes';
    $t_al = $wpdb->prefix . 'conducta_alumnos';
    $t_ep = $wpdb->prefix . 'conducta_examen_puntajes';
    $por_examen = [];
    $de_nwsys = '';
    if (self::columna_existe($t_ex, 'publicado_at')) {
      $t_res = $wpdb->prefix . 'conducta_examen_resultados';
      $rows = $wpdb->get_results(
        "SELECT r.examen_id, r.alumno_id, r.total, r.puesto
         FROM $t_res r
         INNER JOIN $t_ex e ON e.id=r.examen_id AND e.activo=1 AND e.publicado_at IS NOT NULL
         INNER JOIN $t_al a ON a.id=r.alumno_id
         WHERE r.examen_id IN (" . implode(',', $ids) . ")
         ORDER BY r.examen_id, r.total DESC, (r.puesto IS NULL), r.puesto, r.id",
        ARRAY_A
      ) ?: [];
      foreach ($rows as $r) $por_examen[(int) $r['examen_id']][] = $r;
      $de_nwsys = ' AND e.origen IS NULL';
    }
    $resto = array_values(array_diff($ids, array_keys($por_examen)));
    if ($resto) {
      $rows = $wpdb->get_results(
        "SELECT p.examen_id, p.alumno_id, SUM(p.puntaje) AS total, NULL AS puesto, COUNT(*) AS lineas
         FROM $t_ep p
         INNER JOIN $t_ex e ON e.id=p.examen_id AND e.activo=1$de_nwsys
         INNER JOIN $t_al a ON a.id=p.alumno_id
         WHERE p.examen_id IN (" . implode(',', $resto) . ")
         GROUP BY p.examen_id, p.alumno_id
         ORDER BY p.examen_id, total DESC, p.alumno_id",
        ARRAY_A
      ) ?: [];
      $calculados = [];
      foreach ($rows as $r) $calculados[(int) $r['examen_id']][] = $r;
      foreach ($calculados as $examen_id => $lista) {
        if (count(array_unique(array_column($lista, 'lineas'))) === 1) $por_examen[$examen_id] = $lista;
      }
    }
    $out = [];
    foreach ($por_examen as $examen_id => $lista) {
      $totales = array_map('floatval', array_column($lista, 'total'));
      $i = array_search($alumno_id, array_map('intval', array_column($lista, 'alumno_id')), true);
      if ($i === false) continue;
      $puesto = $lista[$i]['puesto'];
      $out[$examen_id] = [
        'puesto' => $puesto !== null ? (int) $puesto : (int) array_search($totales[$i], $totales, true) + 1,
        'rindieron' => count($totales),
        'top3' => array_slice($totales, 0, 3),
        'corte' => array_slice($totales, 39, 6),
      ];
    }
    return $out;
  }

  private static function cabecera(int $alumno_id): ?array {
    global $wpdb;
    $al = $wpdb->prefix . 'conducta_alumnos';
    $car = $wpdb->prefix . 'conducta_carreras';
    $row = $wpdb->get_row($wpdb->prepare(
      "SELECT a.id, a.nombres, a.apellidos, a.ci, a.foto_url, a.subgrupo, car.nombre AS carrera
       FROM $al a LEFT JOIN $car car ON car.id=a.carrera_id
       WHERE a.id=%d AND a.activo=1",
      $alumno_id
    ), ARRAY_A);
    if (!$row) return null;
    $cu = $wpdb->prefix . 'conducta_cursos';
    $ac = $wpdb->prefix . 'conducta_alumno_cursos';
    $cursos = $wpdb->get_col($wpdb->prepare(
      "SELECT DISTINCT c.nombre FROM (
         SELECT curso_id AS cid FROM $al WHERE id=%d AND curso_id IS NOT NULL AND curso_id<>0
         UNION
         SELECT curso_id AS cid FROM $ac WHERE alumno_id=%d AND activo=1
       ) x INNER JOIN $cu c ON c.id=x.cid ORDER BY c.nombre",
      $alumno_id,
      $alumno_id
    ));
    $gr = NC_DB::table_grupos();
    $aa = $wpdb->prefix . 'conducta_alumno_aulas';
    $grupos = $wpdb->get_col($wpdb->prepare(
      "SELECT DISTINCT g.nombre FROM (
         SELECT grupo_id AS gid FROM $al WHERE id=%d AND grupo_id IS NOT NULL AND grupo_id<>0
         UNION
         SELECT aula_id AS gid FROM $al WHERE id=%d AND aula_id IS NOT NULL AND aula_id<>0
         UNION
         SELECT aula_id AS gid FROM $aa WHERE alumno_id=%d AND activo=1
       ) x INNER JOIN $gr g ON g.id=x.gid ORDER BY g.nombre",
      $alumno_id,
      $alumno_id,
      $alumno_id
    ));
    $row['cursos'] = array_values(array_filter($cursos ?: []));
    $row['grupos'] = array_values(array_filter($grupos ?: []));
    $row['carrera'] = $row['carrera'] ?: '';
    $row['subgrupo'] = $row['subgrupo'] ?: '';
    return $row;
  }

  private static function movimiento(int $alumno_id, string $hoy): ?array {
    global $wpdb;
    $t = NC_Pdp_DB::t('asignaciones');
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT * FROM $t WHERE alumno_id=%d AND plan_anterior IS NOT NULL AND plan_anterior<>'' ORDER BY vigente_desde DESC, id DESC LIMIT 1",
      $alumno_id
    ), ARRAY_A);
    if (!$rows) return null;
    $a = $rows[0];
    if ((string) $a['plan'] === (string) $a['plan_anterior']) return null;
    $sube = self::rank((string) $a['plan']) > self::rank((string) $a['plan_anterior']);
    $tipo = $sube ? 'subio' : 'bajo';
    $verbo = $sube ? 'sube' : 'baja';
    $futuro = $a['vigente_desde'] > $hoy;
    $cuando = self::fecha_larga((string) $a['vigente_desde']);
    $de = self::etiqueta((string) $a['plan_anterior']);
    $a_ = self::etiqueta((string) $a['plan']);
    $texto = $futuro
      ? "Cambio confirmado: desde el $cuando el plan $verbo de $de a $a_."
      : "El plan $verbo de $de a $a_ desde el $cuando.";
    return [
      'tipo' => $tipo,
      'texto' => $texto,
      'desde' => $a['vigente_desde'],
      'anterior' => $de,
      'actual' => $a_,
    ];
  }

  private static function informes_alumno(int $alumno_id): array {
    global $wpdb;
    $t = NC_Pdp_DB::t('reportes');
    $c = NC_Pdp_DB::t('cortes');
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT r.*, c.numero, c.nombre AS corte_nombre, c.desde, c.hasta
       FROM $t r INNER JOIN $c c ON c.id=r.corte_id
       WHERE r.alumno_id=%d ORDER BY c.numero DESC",
      $alumno_id
    ), ARRAY_A);
    $out = [];
    foreach ($rows ?: [] as $r) $out[] = self::reporte_publico($r);
    return $out;
  }

  private static function linea_de_cortes(int $alumno_id, array $informes): array {
    $por_numero = [];
    foreach ($informes as $inf) {
      if ($inf['corte_numero']) $por_numero[(int) $inf['corte_numero']] = $inf;
    }
    $hoy = self::hoy();
    $abierto = self::corte_abierto($hoy);
    $prueba = self::corte_prueba_abierto($hoy);
    $out = [];
    if ($prueba) {
      $inf = $por_numero[99] ?? null;
      $out[] = [
        'numero' => 99,
        'nombre' => $prueba['nombre'],
        'desde' => $prueba['desde'],
        'hasta' => $prueba['hasta'],
        'evalua' => 1,
        'actual' => true,
        'prueba' => true,
        'efecto' => $inf['efecto'] ?? '',
        'estado' => $inf['estado'] ?? '',
        'texto' => $inf['texto'] ?? '',
        'cambio' => !empty($inf['estudiante_obs']),
      ];
    }
    foreach (self::cortes(2027) as $c) {
      if (!(int) $c['evalua'] && (int) $c['numero'] !== 0 && (int) $c['numero'] !== 10) continue;
      $n = (int) $c['numero'];
      $inf = $por_numero[$n] ?? null;
      $out[] = [
        'numero' => $n,
        'nombre' => $c['nombre'],
        'desde' => $c['desde'],
        'hasta' => $c['hasta'],
        'evalua' => (int) $c['evalua'],
        'actual' => $abierto && (int) $abierto['id'] === (int) $c['id'],
        'prueba' => false,
        'efecto' => $inf['efecto'] ?? '',
        'estado' => $inf['estado'] ?? '',
        'texto' => $inf['texto'] ?? '',
        'cambio' => !empty($inf['estudiante_obs']),
      ];
    }
    return $out;
  }

  /** Promedio de sumativos, o de todos los exámenes con porcentaje en la vista previa. */
  private static function promedio_visible(array $m, bool $todos): ?float {
    if (!$todos) return self::num($m['promedio_sumativo'] ?? null);
    $vals = [];
    foreach (['sumativos', 'globales', 'simulacros'] as $clave) {
      foreach ($m[$clave] ?? [] as $item) {
        if (isset($item['porcentaje']) && $item['porcentaje'] !== null) $vals[] = (float) $item['porcentaje'];
      }
    }
    if (!$vals) return self::num($m['promedio_sumativo'] ?? null);
    return round(array_sum($vals) / count($vals), 1);
  }

  private static function sql_es_simulacro(string $alias): string {
    global $wpdb;
    $t = $wpdb->prefix . 'conducta_asistencias';
    $partes = [];
    if (self::columna_existe($t, 'simulacro_id')) {
      $partes[] = "($alias.simulacro_id IS NOT NULL AND $alias.simulacro_id<>0)";
    }
    if (self::columna_existe($t, 'subgrupo')) {
      $partes[] = "LOWER(COALESCE($alias.subgrupo, ''))='simulacro'";
    }
    if (!$partes) return '0';
    return 'CASE WHEN ' . implode(' OR ', $partes) . ' THEN 1 ELSE 0 END';
  }

  private static function detalle_academico(int $alumno_id, int $anio, ?string $desde = null, ?string $hasta = null, bool $todos_los_examenes = false, bool $solo_simulacro = false): array {
    global $wpdb;
    $desde = $desde ?: ($anio . '-01-01');
    $hasta = $hasta ?: ($anio . '-12-31');
    $t_ep = $wpdb->prefix . 'conducta_examen_puntajes';
    $t_ex = $wpdb->prefix . 'conducta_examenes';
    $t_mat = $wpdb->prefix . 'conducta_materias';
    $t_em = $wpdb->prefix . 'conducta_examen_materias';
    $t_et = $wpdb->prefix . 'conducta_examen_temas';
    $rows = $wpdb->get_results($wpdb->prepare(
      "SELECT e.id AS examen_id, e.nombre AS examen, e.fecha, p.puntaje,
              COALESCE(m.nombre, t.nombre, 'Puntaje') AS materia,
              COALESCE(em.puntos_maximos, t.puntos_maximos, 0) AS maximo
       FROM $t_ep p
       INNER JOIN $t_ex e ON e.id=p.examen_id AND e.activo=1
       LEFT JOIN $t_mat m ON m.id=p.materia_id
       LEFT JOIN $t_em em ON em.examen_id=p.examen_id AND em.materia_id=p.materia_id
       LEFT JOIN $t_et t ON t.id=p.tema_id
       WHERE p.alumno_id=%d AND e.fecha>=%s AND e.fecha<=%s
       ORDER BY e.fecha DESC, materia ASC",
      $alumno_id,
      $desde,
      $hasta
    ), ARRAY_A) ?: [];
    $puntajes = [];
    $por_materia = [];
    foreach ($rows as $r) {
      $max = (float) $r['maximo'];
      $pts = (float) $r['puntaje'];
      $pct = $max > 0 ? round(max(0, min(100, $pts / $max * 100)), 1) : null;
      $clase = self::clase_examen((string) $r['examen']);
      if ($solo_simulacro && $clase !== 'simulacro') continue;
      $puntajes[] = [
        'examen_id' => (int) $r['examen_id'],
        'examen' => $r['examen'],
        'fecha' => $r['fecha'],
        'materia' => $r['materia'],
        'puntaje' => $pts,
        'maximo' => $max,
        'porcentaje' => $pct,
        'clase' => $clase,
      ];
      if ($pct !== null && ($todos_los_examenes || $clase === 'sumativo')) {
        $por_materia[$r['materia']][] = $pct;
      }
    }
    $materias = [];
    foreach ($por_materia as $nombre => $vals) {
      $materias[] = [
        'nombre' => $nombre,
        'promedio' => round(array_sum($vals) / count($vals), 1),
        'examenes' => count($vals),
      ];
    }
    usort($materias, function ($a, $b) {
      return strcmp($a['nombre'], $b['nombre']);
    });

    $t_items = $wpdb->prefix . 'conducta_asistencia_items';
    $t_asis = $wpdb->prefix . 'conducta_asistencias';
    $sim_sql = self::sql_es_simulacro('s');
    $asis = $wpdb->get_results($wpdb->prepare(
      "SELECT s.fecha, m.nombre AS materia, i.asistio, i.hora_registro, i.observacion, $sim_sql AS es_simulacro
       FROM $t_items i
       INNER JOIN $t_asis s ON s.id=i.asistencia_id AND s.activo=1
       LEFT JOIN $t_mat m ON m.id=s.materia_id
       WHERE i.alumno_id=%d AND s.fecha>=%s AND s.fecha<=%s
       ORDER BY s.fecha DESC, m.nombre ASC",
      $alumno_id,
      $desde,
      $hasta
    ), ARRAY_A) ?: [];
    $asistencias = [];
    foreach ($asis as $r) {
      if ($solo_simulacro && (int) $r['es_simulacro'] !== 1) continue;
      $asistencias[] = [
        'fecha' => $r['fecha'],
        'materia' => $r['materia'] ?: 'Clase',
        'asistio' => (int) $r['asistio'],
        'hora' => $r['hora_registro'] ? substr((string) $r['hora_registro'], 0, 5) : '',
        'observacion' => $r['observacion'] ?: '',
        'es_simulacro' => (int) $r['es_simulacro'],
      ];
    }
    return ['puntajes' => $puntajes, 'asistencias' => $asistencias, 'materias' => $materias];
  }
}
