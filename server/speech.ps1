# Synthesize a WAV from a JSON request using the installed Windows speech voices.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$engine = $null
$memory = $null
try {
    Add-Type -AssemblyName System.Speech
    $inputData = [Console]::In.ReadToEnd() | ConvertFrom-Json
    $engine = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $language = [string]$inputData.language
    $voices = @($engine.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo })
    $voice = $voices | Where-Object { $_.Culture.Name -eq $language } | Select-Object -First 1
    if (-not $voice) {
        $parent = ($language -split '-')[0]
        $voice = $voices | Where-Object { $_.Culture.TwoLetterISOLanguageName -eq $parent } | Select-Object -First 1
    }
    if (-not $voice) { throw 'PIS_NO_VOICE' }
    $engine.SelectVoice($voice.Name)
    $engine.Rate = -1
    $memory = New-Object System.IO.MemoryStream
    $engine.SetOutputToWaveStream($memory)
    # Plain text, never SSML or executable PowerShell. Output is never sent to speakers.
    $engine.Speak([string]$inputData.text)
    $engine.SetOutputToNull()
    [Console]::Out.Write([Convert]::ToBase64String($memory.ToArray()))
} catch {
    [Console]::Error.Write($_.Exception.Message)
    exit 1
} finally {
    if ($engine) { $engine.Dispose() }
    if ($memory) { $memory.Dispose() }
}
