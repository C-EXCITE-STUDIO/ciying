param(
    [Parameter(Mandatory)]
    [string]$WebView2ManagedDir,

    [Parameter(Mandatory)]
    [string]$WebView2Loader,

    [string]$OutputPath = (Join-Path $PSScriptRoot 'Ciying-1.3.5.exe')
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$frameworkReference = Join-Path ${env:ProgramFiles(x86)} 'Reference Assemblies\Microsoft\Framework\.NETFramework\v4.8'
$metadata = Join-Path $env:WINDIR 'System32\WinMetadata'
$core = (Resolve-Path -LiteralPath (Join-Path $WebView2ManagedDir 'Microsoft.Web.WebView2.Core.dll')).ProviderPath
$forms = (Resolve-Path -LiteralPath (Join-Path $WebView2ManagedDir 'Microsoft.Web.WebView2.WinForms.dll')).ProviderPath
$loader = (Resolve-Path -LiteralPath $WebView2Loader).ProviderPath

$compilerArgs = @(
    '/nologo'
    '/target:winexe'
    '/platform:x64'
    '/optimize+'
    '/codepage:65001'
    "/out:$OutputPath"
    "/win32manifest:$(Join-Path $PSScriptRoot 'app.manifest')"
    '/reference:System.Net.Http.dll'
    '/reference:System.Web.Extensions.dll'
    "/reference:$(Join-Path $frameworkReference 'Facades\System.Runtime.dll')"
    "/reference:$(Join-Path $framework 'System.Runtime.WindowsRuntime.dll')"
    "/reference:$(Join-Path $metadata 'Windows.Foundation.winmd')"
    "/reference:$(Join-Path $metadata 'Windows.Media.winmd')"
    "/reference:$(Join-Path $metadata 'Windows.Storage.winmd')"
    "/reference:$core"
    "/reference:$forms"
    "/resource:$core,Microsoft.Web.WebView2.Core.dll"
    "/resource:$forms,Microsoft.Web.WebView2.WinForms.dll"
    "/resource:$loader,WebView2Loader.dll"
)

foreach ($asset in @('index.html', 'styles.css', 'app.js', 'prompt-review.js', 'lexicon-data.js', 'lexicon.js', 'study.js', 'study-review-terms.json', 'demo.webp', 'vision-instructions.txt')) {
    $compilerArgs += "/resource:$(Join-Path $root $asset),$asset"
}

$compilerArgs += Join-Path $PSScriptRoot 'Program.cs'
$compilerArgs += Join-Path $PSScriptRoot 'Services.cs'
$compilerArgs += Join-Path $PSScriptRoot 'LocalStudyReview.cs'
& (Join-Path $framework 'csc.exe') @compilerArgs
if ($LASTEXITCODE -ne 0) { throw '詞映桌面版編譯失敗。' }
Get-Item -LiteralPath $OutputPath | Select-Object FullName, Length
