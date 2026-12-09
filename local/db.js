// npm run db: start DynamoDB Local on port 8000, storing data in data/.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { TOOLS_DIR, DB_JAR, DATA_DIR, DB_PORT } from "./paths.js";

function findJava() {
  const exe = process.platform === "win32" ? "java.exe" : "java";
  if (process.env.JAVA_HOME) {
    const p = path.join(process.env.JAVA_HOME, "bin", exe);
    if (fs.existsSync(p)) return p;
  }
  // Eclipse Temurin's default install folder on Windows (in case PATH isn't updated yet).
  const adoptium = "C:\\Program Files\\Eclipse Adoptium";
  if (process.platform === "win32" && fs.existsSync(adoptium)) {
    for (const dir of fs.readdirSync(adoptium).sort().reverse()) {
      const p = path.join(adoptium, dir, "bin", exe);
      if (fs.existsSync(p)) return p;
    }
  }
  return "java"; // hope it's on PATH
}

if (!fs.existsSync(DB_JAR)) {
  console.error("DynamoDB Local is not installed. Run: npm run setup");
  process.exit(1);
}
fs.mkdirSync(DATA_DIR, { recursive: true });

const java = findJava();
console.log(`Starting DynamoDB Local on port ${DB_PORT} (data in ${DATA_DIR}) ...`);
const child = spawn(
  java,
  [
    `-Djava.library.path=${path.join(TOOLS_DIR, "DynamoDBLocal_lib")}`,
    "-jar", DB_JAR,
    "-sharedDb",
    "-dbPath", DATA_DIR,
    "-port", String(DB_PORT),
  ],
  // cwd: DynamoDB Local writes a metadata file into its working directory.
  { stdio: "inherit", cwd: TOOLS_DIR }
);
child.on("error", (err) => {
  console.error(`Could not start Java (${java}): ${err.message}`);
  process.exit(1);
});
child.on("exit", (code) => process.exit(code ?? 0));
