<?php
header("Content-Type: application/json");
header("Access-Control-Allow-Origin: *");
$f = __DIR__ . "/yachts.json";
if (!file_exists($f)) file_put_contents($f, "{}");
echo json_encode(["success" => true, "data" => json_decode(file_get_contents($f), true) ?: []]);
