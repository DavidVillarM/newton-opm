<?php
/**
 * Plugin Name: Newton OPM
 * Description: Sistema integral de gestión académica para Newton: conducta, asistencia, exámenes y becas PDP.
 * Version: 0.1.0
 * Author: David Villar
 * Author URI: https://github.com/DavidVillarM
 */

if (!defined('ABSPATH')) exit;

define('NC_VERSION', '0.1.0');
define('NC_PATH', plugin_dir_path(__FILE__));
define('NC_URL', plugin_dir_url(__FILE__));

require_once NC_PATH . 'includes/class-nc-roles.php';
require_once NC_PATH . 'includes/class-nc-db.php';
require_once NC_PATH . 'includes/class-nc-asistencia-db.php';
require_once NC_PATH . 'includes/class-nc-examenes-db.php';
require_once NC_PATH . 'includes/class-nc-examenes-import.php';
require_once NC_PATH . 'includes/class-nc-rest.php';
require_once NC_PATH . 'includes/class-nc-simulacro-import.php';
require_once NC_PATH . 'includes/class-nc-rest-asistencia.php';
require_once NC_PATH . 'includes/class-nc-rest-examenes.php';
require_once NC_PATH . 'includes/class-nc-rest-publicar.php';
require_once NC_PATH . 'includes/class-nc-rest-docente.php';
require_once NC_PATH . 'includes/class-nc-revision.php';
require_once NC_PATH . 'includes/class-nc-pdp-db.php';
require_once NC_PATH . 'includes/class-nc-pdp.php';
require_once NC_PATH . 'includes/class-nc-rest-pdp.php';
require_once NC_PATH . 'includes/class-nc-calendario.php';
require_once NC_PATH . 'includes/class-nc-fojas.php';
require_once NC_PATH . 'includes/class-nc-cierre.php';
require_once NC_PATH . 'includes/class-nc-notificaciones.php';
require_once NC_PATH . 'includes/class-nc-ficha.php';
require_once NC_PATH . 'includes/class-nc-shortcode.php';

register_activation_hook(__FILE__, function () {
  NC_DB::activate();
  NC_Asistencia_DB::ensure_schema();
  update_option('nc_asistencia_schema_version', NC_Asistencia_DB::schema_version(), false);
  NC_Examenes_DB::ensure_schema();
  update_option('nc_examenes_schema_version', NC_Examenes_DB::schema_version(), false);
  NC_Pdp_DB::activate();
  NC_Revision::ensure_schema();
  update_option('nc_revision_schema_version', NC_Revision::schema_version(), false);
  NC_Notificaciones::maybe_upgrade();
  NC_Calendario::maybe_upgrade();
});

// Migraciones de esquema: solo cuando cambia la versión (no dbDelta en cada página).
add_action('plugins_loaded', function () {
  try {
    NC_DB::maybe_upgrade();
    NC_Asistencia_DB::maybe_upgrade();
    NC_Examenes_DB::maybe_upgrade();
    NC_Pdp_DB::maybe_upgrade();
    NC_Revision::maybe_upgrade();
    NC_Notificaciones::maybe_upgrade();
    NC_Calendario::maybe_upgrade();
  } catch (Throwable $e) {
    error_log('[NC] schema upgrade: ' . $e->getMessage());
  }
}, 5);

// Evitar que caches (Hostinger/LiteSpeed/Cloudflare, etc.) sirvan respuestas viejas del REST.
// Esto explica el comportamiento de "recién aparece en unos minutos".
add_filter('rest_pre_serve_request', function ($served, $result, $request, $server) {
  if (!headers_sent()) {
    nocache_headers();
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('Pragma: no-cache');
  }
  return $served;
}, 10, 4);

add_action('init', function () {
  NC_Roles::init();
  NC_Shortcode::init();
  NC_Ficha::init();
  NC_Notificaciones::init();
  NC_Cierre::init();
});

add_action('rest_api_init', function () {
  NC_Rest::init();
  NC_Rest_Docente::init();
  NC_Rest_Pdp::init();
  NC_Notificaciones::register_routes('conducta/v1');
  NC_Calendario::register_routes('conducta/v1');
  NC_Fojas::register_routes('conducta/v1');
});
