# El Jarvis de escritorio, de cero, en el PC de su dueno (docs/CUENTAS.md, "Su PC").
# Lo sirve su propio backend en /escritorio/instalar.ps1 con su direccion ya puesta. No lleva
# ninguna clave: la contrasena la escribe el en la ventanita, la primera vez.
# Sin acentos a proposito: Windows PowerShell 5.1 no siempre lee UTF-8.
& {
  $ErrorActionPreference = "Stop"
  $ProgressPreference = "SilentlyContinue"
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor 3072

  $backend = "__BACKEND__"
  $version = "__VERSION__"
  $repo    = "__REPO__"
  $base    = if ($env:JARVIS_ESCRITORIO_DIR) { $env:JARVIS_ESCRITORIO_DIR } else { Join-Path $HOME ".jarvis-pc" }
  $app     = Join-Path $base "app"
  $config  = Join-Path $base "escritorio.env"

  # Un PC es de una cuenta. Sin esto, pegar la linea en el PC equivocado le cambiaria el dueno.
  $suya = (Test-Path $config) -and ((Get-Content $config) -contains "JARVIS_BACKEND=$backend")
  if (-not $suya -and ((Test-Path $config) -or (Test-Path (Join-Path $base "escritorio.json")))) {
    Write-Host "Este PC ya tiene el Jarvis de otra cuenta. No he tocado nada." -ForegroundColor Red
    return
  }

  function Buscar-Python {
    foreach ($orden in @("py -3", "python")) {
      $ruta = cmd /c "$orden -c `"import sys;print(sys.executable if sys.version_info[:2] >= (3,11) else '')`" 2>nul"
      if ($ruta -and (Test-Path "$ruta")) { return "$ruta" }
    }
    $propio = Join-Path $env:LOCALAPPDATA "Programs\Python\Python312\python.exe"
    if (Test-Path $propio) { return $propio }
  }

  Write-Host "Jarvis de escritorio, para $backend"
  $python = Buscar-Python
  if (-not $python) {
    Write-Host "Falta Python: lo instalo con winget, solo para tu usuario..."
    winget install --id Python.Python.3.12 -e --scope user --silent --accept-package-agreements --accept-source-agreements
    $python = Buscar-Python
    if (-not $python) {
      Write-Host "No he podido instalar Python. Instalalo desde python.org y vuelve a pegar la linea." -ForegroundColor Red
      return
    }
  }

  New-Item -ItemType Directory -Force $base | Out-Null
  $venv = Join-Path $base "venv"
  $py   = Join-Path $venv "Scripts\python.exe"
  $pyw  = Join-Path $venv "Scripts\pythonw.exe"
  # Si es una actualizacion, el que esta abierto tiene cogidos los ficheros.
  Get-CimInstance Win32_Process -Filter "Name='pythonw.exe' or Name='python.exe'" |
    Where-Object { $_.CommandLine -and $_.CommandLine.Contains($app) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

  Write-Host "1/3 Bajando el programa..."
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("jarvis-" + [Guid]::NewGuid().ToString("N"))
  New-Item -ItemType Directory $tmp | Out-Null
  try {
    Invoke-WebRequest -UseBasicParsing "https://github.com/$repo/archive/$version.zip" -OutFile "$tmp\j.zip"
    Expand-Archive "$tmp\j.zip" "$tmp\j"
    $origen = Get-ChildItem "$tmp\j" -Directory | Select-Object -First 1
    if (Test-Path $app) { Remove-Item $app -Recurse -Force }
    Copy-Item (Join-Path $origen.FullName "agent") $app -Recurse
  } finally { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }

  Write-Host "2/3 Instalando lo que necesita (un par de minutos)..."
  if (-not (Test-Path $py)) { & $python -m venv $venv }
  & $py -m pip install -q --disable-pip-version-check -r (Join-Path $app "requirements-pc-mcp.txt") -r (Join-Path $app "requirements-escritorio.txt")
  if ($LASTEXITCODE -ne 0) { Write-Host "La instalacion ha fallado: mira el error de arriba." -ForegroundColor Red; return }
  [IO.File]::WriteAllText($config, "JARVIS_BACKEND=$backend`nJARVIS_ENLACE=1`n", (New-Object Text.UTF8Encoding($false)))

  if ($env:JARVIS_SIN_ARRANCAR) { Write-Host "Listo, sin arrancar."; return }
  Write-Host "3/3 Dejandolo listo para arrancar con Windows..."
  $script = Join-Path $app "escritorio.py"
  $lnk = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath("Startup")) "Jarvis de escritorio.lnk"))
  $lnk.TargetPath = $pyw
  $lnk.Arguments = "`"$script`""
  $lnk.WorkingDirectory = $app
  $lnk.Description = "Jarvis de escritorio"
  $lnk.Save()
  Start-Process $pyw "`"$script`"" -WorkingDirectory $app
  Write-Host ""
  Write-Host "Listo. Escribe tu contrasena en la ventanita y manten Ctrl + Alt para hablarle." -ForegroundColor Green
}
