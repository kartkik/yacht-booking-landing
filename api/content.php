<?php
header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}
$dataFile = __DIR__ . '/content.json';
$uploadDir = dirname(__DIR__) . '/assets/';
$default = [
    'heroTitle' => 'Yacht Rental Dubai.',
    'heroDescription' => 'Elite Rentals Kerala Ranks #1 for Luxury Maritime Charters. Cruise the tranquil backwaters, Vembanad Lake, and the Arabian Sea aboard our hand-selected fleet of Category-A yachts.',
    'heroImage' => './assets/hero-kerala-yacht.jpg'
];
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $d = file_exists($dataFile) ? json_decode(file_get_contents($dataFile), true) : $default;
    echo json_encode(['success' => true, 'data' => $d ?? $default]);
    exit;
}
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $d = file_exists($dataFile) ? json_decode(file_get_contents($dataFile), true) : $default;
    if (!is_array($d))
        $d = $default;
    if (!empty($_POST['heroTitle']))
        $d['heroTitle'] = htmlspecialchars(strip_tags(trim($_POST['heroTitle'])));
    if (!empty($_POST['heroDescription']))
        $d['heroDescription'] = htmlspecialchars(strip_tags(trim($_POST['heroDescription'])));
    if (isset($_FILES['heroImage']) && $_FILES['heroImage']['error'] === UPLOAD_ERR_OK) {
        $f = $_FILES['heroImage'];
        $e = strtolower(pathinfo($f['name'], PATHINFO_EXTENSION));
        if (in_array($e, ['jpg', 'jpeg', 'png', 'webp', 'gif']) && $f['size'] <= 10485760) {
            $dest = $uploadDir . 'hero-custom-' . time() . '.' . $e;
            if (move_uploaded_file($f['tmp_name'], $dest))
                $d['heroImage'] = './assets/' . basename($dest);
        }
    }
    file_put_contents($dataFile, json_encode($d, JSON_PRETTY_PRINT));
    echo json_encode(['success' => true, 'data' => $d]);
    exit;
}
http_response_code(405);
echo json_encode(['success' => false, 'message' => 'Method Not Allowed']);