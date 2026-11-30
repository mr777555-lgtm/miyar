import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const read = (p: string) => readFileSync(resolve(root, p), "utf8");

function main() {
  const source = read("scripts/miyar-launcher.cs");
  const build = read("scripts/build-launcher.cmd");

  assert.match(source, /start-miyaar\.cmd/);
  assert.match(source, /stop-miyaar\.cmd/);
  assert.match(source, /GetExecutingAssembly/);
  assert.match(source, /Unknown argument/);
  assert.match(build, /\/win32icon:/);
  assert.match(build, /\/out:"%ROOT%\\miyar\.exe"/);

  // الإقلاع بدون نافذة سيرفر: المشغّل GUI، والعمليات الابنة مخفية،
  // والمتصفح لا يُفتح إلا بعد أن يصبح التطبيق جاهزاً فعلاً.
  assert.match(build, /\/target:winexe/);
  assert.match(build, /launcher-build\.log/);
  assert.match(build, /System\.Windows\.Forms\.dll/);
  assert.match(build, /System\.Drawing\.dll/);
  assert.match(source, /CreateNoWindow = true/);
  // نافذة التطبيق تظهر فوراً بدل نافذة السيرفر، وتُغلق بعد جاهزية المتصفح.
  assert.match(source, /\[STAThread\]/);
  assert.match(source, /FormStartPosition\.CenterScreen/);
  assert.match(source, /ProgressBarStyle\.Marquee/);
  assert.match(source, /جارٍ تجهيز التطبيق وفتح المتصفح/);
  assert.match(source, /splash\.Shown/);
  assert.match(source, /splash\.BeginInvoke/);
  assert.match(source, /ProcessWindowStyle\.Hidden/);
  assert.match(source, /launcher\.log/);
  assert.match(source, /MessageBox\.Show/);
  assert.match(source, /SetEnvironmentVariable\("MIYAR_FROM_LAUNCHER", "1"\)/);
  assert.match(source, /Path\.Combine\(root, "scripts", "start-miyaar\.cmd"\)/);
  assert.match(source, /Path\.Combine\(root, "scripts", "stop-miyaar\.cmd"\)/);
  const start = read("scripts/start-miyaar.cmd");
  assert.match(start, /NEXTAUTH_URL/);
  assert.match(start, /call :log "\[2\/3\] Main app - port 3000/);
  assert.match(start, /^:log\r?$/m);
  assert.match(start, />>"%LOG%" echo %~1/);
  assert.match(start, /if not defined MIYAR_FROM_LAUNCHER/);
  assert.match(start, /start "" "%~dp0\.\.\\miyar\.exe"/);
  assert.match(start, /-WindowStyle Hidden/);
  assert.match(start, /startup\.log/);
  assert.match(start, /AddSeconds\(45\)/);
  assert.match(start, /Invoke-WebRequest/);
  assert.match(start, /Start-Process '%APP_URL%'/);
  // ')': داخل كتلة cmd يغلق الكتلة مبكراً ويجعل بقية السطر أمراً غير صالح.
  assert.doesNotMatch(start, /echo[^\r\n]*\([^\r\n]*\)/, "لا أقواس في نصوص echo داخل كتلة الإقلاع");
  assert.match(read("scripts/run-app.cmd"), /app\.log/);
  assert.match(read("scripts/run-pump.cmd"), /pump\.log/);
  const stop = read("scripts/stop-miyaar.cmd");
  assert.match(stop, /shutdown\.log/);
  assert.doesNotMatch(stop, /^\s*pause\s*$/m, "لا انتظار إدخال في مشغّل مخفي — وإلا تعلّق --stop");

  const exe = resolve(root, "miyar.exe");
  assert.ok(existsSync(exe), "MIYAR_EXE_MISSING");
  const bytes = readFileSync(exe);
  assert.equal(bytes.toString("ascii", 0, 2), "MZ", "NOT_PE_EXECUTABLE");
  const pe = bytes.readUInt32LE(0x3c);
  assert.equal(bytes.toString("ascii", pe, pe + 4), "PE\0\0", "BAD_PE_HEADER");
  assert.equal(bytes.readUInt16LE(pe + 24), 0x10b, "NOT_PE32");
  assert.equal(bytes.readUInt16LE(pe + 24 + 68), 2, "NOT_GUI_SUBSYSTEM");
  assert.ok(bytes.length > 16000, "EXE_TOO_SMALL");

  if (process.platform === "win32") {
    const help = spawnSync(exe, ["--help"], { encoding: "utf8", timeout: 10000 });
    assert.equal(help.status, 0, help.stderr || help.error?.message || "HELP_FAILED");
    assert.match(help.stdout, /Usage: miyar\.exe/);

    const bad = spawnSync(exe, ["--bogus"], { encoding: "utf8", timeout: 10000 });
    assert.equal(bad.status, 2, "UNKNOWN_ARG_SHOULD_FAIL");

    // في بيئة بلا جلسة تفاعلية لا تظهر شاشة البدء؛ يجب أن يعمل سكربت الإقلاع
    // ويكتب سجله. كان يفشل لأن إعادة توجيه الكتلة تترك PostgreSQL يمسك بملف
    // startup.log، فيمنع الإقلاع التالي من الكتابة وتبدو شاشة البدء بلا أثر.
    const launcherLog = resolve(root, "runtime/launcher.log");
    const startupLog = resolve(root, "runtime/startup.log");
    try {
      const beforeLaunch = existsSync(launcherLog) ? readFileSync(launcherLog, "utf8") : "";
      const beforeStart = existsSync(startupLog) ? readFileSync(startupLog, "utf8") : "";
      const probe = spawnSync(exe, ["start"], {
        encoding: "utf8",
        timeout: 30000,
        env: { ...process.env, MIYAR_FROM_LAUNCHER: "1" },
      });
      assert.equal(probe.status, 0, probe.stderr || probe.error?.message || "PROBE_FAILED");
      assert.ok(
        readFileSync(launcherLog, "utf8").startsWith(beforeLaunch) &&
          !/ERROR|Missing script|Launch failed/.test(
            readFileSync(launcherLog, "utf8").slice(beforeLaunch.length),
          ),
        "LAUNCHER_LOG_ERROR",
      );
      const startupDelta = readFileSync(startupLog, "utf8").slice(beforeStart.length);
      assert.match(startupDelta, /\[2\/3\] Main app - port 3000/, "START_SCRIPT_SKIPPED");
    } finally {
      spawnSync(exe, ["--stop"], { encoding: "utf8", timeout: 30000 });
    }

    const script =
      "Add-Type -AssemblyName System.Drawing; " +
      "$i=[System.Drawing.Icon]::ExtractAssociatedIcon('" +
      exe.replace(/'/g, "''") +
      "'); if ($null -eq $i) { exit 1 }; " +
      'Write-Output ("icon={0}x{1}" -f $i.Width,$i.Height)';
    const icon = spawnSync("powershell", ["-NoProfile", "-Command", script], {
      encoding: "utf8",
      timeout: 15000,
    });
    assert.equal(icon.status, 0, icon.stderr || "ICON_EXTRACTION_FAILED");
    assert.match(icon.stdout, /icon=\d+x\d+/, "NO_ICON_RESOURCE");
  }

  console.log("✅ Windows launcher: PE header, CLI guard and embedded icon verified");
}

main();
