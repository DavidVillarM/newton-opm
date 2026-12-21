<?php
if (!defined('ABSPATH')) exit;

class NC_Rest_Pdp {

  public static function init(): void {
    $ns = 'conducta/v1';

    register_rest_route($ns, '/pdp/ficha', [
      'methods' => WP_REST_Server::READABLE,
      'callback' => [__CLASS__, 'ficha_propia'],
      'permission_callback' => [__CLASS__, 'must_login'],
    ]);
    register_rest_route($ns, '/pdp/ficha/vincular', [
      'methods' => WP_REST_Server::CREATABLE,
      'callback' => [__CLASS__, 'vincular_propio'],
      'permission_callback' => [__CLASS__, 'must_login'],
    ]);
    register_rest_route($ns, '/pdp/reportes/(?P<id>\d+)/verificar', [
      'methods' => WP_REST_Server::CREATABLE,
      'callback' => [__CLASS__, 'verificar'],
      'permission_callback' => [__CLASS__, 'must_login'],
    ]);
    register_rest_route($ns, '/pdp/ficha/cambio', [
      'methods' => WP_REST_Server::CREATABLE,
      'callback' => [__CLASS__, 'cambio_puntaje'],
      'permission_callback' => [__CLASS__, 'must_login'],
    ]);

    register_rest_route($ns, '/pdp/alumnos/(?P<id>\d+)/ficha', [
      'methods' => WP_REST_Server::READABLE,
      'callback' => [__CLASS__, 'ficha_alumno'],
      'permission_callback' => [__CLASS__, 'must_admin'],
    ]);
    register_rest_route($ns, '/pdp/alumnos', [
      'methods' => WP_REST_Server::READABLE,
      'callback' => [__CLASS__, 'buscar_alumnos'],
      'permission_callback' => [__CLASS__, 'must_admin'],
    ]);
    register_rest_route($ns, '/pdp/planes', [
      [
        'methods' => WP_REST_Server::READABLE,
        'callback' => [__CLASS__, 'catalogo'],
        'permission_callback' => [__CLASS__, 'must_admin'],
      ],
      [
        'methods' => WP_REST_Server::CREATABLE,
        'callback' => [__CLASS__, 'asignar'],
        'permission_callback' => [__CLASS__, 'must_admin'],
      ],
    ]);
    register_rest_route($ns, '/pdp/planes/curso', [
      'methods' => WP_REST_Server::CREATABLE,
      'callback' => [__CLASS__, 'asignar_curso'],
      'permission_callback' => [__CLASS__, 'must_admin'],
    ]);
    register_rest_route($ns, '/pdp/planes/varios', [
      'methods' => WP_REST_Server::CREATABLE,
      'callback' => [__CLASS__, 'asignar_varios'],
      'permission_callback' => [__CLASS__, 'must_admin'],
    ]);
    register_rest_route($ns, '/pdp/cursos/(?P<id>\d+)/alumnos', [
      'methods' => WP_REST_Server::READABLE,
      'callback' => [__CLASS__, 'alumnos_curso'],
      'permission_callback' => [__CLASS__, 'must_admin'],
    ]);
    register_rest_route($ns, '/pdp/cortes', [
      'methods' => WP_REST_Server::READABLE,
      'callback' => [__CLASS__, 'cortes'],
      'permission_callback' => [__CLASS__, 'must_admin'],
    ]);
    register_rest_route($ns, '/pdp/cortes/(?P<id>\d+)/emitir', [
      'methods' => WP_REST_Server::CREATABLE,
      'callback' => [__CLASS__, 'emitir'],
      'permission_callback' => [__CLASS__, 'must_admin'],
    ]);
    register_rest_route($ns, '/pdp/cortes/(?P<id>\d+)/reportes', [
      'methods' => WP_REST_Server::READABLE,
      'callback' => [__CLASS__, 'reportes'],
      'permission_callback' => [__CLASS__, 'must_admin'],
    ]);
    register_rest_route($ns, '/pdp/reportes/(?P<id>\d+)/confirmar', [
      'methods' => WP_REST_Server::CREATABLE,
      'callback' => [__CLASS__, 'confirmar'],
      'permission_callback' => [__CLASS__, 'must_admin'],
    ]);
    register_rest_route($ns, '/pdp/riesgo', [
      'methods' => WP_REST_Server::READABLE,
      'callback' => [__CLASS__, 'riesgo'],
      'permission_callback' => [__CLASS__, 'must_admin'],
    ]);
    register_rest_route($ns, '/pdp/seguimiento', [
      'methods' => WP_REST_Server::READABLE,
      'callback' => [__CLASS__, 'seguimiento'],
      'permission_callback' => [__CLASS__, 'must_admin'],
    ]);
    register_rest_route($ns, '/pdp/alertas/resumen', [
      'methods' => WP_REST_Server::READABLE,
      'callback' => [__CLASS__, 'resumen_alertas'],
      'permission_callback' => [__CLASS__, 'must_admin'],
    ]);
    register_rest_route($ns, '/pdp/alertas', [
      'methods' => WP_REST_Server::READABLE,
      'callback' => [__CLASS__, 'alertas'],
      'permission_callback' => [__CLASS__, 'must_admin'],
    ]);
    register_rest_route($ns, '/pdp/alertas/leer', [
      'methods' => WP_REST_Server::CREATABLE,
      'callback' => [__CLASS__, 'leer_alertas'],
      'permission_callback' => [__CLASS__, 'must_admin'],
    ]);
    register_rest_route($ns, '/pdp/solicitudes', [
      'methods' => WP_REST_Server::READABLE,
      'callback' => [__CLASS__, 'solicitudes'],
      'permission_callback' => [__CLASS__, 'must_admin'],
    ]);
    register_rest_route($ns, '/pdp/solicitudes/(?P<id>\d+)', [
      'methods' => WP_REST_Server::CREATABLE,
      'callback' => [__CLASS__, 'resolver_solicitud'],
      'permission_callback' => [__CLASS__, 'must_admin'],
    ]);
    register_rest_route($ns, '/pdp/cuentas', [
      [
        'methods' => WP_REST_Server::READABLE,
        'callback' => [__CLASS__, 'cuentas'],
        'permission_callback' => [__CLASS__, 'must_admin'],
      ],
      [
        'methods' => WP_REST_Server::CREATABLE,
        'callback' => [__CLASS__, 'vincular_admin'],
        'permission_callback' => [__CLASS__, 'must_admin'],
      ],
    ]);
    register_rest_route($ns, '/pdp/cuentas/(?P<alumno_id>\d+)', [
      'methods' => WP_REST_Server::DELETABLE,
      'callback' => [__CLASS__, 'desvincular'],
      'permission_callback' => [__CLASS__, 'must_admin'],
    ]);
    register_rest_route($ns, '/pdp/usuarios', [
      'methods' => WP_REST_Server::READABLE,
      'callback' => [__CLASS__, 'usuarios'],
      'permission_callback' => [__CLASS__, 'must_admin'],
    ]);
  }

