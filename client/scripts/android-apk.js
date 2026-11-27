// Builds the Android debug APK: client/android/app/build/outputs/apk/debug/app-debug.apk
// Needs JDK 21 (JAVA_HOME) and the Android SDK (ANDROID_HOME or android/local.properties); Android Studio provides both.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'android');
if (!existsSync(dir)) {
  console.error('No Android project yet. Run: npm run android:sync');
  process.exit(1);
}
const win = process.platform === 'win32';
// Full path: some Windows shells refuse to run programs from the current folder.
const r = spawnSync(join(dir, win ? 'gradlew.bat' : 'gradlew'), ['assembleDebug'], { cwd: dir, stdio: 'inherit', shell: win });
if (r.status === 0) console.log(`\nAPK: ${join(dir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk')}`);
process.exit(r.status ?? 1);
