import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(__dirname, "..");

async function main() {
  const source = await readFile(path.join(root, "src", "components", "layout", "SidebarNav.tsx"), "utf8");

  // القائمة الطويلة يجب أن تتمرّر داخل ارتفاع الشاشة، لا مع صفحة المحتوى؛
  // وإلا أعاد الانتقال بين الصفحات تمرير الصفحة للأعلى فتبدو القائمة وكأنها قفزت.
  assert.match(source, /<aside className="[^"]*\bsticky\b[^"]*\bh-screen\b/, "الشريط مثبّت بارتفاع الشاشة");
  assert.match(source, /<nav className="[^"]*\boverflow-y-auto\b/, "القائمة لها تمرير داخلي مستقل");

  console.log("✅ Sidebar scroll: القائمة تتمرّر داخلياً ولا تقفز مع تغيير الصفحة");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
