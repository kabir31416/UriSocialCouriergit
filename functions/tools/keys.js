// Makes the two secrets for photos on cPanel: node functions/tools/keys.js
const { randomBytes } = require("node:crypto");

const key = () => randomBytes(32).toString("hex");
console.log(`
MEDIA_KEY  (cPanel and Firebase)
${key()}

PHOTO_KEY  (Firebase only. Keep a copy in a safe place: without it no photo can be opened again)
${key()}
`);
