const { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } = require("node:crypto");
const { defineSecret, defineString } = require("firebase-functions/params");
const { HttpsError } = require("firebase-functions/v2/https");

/**
 * Photos are kept on the cPanel host (cpanel/media). They are encrypted here
 * first, so whoever gets into that host still cannot look at anyone's NID card.
 */
const mediaUrl = defineString("MEDIA_URL", { description: "Address of the media folder on cPanel, such as https://media.example.com/" });
/** Signs requests. cPanel has it too. */
const mediaKey = defineSecret("MEDIA_KEY");
/** Encrypts photos. Only these functions have it. */
const photoKey = defineSecret("PHOTO_KEY");

const VERSION = 1;
const cipherKey = () => createHash("sha256").update(photoKey.value()).digest();

function seal(path, bytes) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", cipherKey(), iv);
  // The path is part of it, so one person's photo cannot be passed off as another's.
  cipher.setAAD(Buffer.from(path));
  const sealed = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), sealed]);
}

function open(path, sealed) {
  if (sealed[0] !== VERSION) throw new Error("Unknown photo format.");
  const decipher = createDecipheriv("aes-256-gcm", cipherKey(), sealed.subarray(1, 13));
  decipher.setAAD(Buffer.from(path));
  decipher.setAuthTag(sealed.subarray(13, 29));
  return Buffer.concat([decipher.update(sealed.subarray(29)), decipher.final()]);
}

async function send(action, path, body = Buffer.alloc(0)) {
  const time = String(Math.floor(Date.now() / 1000));
  const hash = createHash("sha256").update(body).digest("hex");
  const sign = createHmac("sha256", mediaKey.value()).update([action, path, time, hash].join("\n")).digest("hex");
  let response;
  try {
    response = await fetch(mediaUrl.value().replace(/\/*$/, "/"), {
      method: "POST", body, signal: AbortSignal.timeout(20_000), redirect: "error",
      headers: { "Content-Type": "application/octet-stream", "X-Uri-Action": action, "X-Uri-Path": path, "X-Uri-Time": time, "X-Uri-Sign": sign },
    });
  } catch (error) {
    console.error("Media host cannot be reached:", error.cause?.code ?? error.name);
    throw new HttpsError("internal", "The photo store cannot be reached.");
  }
  if (response.ok) return Buffer.from(await response.arrayBuffer());
  console.error("Media host refused:", action, response.status, (await response.text().catch(() => "")).slice(0, 200));
  throw new HttpsError(response.status === 404 ? "not-found" : "internal", "The photo store refused.");
}

module.exports = {
  secrets: [mediaKey, photoKey],
  savePhoto: (path, bytes) => send("put", path, seal(path, bytes)),
  readPhoto: async (path) => open(path, await send("get", path)),
  /** A folder with all it holds. */
  removePhotos: (folder) => send("remove", folder),
};
