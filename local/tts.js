// npm run tts -- [fromDay] [toDay]      (default: Day 1 only)
// Makes one audio file per English word and one per Chinese meaning for the
// words of those days, plus the fixed quiz phrases, using the Windows
// built-in voices (local/tts.ps1). Files go to frontend/audio/ and are listed
// in frontend/audio/manifest.json, which the quiz page reads.
// Generating needs Windows (its voices); playing the MP3s works anywhere.
// The voices speak into WAV files in a temp folder; ffmpeg turns them into
// small MP3s (about 10x smaller). Without ffmpeg the WAVs are kept instead.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { ROOT, FRONTEND_DIR, DB_PORT } from "./paths.js";
import { spokenEnglish, spokenChinese, audioKey, PHRASES } from "../frontend/spoken.js";

process.env.DYNAMO_ENDPOINT ??= `http://localhost:${DB_PORT}`;
process.env.ALLOW_LOCAL_USER = "1";
const { listWords } = await import("../backend/src/words.js");

const from = Number(process.argv[2] ?? 1);
const to = Number(process.argv[3] ?? from);
if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) {
  console.error("usage: npm run tts -- [fromDay] [toDay]");
  process.exit(1);
}

// All words of those days from the local database (so your edits are used).
const words = [];
let cursor;
do {
  const page = await listWords({
    userId: "local",
    query: { dayFrom: String(from), dayTo: String(to), limit: "500", cursor },
  });
  words.push(...page.body.words);
  cursor = page.body.nextCursor;
} while (cursor);
if (!words.length) {
  console.error(`No words on Day ${from}–${to}. Is the database running (npm run db) and seeded (npm run seed)?`);
  process.exit(1);
}

const AUDIO_DIR = path.join(FRONTEND_DIR, "audio");
const manifestFile = path.join(AUDIO_DIR, "manifest.json");
const manifest = fs.existsSync(manifestFile)
  ? JSON.parse(fs.readFileSync(manifestFile, "utf8"))
  : { words: {}, phrases: {} };

// ffmpeg: FFMPEG env var, winget's install folders, or PATH.
function findFfmpeg() {
  const candidates = [process.env.FFMPEG];
  const local = process.env.LOCALAPPDATA;
  if (local) {
    candidates.push(path.join(local, "Microsoft", "WinGet", "Links", "ffmpeg.exe"));
    const pkgs = path.join(local, "Microsoft", "WinGet", "Packages");
    if (fs.existsSync(pkgs)) {
      for (const p of fs.readdirSync(pkgs).filter((d) => d.startsWith("Gyan.FFmpeg"))) {
        for (const build of fs.readdirSync(path.join(pkgs, p))) {
          candidates.push(path.join(pkgs, p, build, "bin", "ffmpeg.exe"));
        }
      }
    }
  }
  for (const c of candidates) if (c && fs.existsSync(c)) return c;
  return spawnSync("ffmpeg", ["-version"]).status === 0 ? "ffmpeg" : null;
}
const ffmpeg = findFfmpeg();
const ext = ffmpeg ? "mp3" : "wav";
if (!ffmpeg) console.warn("⚠ ffmpeg not found: keeping WAV files (about 10x bigger). Install it: winget install Gyan.FFmpeg");

// File names: lower-case letters/digits only, so they are safe in URLs.
const slug = (s) => audioKey(s).replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "word";

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "qzagent-tts-"));
const jobs = []; // { text, lang, out (temp wav), rel (final path under audio/) }
const addJob = (text, lang, relBase) => {
  const rel = `${relBase}.${ext}`;
  jobs.push({ text, lang, out: path.join(TMP_DIR, `${jobs.length}.wav`), rel });
  return rel;
};
for (const [id, text] of Object.entries(PHRASES)) {
  manifest.phrases[id] = addJob(text, "zh-TW", `phrases/${id}`);
}
for (const w of words) {
  const name = slug(w.word);
  const en = addJob(spokenEnglish(w.word), "en-US", `en/${name}`);
  const zh = addJob(spokenChinese(w.meaning), "zh-TW", `zh/${name}`);
  // zhText lets the page notice a meaning edited after the audio was made.
  manifest.words[audioKey(w.word)] = { en, zh, zhText: w.meaning };
}

console.log(`Day ${from}–${to}: ${words.length} words → ${jobs.length} audio files (${ext}) ...`);
const jobsFile = path.join(TMP_DIR, "jobs.json");
fs.writeFileSync(jobsFile, JSON.stringify(jobs), "utf8");
try {
  execFileSync(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(ROOT, "local", "tts.ps1"), jobsFile],
    { stdio: "inherit" }
  );
  for (const job of jobs) {
    const final = path.join(AUDIO_DIR, job.rel);
    fs.mkdirSync(path.dirname(final), { recursive: true });
    if (ffmpeg) {
      // Mono, 48 kbit/s: plenty for speech.
      execFileSync(ffmpeg, ["-y", "-loglevel", "error", "-i", job.out, "-ac", "1", "-codec:a", "libmp3lame", "-b:a", "48k", final]);
    } else {
      fs.copyFileSync(job.out, final);
    }
    // Remove the other format left from an earlier run, if any.
    const other = final.replace(/\.(mp3|wav)$/, ext === "mp3" ? ".wav" : ".mp3");
    fs.rmSync(other, { force: true });
  }
} finally {
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
}
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 1) + "\n");
console.log(`Manifest: ${Object.keys(manifest.words).length} words with audio.`);
