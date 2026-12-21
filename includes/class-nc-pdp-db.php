<?php
if (!defined('ABSPATH')) exit;

/**
 * Tablas del plan de pago (PDP) y de la ficha del estudiante.
 * Los cortes 2027 salen del anexo del reglamento: las fechas de corte son fijas.
 */
class NC_Pdp_DB {

  public static function schema_version(): string {
    return '1.0.0';
  }

  public static function t(string $name): string {
    global $wpdb;
    return $wpdb->prefix . 'conducta_pdp_' . $name;
  }

  public static function maybe_upgrade(): void {
    if (!function_exists('get_option')) return;
    $stored = (string) get_option('nc_pdp_schema_version', '0');
    if (version_compare($stored, self::schema_version(), '>=')) return;
    self::ensure_schema();
    update_option('nc_pdp_schema_version', self::schema_version(), false);
  }

  public static function activate(): void {
    self::ensure_schema();
    update_option('nc_pdp_schema_version', self::schema_version(), false);
  }

  public static function ensure_schema(): void {
    global $wpdb;
    if (!$wpdb instanceof wpdb) return;
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $charset = $wpdb->get_charset_collate();

    $cuentas = self::t('cuentas');
    $sql = "CREATE TABLE $cuentas (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      alumno_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      email VARCHAR(191) NOT NULL DEFAULT '',
      estado VARCHAR(20) NOT NULL DEFAULT 'activo',
      vinculado_por BIGINT UNSIGNED NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY alumno_id (alumno_id),
      UNIQUE KEY user_id (user_id),
      KEY email (email)
    ) $charset;";
    dbDelta($sql);

