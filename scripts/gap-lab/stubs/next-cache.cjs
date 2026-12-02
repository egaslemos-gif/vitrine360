// Stub CJS de "next/cache": regista invocações sem Next runtime.
module.exports = {
  revalidatePath(path, type) {
    (globalThis.__v360RevalidateCalls ??= []).push({ fn: "revalidatePath", path, type });
  },
  revalidateTag(tag) {
    (globalThis.__v360RevalidateCalls ??= []).push({ fn: "revalidateTag", tag });
  },
  refresh() {},
};
