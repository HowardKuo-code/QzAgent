import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const TOOLS_DIR = path.join(ROOT, "tools", "dynamodb-local");
export const DB_JAR = path.join(TOOLS_DIR, "DynamoDBLocal.jar");
export const DATA_DIR = path.join(ROOT, "data");
export const FRONTEND_DIR = path.join(ROOT, "frontend");
export const DB_PORT = 8000;
