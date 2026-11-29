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

  const exe = resolve(root, "miyar.exe");
  assert.ok(existsSync(exe), "MIYAR_EXE_MISSING");
  const bytes = readFileSync(exe);
  assert.equal(bytes.toString("ascii", 0, 2), "MZ", "NOT_PE_EXECUTABLE");
  const pe = bytes.readUInt32LE(0x3c);
  assert.equal(bytes.toString("ascii", pe, pe + 4), "PE\0\0", "BAD_PE_HEADER");
  assert.ok(bytes.length > 16000, "EXE_TOO_SMALL");

  if (process.platform === "win32") {
    const help = spawnSync(exe, ["--help"], { encoding: "utf8", timeout: 10000 });
    assert.equal(help.status, 0, help.stderr || help.error?.message || "HELP_FAILED");
    assert.match(help.stdout, /Usage: miyar\.exe/);

    const bad = spawnSync(exe, ["--bogus"], { encoding: "utf8", timeout: 10000 });
    assert.equal(bad.status, 2, "UNKNOWN_ARG_SHOULD_FAIL");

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
