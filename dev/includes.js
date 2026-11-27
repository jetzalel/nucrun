// a "// #include <path>" line in a src/ file is replaced by that file (relative to it), so a long closure can be kept
// in topic files without changing a byte of what runs: the build and dev/.view both read src/ through expand()
const fs = require("fs");
const path = require("path");

const INCLUDE = /^[ \t]*\/\/ #include (\S+)\n/gm;

function expand(file) {
  const dir = path.dirname(file);
  return fs.readFileSync(file, "utf8").replace(INCLUDE, (_, rel) => {
    const part = fs.readFileSync(path.join(dir, rel), "utf8");
    if (INCLUDE.test(part)) throw new Error(`${rel}: an included file can't include another`);
    INCLUDE.lastIndex = 0;
    return part;
  });
}

module.exports = { expand };
