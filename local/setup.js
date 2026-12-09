// npm run setup: download DynamoDB Local (Amazon's free offline DynamoDB) into tools/.
// The table itself is created by `npm run dev` on first start.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { TOOLS_DIR, DB_JAR, DATA_DIR } from "./paths.js";

const URL = "https://d1ni2b6xgvw0s0.cloudfront.net/v2.x/dynamodb_local_latest.zip";

fs.mkdirSync(DATA_DIR, { recursive: true });

if (fs.existsSync(DB_JAR)) {
  console.log("DynamoDB Local is already installed in tools/dynamodb-local.");
} else {
  fs.mkdirSync(TOOLS_DIR, { recursive: true });
  const zip = path.join(TOOLS_DIR, "dynamodb_local_latest.zip");
  console.log(`Downloading DynamoDB Local from ${URL} ...`);
  const res = await fetch(URL);
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
  fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  console.log("Extracting ...");
  // tar on Windows 10+ (bsdtar), macOS and most Linux can extract .zip files.
  execFileSync("tar", ["-xf", zip, "-C", TOOLS_DIR], { stdio: "inherit" });
  fs.rmSync(zip);
  if (!fs.existsSync(DB_JAR)) throw new Error("DynamoDBLocal.jar not found after extracting");
  console.log("DynamoDB Local installed.");
}

console.log(`
Next:
  npm run db    (window 1: starts the database, keep it open)
  npm run dev   (window 2: starts the app, then open http://localhost:3000)`);
