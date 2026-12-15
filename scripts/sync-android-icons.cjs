const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ffmpegPath = require('ffmpeg-static');

const rootDir = path.join(__dirname, '..');
const resDir = path.join(rootDir, 'android', 'app', 'src', 'main', 'res');
const brandingDir = path.join(rootDir, 'data', 'uploads', 'branding');

function findLatestBrandingIcon(dir) {
  if (!fs.existsSync(dir)) return null;
  const files = [];
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(png|jpg|jpeg|webp)$/i.test(entry.name)) {
        const stat = fs.statSync(full);
        const isFavicon = /favicon/i.test(entry.name) ? 1 : 0;
        files.push({ full, mtime: stat.mtimeMs, isFavicon });
      }
    }
  };
  walk(dir);
  if (files.length === 0) return null;
  files.sort((a, b) => b.mtime - a.mtime || b.isFavicon - a.isFavicon);
  return files[0].full;
}

function runFfmpeg(args) {
  execFileSync(ffmpegPath, ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' });
}

function main() {
  const explicitSource = process.argv[2] ? path.resolve(process.argv[2]) : null;
  const sourceIcon = explicitSource && fs.existsSync(explicitSource)
    ? explicitSource
    : findLatestBrandingIcon(brandingDir);

  if (!sourceIcon) {
    console.log('[android-icons] No uploaded PNG/JPG/WebP favicon found in data/uploads/branding; keeping existing Android icons.');
    return;
  }

  if (!fs.existsSync(resDir)) {
    console.error('[android-icons] Android res directory not found:', resDir);
    process.exit(1);
  }

  console.log(`[android-icons] Syncing Android launcher icons from: ${sourceIcon}`);

  const densities = [
    { dir: 'mipmap-mdpi', launcher: 48, foreground: 108 },
    { dir: 'mipmap-hdpi', launcher: 72, foreground: 162 },
    { dir: 'mipmap-xhdpi', launcher: 96, foreground: 216 },
    { dir: 'mipmap-xxhdpi', launcher: 144, foreground: 324 },
    { dir: 'mipmap-xxxhdpi', launcher: 192, foreground: 432 },
  ];

  for (const d of densities) {
    const targetDir = path.join(resDir, d.dir);
    if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });

    const launcherPath = path.join(targetDir, 'ic_launcher.png');
    const roundPath = path.join(targetDir, 'ic_launcher_round.png');
    const fgPath = path.join(targetDir, 'ic_launcher_foreground.png');

    // Standard square icon (contain + transparent pad)
    const vfLauncher = `scale=${d.launcher}:${d.launcher}:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,pad=${d.launcher}:${d.launcher}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`;
    runFfmpeg(['-i', sourceIcon, '-vf', vfLauncher, '-frames:v', '1', launcherPath]);
    fs.copyFileSync(launcherPath, roundPath);

    // Adaptive foreground icon (logo scaled to 64% safe zone centered on transparent canvas)
    const inner = Math.round(d.foreground * 0.64);
    const vfFg = `scale=${inner}:${inner}:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,pad=${d.foreground}:${d.foreground}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`;
    runFfmpeg(['-i', sourceIcon, '-vf', vfFg, '-frames:v', '1', fgPath]);
  }

  console.log('[android-icons] All Android mipmap launcher icons updated successfully.');
}

main();
