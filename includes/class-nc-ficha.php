<?php
if (!defined('ABSPATH')) exit;

/**
 * Página del estudiante. Shortcode: [newton_ficha]
 * No usa el acceso del OPM: entra cualquier cuenta logueada (Google).
 */
class NC_Ficha {

  private static $en_head = false;

  public static function init(): void {
    add_shortcode('newton_ficha', [__CLASS__, 'render']);
    add_action('wp_enqueue_scripts', [__CLASS__, 'maybe_enqueue'], 20);
  }

  public static function maybe_enqueue(): void {
    if (!is_singular()) return;
    global $post;
    if (!$post) return;
    if (!self::page_has_shortcode($post)) return;
    self::enqueue();
    self::$en_head = true;
  }

  private static function page_has_shortcode($post): bool {
    if (has_shortcode((string) $post->post_content, 'newton_ficha')) return true;
    $elementor = get_post_meta($post->ID, '_elementor_data', true);
    return is_string($elementor) && strpos($elementor, 'newton_ficha') !== false;
  }

  public static function enqueue(): void {
    $css = NC_PATH . 'assets/dist/ficha.css';
    $js = NC_PATH . 'assets/dist/ficha.js';
    $css_ver = file_exists($css) ? filemtime($css) : NC_VERSION;
    $js_ver = file_exists($js) ? filemtime($js) : NC_VERSION;
    wp_enqueue_style('nc-ficha', NC_URL . 'assets/dist/ficha.css', [], $css_ver);
    wp_enqueue_script('nc-ficha', NC_URL . 'assets/dist/ficha.js', [], $js_ver, true);
    $user = wp_get_current_user();
    wp_localize_script('nc-ficha', 'NC_FICHA', [
      'apiUrl' => '/wp-json/conducta/v1',
      'nonce' => wp_create_nonce('wp_rest'),
      'email' => ($user && $user->ID) ? (string) $user->user_email : '',
      'displayName' => ($user && $user->ID) ? (string) $user->display_name : '',
    ]);
  }

  public static function render(): string {
    self::enqueue();
    $css = '';
    if (!self::$en_head) {
      $path = NC_PATH . 'assets/dist/ficha.css';
      $ver = file_exists($path) ? filemtime($path) : NC_VERSION;
      $css = '<link rel="stylesheet" href="' . esc_url(NC_URL . 'assets/dist/ficha.css?ver=' . $ver) . '">';
    }

    if (!is_user_logged_in()) {
      $url = wp_login_url(get_permalink() ?: home_url('/'));
      return $css . '<div class="nf-page"><div class="nf-gate">'
        . '<p class="nf-kicker">Newton</p>'
        . '<h1>Tu ficha</h1>'
        . '<p>Entrá con tu cuenta de Google para ver tu asistencia, tus puntajes y tu plan.</p>'
        . '<a class="nf-btn" href="' . esc_url($url) . '">Iniciar sesión</a>'
        . '</div></div>';
    }

    return $css . '<div id="nf-root"></div>';
  }
}
