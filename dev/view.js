// dev/.view/ is the harnesses' view of src/: one folder per area under its old standalone name, holding the area's
// files and every shared one, so a harness given <view>/jungle_temple can require("./travel") as it always has.
// rebuilt by run_all on every run; by hand: node dev/view.js (prints the folder)
const fs = require("fs");
const path = require("path");
const { expand } = require("./includes");

const src = path.join(__dirname, "..", "src");
const root = path.join(__dirname, ".view");
const AREAS = { jungle_temple: "jungle", precursor_city: "precursor", goblin_holdout: "goblin", mines_of_divan: "divan", bal_starter: "bal", crystal_placer: "placer", governor: "governor" };

function build() {
  fs.rmSync(root, { recursive: true, force: true });
  const shared = fs.readdirSync(path.join(src, "shared")).filter((f) => f.endsWith(".js"));
  for (const [old, dir] of Object.entries(AREAS)) {
    fs.mkdirSync(path.join(root, old), { recursive: true });
    const own = fs.readdirSync(path.join(src, dir)).filter((f) => f.endsWith(".js"));
    for (const f of own) fs.writeFileSync(path.join(root, old, f), expand(path.join(src, dir, f)));
    if (dir !== "governor") for (const f of shared) fs.writeFileSync(path.join(root, old, f), expand(path.join(src, "shared", f)));
  }
  return root;
}

module.exports = { build, root, AREAS };
if (require.main === module) console.log(build());
