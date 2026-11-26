<?php
header("Content-Type: application/json");
header("Access-Control-Allow-Origin: *");
if ($_SERVER["REQUEST_METHOD"] !== "POST") { http_response_code(405); echo json_encode(["success"=>false,"message"=>"Method Not Allowed"]); exit; }
$id = isset($_GET["id"]) ? preg_replace("/[^a-z0-9\-]/i","", $_GET["id"]) : "";
if (!$id) { http_response_code(400); echo json_encode(["success"=>false]); exit; }
$yf = __DIR__ . "/yachts.json";
if (!file_exists($yf)) file_put_contents($yf, "{}");
$y = json_decode(file_get_contents($yf), true) ?: [];
if (!isset($y[$id])) $y[$id] = [];
if (!empty($_POST["name"])) $y[$id]["name"] = trim($_POST["name"]);
$ad = dirname(__DIR__) . "/assets/";
if (!is_dir($ad)) mkdir($ad, 0755, true);
$ok = ["jpg","jpeg","png","webp","gif"];
if (!empty($_FILES["coverImage"]["tmp_name"]) && $_FILES["coverImage"]["error"]===0) {
    $e=strtolower(pathinfo($_FILES["coverImage"]["name"],PATHINFO_EXTENSION));
    if(in_array($e,$ok)){$fn=$id."-cover-".time().".".$e;if(move_uploaded_file($_FILES["coverImage"]["tmp_name"],$ad.$fn))$y[$id]["coverImage"]="./assets/".$fn;}
}
file_put_contents($yf, json_encode($y, JSON_PRETTY_PRINT));
echo json_encode(["success"=>true,"data"=>$y[$id]]);