  public static function must_login() {
    if (!is_user_logged_in()) {
      return new WP_Error('nc_auth', 'Tenés que iniciar sesión.', ['status' => 401]);
    }
    return true;
  }

  public static function must_admin() {
    $login = self::must_login();
    if ($login !== true) return $login;
    if (!NC_Roles::user_is_admin()) {
      return new WP_Error('nc_auth', 'No tenés permisos para esta acción.', ['status' => 403]);
    }
    return true;
  }

  private static function params(WP_REST_Request $req): array {
    $p = $req->get_json_params();
    return is_array($p) ? $p : [];
  }

  private static function ok($data) {
    return new WP_REST_Response($data, 200);
  }

  private static function fail(array $res) {
    return new WP_Error('nc_pdp', $res['mensaje'] ?? 'No se pudo completar.', ['status' => 400]);
  }

  public static function ficha_propia() {
    $ficha = NC_Pdp::ficha_usuario(get_current_user_id());
    if (!empty($ficha['error'])) return new WP_Error('nc_pdp', $ficha['error'], ['status' => 404]);
    return self::ok($ficha);
  }

  public static function ficha_alumno(WP_REST_Request $req) {
    $ficha = NC_Pdp::ficha_de((int) $req['id'], false);
    if (!empty($ficha['error'])) return new WP_Error('nc_pdp', $ficha['error'], ['status' => 404]);
    return self::ok($ficha);
  }

  public static function vincular_propio(WP_REST_Request $req) {
    $p = self::params($req);
    $ci = sanitize_text_field((string) ($p['ci'] ?? ''));
    $res = NC_Pdp::solicitar_vinculo(get_current_user_id(), $ci);
    if (empty($res['ok'])) return self::fail($res);
    return self::ok($res);
  }

  public static function verificar(WP_REST_Request $req) {
    $p = self::params($req);
    $obs = sanitize_textarea_field((string) ($p['observacion'] ?? ''));
    $res = NC_Pdp::verificar((int) $req['id'], get_current_user_id(), $obs);
    if (empty($res['ok'])) return self::fail($res);
    return self::ok($res);
  }

  public static function cambio_puntaje(WP_REST_Request $req) {
    $p = self::params($req);
    $res = NC_Pdp::solicitar_cambio_puntaje(
      get_current_user_id(),
      sanitize_text_field((string) ($p['examen'] ?? '')),
      sanitize_text_field((string) ($p['fecha'] ?? '')),
      sanitize_text_field((string) ($p['materia'] ?? '')),
      sanitize_textarea_field((string) ($p['detalle'] ?? ''))
    );
    if (empty($res['ok'])) return self::fail($res);
    return self::ok($res);
  }

  public static function catalogo() {
    return self::ok(NC_Pdp::planes_catalogo());
  }

  public static function buscar_alumnos(WP_REST_Request $req) {
    return self::ok(NC_Pdp::buscar_alumnos((string) $req->get_param('q')));
  }

