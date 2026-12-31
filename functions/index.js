// lib.js sets the region, so it has to load before any function is defined.
require("./lib");

module.exports = {
  ...require("./accounts"),
  ...require("./kyc"),
  ...require("./parcels"),
  ...require("./trips"),
  ...require("./chats"),
  ...require("./wallet"),
};
