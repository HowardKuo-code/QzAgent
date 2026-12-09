# Speaks each job's text into a WAV file with the Windows built-in voices.
# Called by local/tts.js; jobs file = JSON array of { text, lang, out }.
param([Parameter(Mandatory = $true)][string]$JobsFile)

Add-Type -AssemblyName System.Speech
$jobs = Get-Content -Raw -Encoding UTF8 $JobsFile | ConvertFrom-Json
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer

# First enabled voice for each language, e.g. Microsoft Zira (en-US), Microsoft Hanhan (zh-TW).
$voices = @{}
foreach ($v in $synth.GetInstalledVoices()) {
  if ($v.Enabled -and -not $voices.ContainsKey($v.VoiceInfo.Culture.Name)) {
    $voices[$v.VoiceInfo.Culture.Name] = $v.VoiceInfo.Name
  }
}
foreach ($lang in ($jobs | ForEach-Object { $_.lang } | Sort-Object -Unique)) {
  if (-not $voices.ContainsKey($lang)) {
    Write-Error "No installed Windows voice for $lang. Add it in Settings > Time & language > Speech."
    exit 1
  }
  Write-Host "Voice for ${lang}: $($voices[$lang])"
}

$format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(22050,
  [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)

$done = 0
foreach ($job in $jobs) {
  $synth.SelectVoice($voices[$job.lang])
  $synth.Rate = if ($job.lang -like "en*") { -1 } else { 0 }  # English a little slower
  New-Item -ItemType Directory -Force (Split-Path $job.out) | Out-Null
  $synth.SetOutputToWaveFile($job.out, $format)
  $synth.Speak($job.text)
  $synth.SetOutputToNull()
  $done++
}
$synth.Dispose()
Write-Host "Wrote $done audio files."