    $sol = self::t('solicitudes');
    $sql = "CREATE TABLE $sol (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      user_id BIGINT UNSIGNED NOT NULL,
      email VARCHAR(191) NOT NULL DEFAULT '',
      ci VARCHAR(40) NOT NULL DEFAULT '',
      alumno_id BIGINT UNSIGNED NULL,
      estado VARCHAR(20) NOT NULL DEFAULT 'pendiente',
      nota TEXT NULL,
      resuelto_por BIGINT UNSIGNED NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      resuelto_at DATETIME NULL,
      PRIMARY KEY (id),
      KEY user_id (user_id),
      KEY estado (estado),
      KEY alumno_id (alumno_id)
    ) $charset;";
    dbDelta($sql);

    $per = self::t('perfiles');
    $sql = "CREATE TABLE $per (
      alumno_id BIGINT UNSIGNED NOT NULL,
      alumno_nuevo TINYINT(1) NOT NULL DEFAULT 0,
      updated_at DATETIME NULL,
      PRIMARY KEY (alumno_id)
    ) $charset;";
    dbDelta($sql);

    $asig = self::t('asignaciones');
    $sql = "CREATE TABLE $asig (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      alumno_id BIGINT UNSIGNED NOT NULL,
      plan VARCHAR(20) NOT NULL,
      vigente_desde DATE NOT NULL,
      origen VARCHAR(30) NOT NULL DEFAULT 'manual',
      reporte_id BIGINT UNSIGNED NULL,
      plan_anterior VARCHAR(20) NULL,
      plan_recuperable VARCHAR(20) NULL,
      nota TEXT NULL,
      creado_por BIGINT UNSIGNED NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY alumno_fecha (alumno_id, vigente_desde),
      KEY reporte_id (reporte_id)
    ) $charset;";
    dbDelta($sql);

    $cortes = self::t('cortes');
    $sql = "CREATE TABLE $cortes (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      anio SMALLINT UNSIGNED NOT NULL,
      numero SMALLINT UNSIGNED NOT NULL,
      nombre VARCHAR(80) NOT NULL,
      desde DATE NOT NULL,
      hasta DATE NOT NULL,
      evalua TINYINT(1) NOT NULL DEFAULT 1,
      permite_ascenso TINYINT(1) NOT NULL DEFAULT 0,
      notas TEXT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY anio_numero (anio, numero)
    ) $charset;";
    dbDelta($sql);

    $rep = self::t('reportes');
    $sql = "CREATE TABLE $rep (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      corte_id BIGINT UNSIGNED NOT NULL,
      alumno_id BIGINT UNSIGNED NOT NULL,
      plan_vigente VARCHAR(20) NOT NULL,
      plan_propuesto VARCHAR(20) NOT NULL,
      recuperable_nuevo VARCHAR(20) NULL,
      efecto VARCHAR(30) NOT NULL,
      cumple TINYINT(1) NOT NULL DEFAULT 0,
      asistencia_clases DECIMAL(5,1) NULL,
      asistencia_examenes DECIMAL(5,1) NULL,
      promedio_sumativo DECIMAL(5,1) NULL,
      texto TEXT NULL,
      detalle LONGTEXT NULL,
      reconocimiento LONGTEXT NULL,
      cuota_desde DATE NULL,
      estado VARCHAR(20) NOT NULL DEFAULT 'emitido',
      cuenta_racha TINYINT(1) NOT NULL DEFAULT 0,
      aplicado TINYINT(1) NULL,
      estudiante_conforme TINYINT(1) NULL,
      estudiante_obs TEXT NULL,
      verificado_at DATETIME NULL,
      confirmado_por BIGINT UNSIGNED NULL,
      confirmado_at DATETIME NULL,
      confirmacion_nota TEXT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NULL,
      PRIMARY KEY (id),
      UNIQUE KEY corte_alumno (corte_id, alumno_id),
      KEY alumno_id (alumno_id),
      KEY estado (estado),
      KEY efecto (efecto)
    ) $charset;";
    dbDelta($sql);

    $al = self::t('alertas');
    $sql = "CREATE TABLE $al (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      alumno_id BIGINT UNSIGNED NOT NULL,
      reporte_id BIGINT UNSIGNED NULL,
      corte_id BIGINT UNSIGNED NULL,
      tipo VARCHAR(30) NOT NULL,
      mensaje TEXT NOT NULL,
      leida TINYINT(1) NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY leida (leida),
      KEY alumno_id (alumno_id),
      KEY reporte_id (reporte_id)
    ) $charset;";
    dbDelta($sql);

    self::seed_cortes_2027();
  }

  /** Calendario del anexo 2027. Simulacro 1: 29 mar. Simulacro 2: 26 jul. Simulacro 3: 29 oct. */
  private static function seed_cortes_2027(): void {
    global $wpdb;
    $t = self::t('cortes');
    $ya = (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $t WHERE anio=%d", 2027));
    if ($ya > 0) return;

    $filas = [
      [0, 'Periodo de inicio', '2027-01-06', '2027-01-24', 0, 0, 'La asistencia cuenta desde el lunes 18 de enero y se suma al Ciclo 1. Los exámenes cuentan desde el 25 de enero.'],
      [1, 'Ciclo 1', '2027-01-25', '2027-02-19', 1, 0, 'Solo llamado de atención. No hay pérdida de plan, salvo quien no fue alumno en 2026 (art. 12.4).'],
      [2, 'Ciclo 2', '2027-02-20', '2027-03-19', 1, 0, 'Rige la cuota de abril. Primera pérdida de plan posible.'],
      [3, 'Ciclo 3', '2027-03-20', '2027-04-16', 1, 0, 'Rige la cuota de mayo. Incluye el Simulacro 1 (lunes 29 de marzo).'],
      [4, 'Ciclo 4', '2027-04-17', '2027-05-21', 1, 0, 'Rige la cuota de junio.'],
      [5, 'Ciclo 5', '2027-05-22', '2027-06-18', 1, 1, 'Rige la cuota de julio. Única oportunidad de ascenso del año.'],
      [6, 'Ciclo 6', '2027-06-19', '2027-07-16', 1, 0, 'Rige la cuota de agosto.'],
      [7, 'Ciclo 7', '2027-07-17', '2027-08-20', 1, 0, 'Rige la cuota de septiembre. Incluye el Simulacro 2 (lunes 26 de julio).'],
      [8, 'Ciclo 8', '2027-08-21', '2027-09-17', 1, 0, 'Rige la cuota de octubre.'],
      [9, 'Ciclo 9', '2027-09-18', '2027-10-29', 1, 0, 'Último corte. Cierra con el Simulacro 3 (viernes 29 de octubre), sin examen global. Define el reconocimiento del Curso Intensivo.'],
      [10, 'Curso Intensivo', '2027-11-01', '2027-11-30', 0, 0, 'Sin corte. El último corte del año es el Ciclo 9.'],
    ];

    foreach ($filas as $f) {
      $wpdb->insert($t, [
        'anio' => 2027,
        'numero' => $f[0],
        'nombre' => $f[1],
        'desde' => $f[2],
        'hasta' => $f[3],
        'evalua' => $f[4],
        'permite_ascenso' => $f[5],
        'notas' => $f[6],
      ], ['%d', '%d', '%s', '%s', '%s', '%d', '%d', '%s']);
    }
  }
}
