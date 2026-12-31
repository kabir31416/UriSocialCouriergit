// Runs before every deploy, see firebase.json. The old Android app still uses
// projecturi-00360, and these rules would lock its users out. Remove this only
// when that app is retired.
const project = process.env.GCLOUD_PROJECT;
if (!project || project === "projecturi-00360") {
  console.error(`Refusing to deploy to ${project || "an unknown project"}: the old app still uses it.`);
  process.exit(1);
}
