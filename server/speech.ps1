# Synthesize a WAV from a JSON request using the installed Windows speech voices.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Speech
$inputData = [Console]::In.ReadToEnd() | ConvertFrom-Json
$language = [string]$inputData.language
$primaryLanguage = ($language -split '-')[0]
$engine = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
    $voices = @($engine.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo })
} finally {
    $engine.Dispose()
}
$candidates = @($voices | Where-Object { $_.Culture.Name -eq $language })
$candidates += @($voices | Where-Object {
    $_.Culture.Name -ne $language -and $_.Culture.TwoLetterISOLanguageName -eq $primaryLanguage
})
foreach ($voice in $candidates) {
    $engine = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $memory = $null
    try {
        $engine.SelectVoice($voice.Name)
        $engine.Rate = -1
        $memory = New-Object System.IO.MemoryStream
        $engine.SetOutputToWaveStream($memory)
        # Speak plain text directly to the WAV stream.
        $engine.Speak([string]$inputData.text)
        $engine.SetOutputToNull()
        $wave = $memory.ToArray()
    } catch {
        # Windows can list an enabled voice that fails during selection or synthesis.
        continue
    } finally {
        $engine.Dispose()
        if ($memory) { $memory.Dispose() }
    }
    [Console]::Out.Write([Convert]::ToBase64String($wave))
    exit 0
}
# All candidates were unavailable for the requested language.
exit 2
