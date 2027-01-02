<?php
// Keeps photos for the URI Courier server. Only that server can use it: every
// request is signed with MEDIA_KEY. The photos arrive encrypted, and the key to
// open them is never on this host. See docs/CPANEL_MEDIA_BN.md.
declare(strict_types=1);

ini_set('display_errors', '0');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function answer(int $status, array $body): void
{
    http_response_code($status);
    header('Content-Type: application/json');
    echo json_encode($body);
    exit;
}

/** Looks in the folders above this one, so that the settings stay outside the public folder. */
function settings(): array
{
    for ($folder = __DIR__, $i = 0; $i < 6; $i++, $folder = dirname($folder)) {
        $file = $folder . '/uri-media-config.php';
        if (@is_file($file)) {
            return ['folder' => $folder] + (array) require $file;
        }
    }
    answer(500, ['error' => 'uri-media-config.php not found']);
}

$settings = settings();
$key = (string) ($settings['key'] ?? '');
if (strlen($key) < 32) {
    answer(500, ['error' => 'key is not set']);
}
$store = $settings['folder'] . '/uri-media-files';
$public = realpath((string) ($_SERVER['DOCUMENT_ROOT'] ?? '')) ?: __DIR__;
if (strpos($store . '/', rtrim($public, '/') . '/') === 0) {
    answer(500, ['error' => 'uri-media-config.php must be outside the public folder']);
}

$header = static function (string $name): string {
    return (string) ($_SERVER['HTTP_X_URI_' . $name] ?? '');
};
$action = $header('ACTION');
$path = $header('PATH');
$time = $header('TIME');
$body = (string) file_get_contents('php://input');

$expected = hash_hmac('sha256', implode("\n", [$action, $path, $time, hash('sha256', $body)]), $key);
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST' || !hash_equals($expected, $header('SIGN')) || abs(time() - (int) $time) > 300) {
    answer(403, ['error' => 'not allowed']);
}
// Letters, digits, dashes and slashes only, so a path cannot lead out of the store.
if (!preg_match('~^[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+){0,5}$~D', $path)) {
    answer(400, ['error' => 'bad path']);
}
$target = $store . '/' . $path;

function remove(string $target): void
{
    if (is_dir($target)) {
        foreach (array_diff((array) scandir($target), ['.', '..']) as $name) {
            remove($target . '/' . $name);
        }
        rmdir($target);
    } elseif (is_file($target)) {
        unlink($target);
    }
}

switch ($action) {
    case 'put':
        if ($body === '' || strlen($body) > 8 * 1024 * 1024) {
            answer(400, ['error' => 'bad size']);
        }
        $folder = dirname($target);
        if (!is_dir($folder) && !mkdir($folder, 0700, true) && !is_dir($folder)) {
            answer(500, ['error' => 'cannot make the folder']);
        }
        // Written beside it and then renamed, so that half a file never counts as one.
        $part = $target . '.part' . bin2hex(random_bytes(4));
        if (file_put_contents($part, $body) !== strlen($body) || !chmod($part, 0600) || !rename($part, $target . '.bin')) {
            @unlink($part);
            answer(507, ['error' => 'cannot save']);
        }
        answer(200, ['ok' => true]);
        // no break
    case 'get':
        if (!is_file($target . '.bin')) {
            answer(404, ['error' => 'not found']);
        }
        header('Content-Type: application/octet-stream');
        header('Content-Length: ' . filesize($target . '.bin'));
        readfile($target . '.bin');
        exit;
    case 'remove':
        remove($target);
        remove($target . '.bin');
        answer(200, ['ok' => true]);
        // no break
    default:
        answer(400, ['error' => 'bad action']);
}
