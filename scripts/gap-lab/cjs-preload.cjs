// Preload CJS (usar com: node --require tsx/cjs --require ./scripts/gap-lab/cjs-preload.cjs)
// Intercepta APENAS fronteiras de framework Next: "next/headers" e "next/cache".
// Todo o resto — incluindo src/lib/auth (JWT, membership, permissões) — é real.
const Module = require("module");
const path = require("path");

const headersStub = path.join(__dirname, "stubs", "next-headers.cjs");
const cacheStub = path.join(__dirname, "stubs", "next-cache.cjs");

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "next/headers") {
    return origLoad.call(this, headersStub, parent, isMain);
  }
  if (request === "next/cache") {
    return origLoad.call(this, cacheStub, parent, isMain);
  }
  return origLoad.apply(this, arguments);
};
