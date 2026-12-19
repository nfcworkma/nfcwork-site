// Encodeur WebP pour les navigateurs qui ne savent pas en écrire (Safari / iPhone) : libwebp de Google compilé en WebAssembly
// (webp_enc.js + webp_enc.wasm, tirés de @jsquash/webp 1.5.0, licences dans ce dossier). Chargé seulement quand on en a besoin.
// webp(imageData, qualite 0-100) → Uint8Array (fichier .webp, sans métadonnées : on ne lui donne que les pixels)
import fabrique from "./webp_enc.js";

const OPTIONS = { quality: 80, target_size: 0, target_PSNR: 0, method: 4, sns_strength: 50, filter_strength: 60, filter_sharpness: 0, filter_type: 1,
  partitions: 0, segments: 4, pass: 1, show_compressed: 0, preprocessing: 0, autofilter: 0, partition_limit: 0, alpha_compression: 1, alpha_filtering: 1,
  alpha_quality: 100, lossless: 0, exact: 0, image_hint: 0, emulate_jpeg_size: 0, thread_level: 0, low_memory: 0, near_lossless: 100, use_delta_palette: 0, use_sharp_yuv: 0 };
let module = null;

export default async function webp(img, qualite) {
  module = module || fabrique({ noInitialRun: true });
  const m = await module;
  const r = m.encode(img.data, img.width, img.height, { ...OPTIONS, quality: Math.max(1, Math.min(100, qualite || 80)) });
  if (!r) throw new Error("webp");
  return new Uint8Array(r);
}
