const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const rootDir = path.join(__dirname, '..');
const androidDir = path.join(rootDir, 'android');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const version = pkg.version || '1.0.0';

const isWin = process.platform === 'win32';

console.log('[android-apk] Building signed release APK with Gradle...');
if (isWin) {
  execFileSync('cmd.exe', ['/c', 'gradlew.bat', 'assembleRelease'], {
    cwd: androidDir,
    stdio: 'inherit',
  });
} else {
  execFileSync('./gradlew', ['assembleRelease'], {
    cwd: androidDir,
    stdio: 'inherit',
  });
}

const releaseDir = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release');
const signedApk = path.join(releaseDir, 'app-release.apk');
const unsignedApk = path.join(releaseDir, 'app-release-unsigned.apk');
const builtApk = fs.existsSync(signedApk) ? signedApk : unsignedApk;

if (!fs.existsSync(builtApk)) {
  console.error('[android-apk] Could not locate built APK in:', releaseDir);
  process.exit(1);
}

const outDir = path.join(rootDir, 'dist', 'android');
fs.mkdirSync(outDir, { recursive: true });
const outApk = path.join(outDir, `NexusCRM-v${version}-release.apk`);
fs.copyFileSync(builtApk, outApk);

const sizeMb = (fs.statSync(outApk).size / (1024 * 1024)).toFixed(2);
console.log(`[android-apk] APK ready: ${outApk} (${sizeMb} MB)`);
