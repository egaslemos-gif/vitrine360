// Stub CJS de "next/headers": cookie jar em memória. O token de sessão (JWT
// REAL assinado por createSessionToken) é injectado pelo teste via
// globalThis.__v360SessionToken.
const jar = {
  get(name) {
    const token = globalThis.__v360SessionToken;
    if (!token) return undefined;
    return { name, value: token };
  },
  getAll() {
    const t = globalThis.__v360SessionToken;
    return t ? [{ name: "v360_session", value: t }] : [];
  },
  set(name, value) {
    globalThis.__v360SessionToken = value;
  },
  delete() {
    globalThis.__v360SessionToken = undefined;
  },
};

module.exports = {
  cookies: async () => jar,
  headers: async () => new Headers(),
};