  public static function asignar(WP_REST_Request $req) {
    $p = self::params($req);
    $res = NC_Pdp::asignar_manual(
      (int) ($p['alumno_id'] ?? 0),
      sanitize_key((string) ($p['plan'] ?? '')),
      sanitize_text_field((string) ($p['desde'] ?? '')),
      !empty($p['alumno_nuevo']),
      sanitize_textarea_field((string) ($p['nota'] ?? '')),
      get_current_user_id()
    );
    if (empty($res['ok'])) return self::fail($res);
    return self::ok($res);
  }

  public static function alumnos_curso(WP_REST_Request $req) {
    return self::ok(NC_Pdp::listar_curso((int) $req['id']));
  }

  public static function asignar_varios(WP_REST_Request $req) {
    $p = self::params($req);
    $ids = is_array($p['alumno_ids'] ?? null) ? $p['alumno_ids'] : [];
    $nuevo = array_key_exists('alumno_nuevo', $p) ? !empty($p['alumno_nuevo']) : null;
    $res = NC_Pdp::asignar_varios(
      $ids,
      sanitize_key((string) ($p['plan'] ?? '')),
      sanitize_text_field((string) ($p['desde'] ?? '')),
      $nuevo,
      get_current_user_id()
    );
    if (empty($res['ok'])) return self::fail($res);
    return self::ok($res);
  }

  public static function asignar_curso(WP_REST_Request $req) {
    $p = self::params($req);
    $res = NC_Pdp::asignar_curso(
      (int) ($p['curso_id'] ?? 0),
      sanitize_key((string) ($p['plan'] ?? '')),
      sanitize_text_field((string) ($p['desde'] ?? '')),
      !isset($p['solo_sin_plan']) || !empty($p['solo_sin_plan']),
      !empty($p['alumno_nuevo']),
      get_current_user_id()
    );
    if (empty($res['ok'])) return self::fail($res);
    return self::ok($res);
  }

  public static function cortes() {
    return self::ok(NC_Pdp::cortes_resumen());
  }

  public static function emitir(WP_REST_Request $req) {
    if (function_exists('set_time_limit')) {
      @set_time_limit(180);
    }
    $res = NC_Pdp::emitir_corte((int) $req['id'], get_current_user_id());
    if (empty($res['ok'])) return self::fail($res);
    return self::ok($res);
  }

  public static function reportes(WP_REST_Request $req) {
    return self::ok(NC_Pdp::reportes_corte((int) $req['id']));
  }

  public static function confirmar(WP_REST_Request $req) {
    $p = self::params($req);
    $res = NC_Pdp::confirmar(
      (int) $req['id'],
      get_current_user_id(),
      !empty($p['aplicar']),
      sanitize_textarea_field((string) ($p['nota'] ?? ''))
    );
    if (empty($res['ok'])) return self::fail($res);
    return self::ok($res);
  }

  public static function riesgo() {
    if (function_exists('set_time_limit')) {
      @set_time_limit(180);
    }
    return self::ok(NC_Pdp::riesgo_actual());
  }

  public static function seguimiento() {
    if (function_exists('set_time_limit')) {
      @set_time_limit(180);
    }
    return self::ok(NC_Pdp::seguimiento());
  }

  public static function resumen_alertas() {
    return self::ok(NC_Pdp::resumen_alertas());
  }

  public static function alertas() {
    return self::ok(NC_Pdp::alertas(false));
  }

  public static function leer_alertas(WP_REST_Request $req) {
    $p = self::params($req);
    NC_Pdp::marcar_alertas(is_array($p['ids'] ?? null) ? $p['ids'] : [], !empty($p['todas']));
    return self::ok(['ok' => true]);
  }

  public static function solicitudes(WP_REST_Request $req) {
    $estado = sanitize_key((string) ($req->get_param('estado') ?? 'pendiente'));
    return self::ok(NC_Pdp::solicitudes($estado));
  }

  public static function resolver_solicitud(WP_REST_Request $req) {
    $p = self::params($req);
    $accion = sanitize_key((string) ($p['accion'] ?? ''));
    if (!in_array($accion, ['aprobar', 'rechazar'], true)) {
      return new WP_Error('nc_pdp', 'Acción no válida.', ['status' => 400]);
    }
    $res = NC_Pdp::resolver_solicitud(
      (int) $req['id'],
      $accion,
      sanitize_textarea_field((string) ($p['nota'] ?? '')),
      get_current_user_id()
    );
    if (empty($res['ok'])) return self::fail($res);
    return self::ok($res);
  }

  public static function vincular_admin(WP_REST_Request $req) {
    $p = self::params($req);
    $res = NC_Pdp::vincular_email(
      (int) ($p['alumno_id'] ?? 0),
      (string) ($p['email'] ?? ''),
      get_current_user_id()
    );
    if (empty($res['ok'])) return self::fail($res);
    return self::ok($res);
  }

  public static function cuentas() {
    return self::ok(NC_Pdp::listar_cuentas());
  }

  public static function desvincular(WP_REST_Request $req) {
    $res = NC_Pdp::desvincular((int) $req['alumno_id']);
    if (empty($res['ok'])) return self::fail($res);
    return self::ok($res);
  }

  public static function usuarios(WP_REST_Request $req) {
    return self::ok(NC_Pdp::buscar_usuarios((string) $req->get_param('q')));
  }
}
